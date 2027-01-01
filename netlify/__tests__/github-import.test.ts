// T-1229: GitHub username / repo URL → draft profile, without AI and without OAuth.
// GitHub and Claude are fakes here; the import handler and the draft rules are real.
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'

vi.mock('../functions/lib/auth.mjs', () => ({
  authenticateRequest: async () => ({ id: 'user-1', plan: 'free', name: 'Dev' }),
}))
vi.mock('../functions/lib/db.mjs', () => ({
  query: vi.fn(async () => ({ rows: [{ id: 1 }] })), // the rate limiter always says yes
}))
const callClaudeJson = vi.hoisted(() => vi.fn(async (_prompt: string) => ({ headline: 'From the AI', projects: [] })))
vi.mock('../functions/lib/claude-json.mjs', () => ({ callClaudeJson }))
const fetchPage = vi.hoisted(() => vi.fn())
vi.mock('../functions/lib/web-fetch.mjs', async (original) => ({
  ...(await original<typeof import('../functions/lib/web-fetch.mjs')>()),
  fetchPage,
}))

const { default: importProfile } = await import('../functions/import-profile.mjs')
const { parseGithubInput, parseGithubUrl, readmeSummary, pickTopRepos, fetchShippedFacts } =
  await import('../functions/lib/github.mjs')

const repo = (name: string, extra: Record<string, unknown> = {}) => ({
  name, full_name: `janedev/${name}`, description: null, language: 'TypeScript', homepage: null,
  html_url: `https://github.com/janedev/${name}`, private: false, fork: false, archived: false, stargazers_count: 0,
  pushed_at: '2026-12-01T00:00:00Z', topics: [], ...extra,
})

const account = {
  login: 'janedev', type: 'User', name: 'Jane', bio: 'I like small tools.', blog: 'janedev.example',
  twitter_username: 'janedev', company: null, location: null,
}

const repos = [
  repo('dotfiles', { language: 'Shell', stargazers_count: 900 }),
  repo('someones-lib', { fork: true, stargazers_count: 5000 }),
  repo('booking', { description: 'Booking site for a clinic (Vue 3, Stripe)', homepage: 'booking.example' }),
  repo('sync-api', { language: 'Python' }),
  repo('old-thing', { pushed_at: '2019-01-01T00:00:00Z', language: 'JavaScript' }),
  repo('chat', { description: 'AI chatbot for support teams', topics: ['nextjs'] }),
]

// path or URL → [status, body]
let routes: Record<string, [number, unknown]>
const requested: string[] = []

const realFetch = globalThis.fetch
globalThis.fetch = vi.fn(async (input: any) => {
  const url = String(input)
  requested.push(url)
  const [status, body] = routes[url.replace('https://api.github.com', '')] ?? [404, { message: 'Not Found' }]
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
}) as typeof fetch
afterAll(() => { globalThis.fetch = realFetch })

beforeEach(() => {
  requested.length = 0
  callClaudeJson.mockClear()
  fetchPage.mockReset().mockResolvedValue(null)
  routes = {
    '/users/janedev': [200, account],
    '/users/janedev/repos?sort=pushed&per_page=100': [200, repos],
    '/repos/janedev/sync-api': [200, repos[3]],
    'https://raw.githubusercontent.com/janedev/sync-api/HEAD/README.md':
      [200, '# sync-api\n\n![badge](https://x.example/b.svg)\n\nKeeps two [order systems](https://x.example) in step, every five minutes.\n\n## Install'],
  }
})

async function run(body: Record<string, string>) {
  const res = await importProfile(new Request('https://x.example/import', { method: 'POST', body: JSON.stringify(body) }))
  return { status: res.status, data: await res.json() }
}

