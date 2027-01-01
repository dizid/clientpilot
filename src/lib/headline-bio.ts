// Free headline and bio generator (T-1280): plain text templates, no AI and no server,
// so it costs nothing to run and nothing the visitor types leaves the browser.
// Rule for every template: only say what the visitor typed (no invented results or numbers).

export type Tone = 'friendly' | 'direct' | 'playful'

export interface ProfileInput {
  role: string
  skills: string // comma separated
  audience: string
  outcome: string // completes "I help you ..."
  years: string
  tone: Tone
}

export interface Bio {
  label: string
  limit: number // characters allowed where this bio usually goes
  text: string
}

export const HEADLINE_LIMIT = 220 // LinkedIn headline
export const SHORT_BIO_LIMIT = 160 // X / GitHub bio
export const LONG_BIO_LIMIT = 2600 // LinkedIn About

/** Trim, collapse spaces and drop trailing punctuation, so templates can add their own. */
function clean(value: string): string {
  return value.replace(/\s+/g, ' ').trim().replace(/[\s.,;:!]+$/, '')
}

function capitalize(value: string): string {
  return value ? value[0]!.toUpperCase() + value.slice(1) : value
}

// Spoken letter by letter, these start with a vowel sound ("an SEO consultant")
const VOWEL_SOUND_ACRONYMS = /^(SEO|SRE|ML|MVP|HTML|HR|FP|LLM|NLP|AI|API|IT|IOS|AWS|AR|RPA|SAP|XR)\b/i
// Written with a u/eu but said "you" ("a UX designer")
const CONSONANT_SOUND = /^(u[ix]\b|user|unity|unreal|ubuntu|usability|euro)/i

/** "a" or "an" in front of the role. */
export function article(word: string): 'a' | 'an' {
  if (CONSONANT_SOUND.test(word)) return 'a'
  return VOWEL_SOUND_ACRONYMS.test(word) || /^[aeio]|^u(?![ix]\b)/i.test(word) ? 'an' : 'a'
}

export function skillList(skills: string): string[] {
  return skills.split(',').map(clean).filter(Boolean).slice(0, 5)
}

/** "a, b and c" */
function joinWords(words: string[]): string {
  if (words.length < 2) return words.join('')
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

function parts(input: ProfileInput) {
  const typedRole = clean(input.role).replace(/^(an?|the)\s+/i, '')
  const years = Number.parseInt(input.years, 10)
  return {
    role: capitalize(typedRole),
    a: article(typedRole),
    // Mid-sentence the role keeps the visitor's own capitals ("a React developer")
    midRole: typedRole,
    skills: skillList(input.skills),
    audience: clean(input.audience),
    outcome: clean(input.outcome).replace(/^(i\s+help\s+(you\s+|them\s+|people\s+)?)?(to\s+)?/i, ''),
    years: years > 0 && years < 70 ? `${years} year${years === 1 ? '' : 's'}` : '',
  }
}

/** All headlines that can be built from what was filled in, best-filled first. */
export function headlines(input: ProfileInput): string[] {
  const { role, skills, audience, outcome, years } = parts(input)
  if (!role) return []
  const top = skills.slice(0, 3)
  const dots = top.join(' · ')
  const ideas: (string | false)[] = [
    !!(audience && outcome) && `${role} helping ${audience} ${outcome}`,
    !!(audience && dots) && `${role} for ${audience} | ${dots}`,
    !!outcome && `I help ${audience || 'teams'} ${outcome} | ${role}`,
    !!(years && dots) && `${role} | ${years} with ${joinWords(top)}`,
    !!audience && `Freelance ${role} for ${audience}`,
    !!dots && `${role} | ${dots} | Open to freelance work`,
    input.tone === 'friendly' && `Friendly ${role}${audience ? ` for ${audience}` : ''}. Let's build something good.`,
    input.tone === 'direct' && `${role}. Available for freelance projects${audience ? ` with ${audience}` : ''}`,
    input.tone === 'playful' && `${role} by trade, problem untangler by habit${audience ? ` (for ${audience})` : ''}`,
    // Not when the role already names the skill ("React React developer")
    !!skills[0] && !role.toLowerCase().includes(skills[0].toLowerCase()) && `${skills[0]} ${role} for hire`,
    `Freelance ${role} | From first call to shipped work`,
    `${role} | Clear scope, regular updates, working results`,
    `Independent ${role}, open to new projects`,
    `${role} for hire | Tell me what you want to build`,
  ]
  // "Freelance Freelance developer" when the role already says it
  const unique = new Set(
    ideas
      .filter((idea): idea is string => !!idea)
      .map((idea) => idea.replace(/\b(freelance|independent|friendly)\s+\1\b/gi, '$1'))
      .filter((idea) => idea.length <= HEADLINE_LIMIT),
  )
  return [...unique]
}

/** Three bios: short (X/GitHub), LinkedIn About and a freelance platform profile. */
export function bios(input: ProfileInput): Bio[] {
  const { role, a, midRole, skills, audience, outcome, years } = parts(input)
  if (!role) return []
  const forWhom = audience ? ` for ${audience}` : ''
  const stack = joinWords(skills)
  const withYears = years ? ` with ${years} of experience` : ''

  const hello = { friendly: "Hi, I'm", direct: "I'm", playful: "Hello! I'm" }[input.tone]
  const close = {
    friendly: "If that sounds like what you need, send me a message. I'd love to hear about it.",
    direct: "Send me a message with your goal, timing and budget.",
    playful: 'Got a tricky one? Send it my way, those are the fun ones.',
  }[input.tone]

  // Longest first; the short bio takes the first that fits
  const shortOptions = [
    `${role}${forWhom}.${outcome ? ` I help you ${outcome}.` : ''}${stack ? ` ${capitalize(stack)}.` : ''} Open to freelance work.`,
    `${role}${forWhom}.${outcome ? ` I help you ${outcome}.` : ''} Open to freelance work.`,
    `${role}${forWhom}. Open to freelance work.`,
    `${role}. Open to freelance work.`,
  ]
  const short = shortOptions.find((text) => text.length <= SHORT_BIO_LIMIT) ?? role.slice(0, SHORT_BIO_LIMIT)

  const about = [
    `${hello} ${a} freelance ${midRole.replace(/^freelance\s+/i, '')}${withYears}.`,
    audience && outcome ? `I help ${audience} ${outcome}.` : audience ? `I work with ${audience}.` : outcome ? `I help you ${outcome}.` : '',
    stack ? `My main skills are ${stack}.` : '',
    'How I work: we agree on the goal first, you get regular updates, and you end up with something you can use.',
    close,
  ].filter(Boolean).join('\n\n')

  const platform = [
    `${role}${withYears}${forWhom}.`,
    outcome ? `I help you ${outcome}.` : '',
    skills.length ? `Skills: ${skills.join(', ')}.` : '',
    'Working together: a short call, a written scope, then steady updates until it is done.',
  ].filter(Boolean).join('\n')

  return [
    { label: 'Short bio (X, GitHub)', limit: SHORT_BIO_LIMIT, text: short },
    { label: 'LinkedIn About', limit: LONG_BIO_LIMIT, text: about },
    { label: 'Freelance platform profile', limit: LONG_BIO_LIMIT, text: platform },
  ]
}
