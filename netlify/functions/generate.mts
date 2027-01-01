import { authenticateRequest } from './lib/auth.mjs'
import { query } from './lib/db.mjs'
import { PROMPTS } from './lib/prompts.mjs'
import { validate, requireOneOf, requireUUID } from './lib/validate.mjs'
import { safeError, errorStatus } from './lib/errors.mjs'
import { checkRateLimit, RATE_LIMIT_MESSAGE } from './lib/rate-limit.mjs'
import { failGeneration, GENERATION_FAILED_MESSAGE } from './lib/generation-failure.mjs'

/**
 * Sync enqueue endpoint.
 *
 * Authenticates the user, validates input, checks the free-tier limit,
 * inserts a `generations` row with status='queued', then invokes the
 * background worker with a shared-secret header.
 *
 * Returns immediately with { generation_id } so the frontend can poll
 * `get-generation-status`. Total latency target: <1s.
 *
 * This replaces the old inline-Claude-call approach, which couldn't fit
 * inside Netlify Starter's 10s sync-function ceiling.
 */

const INTERNAL_SECRET = process.env.INTERNAL_FUNCTION_SECRET

export default async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 })
  }

  try {
    const user = await authenticateRequest(req)
    const { type, target_id } = await req.json()

    // Validate inputs before any DB writes
    const validationError = validate(
      requireOneOf(type, 'type', Object.keys(PROMPTS)),
      (target_id !== undefined && target_id !== null)
        ? requireUUID(target_id, 'target_id')
        : null
    )
    if (validationError) {
      return Response.json({ error: validationError }, { status: 400 })
    }

    // Verify profile exists before we queue anything — cheap early-fail
    const profileCheck = await query(
      'SELECT 1 FROM profiles WHERE user_id = $1 LIMIT 1',
      [user.id]
    )
    if (profileCheck.rows.length === 0) {
      return Response.json({ error: 'Please set up your profile first' }, { status: 400 })
    }

    // Only the user's own target: its name and niche come back in get-pieces
    if (target_id) {
      const targetCheck = await query(
        'SELECT 1 FROM targets WHERE id = $1 AND user_id = $2',
        [target_id, user.id]
      )
      if (targetCheck.rows.length === 0) {
        return Response.json({ error: 'Target not found' }, { status: 404 })
      }
    }

    if (!(await checkRateLimit(user.id, 'generate'))) {
      return Response.json({ error: RATE_LIMIT_MESSAGE }, { status: 429 })
    }

    // Atomic free-tier limit: increment the counter NOW (at enqueue time) so
    // parallel requests can't all pass the check before any background worker
    // bumps the counter. The background worker decrements on failure so the
    // user gets their credit back if generation doesn't succeed.
    // Pro/lifetime users skip this. Anything else (also an empty plan: the column
    // allows NULL) counts as free.
    if (user.plan !== 'pro' && user.plan !== 'lifetime') {
      const limitResult = await query(
        `UPDATE users
         SET generations_used = generations_used + 1, updated_at = NOW()
         WHERE id = $1 AND generations_used < 1
         RETURNING id`,
        [user.id]
      )
      if (limitResult.rows.length === 0) {
        return Response.json({ error: 'Free tier limit reached. Please upgrade.' }, { status: 403 })
      }
    }

    // Insert the queued row
    const insertResult = await query(
      `INSERT INTO generations (user_id, type, target_id, status)
       VALUES ($1, $2, $3, 'queued')
       RETURNING id`,
      [user.id, type, target_id ?? null]
    )
    const generationId = insertResult.rows[0].id as string

    // Fire background worker — we await the invocation (not the work) so that
    // Netlify doesn't kill the request before the dispatch completes.
    // Background functions return 202 almost immediately.
    if (!INTERNAL_SECRET) {
      console.error('INTERNAL_FUNCTION_SECRET not configured')
      await markFailed(generationId, user.id)
      return Response.json({ error: 'Server misconfiguration' }, { status: 500 })
    }

    const origin = process.env.SITE_URL || 'https://clientpilot.dev'
    const invokeUrl = `${origin}/.netlify/functions/generate-background`

    try {
      const invokeRes = await fetch(invokeUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-secret': INTERNAL_SECRET,
        },
        body: JSON.stringify({
          generation_id: generationId,
          user_id: user.id,
          user_name: user.name,
          type,
          target_id: target_id ?? null,
        }),
      })

      // Background functions return 202 Accepted on successful dispatch
      if (invokeRes.status !== 202 && !invokeRes.ok) {
        const txt = await invokeRes.text()
        console.error('Background dispatch failed', invokeRes.status, txt)
        await markFailed(generationId, user.id)
        return Response.json({ error: 'Failed to start generation' }, { status: 500 })
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'dispatch failed'
      console.error('Background dispatch threw', msg)
      await markFailed(generationId, user.id)
      return Response.json({ error: 'Failed to start generation' }, { status: 500 })
    }

    return Response.json({ generation_id: generationId, status: 'queued' }, { status: 202 })
  } catch (e: unknown) {
    return Response.json(
      { error: safeError(e, 'Generation failed') },
      { status: errorStatus(e) }
    )
  }
}

/** Failing to record the failure must not hide the original error response. */
async function markFailed(generationId: string, userId: string): Promise<void> {
  try {
    await failGeneration(generationId, userId, GENERATION_FAILED_MESSAGE)
  } catch (e) {
    console.error('markFailed query error', e)
  }
}
