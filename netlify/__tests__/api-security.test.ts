// Who may read and start what (T-1198). Runs the real handlers and their real SQL
// on an in-memory Postgres (PGlite); only the login, the job dispatch and the AI call are faked.
import { PGlite } from '@electric-sql/pglite'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const ANNA = '00000000-0000-4000-8000-00000000000a'
const BEN = '00000000-0000-4000-8000-00000000000b'
const SECRET = 'internal-test-value'

const { state } = vi.hoisted(() => ({ state: { db: null as any, userId: '' } }))

vi.mock('../functions/lib/auth.mjs', () => ({
  authenticateRequest: async () => (await state.db.query('SELECT * FROM users WHERE id = $1', [state.userId])).rows[0],
}))
vi.mock('../functions/lib/db.mjs', () => ({
  query: (sql: string, params?: unknown[]) => state.db.query(sql, params),
  withTransaction: (run: (client: unknown) => unknown) => state.db.transaction(run),
}))

vi.stubEnv('INTERNAL_FUNCTION_SECRET', SECRET)
vi.stubEnv('ANTHROPIC_API_KEY', 'unused')
vi.stubEnv('SITE_URL', 'https://clientpilot.test')

const handlers = {} as Record<string, (req: Request) => Promise<Response>>
const fetchMock = vi.fn()

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://clientpilot.test/fn', { method: 'POST', body: JSON.stringify(body), headers })
const get = (query = '') => new Request(`https://clientpilot.test/fn${query}`)
const row = async (sql: string, params: unknown[] = []) => (await state.db.query(sql, params)).rows[0]
const creditsUsed = async (id: string) => (await row('SELECT generations_used FROM users WHERE id = $1', [id])).generations_used

async function addTarget(userId: string, name: string): Promise<string> {
  return (await row(
    "INSERT INTO targets (user_id, name, niche, platform, pain_point) VALUES ($1, $2, 'niche', 'LinkedIn', 'secret pain') RETURNING id",
    [userId, name]
  )).id
}

async function addGeneration(userId: string, status: string, options: { targetId?: string; ageMinutes?: number } = {}): Promise<string> {
  return (await row(
    `INSERT INTO generations (user_id, type, status, target_id, created_at)
     VALUES ($1, 'elevator_pitch', $2, $3, NOW() - make_interval(mins => $4)) RETURNING id`,
    [userId, status, options.targetId ?? null, options.ageMinutes ?? 0]
  )).id
}

beforeAll(async () => {
  vi.stubGlobal('fetch', fetchMock)
  state.db = new PGlite()
  await state.db.exec(`
    CREATE TABLE users (id uuid PRIMARY KEY, name text, email text, plan text DEFAULT 'free',
      generations_used int DEFAULT 0, stripe_customer_id text, updated_at timestamptz);
    CREATE TABLE profiles (user_id uuid, headline text, bio text, skills text[], tech_stack text[], experience_years int,
      projects jsonb, social_links jsonb, target_market text, pricing_model text, availability text);
    CREATE TABLE targets (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, name text, niche text,
      platform text, pain_point text, created_at timestamptz DEFAULT now());
    CREATE TABLE generations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, content jsonb,
      target_id uuid, status text, error text, completed_at timestamptz, created_at timestamptz DEFAULT now());
    CREATE TABLE pieces (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, generation_id uuid, type text,
      label text, content text, status text DEFAULT 'draft', regen_status text, regen_error text,
      updated_at timestamptz DEFAULT now(), created_at timestamptz DEFAULT now());
    CREATE TABLE rate_limit_events (id bigserial PRIMARY KEY, user_id uuid NOT NULL, action text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now());
  `)
  for (const name of ['generate', 'generate-background', 'get-generation-status', 'get-pieces', 'regenerate-piece-background', 'save-target']) {
    handlers[name] = (await import(`../functions/${name}.mts`)).default
  }
})

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fetchMock.mockReset().mockImplementation(async () => new Response(null, { status: 202 }))
  await state.db.exec('TRUNCATE users, profiles, targets, generations, pieces, rate_limit_events')
  for (const id of [ANNA, BEN]) {
    await state.db.query("INSERT INTO users (id, name) VALUES ($1, 'Test')", [id])
    await state.db.query(
      "INSERT INTO profiles VALUES ($1, 'Dev', 'Bio', '{Vue}', '{Vue}', 5, '[]', '{}', 'eu', 'hourly', 'now')", [id])
  }
  state.userId = ANNA
})

afterEach(() => vi.restoreAllMocks())

