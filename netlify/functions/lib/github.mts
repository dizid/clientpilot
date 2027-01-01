import { cleanString, cleanHttpUrl } from './validate.mjs'

/**
 * Public GitHub data without OAuth (T-1229): used by import-profile (username or
 * repo URL → draft profile) and ship-post (commit / PR / release URL → facts).
 *
 * The profile draft is built by plain rules, no AI call: it is ready in 1-3 seconds,
 * costs nothing and can't invent projects. Every host is fixed (api.github.com,
 * raw.githubusercontent.com) and every path part is checked, so no user input
 * decides which server we talk to.
 */

const GITHUB_TOKEN = process.env.GITHUB_TOKEN // optional: raises the limit of 60 API calls/hour per IP
const API_TIMEOUT_MS = 3_000
const README_TIMEOUT_MS = 1_200
const MAX_README_BYTES = 40_000
const TOP_PROJECTS = 3

const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/
// github.com/<word> pages that aren't accounts
const RESERVED_OWNERS = new Set([
  'about', 'apps', 'collections', 'contact', 'customer-stories', 'enterprise', 'explore', 'features',
  'login', 'marketplace', 'notifications', 'orgs', 'pricing', 'readme', 'search', 'security',
  'settings', 'signup', 'site', 'sponsors', 'topics', 'trending'
])

export interface GithubRef {
  owner: string
  repo?: string
}

export interface GithubRepo {
  name: string
  full_name: string
  description: string | null
  language: string | null
  homepage: string | null
  html_url: string
  private: boolean
  fork: boolean
  archived: boolean
  stargazers_count: number
  pushed_at: string | null
  topics: string[]
}

export interface GithubAccount {
  login: string
  type: string
  name: string | null
  bio: string | null
  blog: string | null
  twitter_username: string | null
  company: string | null
  location: string | null
}

export interface GithubData {
  account: GithubAccount
  /** Best repos first (see pickTopRepos), each with its README text ('' when there is none). */
  top: Array<{ repo: GithubRepo; readme: string }>
  /** All own (non-fork) repos read, for the tech stack. */
  repos: GithubRepo[]
  /** A repo was asked for, but GitHub doesn't show it (private, renamed, typo). */
  repoMissing: boolean
}

export type GithubResult =
  | { ok: true; data: GithubData }
  | { ok: false; reason: 'not_found' | 'rate_limited' | 'unavailable' }

// ─── Input ───────────────────────────────────────────────────────────────────

function toRef(owner: string, repo?: string): GithubRef | null {
  if (!OWNER_PATTERN.test(owner) || RESERVED_OWNERS.has(owner.toLowerCase())) return null
  const cleanRepo = repo?.replace(/\.git$/i, '')
  if (!cleanRepo) return { owner }
  return isSafeRepoName(cleanRepo) ? { owner, repo: cleanRepo } : { owner }
}

function isSafeRepoName(name: string): boolean {
  return REPO_PATTERN.test(name) && name !== '.' && name !== '..'
}

/** github.com address (account or repo), with or without https://. Anything else: null. */
export function parseGithubUrl(input: string): GithubRef | null {
  const match = input.trim().match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^?#]+)/i)
  if (!match) return null
  const [owner = '', repo] = match[1].split('/').filter(Boolean)
  return toRef(owner, repo)
}

/** What people type in a GitHub field: username, @username, owner/repo or a github.com address. */
export function parseGithubInput(input: string): GithubRef | null {
  const text = input.trim()
  const fromUrl = parseGithubUrl(text)
  if (fromUrl) return fromUrl
  const parts = text.replace(/^@/, '').split('/')
  return parts.length <= 2 ? toRef(parts[0], parts[1] || undefined) : null
}

// ─── Fetching ────────────────────────────────────────────────────────────────

interface ApiResponse {
  status: number
  json: unknown
}

/** One GitHub API call. `path` must be built from checked parts only. Never throws. */
export async function githubApi(path: string, timeoutMs = API_TIMEOUT_MS): Promise<ApiResponse> {
  const headers: Record<string, string> = {
    'Accept': 'application/vnd.github+json',
    'User-Agent': 'ClientPilot'
  }
  if (GITHUB_TOKEN) headers.Authorization = `Bearer ${GITHUB_TOKEN}`
  try {
    const res = await fetch(`https://api.github.com${path}`, { headers, signal: AbortSignal.timeout(timeoutMs) })
    return { status: res.status, json: res.ok ? await res.json() : null }
  } catch {
    return { status: 0, json: null }
  }
}

