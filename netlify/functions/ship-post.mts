import { authenticateRequest } from './lib/auth.mjs'
import { query, withTransaction } from './lib/db.mjs'
import { validate, requireString } from './lib/validate.mjs'
import { safeError, errorStatus } from './lib/errors.mjs'
import { checkRateLimit, RATE_LIMIT_MESSAGE } from './lib/rate-limit.mjs'
import { buildProfileContext, type Profile } from './lib/prompts.mjs'
import { callClaudeJson } from './lib/claude-json.mjs'
import { normalizeUrl, fetchPage, formatPageSection } from './lib/web-fetch.mjs'
import { fetchShippedFacts } from './lib/github.mjs'
import { shipPostPrompt, splitShipped, readShipPost, SHIP_LABELS } from './lib/ship-post.mjs'

/**
 * Ship-to-Post (T-1229, Pro and Lifetime): one public link (commit, PR, release, any
 * page) and/or a short "what I shipped" note → a LinkedIn update + a progress note for
 * a client, both saved to the workspace.
 *
 * Synchronous: two short texts take a few seconds, and the page shows them at once.
 * Stored without a schema change: generations.type only allows the six original types
 * (CHECK constraint), so the run is saved as 'linkedin_posts' and its pieces, which
 * have no such limit, as 'ship_post'.
 */

const TOTAL_BUDGET_MS = 23_000
const PAGE_TIMEOUT_MS = 6_000
const MIN_CLAUDE_BUDGET_MS = 12_000
const MAX_INPUT_CHARS = 2_000
const MAX_FACTS_CHARS = 6_000
const TONE_EXAMPLES = 3

export default async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 })
  }

  const startedAt = Date.now()

  try {
    const user = await authenticateRequest(req)
    const { shipped } = await req.json() as { shipped?: unknown }

    const validationError = validate(requireString(shipped, 'What you shipped', 10, MAX_INPUT_CHARS))
    if (validationError) {
      return Response.json({ error: validationError }, { status: 400 })
    }

    if (user.plan !== 'pro' && user.plan !== 'lifetime') {
      return Response.json({ error: 'Ship-to-Post is part of ClientPilot Pro.', upgrade: true }, { status: 403 })
    }

    const profileResult = await query('SELECT * FROM profiles WHERE user_id = $1', [user.id])
    if (profileResult.rows.length === 0) {
      return Response.json({ error: 'Please set up your profile first' }, { status: 400 })
    }

    if (!(await checkRateLimit(user.id, 'ship_post'))) {
      return Response.json({ error: RATE_LIMIT_MESSAGE }, { status: 429 })
    }

    const { url, note } = splitShipped(shipped as string)
    const facts = url ? await readShippedPage(url) : ''
    if (url && !facts && !note) {
      return Response.json(
        { error: 'We couldn\'t read that link (is it private?). Add a line or two about what you shipped.' },
        { status: 422 }
      )
    }
    const warning = url && !facts ? 'We couldn\'t read the link, so this is based on your note only.' : ''

    // Tone: posts the user marked as posted are the ones they stood behind (often after editing)
    const toneResult = await query(
      `SELECT content FROM pieces
       WHERE user_id = $1 AND type = 'ship_post' AND label = $2 AND status IN ('used', 'replied')
       ORDER BY updated_at DESC LIMIT $3`,
      [user.id, SHIP_LABELS.linkedin, TONE_EXAMPLES]
    )

    const remainingMs = TOTAL_BUDGET_MS - (Date.now() - startedAt)
    const raw = await callClaudeJson(
      shipPostPrompt({
        profile: buildProfileContext(profileResult.rows[0] as Profile, user.name),
        url,
        facts: facts.slice(0, MAX_FACTS_CHARS),
        note,
        toneExamples: (toneResult.rows as Array<{ content: string }>).map((r) => r.content)
      }),
      900,
      Math.max(remainingMs, MIN_CLAUDE_BUDGET_MS)
    )

    const result = readShipPost(raw)
    if (!result) throw new Error('Anthropic returned an incomplete answer — please try again.')

    const source = (shipped as string).trim()
    const pieces = await withTransaction(async (client) => {
      const generation = await client.query(
        `INSERT INTO generations (user_id, type, content, status, completed_at)
         VALUES ($1, 'linkedin_posts', $2, 'complete', NOW())
         RETURNING id`,
        [user.id, JSON.stringify({ kind: 'ship_post', source, ...result })]
      )
      // 1 ms apart: the workspace sorts newest first, and the LinkedIn update goes on top
      const inserted = await client.query(
        `INSERT INTO pieces (user_id, generation_id, type, label, content, created_at)
         VALUES ($1, $2, 'ship_post', $3, $4, NOW()),
                ($1, $2, 'ship_post', $5, $6, NOW() - INTERVAL '1 millisecond')
         RETURNING *`,
        [user.id, generation.rows[0].id, SHIP_LABELS.linkedin, result.linkedin, SHIP_LABELS.client, result.client]
      )
      return inserted.rows as Array<Record<string, unknown>>
    })

    return Response.json({ pieces: pieces.map((p) => ({ ...p, source })), warning })
  } catch (e: unknown) {
    return Response.json({ error: safeError(e, 'Could not write your update. Please try again.') }, { status: errorStatus(e) })
  }
}

/** Facts behind the link: GitHub's API for commits, PRs, releases and repos, else the page's own text. */
async function readShippedPage(url: string): Promise<string> {
  const fromGithub = await fetchShippedFacts(url)
  if (fromGithub) return fromGithub
  const pageUrl = normalizeUrl(url)
  const page = pageUrl && await fetchPage(pageUrl, PAGE_TIMEOUT_MS)
  return page ? formatPageSection(page.finalUrl, page.html) : ''
}
