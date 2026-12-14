// Where Stripe sends a buyer back after Checkout.
//
// Firebase keeps a sign-in per site address, so a buyer who signed in on
// clientpilot.dev and is sent back to clientpilot.dizid.com (SITE_URL) lands
// signed out right after paying. Send them back to the ClientPilot address
// they came from instead. Only our own addresses qualify: any other host
// (a draft deploy, a forged Host) gets SITE_URL, so Stripe never redirects
// to a URL an attacker picked.
const OWN_ORIGINS = new Set([
  'https://clientpilot.dizid.com',
  'https://clientpilot.dev',
])

export function checkoutReturnOrigin(requestUrl: string, siteUrl: string): string {
  try {
    const origin = new URL(requestUrl).origin
    if (OWN_ORIGINS.has(origin)) return origin
  } catch {
    // Unparseable URL: fall through to the configured site address.
  }
  return siteUrl
}
