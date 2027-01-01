// Blog posts the landing page links to, next to its FAQ. Kept as a small list of its
// own: importing the blog registry would put the text of every post in the landing
// page's download. scripts/__tests__/landing-guides.test.ts checks slugs and titles.

export interface LandingGuide {
  slug: string
  title: string
}

export const LANDING_GUIDES: LandingGuide[] = [
  { slug: 'linkedin-outreach-freelance-developer', title: 'LinkedIn outreach for freelance developers: a 3-step plan' },
  { slug: 'cold-email-freelance-developer', title: 'Cold email for freelance developers: template and rules' },
  { slug: 'upwork-proposal-developer', title: 'Upwork proposals for developers: Connects and cover letter' },
  { slug: 'freelance-developer-case-study', title: 'Freelance developer case study: a structure that wins clients' },
]
