#!/usr/bin/env bash
# R2 smoke test through the running API (curl only).
#
#   bash scripts/r2-smoke.sh                  # API on http://localhost:8080
#   API=http://10.0.0.5:8080 bash scripts/r2-smoke.sh
#
# Creates a throwaway account, uploads a 1x1 PNG as its profile photo and as
# a status, opens both links, then deletes the account. Leaves two tiny test
# files in the bucket (avatars/<id>/…, status/<id>/… — the status one is
# removed by the 2-day lifecycle rule).
set -uo pipefail

API="${API:-http://localhost:8080}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
PNG="$TMP/test.png"
echo 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=' | base64 -d > "$PNG" 2>/dev/null \
  || echo 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=' | base64 -D > "$PNG"

pass=0; fail=0
ok()   { echo "OK    $1"; pass=$((pass + 1)); }
bad()  { echo "FAIL  $1"; fail=$((fail + 1)); }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

echo "API: $API"
[ "$(code "$API/health")" = "200" ] || { echo "FAIL  API not reachable — start the backend first"; exit 1; }
ok "API is up"

# 1. Throwaway account
RAND="$(LC_ALL=C tr -dc 'a-z0-9' </dev/urandom | head -c 10)"
SESSION="$(curl -s -X POST "$API/v1/auth/register" -H 'Content-Type: application/json' \
  -d "{\"email\":\"r2-smoke-$RAND@example.test\",\"password\":\"Smoke-$RAND-test\"}")"
TOKEN="$(echo "$SESSION" | jq -r '.accessToken // empty')"
[ -n "$TOKEN" ] || { echo "FAIL  could not create test account: $SESSION"; exit 1; }
ok "test account created"
AUTH="Authorization: Bearer $TOKEN"
cleanup_account() { curl -s -o /dev/null -X DELETE "$API/v1/me" -H "$AUTH"; echo "      test account deleted"; }
trap 'cleanup_account; rm -rf "$TMP"' EXIT

# 2. Profile photo: upload link → PUT to R2 → public URL
SLOT="$(curl -s -X POST "$API/v1/me/avatar/upload-url" -H "$AUTH" -H 'Content-Type: application/json' -d '{"contentType":"image/png"}')"
UPLOAD_URL="$(echo "$SLOT" | jq -r '.uploadUrl // empty')"
AVATAR_URL="$(echo "$SLOT" | jq -r '.avatarUrl // empty')"
if [ -z "$UPLOAD_URL" ]; then
  bad "avatar upload-url: $SLOT"
else
  ok "server gave an upload link (R2 configured)"
  C="$(code -X PUT --data-binary @"$PNG" -H 'Content-Type: image/png' "$UPLOAD_URL")"
  [ "$C" = "200" ] && ok "uploaded to R2 (PUT 200)" || bad "upload to R2 returned $C (keys / bucket permission?)"
  C="$(code "$AVATAR_URL")"
  [ "$C" = "200" ] && ok "profile photo opens publicly ($AVATAR_URL)" || bad "public URL returned $C (r2.dev access / public_base_url?)"
fi

# 3. Status photo: upload → create → signed (private) link
SLOT="$(curl -s -X POST "$API/v1/me/status/upload-url" -H "$AUTH" -H 'Content-Type: application/json' -d '{"contentType":"image/png"}')"
UPLOAD_URL="$(echo "$SLOT" | jq -r '.uploadUrl // empty')"
KEY="$(echo "$SLOT" | jq -r '.mediaKey // empty')"
if [ -z "$UPLOAD_URL" ]; then
  bad "status upload-url: $SLOT"
else
  C="$(code -X PUT --data-binary @"$PNG" -H 'Content-Type: image/png' "$UPLOAD_URL")"
  [ "$C" = "200" ] && ok "status photo uploaded" || bad "status upload returned $C"
  C="$(code -X POST "$API/v1/me/status" -H "$AUTH" -H 'Content-Type: application/json' \
    -d "{\"mediaKey\":\"$KEY\",\"contentType\":\"image/png\",\"kind\":\"image\"}")"
  [[ "$C" == 20* ]] && ok "status created (server found the file in R2)" || bad "create status returned $C"
  VIEW_URL="$(curl -s "$API/v1/me/status" -H "$AUTH" | jq -r '.items[0].viewUrl // empty')"
  C="$(code "$VIEW_URL")"
  [ "$C" = "200" ] && ok "status opens via private signed link" || bad "signed link returned $C"
  # Private bucket split: the same key must NOT open on the public domain.
  PUBLIC_BASE="${AVATAR_URL%%/avatars/*}"
  if [ -n "${AVATAR_URL:-}" ] && [ -n "$PUBLIC_BASE" ]; then
    C="$(code "$PUBLIC_BASE/$KEY")"
    [ "$C" != "200" ] && ok "status is NOT public ($C on the public domain)" \
      || bad "status opens on the PUBLIC domain — set r2.private_bucket (AVATAR-R2-SETUP.md §1b)"
  fi
fi

echo
echo "Result: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
