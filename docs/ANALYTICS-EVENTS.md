# Swing analytics — events, queries, dashboards

Three kinds of data, kept separate on purpose:

| Kind | Where | Kept | Read by |
|---|---|---|---|
| **Product events** (this doc) | Postgres `analytics_events` | 13 months (raw) | Founders / product |
| **Security audit** | `backend/serving/logs/security-audit.log` (5 MB × 5 rotated) | ~6 months | Dev / on-call |
| **Debug logs** | stdout via `logx` (see `backend/serving/docs/logging.md`) | Host's log retention | Dev |

## How it works

- **Server events** (`source = 'server'`) are the source of truth for outcomes
  (`account_created`, `login_succeeded`). Recorded with
  `analytics.Track(ctx, name, userID, props)` — buffered, flushed every 2 s in
  batches, never on the request path.
- **Client events** (`source = 'client'`) are what only the app sees: screens,
  taps, app opens, failures that never reached the server. `track(name, props)`
  / `screen(name)` in `client/lib/analytics`; sent in batches of ≤ 50 to
  `POST /v1/events` every 20 s, at 20 queued events, and when the app goes to
  the background.
- **Identity stitching**: each install has a random `anonymous_id`
  (`X-Anonymous-Id` on every API call). Events before signup carry only that;
  after signup the server also sets `user_id` from the access token (never
  from the request body). View `analytics_identity` maps install → account.
- **Allowlist**: the server only accepts client event names listed in
  `backend/serving/app/pkg/analytics/client.go` (`ClientEvents`). Add new
  events there **and** in this file.
- **Props**: flat, ≤ 20 keys, strings (≤ 200 chars) / numbers / booleans,
  snake_case keys. Nested objects and unknown names are rejected.
- **Device context** (`context` column): `os_version`, `device_model`,
  `locale`, `timezone`; plus `platform` and `app_version` columns.

### Never log

Message text, photos, names, emails (only the **domain**, server-side), phone
numbers, passwords, tokens, exact coordinates, full IP addresses (security log
uses an HMAC `ip_hash`). Deleting an account nulls `user_id` on its events.

### Naming

`object_action`, snake_case, past tense for things that happened
(`account_created`, `login_failed`), `screen_viewed` with `props.screen` for
screens. One event per meaningful step — don't track every button.

---

## Event catalog

### App lifecycle

| Event | Source | When | Props |
|---|---|---|---|
| `app_installed` | client | First launch on this install | — |
| `app_opened` | client | Cold start, and every return from background | `cold_start` |
| `session_restored` | client | Opened already signed in (refresh token accepted) | `profile_complete` |
| `logged_out` | client | Session ended | `reason`: `user_tapped` · `session_expired` · `account_deleted` |
| `screen_viewed` | client | A tracked screen came into focus | `screen` |

A new session starts on cold start or after 30 min in the background.

### Signup

| Event | Source | When | Props |
|---|---|---|---|
| `screen_viewed` | client | Signup screen focused | `screen: "signup"` |
| `signup_started` | client | Email or Google button tapped | `method`: `email` · `google` |
| `signup_validation_failed` | client | Input rejected before reaching the server | `field`: `email` · `password`, `rule` |
| `signup_failed` | client | Attempt failed | `method`, `reason` (`EMAIL_IN_USE`, `NETWORK`, `GOOGLE_SETUP`, …), `http_status`? |
| `google_sheet_dismissed` | client | Google account picker closed without choosing | `screen` |
| `switched_to_login` | client | "Already have an account?" tapped | — |
| `account_created` | **server** | New account | `method`, `email_domain` |
| `google_account_linked` | **server** | Google sign-in attached to an existing email account | — |

### Login

| Event | Source | When | Props |
|---|---|---|---|
| `screen_viewed` | client | Login screen focused | `screen: "login"` |
| `login_started` | client | Button tapped | `method` |
| `login_failed` | client | Attempt failed | `method`, `reason` (`INVALID_CREDENTIALS`, `RATE_LIMITED`, `NETWORK`, `GOOGLE_SETUP`, …), `http_status`? |
| `switched_to_signup` | client | "Create account" tapped | — |
| `login_succeeded` | **server** | Signed in (email, or Google for an existing account, or right after a password reset) | `method` (`email` / `google` / `password_reset`), `profile_complete` |

### Forgot password

| Event | Source | When | Props |
|---|---|---|---|
| `forgot_password_opened` | client | Forgot password screen opened | — |
| `password_reset_code_requested` | client | Server accepted "send code" (same answer for unknown emails) | `resend` |
| `password_reset_failed` | client | Send or reset failed | `step` (`request` / `reset`), `reason` (e.g. `RESET_CODE_INVALID`, `RATE_LIMITED`), `http_status` |
| `password_reset_completed` | **server** | New password set with a valid code | — |

### Security audit log (file, not the events table)

| Event | When | Fields |
|---|---|---|
| `auth.login_failed` | Wrong password / unknown email | `reason`, `email_domain`, `ip_hash`, `user_agent` |
| `auth.google_token_invalid` | Google token rejected | `ip_hash`, `user_agent` |
| `auth.google_linked_existing_email` | Google sign-in took over an email account | `account_id` |
| `auth.refresh_rejected` | Refresh token expired / revoked / reused | `ip_hash` |
| `rate_limited` | Any rate-limit hit | `rule`, `path`, `ip_hash` |
| `auth.password_reset_requested` | Forgot password submitted | `issued` (code created?), `email_domain`, `ip_hash` |
| `auth.password_reset_failed` | Wrong / expired reset code | `email_domain`, `ip_hash` |
| `auth.password_reset_succeeded` | Password changed via code | `account_id`, `ip_hash` |

