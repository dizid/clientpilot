import type Stripe from 'stripe'

// Env vars that may hold a Stripe webhook signing secret, tried in this order.
// - STRIPE_WEBHOOK_SECRET: the original endpoint (clientpilot.dev). Required.
// - STRIPE_WEBHOOK_SECRET_DIZID: optional second endpoint on the same function
//   (clientpilot.dizid.com). Stripe gives every endpoint its own signing secret,
//   so both endpoints can be live at once without rotating the original secret.
export const WEBHOOK_SECRET_ENV_NAMES = ['STRIPE_WEBHOOK_SECRET', 'STRIPE_WEBHOOK_SECRET_DIZID'] as const

type WebhookSecretEnvName = (typeof WEBHOOK_SECRET_ENV_NAMES)[number]

/** The configured secrets in try order: blanks skipped, a duplicate value tried only once. */
function configuredSecrets(env: Record<string, string | undefined>): { name: WebhookSecretEnvName; secret: string }[] {
  const seen = new Set<string>()
  const result: { name: WebhookSecretEnvName; secret: string }[] = []
  for (const name of WEBHOOK_SECRET_ENV_NAMES) {
    const secret = env[name]?.trim()
    if (!secret || seen.has(secret)) continue
    seen.add(secret)
    result.push({ name, secret })
  }
  return result
}

/**
 * Verify a Stripe webhook signature against each configured secret and return the event.
 * Logs only the NAME of the env var that matched (never a secret, signature or body).
 * Throws the last verification error when no secret matches, so the caller rejects
 * the request exactly as it does for any bad signature.
 */
export function constructStripeEvent(
  stripe: Pick<Stripe, 'webhooks'>,
  body: string,
  signature: string,
  env: Record<string, string | undefined> = process.env,
): Stripe.Event {
  const secrets = configuredSecrets(env)
  if (!secrets.length) {
    throw new Error('STRIPE_WEBHOOK_SECRET is not set')
  }
  let lastError: unknown
  for (const { name, secret } of secrets) {
    try {
      const event = stripe.webhooks.constructEvent(body, signature, secret)
      console.info(`Stripe webhook signature verified with ${name}`)
      return event
    } catch (e) {
      lastError = e
    }
  }
  throw lastError
}
