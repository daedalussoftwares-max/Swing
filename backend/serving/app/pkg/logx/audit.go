package logx

import (
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"sync"
)

const (
	auditMaxBytes   = 5 << 20 // 5 MB
	auditMaxBackups = 5
)

var audits sync.Map // path → *slog.Logger

// Audit returns a logger that writes (same format and masking) to a
// size-rotating UTF-8 file — 5 MB per file, 5 backups (file.1 … file.5) —
// for jobs that need their own audit trail. It does not forward to the
// stdout logger. The directory is created if missing.
func Audit(name, path string) (*slog.Logger, error) {
	if l, ok := audits.Load(path); ok {
		return l.(*slog.Logger), nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, fmt.Errorf("audit log dir: %w", err)
	}
	w, err := newRotatingFile(path, auditMaxBytes, auditMaxBackups)
	if err != nil {
		return nil, err
	}
	l := slog.New(&handler{name: name, out: &output{w: w}})
	actual, _ := audits.LoadOrStore(path, l)
	return actual.(*slog.Logger), nil
}

type rotatingFile struct {
	path    string
	max     int64
	backups int
	f       *os.File
	size    int64
}

func newRotatingFile(path string, max int64, backups int) (*rotatingFile, error) {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return nil, fmt.Errorf("audit log open: %w", err)
	}
	st, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return nil, err
	}
	return &rotatingFile{path: path, max: max, backups: backups, f: f, size: st.Size()}, nil
}

// Write is serialized by output.mu.
func (r *rotatingFile) Write(p []byte) (int, error) {
	if r.size+int64(len(p)) > r.max && r.size > 0 {
		if err := r.rotate(); err != nil {
			return 0, err
		}
	}
	n, err := r.f.Write(p)
	r.size += int64(n)
	return n, err
}

func (r *rotatingFile) rotate() error {
	_ = r.f.Close()
	for i := r.backups - 1; i >= 1; i-- {
		_ = os.Rename(fmt.Sprintf("%s.%d", r.path, i), fmt.Sprintf("%s.%d", r.path, i+1))
	}
	_ = os.Rename(r.path, r.path+".1")
	f, err := os.OpenFile(r.path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return err
	}
	r.f, r.size = f, 0
	return nil
}
