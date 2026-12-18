// T-0944: a customer whose renewal failed and who subscribed again must stay Pro
// while the OLD subscription's late events (failed retries, past_due, final
// cancellation) arrive. Stripe and the database are fakes: nothing here talks
// to Stripe or Neon.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const PRO_PRICE = 'price_1TJr2B8gBja0qkMx2ZfnugJ4'
const CUSTOMER = 'cus_buyer'
const USER_ID = '6f1c2a3b-4d5e-4f60-8a1b-2c3d4e5f6a7b'

const { fake, queries } = vi.hoisted(() => {
  const fake = {
    event: null as any,
    checkoutSessions: [] as any[],
    checkoutListFails: false,
    subscriptionsListDenied: true, // ClientPilot's restricted key today
    liveSubscriptions: [] as any[],
    lineItemPrice: 'price_1TJr2B8gBja0qkMx2ZfnugJ4',
  }
  const queries: Array<{ sql: string; params: unknown[] }> = []
  return { fake, queries }
})

vi.mock('stripe', () => ({
  default: vi.fn(function () {
    return {
      webhooks: { constructEvent: () => fake.event },
      checkout: {
        sessions: {
          list: async ({ customer }: { customer: string }) => {
            if (fake.checkoutListFails) throw new Error('Permission denied')
            return { data: fake.checkoutSessions.filter((s) => s.customer === customer) }
          },
          listLineItems: async () => ({ data: [{ price: { id: fake.lineItemPrice } }] }),
        },
      },
      subscriptions: {
        list: async () => {
          if (fake.subscriptionsListDenied) throw new Error("The provided key does not have the required permissions")
          return { data: fake.liveSubscriptions }
        },
      },
    }
  }),
}))

vi.mock('../functions/lib/db.mjs', () => ({
  query: vi.fn(async (sql: string, params: unknown[]) => {
    queries.push({ sql, params })
    return []
  }),
}))

import handler from '../functions/stripe-webhook.mjs'
import { isSupersededProSubscription, invoiceSubscriptionId } from '../functions/lib/plans.mjs'

const proSub = (id: string, status: string) => ({
  id, object: 'subscription', customer: CUSTOMER, status, items: { data: [{ price: { id: PRO_PRICE } }] },
})
const checkoutFor = (subscription: string, created: number, extra: Record<string, unknown> = {}) => ({
  id: `cs_${subscription}`, customer: CUSTOMER, mode: 'subscription', status: 'complete', subscription, created,
  metadata: { user_id: USER_ID, app: 'clientpilot', plan: 'pro' }, ...extra,
})

async function send(event: any) {
  fake.event = event
  const res = await handler(new Request('https://clientpilot.dev/.netlify/functions/stripe-webhook', {
    method: 'POST', headers: { 'stripe-signature': 't=1,v1=fake' }, body: '{}',
  }))
  expect(res.status).toBe(200)
}
const downgrades = () => queries.filter((q) => q.sql.includes("plan = 'free'"))
const upgrades = () => queries.filter((q) => q.sql.includes("plan = 'pro'"))

