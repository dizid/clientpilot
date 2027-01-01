-- Proposed indexes (T-1171). NOT applied: live database change, needs Marc's OK.
-- Nothing is urgent at the current table sizes. Run one statement at a time
-- (CONCURRENTLY cannot run inside a transaction).

-- get-generations: WHERE user_id ORDER BY created_at DESC
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_generations_user_created ON generations (user_id, created_at DESC);
-- get-generation-status (pieces by generation) and ON DELETE CASCADE from generations
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_pieces_generation ON pieces (generation_id);
-- stripe-webhook: UPDATE users WHERE stripe_customer_id
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_stripe_customer ON users (stripe_customer_id);
