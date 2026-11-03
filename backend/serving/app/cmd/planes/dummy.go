package planes

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"lib/stdid"

	"serving/app/pkg/logx"
)

// settleDummyPlane auto-accepts a plane delivered to a dummy user once
// DummyAcceptDelay has passed. It opens the friendship + chat exactly like a
// real accept, so the sender sees the conversation in Chats (dummies never
// reply). Triggered by a timer after delivery, with the sweeper as a
// safety net; the row lock + status guards make it idempotent.
func (s *Service) settleDummyPlane(ctx context.Context, planeID stdid.UUID) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var (
		senderID   stdid.UUID
		deliveryID stdid.UUID
		message    string
		sentAt     time.Time
		dob        sql.NullTime
		recipient  Candidate
		name       sql.NullString
		username   sql.NullString
		avatar     sql.NullString
		city       sql.NullString
		country    sql.NullString
	)
	err = tx.QueryRowContext(ctx, `
		SELECT pl.sender_account_id, pd.id, pl.message, pl.created_at,
		       r.account_id, r.name, r.username, r.avatar_url, r.city, r.country, r.dob
		FROM planes pl
		JOIN plane_deliveries pd ON pd.plane_id = pl.id AND pd.status = 'pending'
		JOIN profiles r ON r.account_id = pd.recipient_account_id AND r.is_dummy
		WHERE pl.id = $1
		  AND pl.status = 'pending'
		  AND pl.recipient_is_dummy
		  AND pl.expires_at > NOW()
		  AND pd.delivered_at <= NOW() - $2::interval
		FOR UPDATE OF pl SKIP LOCKED
	`, planeID, dummyDelayInterval()).Scan(
		&senderID, &deliveryID, &message, &sentAt,
		&recipient.AccountID, &name, &username, &avatar, &city, &country, &dob,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE plane_deliveries SET status = 'accepted', responded_at = NOW()
		WHERE id = $1 AND status = 'pending'
	`, deliveryID); err != nil {
		return err
	}
	now := time.Now().UTC()
	if _, err := tx.ExecContext(ctx, `
		UPDATE planes SET next_attempt_at = NULL WHERE id = $1
	`, planeID); err != nil {
		return err
	}
	chatUUID, err := finalizeAcceptTx(ctx, tx, planeID, senderID, recipient.AccountID, true, now)
	if err != nil {
		return err
	}
	hops, rejections, err := planeCounts(ctx, tx, planeID)
	if err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	recipient.Name, recipient.Username, recipient.AvatarURL = name.String, username.String, avatar.String
	recipient.City, recipient.Country = city.String, country.String
	if dob.Valid {
		recipient.DOB = &dob.Time
	}
	chatID := chatUUID.String()
	if s.events != nil {
		if err := s.events.PlaneAccepted(
			ctx, senderID, recipient.AccountID,
			coalesceName(recipient.Name, recipient.Username), planeID.String(), chatID, message, sentAt,
		); err != nil {
			logx.WarnCtx(ctx, "dummy plane accepted event failed", "plane_id", planeID.String(), "err", err)
		}
	}
	s.notifyOutbox(senderID, OutboxEvent{
		PlaneID: planeID.String(), State: StateAccepted, Status: StatusAccepted,
		Hops: hops, Rejections: rejections, RecipientIsDummy: true,
		Recipient: recipientPreview(recipient),
		ChatID:    &chatID,
	})
	return nil
}
