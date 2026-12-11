// Package moderation runs the small report workflow (see docs/MODERATION.md):
//
//   - New reports: a push to every admin account (moderation.admin_emails)
//     so somebody looks at them. Several reports in one sweep become one push.
//   - Warnings: an admin sets reports.status = 'warn' with SQL; the sweep
//     sends the reported user a warning (push + in-app notification) and
//     moves the row to 'warned'.
//
// Everything is driven by the reports table, so there is no admin UI or
// admin API to protect. Push (FCM) is free, so the whole flow costs nothing.
package moderation

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"sync"
	"time"

	"lib/stdid"

	"serving/app/cmd/notifications"
	"serving/app/cmd/push"
	"serving/app/pkg/logx"

	"github.com/lib/pq"
)

const (
	SweepInterval = 60 * time.Second
	sweepTimeout  = 30 * time.Second

	WarningTitle = "A note from the Swing team"
	WarningBody  = "Your account was reported for breaking Swing's community rules. " +
		"Please keep your chats kind and respectful. Accounts that keep getting reported can be removed."
)

type Service struct {
	db          *sql.DB
	pusher      push.Pusher
	notifs      *notifications.Service
	adminEmails []string

	cancel context.CancelFunc
	wg     sync.WaitGroup
}

func NewService(db *sql.DB, pusher push.Pusher, notifs *notifications.Service, adminEmails []string) *Service {
	var emails []string
	for _, e := range adminEmails {
		if e = strings.ToLower(strings.TrimSpace(e)); e != "" {
			emails = append(emails, e)
		}
	}
	if pusher == nil {
		pusher = push.Noop{}
	}
	return &Service{db: db, pusher: pusher, notifs: notifs, adminEmails: emails}
}

func (s *Service) Start(parent context.Context) {
	if s.cancel != nil {
		return
	}
	ctx, cancel := context.WithCancel(parent)
	s.cancel = cancel
	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		t := time.NewTicker(SweepInterval)
		defer t.Stop()
		for {
			s.Sweep(ctx)
			select {
			case <-ctx.Done():
				return
			case <-t.C:
			}
		}
	}()
	if len(s.adminEmails) == 0 {
		logx.Warn("moderation: no moderation.admin_emails — nobody is alerted about new reports")
	} else {
		logx.Info("moderation sweep started", "admins", len(s.adminEmails), "interval", SweepInterval.String())
	}
}

func (s *Service) Stop() {
	if s.cancel == nil {
		return
	}
	s.cancel()
	done := make(chan struct{})
	go func() { s.wg.Wait(); close(done) }()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		logx.Warn("moderation stop timed out")
	}
}

// Sweep runs both steps once. Errors are logged; the next sweep retries.
func (s *Service) Sweep(parent context.Context) {
	ctx, cancel := context.WithTimeout(parent, sweepTimeout)
	defer cancel()
	if err := s.alertAdmins(ctx); err != nil && ctx.Err() == nil && !logx.IsNetworkError(err) {
		logx.ErrorCtx(ctx, "moderation: admin alert", err)
	}
	if err := s.sendWarnings(ctx); err != nil && ctx.Err() == nil && !logx.IsNetworkError(err) {
		logx.ErrorCtx(ctx, "moderation: warnings", err)
	}
}

func (s *Service) alertAdmins(ctx context.Context) error {
	if len(s.adminEmails) == 0 {
		return nil
	}
	var admins []stdid.UUID
	rows, err := s.db.QueryContext(ctx, `SELECT id FROM accounts WHERE email = ANY($1)`, pq.Array(s.adminEmails))
	if err != nil {
		return err
	}
	for rows.Next() {
		var id stdid.UUID
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		admins = append(admins, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	if len(admins) == 0 {
		return nil // admins haven't signed up yet; keep reports un-alerted
	}

	var n int
	var reasons sql.NullString
	if err := s.db.QueryRowContext(ctx, `
		WITH due AS (
			UPDATE reports SET admin_alerted_at = NOW()
			WHERE admin_alerted_at IS NULL AND status = 'open'
			RETURNING reason
		)
		SELECT COUNT(*), string_agg(DISTINCT reason, ', ' ORDER BY reason) FROM due
	`).Scan(&n, &reasons); err != nil {
		return err
	}
	if n == 0 {
		return nil
	}
	n2 := notifyText(n, reasons.String)
	for _, id := range admins {
		if err := s.pusher.Notify(ctx, id, push.Notification{
			Title:    "New report on Swing",
			Body:     n2,
			Data:     map[string]string{"type": "admin_report"},
			ThreadID: "admin-reports",
		}); err != nil {
			logx.WarnCtx(ctx, "moderation: admin push failed", "err", err.Error())
		}
	}
	logx.InfoCtx(ctx, "moderation: admins alerted", "reports", n, "admins", len(admins))
	return nil
}

func notifyText(n int, reasons string) string {
	reasons = strings.ReplaceAll(reasons, "_", " ")
	if n == 1 {
		return fmt.Sprintf("1 new report (%s). Review it in the reports table.", reasons)
	}
	return fmt.Sprintf("%d new reports (%s). Review them in the reports table.", n, reasons)
}

func (s *Service) sendWarnings(ctx context.Context) error {
	rows, err := s.db.QueryContext(ctx, `
		UPDATE reports
		SET status = 'warned', warned_at = NOW(), reviewed_at = COALESCE(reviewed_at, NOW())
		WHERE status = 'warn'
		RETURNING reported_id
	`)
	if err != nil {
		return err
	}
	seen := map[stdid.UUID]bool{}
	var targets []stdid.UUID
	for rows.Next() {
		var id sql.Null[stdid.UUID]
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		if id.Valid && !seen[id.V] { // NULL: account already deleted
			seen[id.V] = true
			targets = append(targets, id.V)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, id := range targets {
		s.warn(ctx, id)
	}
	return nil
}

// warn: one in-app notification (kept in the Notifications list) + a push.
func (s *Service) warn(ctx context.Context, accountID stdid.UUID) {
	if s.notifs != nil {
		if _, err := s.notifs.Create(ctx, accountID, notifications.KindSystem, WarningTitle, WarningBody, "Swing", ""); err != nil {
			logx.WarnCtx(ctx, "moderation: warning notification failed", "account_id", accountID.String(), "err", err.Error())
		}
	}
	if err := s.pusher.Notify(ctx, accountID, push.Notification{
		Title: WarningTitle,
		Body:  WarningBody,
		Data:  map[string]string{"type": "system"},
	}); err != nil {
		logx.WarnCtx(ctx, "moderation: warning push failed", "account_id", accountID.String(), "err", err.Error())
	}
	logx.InfoCtx(ctx, "moderation: warning sent", "account_id", accountID.String())
}
