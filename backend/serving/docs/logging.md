# Logging

One central logger: `serving/app/pkg/logx` (built on `log/slog`). The
client mirrors it in `client/lib/logger`.

```go
log := logx.Get("chats")             // cached per name
log.InfoContext(ctx, "message sent", "seq", 12)
logx.ErrorCtx(ctx, "send failed", err, "chat_id", id) // adds exc + stack
```

## Environment
| Var | Default | Effect |
|---|---|---|
| `LOG_LEVEL` | `DEBUG` | `DEBUG` / `INFO` / `WARNING` / `ERROR` |
| `LOG_JSON_FORMAT` | `false` | one flat JSON object per line (ELK / Loki / Datadog) |
| `LOG_MASK` | `true` | PII masking of the message |

## Formats
Text: `[logger_name] YYYY-MM-DD HH:MM:SS : LEVEL : [file:line] : k1=v1 k2=v2 : message | extra=1`
(context segment omitted when empty; errors add the stack on the next lines).

JSON: `ts, level, logger, file, process_id, <context keys>, msg, <extra fields>, exc` — flat.

## Request context
Go has no goroutine-local storage, so the per-request store lives in
`context.Context`: `logx.NewScope` (= clear_context) starts an empty map per
request/job; `logx.SetContext(ctx, k, v, …)` copies the map, applies the
values (empty removes the key) and stores the new copy; `logx.GetContext`
lists `request_id, session_id, user_id, app_id, org_id` first. Pass `ctx`
to the logger — never the fields.

Wiring: `requestid` middleware → new scope + `request_id` (X-Request-Id or
new UUID); `bearer` → `user_id`; WebSocket → `user_id`; background pool and
plane dispatcher jobs → `app_id` + fresh `session_id` (+ `job` / `plane_id`).

## PII masking (message only, in this order)
base64 jpeg/png → `[REDACTED_IMAGE]` · email → `r***@domain` · PAN →
`[REDACTED_PAN]` · voter EPIC → `[REDACTED_EPIC]` · Aadhaar →
`XXXX-XXXX-1234` · 10-digit mobile → `XXXXXX1234`. If masking fails the
original line is printed (never dropped).

Caveats: structured extra fields are not masked — never put PII in them.
The Aadhaar rule also masks any other 12-digit number in a message.

## Audit file
`logx.Audit(name, path)` → same format to a size-rotating UTF-8 file
(5 MB × 5 backups), not forwarded to stdout; the directory is created.
