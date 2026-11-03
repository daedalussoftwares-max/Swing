// Package logx is the one central logger for the serving app. Every
// module gets its logger here (Get), built on the standard log/slog.
//
// Environment:
//   - LOG_LEVEL        DEBUG (default) | INFO | WARNING | ERROR
//   - LOG_JSON_FORMAT  true → one flat JSON object per line (ELK/Loki/Datadog)
//   - LOG_MASK         false → disable PII masking (default on)
//
// Request context (request_id, user_id, …) lives in context.Context (see
// context.go) and is attached to every line automatically — pass ctx,
// never the fields themselves.
package logx

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"runtime"
	"runtime/debug"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	// DefaultName is the logger used by the package-level helpers.
	DefaultName = "serving"
	excKey      = "exc"
)

var (
	level    atomic.Int64
	jsonOut  atomic.Bool
	mask     atomic.Bool
	initOnce sync.Once
	stdout   = &output{w: os.Stdout}
	loggers  sync.Map // name → *slog.Logger
)

// Init (re)reads LOG_LEVEL, LOG_JSON_FORMAT and LOG_MASK. Safe to call
// more than once; loggers created earlier pick the new settings up.
func Init() {
	initOnce.Do(func() {})
	level.Store(int64(parseLevel(os.Getenv("LOG_LEVEL"))))
	jsonOut.Store(envBool("LOG_JSON_FORMAT", false))
	mask.Store(envBool("LOG_MASK", true))
}

func ensureInit() {
	initOnce.Do(func() {
		level.Store(int64(parseLevel(os.Getenv("LOG_LEVEL"))))
		jsonOut.Store(envBool("LOG_JSON_FORMAT", false))
		mask.Store(envBool("LOG_MASK", true))
	})
}

func currentLevel() slog.Level { ensureInit(); return slog.Level(level.Load()) }
func jsonEnabled() bool        { ensureInit(); return jsonOut.Load() }
func maskEnabled() bool        { ensureInit(); return mask.Load() }

func parseLevel(s string) slog.Level {
	switch strings.ToUpper(strings.TrimSpace(s)) {
	case "ERROR":
		return slog.LevelError
	case "WARN", "WARNING":
		return slog.LevelWarn
	case "INFO":
		return slog.LevelInfo
	default:
		return slog.LevelDebug
	}
}

func envBool(key string, def bool) bool {
	switch strings.ToLower(strings.TrimSpace(os.Getenv(key))) {
	case "1", "true", "yes", "on":
		return true
	case "0", "false", "no", "off":
		return false
	default:
		return def
	}
}

// Get returns the logger for name, creating it once and returning the
// cached one afterwards (so lines are never duplicated). Output is
// stdout; nothing is forwarded to slog's default/root logger.
func Get(name string) *slog.Logger {
	if l, ok := loggers.Load(name); ok {
		return l.(*slog.Logger)
	}
	l := slog.New(&handler{name: name, out: stdout})
	actual, _ := loggers.LoadOrStore(name, l)
	return actual.(*slog.Logger)
}

// Default is the "serving" logger.
func Default() *slog.Logger { return Get(DefaultName) }

// ── Package-level helpers (default logger) ────────────────────────────────
// The *Ctx variants attach the request context; use them wherever a ctx is
// in scope. file:line points at the caller, not at this package.

func Debug(msg string, attrs ...any) { logAt(context.Background(), slog.LevelDebug, msg, nil, attrs) }
func Info(msg string, attrs ...any)  { logAt(context.Background(), slog.LevelInfo, msg, nil, attrs) }
func Warn(msg string, attrs ...any)  { logAt(context.Background(), slog.LevelWarn, msg, nil, attrs) }
func Error(msg string, err error, attrs ...any) {
	logAt(context.Background(), slog.LevelError, msg, err, attrs)
}

func DebugCtx(ctx context.Context, msg string, attrs ...any) {
	logAt(ctx, slog.LevelDebug, msg, nil, attrs)
}
func InfoCtx(ctx context.Context, msg string, attrs ...any) {
	logAt(ctx, slog.LevelInfo, msg, nil, attrs)
}
func WarnCtx(ctx context.Context, msg string, attrs ...any) {
	logAt(ctx, slog.LevelWarn, msg, nil, attrs)
}
func ErrorCtx(ctx context.Context, msg string, err error, attrs ...any) {
	logAt(ctx, slog.LevelError, msg, err, attrs)
}

func logAt(ctx context.Context, lvl slog.Level, msg string, err error, attrs []any) {
	l := Default()
	if ctx == nil {
		ctx = context.Background()
	}
	// Network blips (DNS down, connection reset …) aren't bugs: one-line
	// warning, no stack trace.
	network := err != nil && lvl >= slog.LevelError && IsNetworkError(err)
	if network {
		lvl = slog.LevelWarn
	}
	if !l.Enabled(ctx, lvl) {
		return
	}
	var pcs [1]uintptr
	runtime.Callers(3, pcs[:]) // skip Callers, logAt, the exported helper
	r := slog.NewRecord(time.Now(), lvl, msg, pcs[0])
	r.Add(attrs...)
	if err != nil {
		r.AddAttrs(slog.String("err", err.Error()))
		if network {
			r.AddAttrs(slog.Bool("network", true))
		}
		if lvl >= slog.LevelError {
			r.AddAttrs(slog.String(excKey, err.Error()+"\n"+string(debug.Stack())))
		}
	}
	_ = l.Handler().Handle(ctx, r)
}

// RequestAttrs returns common HTTP fields for logs (no bodies, no
// secrets). request_id / user_id come from the context automatically.
func RequestAttrs(r *http.Request) []any {
	if r == nil {
		return nil
	}
	return []any{"method", r.Method, "path", r.URL.Path}
}
