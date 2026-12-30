import type { BlogPost } from './types'

// Facts checked 2026-12-30 against the pages listed in `sources` (growth-pack drop-in, not published).
const post: BlogPost = {
  slug: 'freelance-developer-profile-checklist-toptal-arc-freelance-nl',
  title: 'Freelance Developer Profile Checklist: Toptal, Arc.dev, freelance.nl',
  description:
    'What to put in a freelance developer profile: short bio, full bio, skills, availability and rate wording, plus matching LinkedIn and portfolio copy.',
  date: '2026-12-30',
  checked: '2026-12-30',
  readingMinutes: 1,
  related: [
    'freelance-developer-vetting-toptal-arc-lemon',
    'freelance-developer-case-study',
    'linkedin-outreach-freelance-developer',
  ],
  html: `
<p>Clients often decide in seconds whether to read more. A clear profile helps. Use this checklist for each platform profile.</p>

<h2>1. Short bio (about 100 words)</h2>

<p>Say what you build, for whom, and with which stack. Mention one concrete project.</p>

<h2>2. Full bio (about 300 words)</h2>

<p>Add your strongest projects, the problems you solved and how you work with clients.</p>

<h2>3. Skills</h2>

<p>List the technologies you actually use in client work. Keep it focused.</p>

<h2>4. Availability and rate</h2>

<p>State when you can start and how you charge. Be consistent with your other profiles.</p>

<h2>5. Matching copy elsewhere</h2>

<p>Use the same positioning in your LinkedIn headline, portfolio page and pitches, so clients see one clear story.</p>

<h2>How ClientPilot helps</h2>

<p>ClientPilot generates platform profile text (short bio, full bio, skills, availability and rate wording) for Toptal, Arc.dev, freelance.nl and similar platforms, plus LinkedIn posts, a Dev.to article, portfolio /hire page copy and elevator pitches, all from one profile.</p>

<ul>
<li>Free: 1 free generation, no card.</li>
<li>Pro: $9 a month.</li>
<li>Lifetime: $69 once.</li>
</ul>

<p><a href="https://clientpilot.dev/"><strong>Build my profile</strong></a></p>
`,
  sources: [
    {
      label: 'ClientPilot homepage and FAQ',
      url: 'https://clientpilot.dev/',
    },
  ],
}

export default post