describe('what counts as GitHub', () => {
  it.each([
    ['janedev', { owner: 'janedev' }],
    ['@janedev', { owner: 'janedev' }],
    ['janedev/booking', { owner: 'janedev', repo: 'booking' }],
    ['https://github.com/janedev/', { owner: 'janedev' }],
    ['github.com/janedev/booking.git', { owner: 'janedev', repo: 'booking' }],
    ['https://www.github.com/janedev/booking/tree/main?tab=readme#top', { owner: 'janedev', repo: 'booking' }],
    ['https://github.com/janedev/..', { owner: 'janedev' }],
  ])('%s', (input, expected) => expect(parseGithubInput(input)).toEqual(expected))

  it.each(['', 'two words', 'https://github.com/', 'https://github.com/features', 'a/b/c', '-dash'])(
    'refuses "%s"', (input) => expect(parseGithubInput(input)).toBeNull())

  it.each(['janedev.example', 'https://notgithub.com/janedev', 'https://evil.example/github.com/janedev'])(
    'website "%s" is not GitHub', (input) => expect(parseGithubUrl(input)).toBeNull())
})

describe('import from GitHub only', () => {
  it.each([{ url: 'janedev' }, { url: 'https://github.com/janedev' }, { github: '@janedev' }])(
    'fills skills, stack and the best 3 projects without an AI call: %o', async (body) => {
      const { status, data } = await run(body as Record<string, string>)
      expect(status).toBe(200)
      expect(callClaudeJson).not.toHaveBeenCalled()
      expect(data.profile.projects.map((p: any) => p.name)).toEqual(['booking', 'chat', 'sync-api'])
      expect(data.profile.tech_stack).toEqual(expect.arrayContaining(['TypeScript', 'Python', 'Vue', 'Stripe', 'Next.js']))
      expect(data.profile.skills).toEqual(expect.arrayContaining(['Frontend', 'Backend', 'AI Integration', 'Payments']))
      expect(data.profile.headline).toMatch(/^Full-Stack Developer \| TypeScript/)
      expect(data.profile.bio).toContain('I like small tools.')
      expect(data.profile.experience_years).toBe(0)
      expect(data.profile.social_links).toEqual({
        github: 'https://github.com/janedev', website: 'https://janedev.example', twitter: 'https://x.com/janedev',
      })
      expect(data.warnings).toEqual([])
    })

  it('puts a pasted repo first and describes it from its README', async () => {
    const { data } = await run({ url: 'https://github.com/janedev/sync-api' })
    expect(data.profile.projects[0]).toMatchObject({
      name: 'sync-api', description: 'Keeps two order systems in step, every five minutes.',
      url: 'https://github.com/janedev/sync-api', tech: ['Python'],
    })
    expect(data.profile.projects).toHaveLength(3)
  })

  it('says so when the pasted repo is private or gone', async () => {
    const { data } = await run({ url: 'github.com/janedev/secret' })
    expect(data.warnings[0]).toContain('janedev/secret')
    expect(data.sources).toEqual(['github.com/janedev'])
  })

  it('does not present a company account\'s other repos as the user\'s', async () => {
    routes['/users/janedev'] = [200, { ...account, type: 'Organization' }]
    const { data } = await run({ url: 'github.com/janedev/sync-api' })
    expect(data.profile.projects.map((p: any) => p.name)).toEqual(['sync-api'])
    expect(data.profile.bio).not.toContain('small tools')
  })

  it('unknown account: a clear message, no AI call', async () => {
    const { status, data } = await run({ url: 'github.com/nobody-here' })
    expect(status).toBe(422)
    expect(data.error).toContain('nobody-here')
    expect(callClaudeJson).not.toHaveBeenCalled()
  })

  it('over GitHub\'s limit: falls back to the public page + AI', async () => {
    routes['/users/janedev'] = [403, { message: 'rate limit' }]
    fetchPage.mockResolvedValue({ finalUrl: 'https://github.com/janedev', html: '<title>janedev</title>' })
    const { status, data } = await run({ url: 'janedev' })
    expect(status).toBe(200)
    expect(data.profile.headline).toBe('From the AI')
    expect(data.profile.social_links.github).toBe('https://github.com/janedev')
  })
})

