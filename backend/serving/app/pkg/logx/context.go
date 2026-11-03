package logx

import (
	"context"
	"fmt"
	"sort"
	"sync/atomic"
)

// Request-scoped log context.
//
// Go has no goroutine-local storage; the idiomatic equivalent of a
// per-request "async-local" slot is a value carried by context.Context.
// Each request (or background job) gets its own scope holding an immutable
// map. SetContext copies the current map, applies the changes and stores
// the NEW copy back (the shared map is never mutated in place), so
// middlewares further out — e.g. the access log — also see fields added
// later in the chain (user_id after authentication).

// KnownFields are printed first, in this order, before any other key.
var KnownFields = []string{"request_id", "session_id", "user_id", "app_id", "org_id"}

type scopeKey struct{}

type scope struct {
	fields atomic.Pointer[map[string]string]
}

func scopeFrom(ctx context.Context) *scope {
	if ctx == nil {
		return nil
	}
	s, _ := ctx.Value(scopeKey{}).(*scope)
	return s
}

// NewScope starts a fresh, empty context for one request or job (this is
// clear_context for the start of a request: nothing from a previous
// request can leak in).
func NewScope(ctx context.Context) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	s := &scope{}
	empty := map[string]string{}
	s.fields.Store(&empty)
	return context.WithValue(ctx, scopeKey{}, s)
}

// SetContext sets key/value pairs (alternating key, value). Values are
// stored as strings; a nil or empty value removes the key. Returns ctx,
// or a derived ctx with a new scope if ctx had none.
func SetContext(ctx context.Context, kv ...any) context.Context {
	s := scopeFrom(ctx)
	if s == nil {
		ctx = NewScope(ctx)
		s = scopeFrom(ctx)
	}
	for {
		old := s.fields.Load()
		next := make(map[string]string, len(*old)+len(kv)/2)
		for k, v := range *old {
			next[k] = v
		}
		for i := 0; i+1 < len(kv); i += 2 {
			key := fmt.Sprint(kv[i])
			val := stringify(kv[i+1])
			if val == "" {
				delete(next, key)
			} else {
				next[key] = val
			}
		}
		if s.fields.CompareAndSwap(old, &next) {
			return ctx
		}
	}
}

// ClearContext resets the current scope to an empty map.
func ClearContext(ctx context.Context) context.Context {
	s := scopeFrom(ctx)
	if s == nil {
		return NewScope(ctx)
	}
	empty := map[string]string{}
	s.fields.Store(&empty)
	return ctx
}

// Field is one context entry.
type Field struct {
	Key   string
	Value string
}

// GetContext returns the context with known fields first (request_id,
// session_id, user_id, app_id, org_id), then the remaining keys sorted.
func GetContext(ctx context.Context) []Field {
	s := scopeFrom(ctx)
	if s == nil {
		return nil
	}
	m := *s.fields.Load()
	if len(m) == 0 {
		return nil
	}
	out := make([]Field, 0, len(m))
	seen := make(map[string]bool, len(KnownFields))
	for _, k := range KnownFields {
		if v, ok := m[k]; ok {
			out = append(out, Field{k, v})
			seen[k] = true
		}
	}
	rest := make([]string, 0, len(m))
	for k := range m {
		if !seen[k] {
			rest = append(rest, k)
		}
	}
	sort.Strings(rest)
	for _, k := range rest {
		out = append(out, Field{k, m[k]})
	}
	return out
}

// ContextValue returns one context value ("" if unset).
func ContextValue(ctx context.Context, key string) string {
	s := scopeFrom(ctx)
	if s == nil {
		return ""
	}
	return (*s.fields.Load())[key]
}

func stringify(v any) string {
	switch t := v.(type) {
	case nil:
		return ""
	case string:
		return t
	case fmt.Stringer:
		return t.String()
	case error:
		return t.Error()
	default:
		return fmt.Sprint(t)
	}
}
