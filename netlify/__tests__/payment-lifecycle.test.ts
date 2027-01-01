// T-1119: upgrade -> Checkout -> webhook -> paid plan -> cancel, through the real
// create-checkout and stripe-webhook handlers, with real webhook signature checks.
// The Stripe API, Firebase login and database are fakes: nothing leaves the machine,
// so this does not replace a test-mode purchase on a preview.
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import { LIFETIME_PRICE_ID, PRO_PRICE_ID } from '../functions/lib/plans.mjs'

const SECRET = 'whsec_lifecycle_test'
const USER_ID = '6f1c2a3b-4d5e-4f60-8a1b-2c3d4e5f6a7b'

const { state } = vi.hoisted(() => ({
  state: {
    user: {} as any,
    checkout: null as any, // parameters of the last Checkout Session
  },
}))

vi.mock('stripe', async (importOriginal) => {
  const RealStripe = (await importOriginal<typeof import('stripe')>()).default
  const { webhooks } = new RealStripe('sk_test_unused')
  return {
    default: vi.fn(function () {
      return {
        webhooks,
        customers: { create: async () => ({ id: 'cus_buyer' }) },
        checkout: {
          sessions: {
            create: async (params: any) => {
              state.checkout = params
              return { url: 'https://checkout.stripe.test/session' }
            },
            listLineItems: async () => ({ data: [{ price: { id: state.checkout.line_items[0].price } }] }),
            list: async () => ({ data: [] }),
          },
        },
        subscriptions: { list: async () => ({ data: [] }) },
      }
    }),
  }
})

vi.mock('../functions/lib/auth.mjs', () => ({
  authenticateRequest: async () => ({ ...state.user }),
}))

vi.mock('../functions/lib/rate-limit.mjs', () => ({
  checkRateLimit: async () => true,
  RATE_LIMIT_MESSAGE: '',
}))

// Applies just the plan / customer updates the two handlers run, with their guards
vi.mock('../functions/lib/db.mjs', () => ({
  query: vi.fn(async (sql: string, params: any[]) => {
    const user = state.user
    if (sql.includes('SET stripe_customer_id')) user.stripe_customer_id = params[0]
    const plan = sql.match(/SET plan = '(\w+)'/)?.[1]
    const matches = sql.includes('WHERE id = $1')
      ? params[0] === user.id && (params[1] === undefined || params[1] === user.stripe_customer_id)
      : params[0] === user.stripe_customer_id
    const lifetimeGuard = sql.includes("IS DISTINCT FROM 'lifetime'") && user.plan === 'lifetime'
    if (plan && matches && !lifetimeGuard) user.plan = plan
    return { rows: [] }
  }),
}))

vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_unused')
vi.stubEnv('STRIPE_WEBHOOK_SECRET', SECRET)
vi.stubEnv('STRIPE_WEBHOOK_SECRET_DIZID', '')
vi.stubEnv('SITE_URL', 'https://clientpilot.dev')

const { default: createCheckout } = await import('../functions/create-checkout.mjs')
const { default: webhook } = await import('../functions/stripe-webhook.mjs')
const { default: Stripe } = await vi.importActual<typeof import('stripe')>('stripe')
const signer = new Stripe('sk_test_unused').webhooks

const buy = (priceId: string) =>
  createCheckout(new Request('https://clientpilot.dev/.netlify/functions/create-checkout', {
    method: 'POST', body: JSON.stringify({ priceId }),
  }))

function deliver(type: string, object: unknown, secret = SECRET) {
  const payload = JSON.stringify({ type, data: { object } })
  return webhook(new Request('https://clientpilot.dev/.netlify/functions/stripe-webhook', {
    method: 'POST',
    headers: { 'stripe-signature': signer.generateTestHeaderString({ payload, secret }) },
    body: payload,
  }))
}

const completed = () => ({
  id: 'cs_1', customer: state.user.stripe_customer_id, mode: state.checkout.mode,
  payment_status: 'paid', metadata: state.checkout.metadata,
})
const subscription = (status: string) => ({
  id: 'sub_1', customer: 'cus_buyer', status, items: { data: [{ price: { id: PRO_PRICE_ID } }] },
})

beforeEach(() => {
  state.user = { id: USER_ID, email: 'buyer@example.com', name: 'Buyer', plan: 'free', stripe_customer_id: null }
  state.checkout = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterAll(() => { vi.unstubAllEnvs() })

describe('payment lifecycle (offline)', () => {
  it('Pro: checkout, webhook activates, second checkout refused, cancel returns to Free', async () => {
    expect((await buy(PRO_PRICE_ID)).status).toBe(200)
    expect(state.checkout.mode).toBe('subscription')
    expect(state.checkout.success_url).toBe('https://clientpilot.dev/dashboard?checkout=success')
    expect(state.user.plan).toBe('free') // the redirect alone grants nothing

    expect((await deliver('checkout.session.completed', completed())).status).toBe(200)
    expect(state.user.plan).toBe('pro')
    expect((await buy(PRO_PRICE_ID)).status).toBe(409)

    // Cancel at period end: still paid for, so still Pro
    await deliver('customer.subscription.updated', { ...subscription('active'), cancel_at_period_end: true })
    expect(state.user.plan).toBe('pro')
    await deliver('customer.subscription.deleted', subscription('canceled'))
    expect(state.user.plan).toBe('free')
  })

  it('Lifetime: one-off payment activates and a later subscription deletion keeps it', async () => {
    await buy(LIFETIME_PRICE_ID)
    expect(state.checkout.mode).toBe('payment')
    await deliver('checkout.session.completed', completed())
    expect(state.user.plan).toBe('lifetime')
    await deliver('customer.subscription.deleted', subscription('canceled'))
    expect(state.user.plan).toBe('lifetime')
  })

  it('a webhook signed with the wrong secret changes nothing', async () => {
    await buy(PRO_PRICE_ID)
    const res = await deliver('checkout.session.completed', completed(), 'whsec_wrong')
    expect(res.status).toBe(400)
    expect(state.user.plan).toBe('free')
  })
})
