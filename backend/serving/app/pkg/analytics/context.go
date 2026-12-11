package analytics

import (
	"context"
	"net/http"
	"regexp"
	"strings"
)

// Headers the app sends on every request.
const (
	HeaderAnonymousID = "X-Anonymous-Id"
	HeaderSessionID   = "X-Session-Id"
	HeaderPlatform    = "X-Platform"
	HeaderAppVersion  = "X-App-Version"
	HeaderOSVersion   = "X-OS-Version"
	HeaderDevice      = "X-Device-Model"
)

// RequestContext is the device/install info attached to every event.
type RequestContext struct {
	AnonymousID string
	SessionID   string
	Platform    string
	AppVersion  string
	Device      map[string]string // os_version, device_model
}

type ctxKey struct{}

var safeValue = regexp.MustCompile(`^[A-Za-z0-9 ._:+()/\-]{1,64}$`)

// clean keeps a header value only if it is short and plain (these are ids
// and version strings — anything else is dropped, never stored).
func clean(v string) string {
	v = strings.TrimSpace(v)
	if !safeValue.MatchString(v) {
		return ""
	}
	return v
}

// Middleware reads the analytics headers into the request context.
func Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c := RequestContext{
			AnonymousID: clean(r.Header.Get(HeaderAnonymousID)),
			SessionID:   clean(r.Header.Get(HeaderSessionID)),
			Platform:    strings.ToLower(clean(r.Header.Get(HeaderPlatform))),
			AppVersion:  clean(r.Header.Get(HeaderAppVersion)),
		}
		dev := map[string]string{}
		if v := clean(r.Header.Get(HeaderOSVersion)); v != "" {
			dev["os_version"] = v
		}
		if v := clean(r.Header.Get(HeaderDevice)); v != "" {
			dev["device_model"] = v
		}
		if len(dev) > 0 {
			c.Device = dev
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, c)))
	})
}

// FromContext returns the request's analytics context (zero value if none).
func FromContext(ctx context.Context) RequestContext {
	if ctx == nil {
		return RequestContext{}
	}
	c, _ := ctx.Value(ctxKey{}).(RequestContext)
	return c
}

// EmailDomain returns the lower-cased domain of an email ("gmail.com"), or
// "" — the address itself is never stored.
func EmailDomain(email string) string {
	at := strings.LastIndexByte(email, '@')
	if at < 0 || at == len(email)-1 {
		return ""
	}
	return strings.ToLower(strings.TrimSpace(email[at+1:]))
}
