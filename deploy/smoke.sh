#!/bin/bash
# Smoke test a deployed Swing API: health, auth, me, planes, chats, R2 presign,
# refresh, forgot-password, websocket. Creates a throwaway smoke-<time>@example.com
# user and deletes it at the end. Tokens are never printed.
# Usage: bash deploy/smoke.sh [https://your-api.onrender.com]
API="${1:-${API:-https://swing-mevb.onrender.com}}"; API="${API%/}"
BODY=$(mktemp); trap 'rm -f "$BODY"' EXIT
EMAIL="smoke-$(date +%s)@example.com"; PASS="Smoke-pass-123"
j() { python3 -I -c "import sys,json
try: d=json.load(sys.stdin)
except Exception: print(''); sys.exit()
def f(o,k):
  if isinstance(o,dict):
    if k in o: return o[k]
    for v in o.values():
      r=f(v,k)
      if r is not None: return r
f2=f(d,sys.argv[1]); print('' if f2 is None else f2)" "$1"; }
hit() { # method path [body] [token]
  local args=(-s -m 60 -o "$BODY" -w "%{http_code} %{time_total}" -X "$1" "$API$2" -H 'Content-Type: application/json')
  [ -n "$3" ] && args+=(-d "$3"); [ -n "$4" ] && args+=(-H "Authorization: Bearer $4")
  curl "${args[@]}"
}
show() { printf "%-42s %s  " "$1" "$2"; head -c 160 "$BODY" | tr '\n' ' ' | sed -E 's/"(accessToken|refreshToken|token|url|uploadUrl)":"[^"]*"/"\1":"<hidden>"/g'; echo; }

r=$(hit GET /health); show "GET /health" "$r"
r=$(hit POST /v1/auth/register "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}"); show "POST /v1/auth/register" "$r"
r=$(hit POST /v1/auth/register "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}"); show "POST register (duplicate, expect 409)" "$r"
r=$(hit POST /v1/auth/login "{\"email\":\"$EMAIL\",\"password\":\"wrong-pass-1\"}"); show "POST login (wrong pw, expect 401)" "$r"
r=$(hit POST /v1/auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}"); show "POST /v1/auth/login" "$r"
AT=$(j accessToken < "$BODY"); RT=$(j refreshToken < "$BODY")
echo "  tokens received: access=$([ -n "$AT" ] && echo yes || echo NO) refresh=$([ -n "$RT" ] && echo yes || echo NO)"
r=$(hit GET /v1/me "" "$AT"); show "GET /v1/me" "$r"
r=$(hit GET /v1/me ""); show "GET /v1/me (no token, expect 401)" "$r"
r=$(hit GET /v1/usernames/smoketest$(date +%s)/available); show "GET username available" "$r"
r=$(hit GET /v1/planes/inbox "" "$AT"); show "GET /v1/planes/inbox" "$r"
r=$(hit GET /v1/planes/outbox "" "$AT"); show "GET /v1/planes/outbox" "$r"
r=$(hit GET /v1/chats "" "$AT"); show "GET /v1/chats" "$r"
r=$(hit GET /v1/notifications "" "$AT"); show "GET /v1/notifications" "$r"
r=$(hit GET /v1/me/status "" "$AT"); show "GET /v1/me/status" "$r"
r=$(hit POST /v1/me/avatar/upload-url '{"contentType":"image/jpeg"}' "$AT"); show "POST avatar upload-url (R2 presign)" "$r"
r=$(hit POST /v1/me/status/upload-url '{"contentType":"image/jpeg"}' "$AT"); show "POST status upload-url (R2 presign)" "$r"
r=$(hit POST /v1/auth/refresh "{\"refreshToken\":\"$RT\"}"); show "POST /v1/auth/refresh" "$r"
r=$(hit POST /v1/auth/password/forgot "{\"email\":\"$EMAIL\"}"); show "POST password/forgot (no mail setup)" "$r"
code=$(curl -s -m 15 -o /dev/null -w "%{http_code}" --http1.1 -H "Connection: Upgrade" -H "Upgrade: websocket" -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" "$API/v1/ws?access_token=$AT" --max-time 5)
printf "%-42s %s\n" "GET /v1/ws (websocket upgrade, expect 101)" "$code"
code=$(curl -s -m 10 -o /dev/null -w "%{http_code}" "$API/v1/ws")
printf "%-42s %s\n" "GET /v1/ws (no token, expect 401)" "$code"
r=$(hit DELETE /v1/me "" "$AT"); show "DELETE /v1/me (clean up test user)" "$r"
