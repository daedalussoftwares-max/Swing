// Package securitylog writes the security audit trail (failed logins, rate
// limits, bad Google tokens …) to its own rotating file, separate from the
// normal request log, so it can be kept longer and alerted on.
//
// IP addresses are never stored raw: they are HMAC'd with the server secret
// (ip_hash), which still lets us count attempts per source.
package securitylog

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"sync"

	"serving/app/pkg/logx"
	"serving/app/pkg/ratelimit"
	"serving/config"
)

var (
	once   sync.Once
	logger *slog.Logger
)

func get() *slog.Logger {
	once.Do(func() {
		dir := os.Getenv("SECURITY_LOG_DIR")
		if dir == "" {
			dir = "logs"
		}
		l, err := logx.Audit("security", filepath.Join(dir, "security-audit.log"))
		if err != nil {
			logx.Warn("security audit log unavailable, using stdout", "err", err.Error())
			l = logx.Get("security")
		}
		logger = l
	})
	return logger
}

// IPHash returns a stable, non-reversible id for the caller's IP.
func IPHash(r *http.Request) string {
	ip := ratelimit.ClientIP(r, config.TrustProxy())
	m := hmac.New(sha256.New, []byte(config.GetJWTSecret()))
	m.Write([]byte(ip))
	return hex.EncodeToString(m.Sum(nil))[:16]
}

// Log records a security event with ip_hash and user agent attached.
// request_id / user_id come from the request context automatically.
func Log(r *http.Request, event string, attrs ...any) {
	ua := r.UserAgent()
	if len(ua) > 120 {
		ua = ua[:120]
	}
	attrs = append(attrs, "event", event, "ip_hash", IPHash(r), "user_agent", ua)
	ctx := r.Context()
	if ctx == nil {
		ctx = context.Background()
	}
	get().WarnContext(ctx, "security: "+event, attrs...)
}
