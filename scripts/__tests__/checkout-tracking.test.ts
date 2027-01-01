// Funnel events around Stripe Checkout (src/lib/checkout-tracking.ts, T-1092)
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CHECKOUT_PLANS, trackBeginCheckout, trackCheckoutSuccess } from '@/lib/checkout-tracking'
import { LIFETIME_PRICE_ID, PRO_PRICE_ID } from '../../netlify/functions/lib/plans.mts'

const gtag = vi.fn()
const events = () => gtag.mock.calls.map(([, name, params]) => ({ name, params }))

beforeEach(() => {
  gtag.mockClear()
  const stored = new Map<string, string>()
  vi.stubGlobal('window', { gtag })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  })
})

describe('checkout tracking', () => {
  it('knows exactly the two prices the server sells', () => {
    expect(CHECKOUT_PLANS[PRO_PRICE_ID]).toMatchObject({ plan: 'pro', value: 9 })
    expect(CHECKOUT_PLANS[LIFETIME_PRICE_ID]).toMatchObject({ plan: 'lifetime', value: 69 })
    expect(Object.keys(CHECKOUT_PLANS)).toHaveLength(2)
  })

  it('sends begin_checkout with plan, value and source', () => {
    trackBeginCheckout(PRO_PRICE_ID, 'pricing')
    expect(events()).toEqual([
      { name: 'begin_checkout', params: expect.objectContaining({ plan: 'pro', value: 9, currency: 'USD', source: 'pricing' }) },
    ])
  })

  it('sends one purchase for the plan bought, also when the success page is reloaded', () => {
    trackBeginCheckout(LIFETIME_PRICE_ID, 'settings')
    gtag.mockClear()
    trackCheckoutSuccess()
    trackCheckoutSuccess()
    expect(events().map((event) => event.name)).toEqual(['checkout_success', 'purchase', 'checkout_success'])
    expect(events()[1].params).toMatchObject({ value: 69, currency: 'USD', plan: 'lifetime', transaction_id: expect.any(String) })
  })

  it('sends no purchase without a started checkout', () => {
    trackCheckoutSuccess()
    expect(events().map((event) => event.name)).toEqual(['checkout_success'])
  })

  it('never breaks the page when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
    })
    trackBeginCheckout(PRO_PRICE_ID, 'pricing')
    trackCheckoutSuccess()
    expect(events().map((event) => event.name)).toEqual(['begin_checkout', 'checkout_success'])
  })
})
