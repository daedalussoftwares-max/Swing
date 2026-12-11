# Moderation — reports, alerts, warnings

Minimum viable moderation: no admin UI. Reports live in the `reports`
table; admins read them and act with SQL (Neon console → SQL Editor).
Everything here is free (FCM push + Postgres).

## What happens automatically

| When | What |
|---|---|
| A user reports someone (chat ⋯ → Report) | Row in `reports` with `status = 'open'` and an **evidence snapshot**: the reported profile (`reported_snapshot`) and the last 50 messages of that chat (`messages_snapshot`, deleted ones included). Survives account/chat deletion. Optional "also block". |
| Within ~1 min | Every admin account gets a push: **"New report on Swing — 2 new reports (harassment, spam)"**. Several reports in one minute = one push. |
| Admin sets `status = 'warn'` | Within ~1 min the reported user gets a push + an item in Notifications: *"A note from the Swing team — Your account was reported for breaking Swing's community rules…"*. The row becomes `status = 'warned'`, `warned_at` is set. |

`status` values: `open` → `warn` (admin request) → `warned`, or `open` → `dismissed`.

## Setup: who gets the alerts

In `backend/serving/config/setup/local/dev.local.yaml` (or env
`MODERATION_ADMIN_EMAILS=a@x.com,b@y.com`):

```yaml
moderation:
  admin_emails:
    - "you@example.com"
    - "cofounder@example.com"
```

Each admin must have a Swing account with that email and be **signed in on
a phone with notifications allowed** (that's where the push goes). Restart
the server; log: `moderation sweep started admins=2`. With no admins
configured the server logs a warning and reports wait, un-alerted, until
one is added.

## Daily routine (5 minutes)

### 1. Open reports, newest first

```sql
SELECT r.id, r.created_at, r.reason, r.details,
       r.reported_snapshot->>'name'     AS reported_name,
       r.reported_snapshot->>'username' AS reported_username,
       r.reported_id,
       (SELECT COUNT(*) FROM reports x
         WHERE x.reported_id = r.reported_id) AS total_reports_on_user,
       r.chat_id IS NOT NULL AS has_chat_evidence
FROM reports r
WHERE r.status = 'open'
ORDER BY r.created_at DESC;
```

### 2. Read the evidence of one report

```sql
SELECT m->>'created_at' AS at,
       CASE WHEN (m->>'sender_account_id')::uuid = r.reported_id
            THEN 'REPORTED' ELSE 'reporter' END AS who,
       m->>'type' AS type, m->>'body' AS text,
       m->>'deleted_at' IS NOT NULL AS was_deleted
FROM reports r, jsonb_array_elements(COALESCE(r.messages_snapshot, '[]')) m
WHERE r.id = 'REPORT-ID-HERE'
ORDER BY (m->>'seq')::bigint;
```

Profile at report time: `SELECT reported_snapshot FROM reports WHERE id = 'REPORT-ID-HERE';`

### 3. Decide

**Warn** (sends the warning push + in-app notice within a minute):

```sql
UPDATE reports
SET status = 'warn', reviewed_at = NOW(), admin_note = 'abusive messages'
WHERE id = 'REPORT-ID-HERE' AND status = 'open';
```

One user with several open reports gets **one** warning per sweep, even if
you mark all of them `warn`.

**Dismiss** (no action):

```sql
UPDATE reports
SET status = 'dismissed', reviewed_at = NOW(), admin_note = 'not a violation'
WHERE id = 'REPORT-ID-HERE' AND status = 'open';
```

### 4. Check the warning went out

```sql
SELECT id, status, warned_at FROM reports WHERE id = 'REPORT-ID-HERE';
-- status = 'warned' and warned_at set → delivered (push may still fail if
-- the user has no device token; the in-app notice is always stored)
```

## Useful queries

Repeat offenders (3+ reports from different people):

```sql
SELECT reported_id,
       MAX(reported_snapshot->>'username') AS username,
       COUNT(*) AS reports,
       COUNT(DISTINCT reporter_id) AS distinct_reporters,
       COUNT(*) FILTER (WHERE status = 'warned') AS warnings,
       MAX(created_at) AS last_report
FROM reports
WHERE reported_id IS NOT NULL
GROUP BY reported_id
HAVING COUNT(DISTINCT reporter_id) >= 3
ORDER BY reports DESC;
```

Reports per day by reason (last 30 days):

```sql
SELECT date_trunc('day', created_at)::date AS day, reason, COUNT(*)
FROM reports
WHERE created_at > NOW() - INTERVAL '30 days'
GROUP BY 1, 2 ORDER BY 1 DESC, 3 DESC;
```

Backlog health (should stay near 0):

```sql
SELECT status, COUNT(*), MIN(created_at) AS oldest
FROM reports GROUP BY status;
```

## What is NOT built yet (decide later)

- **Ban / suspend** — no `banned_at` yet. Today the strongest action is a
  warning; for a serious case delete the account by hand
  (`DELETE FROM accounts WHERE id = '…'` — reports keep their evidence).
- **Auto-hide after N reports** from matching.
- An admin screen. SQL is enough while reports are a handful a day.

## Safety rules for admins

- Use a Neon role with only the access you need; never paste report
  contents (messages, names) into chats, email or screenshots.
- `underage` reports: review the same day. If confirmed, delete the account.