/** README from GitHub's raw file host (doesn't count against the API limit). '' when missing. */
async function fetchReadme(fullName: string): Promise<string> {
  try {
    const res = await fetch(`https://raw.githubusercontent.com/${fullName}/HEAD/README.md`, {
      headers: { 'User-Agent': 'ClientPilot' },
      signal: AbortSignal.timeout(README_TIMEOUT_MS)
    })
    return res.ok && res.body ? await readCapped(res.body, MAX_README_BYTES) : ''
  } catch {
    return ''
  }
}

/** Reads at most `maxBytes` of a body and drops the rest, so a huge README can't fill the memory. */
async function readCapped(body: ReadableStream<Uint8Array>, maxBytes: number): Promise<string> {
  const chunks: Uint8Array[] = []
  let total = 0
  for await (const chunk of body) { // leaving the loop cancels the download
    chunks.push(chunk)
    total += chunk.length
    if (total >= maxBytes) break
  }
  return Buffer.concat(chunks).subarray(0, maxBytes).toString('utf8')
}

/**
 * The repo, only when it is public. GITHUB_TOKEN may see its owner's private repos, and a
 * user who guesses such a name must not get their contents: nothing of a repo may be used
 * unless this says it's public.
 */
async function fetchPublicRepo(owner: string, repo: string): Promise<GithubRepo | null> {
  const info = (await githubApi(`/repos/${owner}/${repo}`)).json as GithubRepo | null
  return info?.private === false ? info : null
}

const isRateLimited = (status: number) => status === 403 || status === 429

/** Account + repos + READMEs of the best repos. At most ~4.2 seconds (two rounds, each with a timeout). */
export async function fetchGithubData(ref: GithubRef): Promise<GithubResult> {
  const [accountRes, reposRes, askedRepo] = await Promise.all([
    githubApi(`/users/${ref.owner}`),
    githubApi(`/users/${ref.owner}/repos?sort=pushed&per_page=100`),
    ref.repo ? fetchPublicRepo(ref.owner, ref.repo) : null
  ])

  if (accountRes.status === 404) return { ok: false, reason: 'not_found' }
  if (isRateLimited(accountRes.status)) return { ok: false, reason: 'rate_limited' }
  if (!accountRes.json) return { ok: false, reason: 'unavailable' }

  const account = accountRes.json as GithubAccount
  const allRepos = Array.isArray(reposRes.json) ? (reposRes.json as GithubRepo[]) : []
  const ownRepos = allRepos.filter((r) => !r.fork && r.private === false)

  // A company's other repos say nothing about this freelancer: then only the repo they pasted
  const isOrganization = account.type === 'Organization'
  const repos = isOrganization && askedRepo ? [askedRepo] : ownRepos
  const top = pickTopRepos(repos, account.login, askedRepo)

  const readmes = await Promise.all(top.map((r) => fetchReadme(r.full_name)))
  return {
    ok: true,
    data: { account, repos, repoMissing: !!ref.repo && !askedRepo, top: top.map((repo, i) => ({ repo, readme: readmes[i] })) }
  }
}

// ─── Picking projects ────────────────────────────────────────────────────────

const TRIVIAL_REPO = /^(\.github|dotfiles?|config|test|demo|hello-?world|playground|sandbox)$|tutorial|exercise|homework|boilerplate/i

/** Shipped work first: a live link and a description count most, then stars, then recent pushes. */
function repoScore(repo: GithubRepo, now: number): number {
  const ageInYears = repo.pushed_at ? (now - Date.parse(repo.pushed_at)) / (365 * 24 * 3600 * 1000) : 10
  return (
    (cleanHomepage(repo.homepage) ? 3 : 0) +
    (repo.description ? 3 : 0) +
    Math.min(Math.log2((repo.stargazers_count || 0) + 1), 8) +
    Math.max(0, 2 - ageInYears) -
    (repo.archived ? 1 : 0)
  )
}

/** The repo the user pasted (if any) first, then their best others. */
export function pickTopRepos(repos: GithubRepo[], login: string, asked: GithubRepo | null = null, now = Date.now()): GithubRepo[] {
  const others = repos
    .filter((r) => r.full_name !== asked?.full_name)
    .filter((r) => r.name.toLowerCase() !== login.toLowerCase() && !TRIVIAL_REPO.test(r.name))
    .sort((a, b) => repoScore(b, now) - repoScore(a, now))
  return (asked ? [asked, ...others] : others).slice(0, TOP_PROJECTS)
}

// ─── README → one or two sentences ───────────────────────────────────────────

