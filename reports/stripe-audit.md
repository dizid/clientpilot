# ClientPilot Stripe audit (T-1120, 2026-12-31, read-only)

Prices on the site match Stripe. Signature verification is in place. The open points are webhook setup and documentation.
Sources: live Stripe API (GET only, with the site's restricted live key), Netlify production env (names; `SITE_URL` value), live pages, code at `7fd99e8`.

## Pricing comparison
Pricing is at `/#pricing` on https://clientpilot.dizid.com and https://clientpilot.dev (same site; `src/views/LandingView.vue:443-486`).

| Plan on page | Page | Stripe product | Stripe price | Stripe amount | Active, live | Result |
|---|---|---|---|---|---|---|
| Free | $0 | none | none | none | n/a | No Stripe price needed |
| Pro | $9/mo | ClientPilot Pro `prod_UIRvS6cB4lWbzM` | `price_1TJr2B8gBja0qkMx2ZfnugJ4` | 900 usd, every 1 month | yes | Match |
| Lifetime | $69 once | ClientPilot Lifetime `prod_UIRwCCNZUq3vx6` | `price_1TJr2H8gBja0qkMxM6sic98C` | 6900 usd, one time | yes | Match |

- Extra or unused prices: none. Each product has exactly this one price. Of 25 products on the shared account, 2 are ClientPilot's (matched on name, description, metadata).
- The same two IDs are in the live checkout bundle on both hosts, in `netlify/functions/lib/plans.mts:9-10` and in `UpgradeView.vue:14-15`, `SettingsView.vue:89-92`, `GenerateView.vue:268-274`.
- The same amounts appear in `TermsView.vue:46-50`, the landing FAQ, `public/llms.txt:14-15`.
- Both prices have `tax_behavior: unspecified`.

## Webhook config
- Code (`netlify/functions/stripe-webhook.mts:10`) reads `STRIPE_WEBHOOK_SECRET` and the optional alias `STRIPE_WEBHOOK_SECRET_DIZID`. It tries both.
- Netlify production: `STRIPE_WEBHOOK_SECRET` set; `STRIPE_WEBHOOK_SECRET_DIZID` not set.
- Docs: `.env.example` and `README.md:86` name only `STRIPE_WEBHOOK_SECRET`. The alias is not in either.
- Endpoint: **not re-read today** (`GET /v1/webhook_endpoints` returns 403 for this key). Last recorded read, 2026-12-03: `we_1TJr2K8gBja0qkMxLfDqp29A`, `https://clientpilot.dev/.netlify/functions/stripe-webhook`, enabled.

| Event | Handled in code | Subscribed (2026-12-03 read) |
|---|---|---|
| `checkout.session.completed` | yes (`:53`) | yes |
| `checkout.session.async_payment_succeeded` | yes (`:54`) | **no** |
| `customer.subscription.deleted` | yes (`:80`) | yes |
| `customer.subscription.updated` | yes (`:110`) | yes |
| `invoice.payment_failed` | yes (`:95`) | yes |

## Signature verification
**Verified.**
- Raw body: `await req.text()` before any parsing (`stripe-webhook.mts:44`).
- Header: `stripe-signature`; missing header returns 400 (`:37-40`).
- `stripe.webhooks.constructEvent` with each configured secret (`:28`), default time tolerance. No secret set or no match returns 400. No bypass found.
- Live check: a POST with a false signature returns 400 on both hosts. This shows rejection only, not that a real Stripe delivery is accepted.

## Mismatches & gaps
By severity.

1. **Medium: the only recorded endpoint is on clientpilot.dev.** `SITE_URL` is already `https://clientpilot.dizid.com`. If clientpilot.dev stops resolving, paid plans stop updating. A new dizid.com endpoint gets its own signing secret, and `STRIPE_WEBHOOK_SECRET_DIZID` is not set, so add both together.
2. **Low (latent): `checkout.session.async_payment_succeeded` is not subscribed.** A delayed payment method (for example SEPA debit) would leave the buyer on Free after the money arrives. None of the methods on the account's last 100 checkout sessions is of that kind.
3. **Low: the live key cannot read Subscriptions** (403). `lib/plans.mts` then falls back to checkout history, with the residual risk described at `keepsProDespite`.
4. **Low: the key cannot read webhook endpoints or events** (403), so delivery health cannot be checked with it. Look in the Stripe dashboard.
5. **Docs:** `.env.example` misses `STRIPE_WEBHOOK_SECRET_DIZID` and `SITE_URL`. It lists `VITE_STRIPE_PRO_PRICE_ID` and `VITE_STRIPE_LIFETIME_PRICE_ID`, which no code reads (IDs are hard-coded), and `VITE_STRIPE_PUBLISHABLE_KEY`, which no code in `src/` reads.

## Not checked
- Current endpoint list and delivery log (key permission).
- A real or test-mode payment (out of scope).
- Expiry date of clientpilot.dev.
