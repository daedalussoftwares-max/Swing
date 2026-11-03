package logx

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
)

func capture(t *testing.T, name string) (*slog.Logger, *bytes.Buffer) {
	t.Helper()
	var buf bytes.Buffer
	return slog.New(&handler{name: name, out: &output{w: &buf}}), &buf
}

func setEnv(t *testing.T, kv map[string]string) {
	t.Helper()
	for k, v := range kv {
		t.Setenv(k, v)
	}
	Init()
	t.Cleanup(func() {
		for k := range kv {
			_ = os.Unsetenv(k)
		}
		Init()
	})
}

func TestMaskRulesInOrder(t *testing.T) {
	cases := map[string]string{
		"img data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA== end": "img [REDACTED_IMAGE] end",
		"raw /9j/4AAQSkZJRgABAQEASABIAAD done":                     "raw [REDACTED_IMAGE] done",
		"mail rahul.saw@media.net now":                             "mail r***@media.net now",
		"pan ABCDE1234F ok":                                        "pan [REDACTED_PAN] ok",
		"epic ABC1234567 ok":                                       "epic [REDACTED_EPIC] ok",
		"aadhaar 1234 5678 9012 ok":                                "aadhaar XXXX-XXXX-9012 ok",
		"aadhaar 123456789012 ok":                                  "aadhaar XXXX-XXXX-9012 ok",
		"phone 9876543210 ok":                                      "phone XXXXXX3210 ok",
		"phone +91 9876543210 ok":                                  "phone XXXXXX3210 ok",
		"nothing sensitive 42":                                     "nothing sensitive 42",
	}
	for in, want := range cases {
		if got := Mask(in); got != want {
			t.Errorf("Mask(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestContextCopyOnWriteAndOrder(t *testing.T) {
	ctx := NewScope(context.Background())
	ctx = SetContext(ctx, "zeta", "z", "user_id", "u1", "request_id", "r1", "alpha", 1)
	before := GetContext(ctx)

	// A later set must not mutate the snapshot taken before it.
	SetContext(ctx, "user_id", "u2", "alpha", "")
	if before[1].Value != "u1" {
		t.Fatalf("snapshot mutated: %+v", before)
	}
	got := GetContext(ctx)
	keys := []string{}
	for _, f := range got {
		keys = append(keys, f.Key+"="+f.Value)
	}
	want := "request_id=r1 user_id=u2 zeta=z" // known first, empty value removed
	if strings.Join(keys, " ") != want {
		t.Fatalf("context = %q, want %q", strings.Join(keys, " "), want)
	}
	ClearContext(ctx)
	if len(GetContext(ctx)) != 0 {
		t.Fatal("ClearContext did not empty the map")
	}
}

func TestScopesAreIsolated(t *testing.T) {
	a := SetContext(NewScope(context.Background()), "request_id", "a")
	b := SetContext(NewScope(context.Background()), "request_id", "b")
	if ContextValue(a, "request_id") != "a" || ContextValue(b, "request_id") != "b" {
		t.Fatal("scopes leaked into each other")
	}
}

func TestTextFormat(t *testing.T) {
	setEnv(t, map[string]string{"LOG_JSON_FORMAT": "false", "LOG_LEVEL": "DEBUG", "LOG_MASK": "true"})
	l, buf := capture(t, "chats")
	ctx := SetContext(NewScope(context.Background()), "user_id", "u1", "request_id", "r1")
	l.InfoContext(ctx, "sent to 9876543210", "seq", 7)
	line := buf.String()
	if !strings.HasPrefix(line, "[chats] ") {
		t.Fatalf("missing logger name: %q", line)
	}
	for _, part := range []string{" : INFO : [logx_test.go:", "] : request_id=r1 user_id=u1 : sent to XXXXXX3210", "| seq=7"} {
		if !strings.Contains(line, part) {
			t.Fatalf("line %q missing %q", line, part)
		}
	}

	buf.Reset()
	l.Info("no context here")
	if strings.Count(buf.String(), " : ") != 3 {
		t.Fatalf("context segment should be omitted: %q", buf.String())
	}
}

func TestJSONFormat(t *testing.T) {
	setEnv(t, map[string]string{"LOG_JSON_FORMAT": "true", "LOG_LEVEL": "DEBUG", "LOG_MASK": "true"})
	l, buf := capture(t, "planes")
	ctx := SetContext(NewScope(context.Background()), "request_id", "r1")
	l.ErrorContext(ctx, "boom for a@b.co", "plane", "p1", "err", errors.New("db down"), "ch", make(chan int))
	var m map[string]any
	if err := json.Unmarshal(buf.Bytes(), &m); err != nil {
		t.Fatalf("not one JSON object: %v (%s)", err, buf.String())
	}
	for _, k := range []string{"ts", "level", "logger", "file", "process_id", "request_id", "msg", "plane", "exc", "ch"} {
		if _, ok := m[k]; !ok {
			t.Fatalf("missing key %q in %v", k, m)
		}
	}
	if m["msg"] != "boom for a***@b.co" || m["level"] != "ERROR" || m["logger"] != "planes" {
		t.Fatalf("unexpected fields: %v", m)
	}
	if !strings.Contains(m["exc"].(string), "db down") {
		t.Fatalf("exc should carry the error + stack: %v", m["exc"])
	}
	// Flat: key order puts ts first.
	if !strings.HasPrefix(buf.String(), `{"ts":`) {
		t.Fatalf("ts must be first: %s", buf.String())
	}
}

func TestLevelAndMaskToggle(t *testing.T) {
	setEnv(t, map[string]string{"LOG_LEVEL": "WARNING", "LOG_MASK": "false", "LOG_JSON_FORMAT": "false"})
	l, buf := capture(t, "x")
	l.Info("hidden")
	if buf.Len() != 0 {
		t.Fatal("INFO should be filtered at WARNING")
	}
	l.Warn("pan ABCDE1234F")
	if !strings.Contains(buf.String(), "ABCDE1234F") {
		t.Fatal("LOG_MASK=false must leave the message untouched")
	}
}

func TestGetIsCached(t *testing.T) {
	if Get("same") != Get("same") {
		t.Fatal("Get must return the cached logger")
	}
}

func TestAuditRotates(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "nested", "audit.log")
	w, err := newRotatingFile(filepath.Join(dir, "r.log"), 100, 2)
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 10; i++ {
		if _, err := w.Write(bytes.Repeat([]byte("x"), 60)); err != nil {
			t.Fatal(err)
		}
	}
	for _, f := range []string{"r.log", "r.log.1", "r.log.2"} {
		if _, err := os.Stat(filepath.Join(dir, f)); err != nil {
			t.Fatalf("expected %s: %v", f, err)
		}
	}
	if _, err := os.Stat(filepath.Join(dir, "r.log.3")); err == nil {
		t.Fatal("only 2 backups should be kept")
	}
	l, err := Audit("audit", path)
	if err != nil {
		t.Fatal(err)
	}
	l.Info("audit line")
	if b, _ := os.ReadFile(path); !strings.Contains(string(b), "[audit]") {
		t.Fatalf("audit file not written: %q", b)
	}
}

func TestIsNetworkError(t *testing.T) {
	dns := &net.DNSError{Err: "no such host", Name: "db.example", IsNotFound: true}
	cases := []struct {
		err  error
		want bool
	}{
		{nil, false},
		{errors.New("pq: duplicate key value"), false},
		{context.Canceled, false},
		{dns, true},
		{fmt.Errorf("list inbox: %w", dns), true},
		{errors.New("read tcp 10.0.0.1:1->10.0.0.2:5432: read: connection reset by peer"), true},
		{fmt.Errorf("query: %w", syscall.ECONNREFUSED), true},
	}
	for _, c := range cases {
		if got := IsNetworkError(c.err); got != c.want {
			t.Errorf("IsNetworkError(%v) = %v, want %v", c.err, got, c.want)
		}
	}
}
