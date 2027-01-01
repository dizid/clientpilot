import { withTransaction } from './db.mjs'

/** What the user sees for an unexpected failure; the real error only goes to the function log. */
export const GENERATION_FAILED_MESSAGE = 'Generation failed. Please try again.'

/**
 * Mark an unfinished generation as failed and give the free-tier credit back.
 *
 * The credit comes back only when this call is the one that changed the status.
 * Before, parallel status polls (or a late worker after a timeout) each gave a
 * credit back, so one failure could pay for several free generations.
 */
export async function failGeneration(generationId: string, userId: string, message: string): Promise<void> {
  await withTransaction(async (client) => {
    const failed = await client.query(
      `UPDATE generations
       SET status = 'failed', error = $1, completed_at = NOW()
       WHERE id = $2 AND user_id = $3 AND status IN ('queued', 'running')
       RETURNING id`,
      [message, generationId, userId]
    )
    if (failed.rows.length === 0) return
    await client.query(
      `UPDATE users
       SET generations_used = GREATEST(generations_used - 1, 0), updated_at = NOW()
       WHERE id = $1 AND COALESCE(plan, 'free') = 'free'`,
      [userId]
    )
  })
}
