import { query, withTransaction } from './db.mjs'

/**
 * Durable per-user rate limit backed by the `rate_limit_events` table.
 * Survives cold starts and is shared across all function instances.
 *
 * Every action has an hourly limit and a daily one: with only the hourly limit,
 * one account running day and night could start 720 AI calls a day.
 *
 * Returns true and records the attempt only if the user is under both limits.
 * The advisory lock makes parallel requests of one user wait for each other;
 * without it, a burst all counted the same rows and all passed.
 */

const HOUR_SECONDS = 3600
const DAY_SECONDS = 86_400

export const RATE_LIMITS = {
  // AI calls (import_* also run on the free plan)
  import_profile: { hourly: 10, daily: 20 },
  import_target: { hourly: 20, daily: 60 },
  generate: { hourly: 30, daily: 100 },
  regenerate: { hourly: 60, daily: 200 },
  // No AI, but each call adds a database row / calls the shared Stripe account
  save_target: { hourly: 60, daily: 200 },
  checkout: { hourly: 20, daily: 50 }
} as const

export type RateLimitAction = keyof typeof RATE_LIMITS

export async function checkRateLimit(userId: string, action: RateLimitAction): Promise<boolean> {
  const { hourly, daily } = RATE_LIMITS[action]

  const allowed = await withTransaction(async (client) => {
    // Separate statement on purpose: the count below must start after the lock is held
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`${userId}:${action}`])
    const result = await client.query(
      `WITH recent AS (
         SELECT COUNT(*) FILTER (WHERE created_at > NOW() - make_interval(secs => $3)) AS last_hour,
                COUNT(*) AS last_day
         FROM rate_limit_events
         WHERE user_id = $1 AND action = $2 AND created_at > NOW() - make_interval(secs => $4)
       )
       INSERT INTO rate_limit_events (user_id, action)
       SELECT $1, $2 FROM recent WHERE last_hour < $5 AND last_day < $6
       RETURNING id`,
      [userId, action, HOUR_SECONDS, DAY_SECONDS, hourly, daily]
    )
    return result.rows.length > 0
  })

  // Occasional cleanup so the table stays tiny (~1% of calls)
  if (Math.random() < 0.01) {
    query(`DELETE FROM rate_limit_events WHERE created_at < NOW() - INTERVAL '1 day'`).catch(() => {})
  }

  return allowed
}

export const RATE_LIMIT_MESSAGE = 'You\'re doing that a lot — please wait a bit and try again.'
