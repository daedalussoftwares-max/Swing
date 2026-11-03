-- 0004: plane economy — 3 planes on signup; when the balance hits 0, a 24h
-- timer starts and then 2 planes are granted (once — they don't pile up).
--
-- planes_empty_at is when the balance last reached 0 (NULL = no refill
-- pending). The refill is computed lazily in SQL when the balance is read
-- or spent; there is no cron job. Users already at 0 start their timer now.
--
-- planes_refill_notified_for remembers which timer (its planes_empty_at) we
-- already sent the "your planes are back" push for, so it goes out once.

ALTER TABLE profile_stats ADD COLUMN IF NOT EXISTS planes_empty_at TIMESTAMPTZ;
ALTER TABLE profile_stats ADD COLUMN IF NOT EXISTS planes_refill_notified_for TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS profile_stats_planes_empty_at_idx
    ON profile_stats (planes_empty_at) WHERE planes_empty_at IS NOT NULL;
ALTER TABLE profile_stats ALTER COLUMN planes_remaining SET DEFAULT 3;
UPDATE profile_stats SET planes_empty_at = NOW()
WHERE planes_remaining <= 0 AND planes_empty_at IS NULL;
