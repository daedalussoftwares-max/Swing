package analytics

import (
	"encoding/json"
	"errors"
	"regexp"
	"time"
)

// ClientEvents is the allowlist of event names the app may send. Anything
// else is rejected, so typos and junk never reach the table. Add new names
// here together with docs/ANALYTICS-EVENTS.md.
var ClientEvents = map[string]bool{
	// app lifecycle
	"app_installed":    true,
	"app_opened":       true,
	"session_restored": true,
	"logged_out":       true,
	"screen_viewed":    true,
	// signup
	"signup_started":           true,
	"signup_validation_failed": true,
	"signup_failed":            true,
	"google_sheet_dismissed":   true,
	"switched_to_login":        true,
	// login
	"login_started":      true,
	"login_failed":       true,
	"switched_to_signup": true,
	// Forgot password (server tracks password_reset_completed).
	"forgot_password_opened":        true,
	"password_reset_code_requested": true,
	"password_reset_failed":         true,
}

const (
	MaxBatch     = 50
	maxPropKeys  = 20
	maxPropBytes = 2048
	maxStrLen    = 200
)

var keyRe = regexp.MustCompile(`^[a-z][a-z0-9_]{0,39}$`)

// ClientEvent is one event in a POST /v1/events batch.
type ClientEvent struct {
	Name      string          `json:"name"`
	Props     json.RawMessage `json:"props"`
	Timestamp string          `json:"ts"`
	SessionID string          `json:"sessionId"`
}

// ClientBatch is the POST /v1/events body.
type ClientBatch struct {
	Events  []ClientEvent     `json:"events"`
	Context map[string]string `json:"context"`
}

var ErrBadEvent = errors.New("bad event")

// ParseClientEvent validates one client event: allowlisted name, small flat
// props (string/number/bool), and a plausible timestamp.
func ParseClientEvent(e ClientEvent) (name string, props Props, ts *time.Time, err error) {
	if !ClientEvents[e.Name] {
		return "", nil, nil, ErrBadEvent
	}
	props = Props{}
	if len(e.Props) > 0 && string(e.Props) != "null" {
		if len(e.Props) > maxPropBytes {
			return "", nil, nil, ErrBadEvent
		}
		var raw map[string]any
		if json.Unmarshal(e.Props, &raw) != nil || len(raw) > maxPropKeys {
			return "", nil, nil, ErrBadEvent
		}
		for k, v := range raw {
			if !keyRe.MatchString(k) {
				return "", nil, nil, ErrBadEvent
			}
			switch x := v.(type) {
			case string:
				if len(x) > maxStrLen {
					x = x[:maxStrLen]
				}
				props[k] = x
			case float64, bool:
				props[k] = x
			default:
				return "", nil, nil, ErrBadEvent
			}
		}
	}
	if t, perr := time.Parse(time.RFC3339Nano, e.Timestamp); perr == nil {
		now := time.Now()
		if t.After(now.Add(-7*24*time.Hour)) && t.Before(now.Add(time.Hour)) {
			utc := t.UTC()
			ts = &utc
		}
	}
	return e.Name, props, ts, nil
}

// CleanDeviceContext keeps known, short device fields from the batch body.
func CleanDeviceContext(in map[string]string) map[string]string {
	out := map[string]string{}
	for _, k := range []string{"os_version", "device_model", "locale", "timezone", "network"} {
		if v := clean(in[k]); v != "" {
			out[k] = v
		}
	}
	return out
}