Quick look: `grep 'auth.login_failed' backend/serving/logs/security-audit.log | tail`.
Suggested alerts later: ≥ 5 `auth.login_failed` for one account in 10 min,
≥ 50 from one `ip_hash` in an hour.

---

## Queries (copy into the dashboard tool)

All times are stored in UTC; dashboards below group by India time.

**1. Daily auth overview** (view):
```sql
SELECT * FROM analytics_daily_auth ORDER BY day DESC LIMIT 30;
```

**2. Signup funnel, last 7 days** (per install):
```sql
WITH s AS (
  SELECT anonymous_id,
         bool_or(name = 'screen_viewed' AND props->>'screen' = 'signup') AS viewed,
         bool_or(name = 'signup_started') AS started,
         bool_or(name = 'account_created') AS created
  FROM analytics_events
  WHERE created_at > NOW() - INTERVAL '7 days' AND anonymous_id IS NOT NULL
  GROUP BY anonymous_id
)
SELECT COUNT(*) FILTER (WHERE viewed)  AS saw_signup,
       COUNT(*) FILTER (WHERE started) AS tried,
       COUNT(*) FILTER (WHERE created) AS signed_up,
       ROUND(100.0 * COUNT(*) FILTER (WHERE created) / NULLIF(COUNT(*) FILTER (WHERE viewed), 0), 1) AS conversion_pct
FROM s;
```

**3. Why signups fail:**
```sql
SELECT props->>'method' AS method, props->>'reason' AS reason, COUNT(*)
FROM analytics_events
WHERE name = 'signup_failed' AND created_at > NOW() - INTERVAL '30 days'
GROUP BY 1, 2 ORDER BY 3 DESC;
```

**4. Login success rate by method:**
```sql
SELECT props->>'method' AS method,
       COUNT(*) FILTER (WHERE name = 'login_succeeded') AS ok,
       COUNT(*) FILTER (WHERE name = 'login_failed')    AS failed,
       ROUND(100.0 * COUNT(*) FILTER (WHERE name = 'login_succeeded')
             / NULLIF(COUNT(*) FILTER (WHERE name IN ('login_succeeded', 'login_failed')), 0), 1) AS success_pct
FROM analytics_events
WHERE name IN ('login_succeeded', 'login_failed') AND created_at > NOW() - INTERVAL '30 days'
GROUP BY 1;
```

**5. Why people get signed out** (spikes in `session_expired` = bug):
```sql
SELECT date_trunc('day', created_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
       props->>'reason' AS reason, COUNT(*)
FROM analytics_events
WHERE name = 'logged_out' AND created_at > NOW() - INTERVAL '30 days'
GROUP BY 1, 2 ORDER BY 1 DESC, 3 DESC;
```

**6. Installs → accounts, per week:**
```sql
SELECT date_trunc('week', created_at AT TIME ZONE 'Asia/Kolkata')::date AS week,
       COUNT(*) FILTER (WHERE name = 'app_installed')   AS installs,
       COUNT(*) FILTER (WHERE name = 'account_created') AS accounts
FROM analytics_events
GROUP BY 1 ORDER BY 1 DESC;
```

**7. Which field trips people up:**
```sql
SELECT props->>'field' AS field, props->>'rule' AS rule, COUNT(*)
FROM analytics_events
WHERE name = 'signup_validation_failed' AND created_at > NOW() - INTERVAL '30 days'
GROUP BY 1, 2 ORDER BY 3 DESC;
```

**8. Platform / version mix of active installs (last 7 days):**
```sql
SELECT platform, app_version, context->>'os_version' AS os,
       COUNT(DISTINCT anonymous_id) AS installs
FROM analytics_events
WHERE name = 'app_opened' AND created_at > NOW() - INTERVAL '7 days'
GROUP BY 1, 2, 3 ORDER BY 4 DESC;
```

**9. Daily active users:**
```sql
SELECT date_trunc('day', created_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
       COUNT(DISTINCT COALESCE(user_id::text, anonymous_id)) AS dau
FROM analytics_events
WHERE name = 'app_opened' AND created_at > NOW() - INTERVAL '30 days'
GROUP BY 1 ORDER BY 1;
```

---

## Visualising the data

### Step 1 — a read-only database user (do this first)

Dashboards must never use the app's own DB user. In the **Neon console** →
your project → **Roles → New role** `swing_analytics_ro` (copy the password),
then in the **SQL editor**:

```sql
GRANT USAGE ON SCHEMA public TO swing_analytics_ro;
GRANT SELECT ON analytics_events, analytics_identity, analytics_daily_auth TO swing_analytics_ro;
```

Later, to chart planes / chats too, grant `SELECT` on those tables (never on
`accounts`, `refresh_tokens` or anything with emails/hashes).

### Step 2 — pick a tool

| Tool | Cost | Setup | Best for |
|---|---|---|---|
| **Grafana Cloud** (recommended now) | Free tier | Browser only — add a *PostgreSQL* data source with the read-only user and Neon's host, `sslmode=require` | Time-series charts (daily signups, DAU), alerts by email |
| **Metabase** (open source) | Free, self-hosted | Needs Docker: `docker run -d -p 3000:3000 --name metabase metabase/metabase`, open http://localhost:3000, add the Postgres connection | Non-developers clicking around, funnels, tables, sharing |
| **Neon SQL editor** | Included | Nothing | One-off questions; paste a query above |

Suggested first dashboard ("Auth health"): queries 1, 2, 3, 4, 5, 9 — one
panel each, last 30 days, refreshed hourly.

### Later

When volume grows or you want ready-made funnels/retention charts, forward
events to PostHog or BigQuery from the same `analytics` package — the event
names and props above stay the same.
