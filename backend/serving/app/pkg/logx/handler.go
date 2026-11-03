package logx

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"runtime"
	"runtime/debug"
	"strconv"
	"strings"
	"sync"
	"time"
)

// handler is the one slog.Handler every logger uses. Pipeline per event:
// mask the message → inject the request context from ctx → render in the
// configured format (text or flat JSON) → write one line.
type handler struct {
	name  string
	attrs []slog.Attr
	out   *output
}

type output struct {
	mu sync.Mutex
	w  io.Writer
}

func (o *output) write(line []byte) {
	o.mu.Lock()
	defer o.mu.Unlock()
	_, _ = o.w.Write(line)
}

func (h *handler) Enabled(_ context.Context, level slog.Level) bool {
	return level >= currentLevel()
}

func (h *handler) WithAttrs(attrs []slog.Attr) slog.Handler {
	next := *h
	next.attrs = append(append([]slog.Attr{}, h.attrs...), attrs...)
	return &next
}

// Groups are flattened (log tools want flat keys).
func (h *handler) WithGroup(string) slog.Handler { return h }

func (h *handler) Handle(ctx context.Context, r slog.Record) error {
	msg := r.Message
	if maskEnabled() {
		msg = Mask(msg)
	}
	fields := GetContext(ctx)

	extras := make([]slog.Attr, 0, len(h.attrs)+r.NumAttrs())
	extras = append(extras, h.attrs...)
	var exc string
	r.Attrs(func(a slog.Attr) bool {
		if a.Key == excKey {
			exc = a.Value.String()
			return true
		}
		extras = append(extras, a)
		return true
	})
	// An error logged straight through slog (no Error shim) still gets
	// its message + stack trace.
	if exc == "" && r.Level >= slog.LevelError {
		for _, a := range extras {
			if err, ok := a.Value.Resolve().Any().(error); ok && err != nil {
				exc = err.Error() + "\n" + string(debug.Stack())
				break
			}
		}
	}

	var line []byte
	if jsonEnabled() {
		line = h.renderJSON(r, msg, fields, extras, exc)
	} else {
		line = h.renderText(r, msg, fields, extras, exc)
	}
	h.out.write(line)
	return nil
}

const textTimeLayout = "2006-01-02 15:04:05"

// [logger_name] timestamp : LEVEL : [file:line] : key1=value1 key2=value2 : message
func (h *handler) renderText(r slog.Record, msg string, fields []Field, extras []slog.Attr, exc string) []byte {
	var b bytes.Buffer
	b.WriteByte('[')
	b.WriteString(h.name)
	b.WriteString("] ")
	b.WriteString(r.Time.Format(textTimeLayout))
	b.WriteString(" : ")
	b.WriteString(levelName(r.Level))
	b.WriteString(" : [")
	b.WriteString(source(r.PC))
	b.WriteString("] : ")
	if len(fields) > 0 {
		for i, f := range fields {
			if i > 0 {
				b.WriteByte(' ')
			}
			b.WriteString(f.Key)
			b.WriteByte('=')
			b.WriteString(f.Value)
		}
		b.WriteString(" : ")
	}
	b.WriteString(msg)
	if len(extras) > 0 {
		b.WriteString(" |")
		for _, a := range extras {
			b.WriteByte(' ')
			b.WriteString(a.Key)
			b.WriteByte('=')
			b.WriteString(textValue(a.Value))
		}
	}
	if exc != "" {
		b.WriteByte('\n')
		b.WriteString(strings.TrimRight(exc, "\n"))
	}
	b.WriteByte('\n')
	return b.Bytes()
}

// One flat JSON object per line: ts, level, logger, file, process_id,
// context keys, msg, extra fields, exc. Nothing nested.
func (h *handler) renderJSON(r slog.Record, msg string, fields []Field, extras []slog.Attr, exc string) []byte {
	var b bytes.Buffer
	seen := map[string]bool{}
	first := true
	put := func(key string, val any) {
		if seen[key] {
			key = "x_" + key // never let an extra overwrite a core key
		}
		seen[key] = true
		if !first {
			b.WriteByte(',')
		}
		first = false
		kb, _ := json.Marshal(key)
		b.Write(kb)
		b.WriteByte(':')
		vb, err := json.Marshal(val)
		if err != nil {
			vb, _ = json.Marshal(fmt.Sprint(val))
		}
		b.Write(vb)
	}
	b.WriteByte('{')
	put("ts", r.Time.UTC().Format(time.RFC3339Nano))
	put("level", levelName(r.Level))
	put("logger", h.name)
	put("file", source(r.PC))
	put("process_id", pid)
	for _, f := range fields {
		put(f.Key, f.Value)
	}
	put("msg", msg)
	for _, a := range extras {
		put(a.Key, jsonValue(a.Value))
	}
	if exc != "" {
		put("exc", exc)
	}
	b.WriteString("}\n")
	return b.Bytes()
}

var pid = os.Getpid()

func levelName(l slog.Level) string {
	switch {
	case l >= slog.LevelError:
		return "ERROR"
	case l >= slog.LevelWarn:
		return "WARNING"
	case l >= slog.LevelInfo:
		return "INFO"
	default:
		return "DEBUG"
	}
}

func source(pc uintptr) string {
	if pc == 0 {
		return "?:0"
	}
	frames := runtime.CallersFrames([]uintptr{pc})
	f, _ := frames.Next()
	if f.File == "" {
		return "?:0"
	}
	return filepath.Base(f.File) + ":" + strconv.Itoa(f.Line)
}

func textValue(v slog.Value) string {
	v = v.Resolve()
	switch v.Kind() {
	case slog.KindString:
		return v.String()
	case slog.KindTime:
		return v.Time().Format(textTimeLayout)
	case slog.KindAny:
		if err, ok := v.Any().(error); ok && err != nil {
			return err.Error()
		}
		return fmt.Sprint(v.Any())
	default:
		return v.String()
	}
}

// jsonValue keeps JSON-native types and turns everything else into a
// string so a value can never break the line.
func jsonValue(v slog.Value) any {
	v = v.Resolve()
	switch v.Kind() {
	case slog.KindString:
		return v.String()
	case slog.KindInt64:
		return v.Int64()
	case slog.KindUint64:
		return v.Uint64()
	case slog.KindFloat64:
		return v.Float64()
	case slog.KindBool:
		return v.Bool()
	case slog.KindDuration:
		return v.Duration().String()
	case slog.KindTime:
		return v.Time().UTC().Format(time.RFC3339Nano)
	case slog.KindAny:
		a := v.Any()
		if err, ok := a.(error); ok && err != nil {
			return err.Error()
		}
		if _, err := json.Marshal(a); err != nil {
			return fmt.Sprint(a)
		}
		return a
	default:
		return v.String()
	}
}
