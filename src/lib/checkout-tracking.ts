// GA4 funnel events around Stripe Checkout (T-1092): begin_checkout when a checkout page
// opens, purchase when the buyer is back. Stripe returns to /dashboard?checkout=success
// without saying what was bought, so the plan waits in localStorage in between (same
// address: create-checkout returns buyers to the ClientPilot address they came from).
import { track } from '@/lib/analytics'

const KEY = 'clientpilot_pending_checkout'

// Prices as charged by Stripe. Same price IDs as netlify/functions/lib/plans.mts
// (scripts/__tests__/checkout-tracking.test.ts fails when they differ).
export const CHECKOUT_PLANS: Record<string, { plan: string; name: string; value: number }> = {
  price_1TJr2B8gBja0qkMx2ZfnugJ4: { plan: 'pro', name: 'ClientPilot Pro', value: 9 }, // $9/month
  price_1TJr2H8gBja0qkMxM6sic98C: { plan: 'lifetime', name: 'ClientPilot Lifetime', value: 69 }, // $69 once
}

/** GA4's standard purchase fields for one of our prices. */
function ecommerceParams(priceId: string) {
  const { plan, name, value } = CHECKOUT_PLANS[priceId]
  return {
    currency: 'USD',
    value,
    plan,
    items: [{ item_id: plan, item_name: name, price: value, quantity: 1 }],
  }
}

/** Call right before sending the browser to Stripe's checkout page. */
export function trackBeginCheckout(priceId: string, source: string) {
  if (!CHECKOUT_PLANS[priceId]) return
  track('begin_checkout', { ...ecommerceParams(priceId), source })
  try {
    localStorage.setItem(KEY, JSON.stringify({ priceId, transactionId: crypto.randomUUID() }))
  } catch {
    // storage unavailable: the return still counts as checkout_success, without a value
  }
}

/**
 * Call when Stripe sent the buyer back with ?checkout=success. The pending checkout is
 * cleared first, so reloading the success page never counts the same sale twice.
 */
export function trackCheckoutSuccess() {
  track('checkout_success')
  try {
    const pending = JSON.parse(localStorage.getItem(KEY) || 'null')
    localStorage.removeItem(KEY)
    if (!pending || !CHECKOUT_PLANS[pending.priceId]) return
    track('purchase', { transaction_id: pending.transactionId, ...ecommerceParams(pending.priceId) })
  } catch {
    // storage unavailable or unreadable: checkout_success above is all we know
  }
}
