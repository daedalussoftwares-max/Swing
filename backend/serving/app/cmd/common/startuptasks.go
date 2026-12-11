package common

import (
	"context"
	"fmt"
	"serving/app/pkg/analytics"
	"serving/app/pkg/background"
	"serving/app/pkg/logx"
	"serving/app/pkg/mailer"
	"strings"

	"lib/pg"

	"serving/app/cmd/auth"
	"serving/app/cmd/chats"
	"serving/app/cmd/moderation"
	"serving/app/cmd/notifications"
	"serving/app/cmd/planes"
	"serving/app/cmd/push"
	"serving/app/cmd/sideeffects"
	"serving/app/cmd/status"
	"serving/app/pkg/r2storage"
	"serving/app/pkg/realtime"
	"serving/config"
)

func RunStartupTasks() error {
	ctx := context.Background()
	db, err := pg.Open(ctx, config.GetDatabaseURL())
	if err != nil {
		return fmt.Errorf("database: %w", err)
	}
	analytics.Start(db.SQL())
	tokens := auth.NewTokenService(
		config.GetJWTSecret(),
		config.GetAccessTokenTTL(),
		config.GetRefreshTokenTTL(),
	)
	authSvc := auth.NewService(db.SQL(), tokens, config.GetGoogleClientIDs())
	authSvc.SetResetMailer(newResetMailer())
	statusSvc := status.NewService(db.SQL())
	hub := realtime.NewHub()
	notificationsSvc := notifications.NewService(db.SQL(), hub)

	var r2Client *r2storage.Client
	r2Cfg := config.GetR2()
	if r2Cfg.Enabled() {
		client, err := r2storage.New(r2storage.Config{
			AccountID:       r2Cfg.AccountID,
			AccessKeyID:     r2Cfg.AccessKeyID,
			SecretAccessKey: r2Cfg.SecretAccessKey,
			Bucket:          r2Cfg.Bucket,
			PublicBaseURL:   r2Cfg.PublicBaseURL,
			PrivateBucket:   r2Cfg.PrivateBucket,
		})
		if err != nil {
			return fmt.Errorf("r2: %w", err)
		}
		r2Client = client
		if client.Split() {
			logx.Info("r2 media storage enabled", "public_bucket", r2Cfg.Bucket, "private_bucket", r2Cfg.PrivateBucket)
		} else {
			logx.Warn("r2: chat photos and stories share the PUBLIC bucket — set r2.private_bucket (see AVATAR-R2-SETUP.md §1b)",
				"bucket", r2Cfg.Bucket)
		}
	} else {
		logx.Warn("r2 media storage disabled (missing r2 config)")
	}

	pusher := newPusher(db)

	chatsSvc := chats.NewService(db.SQL(), hub, notificationsSvc, r2Client, pusher)
	planesSvc := planes.NewService(db.SQL())
	planesSvc.SetEventSink(sideeffects.NewPlaneSink(notificationsSvc, chatsSvc, hub, pusher))
	planesSvc.SetRealtime(hub)
	planesSvc.Start(ctx) // async plane dispatcher + sweeper

	Moderation = moderation.NewService(db.SQL(), pusher, notificationsSvc, config.GetModeration().AdminEmails)
	Moderation.Start(ctx) // admin report alerts + SQL-driven warnings

	SetRuntime(db, tokens, authSvc, statusSvc, planesSvc, chatsSvc, notificationsSvc, hub, r2Client)
	return nil
}

// newPusher returns an FCM pusher when push.fcm_service_account_file (or
// FCM_SERVICE_ACCOUNT_FILE) is set, else push.Noop. A broken push config
// is logged but never blocks server startup.
func newPusher(db *pg.DB) push.Pusher {
	cfg := config.GetPush()
	path := strings.TrimSpace(cfg.FCMServiceAccountFile)
	if path == "" {
		logx.Warn("push notifications disabled (push.fcm_service_account_file not set)")
		return push.Noop{}
	}
	fcm, err := push.NewFCMFromFile(path, cfg.FCMProjectID, db.SQL())
	if err != nil {
		logx.Warn("push notifications disabled", "err", err.Error())
		return push.Noop{}
	}
	logx.Info("push notifications enabled", "fcm_project", fcm.ProjectID())
	return fcm
}

// newResetMailer sends password-reset codes through SMTP (Brevo). Without
// mail config: dev profiles print the code to the server log so the flow
// can be tested; other profiles log an error (the user gets no email).
func newResetMailer() auth.ResetMailer {
	cfg := config.GetMail()
	var sender mailer.Sender
	if cfg.Enabled() {
		s, err := mailer.NewSMTP(mailer.Config{
			Host:     cfg.SMTPHost,
			Port:     cfg.SMTPPort,
			Username: cfg.SMTPUsername,
			Password: cfg.SMTPPassword,
			From:     cfg.From,
		})
		if err != nil {
			logx.Warn("mail disabled", "err", err.Error())
		} else {
			sender = s
			logx.Info("mail enabled", "smtp_host", cfg.SMTPHost)
		}
	} else {
		logx.Warn("mail disabled (mail.smtp_host / mail.from not set) — password reset emails will not be sent")
	}
	return func(_ context.Context, email, code string) {
		if sender == nil {
			if config.IsDev() {
				logx.Warn("DEV ONLY: password reset code (mail not configured)", "code", code)
			} else {
				logx.Error("password reset: mail not configured, code not delivered", mailer.ErrNotConfigured)
			}
			return
		}
		msg := mailer.PasswordResetMessage(email, code, auth.ResetCodeTTL)
		background.Submit("mail.password_reset", func(ctx context.Context) {
			if err := sender.Send(ctx, msg); err != nil {
				logx.ErrorCtx(ctx, "password reset mail failed", err)
			}
		})
	}
}