beforeEach(() => {
  queries.length = 0
  fake.event = null
  fake.checkoutListFails = false
  fake.subscriptionsListDenied = true
  fake.liveSubscriptions = []
  // First checkout made subscription A (day 1); after A's renewal failed, a new checkout made B (day 40)
  fake.checkoutSessions = [checkoutFor('sub_A', 1_000), checkoutFor('sub_B', 40_000)]
  process.env.STRIPE_SECRET_KEY = 'rk_test_fake'
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_fake'
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('re-subscribed customer stays Pro (T-0944)', () => {
  it('the whole story: new checkout B sets Pro, then A\'s failed retry, past_due and cancellation change nothing', async () => {
    await send({ type: 'checkout.session.completed', data: { object: {
      id: 'cs_sub_B', customer: CUSTOMER, mode: 'subscription', payment_status: 'paid', metadata: { user_id: USER_ID, app: 'clientpilot', plan: 'pro' },
    } } })
    expect(upgrades()).toHaveLength(1)

    await send({ type: 'invoice.payment_failed', data: { object: { customer: CUSTOMER, parent: { subscription_details: { subscription: 'sub_A' } } } } })
    await send({ type: 'customer.subscription.updated', data: { object: proSub('sub_A', 'past_due') } })
    await send({ type: 'customer.subscription.updated', data: { object: proSub('sub_A', 'unpaid') } })
    await send({ type: 'customer.subscription.deleted', data: { object: proSub('sub_A', 'canceled') } })
    expect(downgrades()).toHaveLength(0)
  })

  it('also with the older invoice shape (invoice.subscription)', async () => {
    await send({ type: 'invoice.payment_failed', data: { object: { customer: CUSTOMER, subscription: 'sub_A' } } })
    expect(downgrades()).toHaveLength(0)
  })

  it('the NEWEST subscription failing still drops the customer to Free', async () => {
    await send({ type: 'invoice.payment_failed', data: { object: { customer: CUSTOMER, parent: { subscription_details: { subscription: 'sub_B' } } } } })
    expect(downgrades()).toHaveLength(1)
    expect(downgrades()[0].params).toEqual([CUSTOMER])
    queries.length = 0
    await send({ type: 'customer.subscription.deleted', data: { object: proSub('sub_B', 'canceled') } })
    expect(downgrades()).toHaveLength(1)
  })

  it('a customer with a single subscription is downgraded as before', async () => {
    fake.checkoutSessions = [checkoutFor('sub_A', 1_000)]
    await send({ type: 'customer.subscription.updated', data: { object: proSub('sub_A', 'past_due') } })
    expect(downgrades()).toHaveLength(1)
  })

  it('when Stripe can\'t be asked (checkout list fails) it falls back to the old behaviour', async () => {
    fake.checkoutListFails = true
    await send({ type: 'customer.subscription.deleted', data: { object: proSub('sub_A', 'canceled') } })
    expect(downgrades()).toHaveLength(1)
  })

  it('once "Subscriptions: Read" is granted, a live other Pro subscription also keeps Pro (no checkout history needed)', async () => {
    fake.subscriptionsListDenied = false
    fake.checkoutSessions = []
    fake.liveSubscriptions = [proSub('sub_B', 'active')]
    await send({ type: 'customer.subscription.deleted', data: { object: proSub('sub_A', 'canceled') } })
    expect(downgrades()).toHaveLength(0)
    fake.liveSubscriptions = []
    await send({ type: 'customer.subscription.deleted', data: { object: proSub('sub_A', 'canceled') } })
    expect(downgrades()).toHaveLength(1)
  })

  it('once "Subscriptions: Read" is granted, a replaced A is only ignored while B is really live', async () => {
    fake.subscriptionsListDenied = false
    fake.liveSubscriptions = [] // B was cancelled later: nothing live
    await send({ type: 'customer.subscription.updated', data: { object: proSub('sub_A', 'past_due') } })
    expect(downgrades()).toHaveLength(1)
  })

  it('another app\'s subscription on the shared account is ignored', async () => {
    await send({ type: 'customer.subscription.deleted', data: { object: { ...proSub('sub_X', 'canceled'), items: { data: [{ price: { id: 'price_other_app' } }] } } } })
    expect(queries).toHaveLength(0)
  })
})

describe('isSupersededProSubscription', () => {
  const stripeWith = (sessions: any[]) => ({ checkout: { sessions: { list: async () => ({ data: sessions }) } } }) as any

  it('true only for a subscription with a newer Pro checkout', async () => {
    const s = stripeWith([checkoutFor('sub_A', 1), checkoutFor('sub_B', 2)])
    expect(await isSupersededProSubscription(s, CUSTOMER, 'sub_A')).toBe(true)
    expect(await isSupersededProSubscription(s, CUSTOMER, 'sub_B')).toBe(false)
  })

  it('ignores Lifetime (payment) checkouts and other apps\' checkouts', async () => {
    const s = stripeWith([
      checkoutFor('sub_A', 1),
      { ...checkoutFor('sub_L', 5), mode: 'payment' },
      checkoutFor('sub_O', 9, { metadata: { app: 'wuxing' } }),
    ])
    expect(await isSupersededProSubscription(s, CUSTOMER, 'sub_A')).toBe(false)
  })

  it('unknown subscription or no id = false (may downgrade, as before)', async () => {
    const s = stripeWith([checkoutFor('sub_A', 1)])
    expect(await isSupersededProSubscription(s, CUSTOMER, 'sub_unknown')).toBe(false)
    expect(await isSupersededProSubscription(s, CUSTOMER, null)).toBe(false)
  })

  it('reads the subscription id from both invoice shapes', () => {
    expect(invoiceSubscriptionId({ parent: { subscription_details: { subscription: 'sub_1' } } } as any)).toBe('sub_1')
    expect(invoiceSubscriptionId({ subscription: { id: 'sub_2' } } as any)).toBe('sub_2')
    expect(invoiceSubscriptionId({ parent: null } as any)).toBeNull()
  })
})
