/**
 * Text to show under the Google button when sign-in fails (T-1132).
 * Firebase's own messages are technical ("Firebase: Error (auth/popup-blocked).").
 * An empty string means: show nothing, the visitor closed the window themselves.
 */
export function signInErrorMessage(error: unknown): string {
  const code = (error as { code?: unknown } | null | undefined)?.code

  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return ''
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.'
    case 'auth/network-request-failed':
      return "We couldn't reach Google. Check your connection and try again."
    default:
      return 'Sign in failed. Please try again.'
  }
}
