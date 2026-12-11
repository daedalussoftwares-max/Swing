-- 0005: product analytics events (append-only).
--
-- One row per event. Server events (source = 'server') are the source of
-- truth for outcomes (account_created, login_succeeded …); client events
-- (source = 'client') cover what only the app sees (screens, taps, app
-- opens, failures that never reached the server).
--
-- Identity: anonymous_id is a random per-install id the app sends on every
-- request, so events before signup can be joined to the account later
-- ("identity stitching"). user_id is set from the access token — never
-- trusted from the request body — and is nulled when the account is deleted.
--
-- Never store message text, photos, emails, phone numbers, tokens or exact
-- coordinates here.

CREATE TABLE IF NOT EXISTS analytics_events (
    id           BIGSERIAL PRIMARY KEY,
    name         TEXT NOT NULL,
    source       TEXT NOT NULL CHECK (source IN ('server', 'client')),
    user_id      UUID,
    anonymous_id TEXT,
    session_id   TEXT,
    platform     TEXT,
    app_version  TEXT,
    props        JSONB NOT NULL DEFAULT '{}'::jsonb,
    context      JSONB NOT NULL DEFAULT '{}'::jsonb,
    client_ts    TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS analytics_events_name_time_idx ON analytics_events (name, created_at);
CREATE INDEX IF NOT EXISTS analytics_events_user_time_idx ON analytics_events (user_id, created_at) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS analytics_events_anon_idx ON analytics_events (anonymous_id) WHERE anonymous_id IS NOT NULL;

-- Which account each install became (first time an anonymous id was seen
-- with a user id). Lets funnels start before signup.
CREATE OR REPLACE VIEW analytics_identity AS
SELECT anonymous_id, (array_agg(user_id ORDER BY created_at))[1] AS user_id, MIN(created_at) AS first_identified_at
FROM analytics_events
WHERE anonymous_id IS NOT NULL AND user_id IS NOT NULL
GROUP BY anonymous_id;

-- Daily auth overview for dashboards.
CREATE OR REPLACE VIEW analytics_daily_auth AS
SELECT
    date_trunc('day', created_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
    COUNT(DISTINCT anonymous_id) FILTER (WHERE name = 'screen_viewed' AND props->>'screen' = 'signup') AS signup_screen_users,
    COUNT(*) FILTER (WHERE name = 'account_created') AS accounts_created,
    COUNT(*) FILTER (WHERE name = 'account_created' AND props->>'method' = 'google') AS accounts_created_google,
    COUNT(*) FILTER (WHERE name = 'account_created' AND props->>'method' = 'email') AS accounts_created_email,
    COUNT(*) FILTER (WHERE name = 'login_succeeded') AS logins,
    COUNT(*) FILTER (WHERE name = 'login_failed') AS login_failures,
    COUNT(*) FILTER (WHERE name = 'signup_failed') AS signup_failures,
    COUNT(DISTINCT COALESCE(user_id::text, anonymous_id)) FILTER (WHERE name = 'app_opened') AS active_installs
FROM analytics_events
GROUP BY 1;