describe('import from a website', () => {
  it('still reads the site and uses the AI, with GitHub and READMEs as extra source', async () => {
    fetchPage.mockResolvedValue({ finalUrl: 'https://jane.example/', html: `<p>${'About Jane. '.repeat(30)}</p>` })
    const { data } = await run({ url: 'jane.example', github: 'janedev' })
    expect(data.profile.headline).toBe('From the AI')
    const prompt = callClaudeJson.mock.calls[0][0]
    expect(prompt).toContain('About Jane.')
    expect(prompt).toContain('README of sync-api: Keeps two order systems in step')
  })
})

describe('helpers', () => {
  it('README without prose gives nothing', () => {
    expect(readmeSummary('# Title\n\n- a list item that is long enough to count\n\n```\ncode block that is long enough to count\n```')).toBe('')
  })

  it('skips forks-of-nothing, dotfiles and the profile README repo', () => {
    const names = pickTopRepos([repo('janedev'), repo('dotfiles'), repo('real')] as any, 'janedev').map((r) => r.name)
    expect(names).toEqual(['real'])
  })
})

describe('private repos a configured token could see', () => {
  const secret = repo('secret', { private: true, description: 'Hidden client work' })

  it('are never used in a profile', async () => {
    routes['/repos/janedev/secret'] = [200, secret]
    routes['/users/janedev/repos?sort=pushed&per_page=100'] = [200, [...repos, secret]]
    const { data } = await run({ url: 'github.com/janedev/secret' })
    expect(JSON.stringify(data.profile)).not.toMatch(/secret|Hidden/)
    expect(data.warnings[0]).toContain('private')
  })

  it.each([
    ['pull/1', 'pulls/1', { title: 'Hidden' }],
    ['commit/abcdef1', 'commits/abcdef1', { commit: { message: 'Hidden' } }],
    ['releases/tag/v1', 'releases/tags/v1', { tag_name: 'v1' }],
    ['', 'commits?per_page=10', [{ commit: { message: 'Hidden' } }]],
  ])('are never read by a shipped link: %s', async (page, api, body) => {
    routes['/repos/janedev/secret'] = [200, secret]
    routes[`/repos/janedev/secret/${api}`] = [200, body]
    expect(await fetchShippedFacts(`https://github.com/janedev/secret/${page}`)).toBeNull()
  })
})

it('reads only the start of a huge README', async () => {
  const prose = 'A tool that keeps two order systems in step for small shops.'
  routes['https://raw.githubusercontent.com/janedev/sync-api/HEAD/README.md'] = [200, `# x\n\n${prose}\n\n${'z'.repeat(5_000_000)}`]
  const { data } = await run({ url: 'janedev' })
  expect(data.profile.projects[2].description).toBe(prose)
})

describe('shipped links', () => {
  beforeEach(() => { routes['/repos/janedev/booking'] = [200, repos[2]] })

  it('reads a pull request and says when it is not merged', async () => {
    routes['/repos/janedev/booking/pulls/7'] = [200, { title: 'Invoice export', body: 'CSV per month', state: 'open', merged_at: null }]
    const facts = await fetchShippedFacts('https://github.com/janedev/booking/pull/7/files')
    expect(facts).toContain('Invoice export')
    expect(facts).toContain('not merged')
  })

  it('reads a release tag with a slash in it', async () => {
    routes['/repos/janedev/booking/releases/tags/app%2Fv2'] = [200, { tag_name: 'app/v2', name: 'Two', body: 'Faster', published_at: '2026-12-01T00:00:00Z' }]
    expect(await fetchShippedFacts('github.com/janedev/booking/releases/tag/app/v2')).toContain('Faster')
  })

  it.each(['https://jane.example/changelog', 'https://github.com/janedev', 'https://github.com/janedev/booking/commit/not-a-sha'])(
    'leaves "%s" to the page reader', async (url) => {
      expect(await fetchShippedFacts(url)).toBeNull()
      expect(requested).toEqual([])
    })
})
