import type Stripe from 'stripe'

/**
 * ClientPilot's own live Stripe prices (also in the client views and CLAUDE.md).
 * The Stripe account is shared with ~10 other apps: every app's checkouts and
 * subscription events reach this webhook, and any app's price id could be sent
 * to create-checkout. So both only act on these two prices.
 */
export const PRO_PRICE_ID = 'price_1TJr2B8gBja0qkMx2ZfnugJ4' // $9/month
export const LIFETIME_PRICE_ID = 'price_1TJr2H8gBja0qkMxM6sic98C' // $69 once

export type PaidPlan = 'pro' | 'lifetime'

export function planForPrice(priceId: unknown): PaidPlan | null {
  if (priceId === PRO_PRICE_ID) return 'pro'
  if (priceId === LIFETIME_PRICE_ID) return 'lifetime'
  return null
}

/** True when a subscription is for ClientPilot Pro (not another app's product). */
export function isProSubscription(subscription: Stripe.Subscription): boolean {
  return subscription.items.data.some((item) => item.price?.id === PRO_PRICE_ID)
}

/**
 * Whether the customer has a live (active or trialing) ClientPilot Pro
 * subscription other than `exceptId`: true / false, or null when Stripe
 * can't tell us. Late events from an OLD subscription (final failed retry,
 * deletion) must not drop a user who already pays for a newer one; the users
 * table keeps no subscription id, so Stripe is asked.
 */
export async function liveOtherProSubscription(
  stripe: Stripe,
  customerId: string,
  exceptId?: string
): Promise<boolean | null> {
  try {
    const subscriptions = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 20 })
    return subscriptions.data.some(
      (s) => s.id !== exceptId && (s.status === 'active' || s.status === 'trialing') && isProSubscription(s)
    )
  } catch (err) {
    // ClientPilot's restricted Stripe key (Nov 12 2026) may not read subscriptions
    // ("Subscriptions: Read" off; checked Dec 18: still off).
    console.warn('Could not list Stripe subscriptions:', err instanceof Error ? err.message.slice(0, 120) : err)
    return null
  }
}

/** Same, with "unknown" counted as no (used by create-checkout: behave as before). */
export async function hasOtherLiveProSubscription(
  stripe: Stripe,
  customerId: string,
  exceptId?: string
): Promise<boolean> {
  return (await liveOtherProSubscription(stripe, customerId, exceptId)) === true
}

/**
 * True when `subscriptionId` came from an OLDER ClientPilot Pro checkout than the
 * customer's newest one (T-0944). Scenario: a renewal fails, the customer
 * subscribes again (new checkout, subscription B); the old subscription A's
 * later retries and final cancellation must not set them back to Free while B
 * pays. ClientPilot's restricted key can read Checkout Sessions but not
 * Subscriptions, so the order comes from the customer's completed checkouts.
 * Unknown (list fails, subscription not found among the checkouts) = false,
 * i.e. the old behaviour: the event may downgrade.
 */
export async function isSupersededProSubscription(
  stripe: Stripe,
  customerId: string,
  subscriptionId: string | null | undefined
): Promise<boolean> {
  if (!customerId || !subscriptionId) return false
  try {
    const sessions = await stripe.checkout.sessions.list({ customer: customerId, status: 'complete', limit: 100 })
    const proCheckouts = sessions.data
      // Lifetime is mode 'payment'; customers are ClientPilot's own, older sessions may lack the app tag
      .filter((s) => s.mode === 'subscription' && (s.metadata?.app ?? 'clientpilot') === 'clientpilot')
      .map((s) => ({
        subscriptionId: typeof s.subscription === 'string' ? s.subscription : s.subscription?.id,
        created: s.created,
      }))
      .filter((c): c is { subscriptionId: string; created: number } => Boolean(c.subscriptionId))
    const own = proCheckouts.find((c) => c.subscriptionId === subscriptionId)
    if (!own) return false
    return proCheckouts.some((c) => c.subscriptionId !== subscriptionId && c.created > own.created)
  } catch (err) {
    console.warn('Could not list Stripe checkout sessions:', err instanceof Error ? err.message.slice(0, 120) : err)
    return false
  }
}

/** The subscription an invoice belongs to (API 2025+: invoice.parent; older: invoice.subscription). */
export function invoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const fromParent = invoice.parent?.subscription_details?.subscription
  const legacy = (invoice as unknown as { subscription?: string | { id: string } | null }).subscription
  const value = fromParent ?? legacy
  if (!value) return null
  return typeof value === 'string' ? value : value.id
}

/**
 * Whether a downgrade event about `subscriptionId` must be ignored.
 * - Stripe can list subscriptions ("Subscriptions: Read" on the key): only a
 *   really live other Pro subscription keeps Pro; otherwise downgrade.
 * - It can't (the key today): keep Pro when a newer Pro checkout replaced this
 *   subscription. Residual risk accepted until the permission exists: if that
 *   newer subscription was later cancelled and the old one revived and failed
 *   again, its failure is ignored.
 */
export async function keepsProDespite(
  stripe: Stripe,
  customerId: string,
  subscriptionId: string | null | undefined
): Promise<boolean> {
  const liveOther = await liveOtherProSubscription(stripe, customerId, subscriptionId ?? undefined)
  if (liveOther !== null) return liveOther
  return isSupersededProSubscription(stripe, customerId, subscriptionId)
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
