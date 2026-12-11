// Package analytics records product events into Postgres
// (analytics_events). Writes are buffered and flushed in batches off the
// request path; when the buffer is full events are dropped (and counted)
// rather than slowing requests down.
//
//	analytics.Track(ctx, "account_created", userID, analytics.Props{"method": "email"})
//
// Request context (anonymous id, session, platform, app version, device)
// comes from headers the app sends on every call — see Middleware.
package analytics

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"lib/stdid"

	"serving/app/pkg/logx"
)

// Props are event properties: short strings, numbers and booleans only.
type Props map[string]any

// Event is one row of analytics_events.
type Event struct {
	Name        string
	Source      string // "server" | "client"
	UserID      stdid.UUID
	AnonymousID string
	SessionID   string
	Platform    string
	AppVersion  string
	Props       Props
	Context     map[string]string
	ClientTS    *time.Time
}

const (
	bufferSize    = 10_000
	batchSize     = 200
	flushInterval = 2 * time.Second
)

var (
	mu      sync.Mutex
	queue   chan Event
	done    chan struct{}
	stopped chan struct{}
	dropped atomic.Int64
)

// Start begins the background writer. Safe to skip (Track becomes a no-op).
func Start(db *sql.DB) {
	mu.Lock()
	defer mu.Unlock()
	if queue != nil || db == nil {
		return
	}
	queue = make(chan Event, bufferSize)
	done = make(chan struct{})
	stopped = make(chan struct{})
	go run(db, queue, done, stopped)
}

// Stop flushes what is buffered (bounded by ctx).
func Stop(ctx context.Context) {
	mu.Lock()
	d, s := done, stopped
	mu.Unlock()
	if d == nil {
		return
	}
	close(d)
	select {
	case <-s:
	case <-ctx.Done():
	}
}

// Track records a server event for userID (zero = anonymous), taking
// anonymous id, session and device from the request context.
func Track(ctx context.Context, name string, userID stdid.UUID, props Props) {
	c := FromContext(ctx)
	enqueue(Event{
		Name: name, Source: "server", UserID: userID,
		AnonymousID: c.AnonymousID, SessionID: c.SessionID,
		Platform: c.Platform, AppVersion: c.AppVersion,
		Props: props, Context: c.Device,
	})
}

// Ingest records already-validated client events.
func Ingest(events []Event) {
	for _, e := range events {
		e.Source = "client"
		enqueue(e)
	}
}

func enqueue(e Event) {
	mu.Lock()
	q := queue
	mu.Unlock()
	if q == nil {
		return
	}
	select {
	case q <- e:
	default:
		if n := dropped.Add(1); n == 1 || n%1000 == 0 {
			logx.Warn("analytics buffer full, dropping events", "dropped_total", n)
		}
	}
}

func run(db *sql.DB, q chan Event, done, stopped chan struct{}) {
	defer close(stopped)
	t := time.NewTicker(flushInterval)
	defer t.Stop()
	batch := make([]Event, 0, batchSize)
	flush := func() {
		if len(batch) == 0 {
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		if err := insert(ctx, db, batch); err != nil {
			logx.Warn("analytics insert failed", "events", len(batch), "err", err.Error())
		}
		cancel()
		batch = batch[:0]
	}
	for {
		select {
		case e := <-q:
			batch = append(batch, e)
			if len(batch) >= batchSize {
				flush()
			}
		case <-t.C:
			flush()
		case <-done:
			for {
				select {
				case e := <-q:
					batch = append(batch, e)
					if len(batch) >= batchSize {
						flush()
					}
				default:
					flush()
					return
				}
			}
		}
	}
}

const cols = 11

func insert(ctx context.Context, db *sql.DB, batch []Event) error {
	var sb strings.Builder
	sb.WriteString(`INSERT INTO analytics_events
		(name, source, user_id, anonymous_id, session_id, platform, app_version, props, context, client_ts, created_at) VALUES `)
	args := make([]any, 0, len(batch)*cols)
	now := time.Now().UTC()
	for i, e := range batch {
		if i > 0 {
			sb.WriteString(",")
		}
		n := i * cols
		fmt.Fprintf(&sb, "($%d,$%d,$%d,$%d,$%d,$%d,$%d,$%d,$%d,$%d,$%d)",
			n+1, n+2, n+3, n+4, n+5, n+6, n+7, n+8, n+9, n+10, n+11)
		props, _ := json.Marshal(nonNil(e.Props))
		dev, _ := json.Marshal(nonNilMap(e.Context))
		var uid any
		if !e.UserID.IsZero() {
			uid = e.UserID
		}
		var cts any
		if e.ClientTS != nil {
			cts = *e.ClientTS
		}
		args = append(args, e.Name, e.Source, uid, nullStr(e.AnonymousID), nullStr(e.SessionID),
			nullStr(e.Platform), nullStr(e.AppVersion), string(props), string(dev), cts, now)
	}
	_, err := db.ExecContext(ctx, sb.String(), args...)
	return err
}

func nonNil(p Props) Props {
	if p == nil {
		return Props{}
	}
	return p
}

func nonNilMap(m map[string]string) map[string]string {
	if m == nil {
		return map[string]string{}
	}
	return m
}

func nullStr(s string) any {
	if s == "" {
		return nil
	}
	return s
}
