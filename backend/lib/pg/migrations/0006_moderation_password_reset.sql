-- 0006: moderation workflow on reports + password reset codes.
--
-- reports.status (admins change it by hand with SQL, see docs/MODERATION.md):
--   open      new report, nobody has looked at it yet
--   warn      an admin asked for a warning; the server sends the reported
--             user a warning push + in-app notice within ~1 minute and then
--             moves the row to 'warned'
--   warned    warning delivered
--   dismissed reviewed, no action
-- admin_alerted_at: when the "new report" push went to the admins.

ALTER TABLE reports ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open';
ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_status_check;
ALTER TABLE reports ADD CONSTRAINT reports_status_check
    CHECK (status IN ('open', 'warn', 'warned', 'dismissed'));
ALTER TABLE reports ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS admin_note TEXT;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS warned_at TIMESTAMPTZ;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS admin_alerted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_reports_status_open
    ON reports (created_at) WHERE status IN ('open', 'warn');

-- One row per "forgot password" request. Only an HMAC of the 6-digit code
-- is stored; a row is usable once, for 15 minutes, with 5 wrong tries.
CREATE TABLE IF NOT EXISTS password_resets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_password_resets_account
    ON password_resets (account_id, created_at DESC);