describe('targets belong to one user', () => {
  it("refuses another user's target and does not use the free credit", async () => {
    const bensTarget = await addTarget(BEN, 'Ben Client BV')
    const res = await handlers.generate(post({ type: 'elevator_pitch', target_id: bensTarget }))
    expect(res.status).toBe(404)
    expect(await creditsUsed(ANNA)).toBe(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('accepts the own target', async () => {
    const target = await addTarget(ANNA, 'Own Client')
    const res = await handlers.generate(post({ type: 'elevator_pitch', target_id: target }))
    expect(res.status).toBe(202)
    expect(await creditsUsed(ANNA)).toBe(1)
  })

  it("keeps a foreign target that is already linked out of the list and the AI prompt", async () => {
    const generation = await addGeneration(ANNA, 'complete', { targetId: await addTarget(BEN, 'Ben Client BV') })
    const piece = (await row(
      "INSERT INTO pieces (user_id, generation_id, type, label, content) VALUES ($1, $2, 'elevator_pitch', 'l', 'c') RETURNING id",
      [ANNA, generation])).id

    const { pieces } = await (await handlers['get-pieces'](get())).json()
    expect(pieces).toHaveLength(1)
    expect(pieces[0].target_name).toBeNull()

    fetchMock.mockImplementation(async () => Response.json({ content: [{ text: 'new text' }] }))
    await handlers['regenerate-piece-background'](post({ piece_id: piece, user_id: ANNA, user_name: 'Anna' }, { 'x-internal-secret': SECRET }))
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(fetchMock.mock.calls[0][1].body).not.toContain('secret pain')
    expect((await row('SELECT content FROM pieces')).content).toBe('new text')
  })

  it('still shows the own target in the list', async () => {
    const generation = await addGeneration(ANNA, 'complete', { targetId: await addTarget(ANNA, 'Own Client') })
    await state.db.query("INSERT INTO pieces (user_id, generation_id, type) VALUES ($1, $2, 'elevator_pitch')", [ANNA, generation])
    const { pieces } = await (await handlers['get-pieces'](get('?type=elevator_pitch'))).json()
    expect(pieces[0].target_name).toBe('Own Client')
  })
})

describe('free plan limit', () => {
  it.each(['free', null])('plan %s gets one generation', async (plan) => {
    await state.db.query('UPDATE users SET plan = $1', [plan])
    expect((await handlers.generate(post({ type: 'elevator_pitch' }))).status).toBe(202)
    expect((await handlers.generate(post({ type: 'elevator_pitch' }))).status).toBe(403)
  })

  it('a timed-out generation gives the credit back once, not once per status check', async () => {
    await state.db.query('UPDATE users SET generations_used = 3')
    const generation = await addGeneration(ANNA, 'running', { ageMinutes: 20 })
    const polls = await Promise.all([1, 2, 3].map(() => handlers['get-generation-status'](get(`?id=${generation}`))))
    for (const poll of polls) expect((await poll.json()).status).toBe('failed')
    expect(await creditsUsed(ANNA)).toBe(2)
  })
})

describe('background worker', () => {
  const job = (id: string) => ({ generation_id: id, user_id: ANNA, user_name: 'Anna', type: 'elevator_pitch', target_id: null })

  it('refuses a call without the internal secret', async () => {
    const generation = await addGeneration(ANNA, 'queued')
    expect((await handlers['generate-background'](post(job(generation)))).status).toBe(403)
    expect((await handlers['generate-background'](post(job(generation), { 'x-internal-secret': 'wrong' }))).status).toBe(403)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('makes one AI call when the same job is delivered twice', async () => {
    const generation = await addGeneration(ANNA, 'queued')
    fetchMock.mockImplementation(async () => Response.json({ content: [{ text: '{"pitches":[]}' }] }))
    await handlers['generate-background'](post(job(generation), { 'x-internal-secret': SECRET }))
    await handlers['generate-background'](post(job(generation), { 'x-internal-secret': SECRET }))
    expect(fetchMock).toHaveBeenCalledOnce()
    expect((await row('SELECT status FROM generations')).status).toBe('complete')
  })

  it('does not show internal error text to the user', async () => {
    const generation = await addGeneration(ANNA, 'queued')
    fetchMock.mockRejectedValue(new Error('getaddrinfo ENOTFOUND ep-internal-host.neon.tech'))
    await handlers['generate-background'](post(job(generation), { 'x-internal-secret': SECRET }))
    const body = await (await handlers['get-generation-status'](get(`?id=${generation}`))).json()
    expect(body).toEqual({ status: 'failed', error: 'Generation failed. Please try again.' })
  })
})

describe('rate limits', () => {
  const fill = (action: string, count: number, minutesAgo: number) => state.db.query(
    'INSERT INTO rate_limit_events (user_id, action, created_at) SELECT $1, $2, NOW() - make_interval(mins => $3) FROM generate_series(1, $4)',
    [ANNA, action, minutesAgo, count])
  const check = async (action: 'import_profile', userId = ANNA) =>
    (await import('../functions/lib/rate-limit.mts')).checkRateLimit(userId, action)

  it('stops at the hourly limit, per user', async () => {
    await fill('import_profile', 9, 5)
    expect(await check('import_profile')).toBe(true)
    expect(await check('import_profile')).toBe(false)
    expect(await check('import_profile', BEN)).toBe(true)
  })

  it('stops at the daily limit, and forgets events older than a day', async () => {
    await fill('import_profile', 20, 25 * 60)
    expect(await check('import_profile')).toBe(true)
    await fill('import_profile', 19, 120)
    expect(await check('import_profile')).toBe(false)
  })

  it('limits saving targets', async () => {
    const target = { name: 'A', niche: 'B', platform: 'LinkedIn' }
    expect((await handlers['save-target'](post(target))).status).toBe(200)
    await fill('save_target', 60, 1)
    expect((await handlers['save-target'](post(target))).status).toBe(429)
  })
})