/** First real paragraph of a README as plain text ('' when there is none). */
export function readmeSummary(markdown: string, max = 300): string {
  const text = markdown
    .replace(/^---\r?\n[\s\S]*?\r?\n---/, '')
    .replace(/```[\s\S]*?(```|$)/g, '')
    .replace(/<!--[\s\S]*?(-->|$)/g, '')
  for (const block of text.split(/\r?\n\s*\r?\n/)) {
    const lines = block.split(/\r?\n/).filter((l) => !/^\s*(#|\||[-=*_]{3,}\s*$)/.test(l))
    if (lines.length === 0 || /^\s*([-*+]|\d+\.)\s/.test(lines[0])) continue
    const plain = lines
      .join(' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]*>/g, '')
      .replace(/[*_`>]+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (plain.length >= 30) return shorten(plain, max)
  }
  return ''
}

/** Cut at a sentence end if there is one in the second half, else at a word. */
function shorten(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const sentenceEnd = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
  if (sentenceEnd > max / 2) return cut.slice(0, sentenceEnd + 1)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max / 2)).trim()}…`
}

// ─── Tech stack + skills ─────────────────────────────────────────────────────

/** Names people search for in repo topics, names and descriptions → how we write them. */
const KNOWN_TECH: Array<[RegExp, string]> = [
  [/\bvue(\.?js)?\b|\bvue ?3\b|\bvue3\b/i, 'Vue'], [/\bnuxt(\.?js)?\b/i, 'Nuxt'],
  [/\breact[- ]native\b/i, 'React Native'], [/\breact(\.?js)?\b(?![- ]native)/i, 'React'],
  [/\bnext\.?js\b/i, 'Next.js'], [/\bsvelte(kit)?\b/i, 'Svelte'], [/\bangular\b/i, 'Angular'],
  [/\bnode(\.?js)\b/i, 'Node.js'], [/\bnest\.?js\b/i, 'NestJS'], [/\bexpress\.?js\b/i, 'Express'],
  [/\bdjango\b/i, 'Django'], [/\bflask\b/i, 'Flask'], [/\bfastapi\b/i, 'FastAPI'],
  [/\blaravel\b/i, 'Laravel'], [/\bruby on rails\b|\brails\b/i, 'Ruby on Rails'], [/\bspring[- ]boot\b/i, 'Spring Boot'],
  [/\bflutter\b/i, 'Flutter'], [/\btailwind(css| css)?\b/i, 'Tailwind CSS'],
  [/\bpostgres(ql)?\b|\bneon\b/i, 'PostgreSQL'], [/\bmysql\b/i, 'MySQL'], [/\bmongo(db)?\b/i, 'MongoDB'],
  [/\bredis\b/i, 'Redis'], [/\bsupabase\b/i, 'Supabase'], [/\bfirebase\b/i, 'Firebase'],
  [/\bgraphql\b/i, 'GraphQL'], [/\bstripe\b/i, 'Stripe'], [/\bdocker\b/i, 'Docker'],
  [/\bkubernetes\b|\bk8s\b/i, 'Kubernetes'], [/\bterraform\b/i, 'Terraform'], [/\baws\b/i, 'AWS'],
  [/\bopenai\b/i, 'OpenAI API'], [/\bclaude\b|\banthropic\b/i, 'Claude API'],
  [/\bwordpress\b/i, 'WordPress'], [/\bshopify\b/i, 'Shopify'], [/\bplaywright\b/i, 'Playwright']
]

// Markup and glue "languages" GitHub reports that say little on their own: listed last
const MINOR_LANGUAGES = new Set(['HTML', 'CSS', 'SCSS', 'Shell', 'Dockerfile', 'Makefile', 'Batchfile', 'PowerShell'])

const repoText = (r: GithubRepo) => `${r.name.replace(/[-_]/g, ' ')} ${r.description ?? ''} ${(r.topics ?? []).join(' ')}`

const techIn = (text: string) => KNOWN_TECH.filter(([pattern]) => pattern.test(text)).map(([, name]) => name)

/** Technologies by how many repos show them (GitHub's main language + known names in the text). */
export function techStackOf(repos: GithubRepo[], max = 12): string[] {
  const counts = new Map<string, number>()
  for (const repo of repos) {
    const names = new Set([...(repo.language ? [repo.language] : []), ...techIn(repoText(repo))])
    for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort(([a, countA], [b, countB]) =>
      Number(MINOR_LANGUAGES.has(a)) - Number(MINOR_LANGUAGES.has(b)) || countB - countA)
    .map(([name]) => name)
    .slice(0, max)
}

const FRONTEND = new Set(['Vue', 'Nuxt', 'React', 'Next.js', 'Svelte', 'Angular', 'HTML', 'CSS', 'SCSS', 'Tailwind CSS'])
const BACKEND = new Set([
  'Node.js', 'NestJS', 'Express', 'Django', 'Flask', 'FastAPI', 'Laravel', 'Ruby on Rails', 'Spring Boot',
  'Python', 'PHP', 'Go', 'Rust', 'Java', 'C#', 'Ruby', 'Elixir', 'PostgreSQL', 'MySQL', 'MongoDB', 'Redis', 'Supabase', 'Firebase'
])
const MOBILE = new Set(['React Native', 'Flutter', 'Swift', 'Kotlin', 'Dart', 'Objective-C'])
const DEVOPS = new Set(['Docker', 'Kubernetes', 'Terraform', 'AWS', 'HCL'])

/** Skill names match the suggestions in OnboardingView. Each needs something in the repos that shows it. */
export function skillsOf(repos: GithubRepo[], techStack: string[]): string[] {
  const text = repos.map(repoText).join('\n')
  const uses = (group: Set<string>) => techStack.some((t) => group.has(t))
  const checks: Array<[string, boolean]> = [
    ['Frontend', uses(FRONTEND)],
    ['Backend', uses(BACKEND)],
    ['Web Development', techStack.some((t) => t === 'TypeScript' || t === 'JavaScript')],
    ['Mobile', uses(MOBILE) || /\b(ios|android) app\b/i.test(text)],
    ['API Development', /\b(rest|web|json)?[- ]?apis?\b|\bgraphql\b/i.test(text)],
    ['AI Integration', /\bai\b|\bllms?\b|\bopenai\b|\bclaude\b|\bmachine[- ]learning\b|\bchatbot\b/i.test(text)],
    ['E-commerce', /\be-?commerce\b|\bshopify\b|\bwebshop\b|\bcheckout\b/i.test(text)],
    ['Payments', /\bstripe\b|\bpayments?\b/i.test(text)],
    ['DevOps', uses(DEVOPS) || /\bci\/cd\b|\bdevops\b/i.test(text)],
    ['SEO', /\bseo\b/i.test(text)]
  ]
  return checks.filter(([, found]) => found).map(([name]) => name)
}

// ─── Draft profile ───────────────────────────────────────────────────────────

function cleanHomepage(value: string | null | undefined): string {
  const text = (value ?? '').trim()
  if (!text) return ''
  return cleanHttpUrl(/^https?:\/\//i.test(text) ? text : `https://${text}`)
}

const joinNames = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

function roleOf(skills: string[]): string {
  const has = (s: string) => skills.includes(s)
  if (has('Frontend') && has('Backend')) return 'Full-Stack Developer'
  if (has('Mobile')) return 'Mobile Developer'
  if (has('Frontend')) return 'Front-End Developer'
  if (has('Backend')) return 'Back-End Developer'
  return 'Software Developer'
}

/** Profile draft in the shape sanitizeProfile() takes. Only facts GitHub shows; the user edits the rest. */
export function buildGithubDraft({ account, repos, top }: Omit<GithubData, 'repoMissing'>): {
  profile: Record<string, unknown>
  links: Record<string, string>
} {
  const techStack = techStackOf(repos)
  const skills = skillsOf(repos, techStack)
  const isOrganization = account.type === 'Organization'

  const projects = top.map(({ repo, readme }) => ({
    name: repo.name,
    description: cleanString(repo.description, 600) || readmeSummary(readme),
    url: cleanHomepage(repo.homepage) || repo.html_url,
    tech: techStackOf([repo], 6),
    timeline: ''
  }))

  const bioParts: string[] = []
  if (techStack.length) bioParts.push(`I build software with ${joinNames(techStack.slice(0, 3))}.`)
  if (projects.length) bioParts.push(`Recent public work: ${joinNames(projects.map((p) => p.name))}.`)
  if (account.bio && !isOrganization) bioParts.push(cleanString(account.bio, 300))

  const links: Record<string, string> = { github: `https://github.com/${account.login}` }
  const website = cleanHomepage(account.blog)
  if (website && !isOrganization) links.website = website
  if (account.twitter_username && !isOrganization) links.twitter = `https://x.com/${account.twitter_username}`

  return {
    profile: {
      headline: techStack.length ? `${roleOf(skills)} | ${techStack.slice(0, 3).join(', ')}` : '',
      bio: bioParts.join(' '),
      skills,
      tech_stack: techStack,
      experience_years: 0, // GitHub doesn't show it, and the account's age isn't experience
      projects,
      target_market: ''
    },
    links
  }
}

/** The same data as source text, for imports that combine GitHub with a website or a CV (AI path). */
export function githubSection({ account, repos, top }: GithubData): string {
  const lines = [
    `=== GITHUB: ${account.login} ===`,
    `Name: ${account.name ?? ''}`,
    `Bio: ${account.bio ?? ''}`,
    `Company: ${account.company ?? ''}`,
    `Location: ${account.location ?? ''}`,
    `Blog/website: ${account.blog ?? ''}`,
    'Repositories (forks excluded):',
    ...repos.slice(0, 20).map((r) =>
      `- ${r.name} | ${r.description ?? 'no description'} | lang: ${r.language ?? '?'} | stars: ${r.stargazers_count ?? 0} | homepage: ${r.homepage ?? ''} | topics: ${(r.topics ?? []).join(', ')}`)
  ]
  for (const { repo, readme } of top) {
    const summary = readmeSummary(readme, 600)
    if (summary) lines.push(`README of ${repo.name}: ${summary}`)
  }
  return lines.join('\n')
}

// ─── One shipped thing (ship-post) ───────────────────────────────────────────

const FULL_SHA = /^[0-9a-f]{7,40}$/i

const firstLines = (text: unknown, max: number) => cleanString(text, max)

/**
 * Facts about a public commit, PR, release or repo as plain text, or null when the
 * address isn't one of those or GitHub won't show it (private, limit, offline).
 */
export async function fetchShippedFacts(url: string): Promise<string | null> {
  const match = url.trim().match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^?#]+)/i)
  if (!match) return null
  const [owner = '', repoName = '', kind = '', ...rest] = match[1].split('/').filter(Boolean)
  const repo = repoName.replace(/\.git$/i, '')
  if (!OWNER_PATTERN.test(owner) || !isSafeRepoName(repo)) return null
  const base = `/repos/${owner}/${repo}`
  const readable = !kind || kind === 'releases' ||
    (kind === 'commit' && FULL_SHA.test(rest[0] ?? '')) || (kind === 'pull' && /^\d{1,9}$/.test(rest[0] ?? ''))
  if (!readable) return null

  // Same time as the visibility check; the answer is only used when the repo is public
  const publicRepo = fetchPublicRepo(owner, repo)

  if (kind === 'commit') {
    const c = (await githubApi(`${base}/commits/${rest[0]}`)).json as {
      commit?: { message?: string; author?: { date?: string } }; files?: Array<{ filename: string }>
    } | null
    if (!c?.commit || !(await publicRepo)) return null
    return [
      `Commit in ${repo}, ${c.commit.author?.date?.slice(0, 10) ?? ''}`,
      `Message: ${firstLines(c.commit.message, 2000)}`,
      `Files changed: ${(c.files ?? []).slice(0, 15).map((f) => f.filename).join(', ')}`
    ].join('\n')
  }

  if (kind === 'pull') {
    const p = (await githubApi(`${base}/pulls/${rest[0]}`)).json as {
      title?: string; body?: string | null; state?: string; merged_at?: string | null
    } | null
    if (!p?.title || !(await publicRepo)) return null
    return [
      `Pull request in ${repo}: ${firstLines(p.title, 300)}`,
      `Status: ${p.merged_at ? `merged ${p.merged_at.slice(0, 10)}` : `${p.state ?? 'open'}, not merged`}`,
      `Description: ${firstLines(p.body, 3000)}`
    ].join('\n')
  }

  if (kind === 'releases') {
    const tag = rest[0] === 'tag' ? rest.slice(1).join('/') : ''
    const path = tag ? `/releases/tags/${encodeURIComponent(safeDecode(tag))}` : '/releases/latest'
    const r = (await githubApi(`${base}${path}`)).json as {
      name?: string | null; tag_name?: string; body?: string | null; published_at?: string | null
    } | null
    if (!r?.tag_name || !(await publicRepo)) return null
    return [
      `Release of ${repo}: ${firstLines(r.name, 200) || r.tag_name} (${r.tag_name}), ${r.published_at?.slice(0, 10) ?? ''}`,
      `Release notes: ${firstLines(r.body, 4000)}`
    ].join('\n')
  }

  if (!kind) {
    const [r, commits] = await Promise.all([publicRepo, githubApi(`${base}/commits?per_page=10`)])
    if (!r) return null
    const messages = Array.isArray(commits.json)
      ? (commits.json as Array<{ commit?: { message?: string } }>).map((c) => `- ${firstLines(c.commit?.message?.split('\n')[0], 200)}`)
      : []
    return [
      `Repository ${repo}: ${r.description ?? ''}`,
      `Website: ${r.homepage ?? ''}`,
      `Latest commits:\n${messages.join('\n')}`
    ].join('\n')
  }

  return null
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}
