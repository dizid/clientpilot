// Unit tests for the two-secret Stripe webhook check. Run: npm run test:run
// Uses real Stripe signing (generateTestHeaderString + constructEvent) with clearly fake secrets.
import { test, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { inspect } from 'node:util'
import Stripe from 'stripe'
import { constructStripeEvent } from './webhook-secret.mts'

const OLD_SECRET = 'whsec_fake_old'
const NEW_SECRET = 'whsec_fake_dizid'
const OTHER_SECRET = 'whsec_fake_other'

// No network calls happen here: only the local signature helpers are used.
const stripe = new Stripe('fake_test_key')
const body = JSON.stringify({ id: 'evt_fake_1', object: 'event', type: 'checkout.session.completed', data: { object: {} } })

/** A Stripe-Signature header for `body`, signed with `secret`. */
function signedWith(secret: string): string {
  return stripe.webhooks.generateTestHeaderString({ payload: body, secret })
}

// Every line written to the console during a test, so we can check what was logged.
let logged: string[] = []
beforeEach(() => {
  logged = []
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      logged.push(args.map((a) => (typeof a === 'string' ? a : inspect(a))).join(' '))
    })
  }
})
afterEach(() => {
  mock.restoreAll()
  for (const line of logged) {
    assert.ok(!line.includes(OLD_SECRET) && !line.includes(NEW_SECRET) && !line.includes(OTHER_SECRET), `a secret value was logged: ${line}`)
  }
})

test('old secret alone verifies and logs STRIPE_WEBHOOK_SECRET', () => {
  const event = constructStripeEvent(stripe, body, signedWith(OLD_SECRET), { STRIPE_WEBHOOK_SECRET: OLD_SECRET })
  assert.equal(event.id, 'evt_fake_1')
  assert.deepEqual(logged, ['Stripe webhook signature verified with STRIPE_WEBHOOK_SECRET'])
})

test('old secret still wins when the second secret is also set', () => {
  const env = { STRIPE_WEBHOOK_SECRET: OLD_SECRET, STRIPE_WEBHOOK_SECRET_DIZID: NEW_SECRET }
  constructStripeEvent(stripe, body, signedWith(OLD_SECRET), env)
  assert.deepEqual(logged, ['Stripe webhook signature verified with STRIPE_WEBHOOK_SECRET'])
})

test('second secret verifies when the old one does not match, and logs STRIPE_WEBHOOK_SECRET_DIZID', () => {
  const env = { STRIPE_WEBHOOK_SECRET: OLD_SECRET, STRIPE_WEBHOOK_SECRET_DIZID: NEW_SECRET }
  const event = constructStripeEvent(stripe, body, signedWith(NEW_SECRET), env)
  assert.equal(event.id, 'evt_fake_1')
  assert.deepEqual(logged, ['Stripe webhook signature verified with STRIPE_WEBHOOK_SECRET_DIZID'])
})

test('second secret unset: only the old secret is accepted (same as before)', () => {
  assert.throws(
    () => constructStripeEvent(stripe, body, signedWith(NEW_SECRET), { STRIPE_WEBHOOK_SECRET: OLD_SECRET }),
    Stripe.errors.StripeSignatureVerificationError,
  )
  assert.deepEqual(logged, [])
})

test('signature matching neither secret is rejected, and the error does not carry a secret', () => {
  const env = { STRIPE_WEBHOOK_SECRET: OLD_SECRET, STRIPE_WEBHOOK_SECRET_DIZID: NEW_SECRET }
  let caught: unknown
  assert.throws(() => {
    try {
      constructStripeEvent(stripe, body, signedWith(OTHER_SECRET), env)
    } catch (e) {
      caught = e
      throw e
    }
  }, Stripe.errors.StripeSignatureVerificationError)
  assert.deepEqual(logged, [])
  // The webhook logs this error via safeError(); make sure that log can't leak a secret.
  const printed = inspect(caught)
  assert.ok(!printed.includes(OLD_SECRET) && !printed.includes(NEW_SECRET) && !printed.includes(OTHER_SECRET))
})

test('both secrets unset or blank: rejected', () => {
  for (const env of [{}, { STRIPE_WEBHOOK_SECRET: '', STRIPE_WEBHOOK_SECRET_DIZID: '  ' }]) {
    assert.throws(() => constructStripeEvent(stripe, body, signedWith(OLD_SECRET), env), /STRIPE_WEBHOOK_SECRET is not set/)
  }
  assert.deepEqual(logged, [])
})

test('only the second secret set (old one missing) still verifies a matching signature', () => {
  const event = constructStripeEvent(stripe, body, signedWith(NEW_SECRET), { STRIPE_WEBHOOK_SECRET_DIZID: NEW_SECRET })
  assert.equal(event.id, 'evt_fake_1')
  assert.deepEqual(logged, ['Stripe webhook signature verified with STRIPE_WEBHOOK_SECRET_DIZID'])
})
