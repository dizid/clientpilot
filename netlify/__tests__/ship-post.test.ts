// T-1229: Ship-to-Post. Login, database, GitHub and Claude are fakes; the handler is real.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { state, callClaudeJson, fetchShippedFacts, fetchPage } = vi.hoisted(() => ({
  state: { plan: 'pro', hasProfile: true, rateOk: true, tone: [] as string[], writes: [] as Array<{ sql: string; params: any[] }>, toneSql: '' },
  callClaudeJson: vi.fn(),
  fetchShippedFacts: vi.fn(),
  fetchPage: vi.fn(),
}))

vi.mock('../functions/lib/auth.mjs', () => ({
  authenticateRequest: async () => ({ id: 'user-1', plan: state.plan, name: 'Jane' }),
}))
vi.mock('../functions/lib/rate-limit.mjs', () => ({
  checkRateLimit: vi.fn(async () => state.rateOk), RATE_LIMIT_MESSAGE: 'slow down',
}))
vi.mock('../functions/lib/claude-json.mjs', () => ({ callClaudeJson }))
vi.mock('../functions/lib/github.mjs', () => ({ fetchShippedFacts }))
vi.mock('../functions/lib/web-fetch.mjs', async (original) => ({
  ...(await original<typeof import('../functions/lib/web-fetch.mjs')>()), fetchPage,
}))
vi.mock('../functions/lib/db.mjs', () => ({
  query: async (sql: string) => {
    if (sql.includes('FROM profiles')) {
      return { rows: state.hasProfile ? [{ headline: 'Dev', bio: '', skills: [], tech_stack: [], experience_years: 0, projects: [], social_links: {} }] : [] }
    }
    state.toneSql = sql
    return { rows: state.tone.map((content) => ({ content })) }
  },
  withTransaction: async (fn: any) => fn({
    query: async (sql: string, params: any[]) => {
      state.writes.push({ sql, params })
      return sql.includes('INTO generations')
        ? { rows: [{ id: 'gen-1' }] }
        : { rows: [{ id: 'p1', label: params[2], content: params[3] }, { id: 'p2', label: params[4], content: params[5] }] }
    },
  }),
}))

const { default: shipPost } = await import('../functions/ship-post.mjs')
const { splitShipped } = await import('../functions/lib/ship-post.mjs')

beforeEach(() => {
  Object.assign(state, { plan: 'pro', hasProfile: true, rateOk: true, tone: [], writes: [], toneSql: '' })
  callClaudeJson.mockReset().mockResolvedValue({ linkedin: 'Post text', client: 'Client text' })
  fetchShippedFacts.mockReset().mockResolvedValue(null)
  fetchPage.mockReset().mockResolvedValue(null)
})

async function run(shipped: unknown) {
  const res = await shipPost(new Request('https://x.example/ship-post', { method: 'POST', body: JSON.stringify({ shipped }) }))
  return { status: res.status, data: await res.json() }
}
const PR = 'https://github.com/jane/app/pull/7'

describe('who can use it', () => {
  it('free plan: refused before any AI call or write', async () => {
    state.plan = 'free'
    const { status, data } = await run('Added invoice export for a client')
    expect(status).toBe(403)
    expect(data.upgrade).toBe(true)
    expect(callClaudeJson).not.toHaveBeenCalled()
    expect(state.writes).toEqual([])
  })

  it.each(['pro', 'lifetime'])('%s plan: allowed', async (plan) => {
    state.plan = plan
    expect((await run('Added invoice export for a client')).status).toBe(200)
  })

  it('over the rate limit: 429, no AI call', async () => {
    state.rateOk = false
    expect((await run('Added invoice export for a client')).status).toBe(429)
    expect(callClaudeJson).not.toHaveBeenCalled()
  })

  it.each(['', 'short', 42, 'x'.repeat(2001)])('refuses bad input', async (input) => {
    expect((await run(input)).status).toBe(400)
  })

  it('needs a profile', async () => {
    state.hasProfile = false
    expect((await run('Added invoice export for a client')).status).toBe(400)
  })
})

describe('what it writes', () => {
  it('link: uses the facts, saves both texts with their source', async () => {
    fetchShippedFacts.mockResolvedValue('Pull request in app: Invoice export')
    const { status, data } = await run(PR)
    expect(status).toBe(200)
    expect(data.warning).toBe('')
    expect(data.pieces.map((p: any) => [p.label, p.content, p.source])).toEqual([
      ['LinkedIn update', 'Post text', PR], ['Client update', 'Client text', PR],
    ])
    expect(callClaudeJson.mock.calls[0][0]).toContain('Pull request in app: Invoice export')
    // the live database only allows the six original types on generations
    expect(state.writes[0].sql).toContain("'linkedin_posts'")
    expect(state.writes[1].sql).toContain("'ship_post'")
    expect(JSON.parse(state.writes[0].params[1])).toMatchObject({ kind: 'ship_post', source: PR })
  })

  it('unreadable link without a note: asks for a note, no AI call', async () => {
    const { status, data } = await run(PR)
    expect(status).toBe(422)
    expect(data.error).toContain('private')
    expect(callClaudeJson).not.toHaveBeenCalled()
  })

  it('unreadable link with a note: writes from the note and says so', async () => {
    const { status, data } = await run(`${PR} Added invoice export for the bookkeeper`)
    expect(status).toBe(200)
    expect(data.warning).toContain('note only')
    expect(callClaudeJson.mock.calls[0][0]).toContain('Added invoice export for the bookkeeper')
  })

  it('passes posted updates on as tone examples', async () => {
    state.tone = ['My usual short style.']
    await run('Added invoice export for a client')
    expect(callClaudeJson.mock.calls[0][0]).toContain('My usual short style.')
    expect(state.toneSql).toContain("status IN ('used', 'replied')")
  })

  it('half an answer from the AI is an error and saves nothing', async () => {
    callClaudeJson.mockResolvedValue({ linkedin: 'Post text' })
    expect((await run('Added invoice export for a client')).status).toBe(500)
    expect(state.writes).toEqual([])
  })
})

describe('splitShipped', () => {
  it.each([
    [PR, PR, ''],
    [`Done: ${PR}.`, PR, ''],
    [`(${PR}) makes invoices exportable`, PR, '( ) makes invoices exportable'],
    ['github.com/jane/app/releases Faster search', 'github.com/jane/app/releases', 'Faster search'],
    ['Rebuilt the booking page', '', 'Rebuilt the booking page'],
  ])('%s', (text, url, note) => expect(splitShipped(text)).toEqual({ url, note }))
})
