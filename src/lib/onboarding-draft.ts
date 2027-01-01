// The onboarding form keeps an unsaved copy of the profile (bio, projects, links) in this
// browser. Logging out clears it: on a shared computer the next account would otherwise
// open onboarding with the previous person's profile filled in, and could save it as theirs.

export const ONBOARDING_DRAFT_KEY = 'clientpilot_onboarding_draft'

export function clearOnboardingDraft() {
  try {
    localStorage.removeItem(ONBOARDING_DRAFT_KEY)
  } catch {
    // localStorage unavailable: nothing was stored either
  }
}
