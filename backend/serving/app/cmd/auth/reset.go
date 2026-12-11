package auth

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"time"

	"lib/stdid"
	"lib/stdpasswd"
)

// Password reset by emailed 6-digit code.
//
//  1. RequestPasswordReset: if the email has an account, store an HMAC of a
//     fresh code (valid 15 min) and email the code. The caller always gets
//     the same answer, so the endpoint can't be used to find accounts.
//  2. ResetPassword: email + code + new password. 5 wrong codes burn the
//     request. On success the password changes, every refresh token is
//     revoked (all devices signed out) and a new session is returned.
const (
	ResetCodeTTL       = 15 * time.Minute
	resetMaxAttempts   = 5
	resetCooldown      = 60 * time.Second
	resetMaxPerHour    = 5
	resetCodeDigits    = 6
	resetCodeHashLabel = "swing-password-reset:"
)

var ErrResetCodeInvalid = errors.New("reset code invalid or expired")

// ResetMailer delivers a reset code. Called off the request path.
type ResetMailer func(ctx context.Context, email, code string)

// SetResetMailer wires the code delivery (mail, or a dev log).
func (s *Service) SetResetMailer(fn ResetMailer) { s.resetMailer = fn }

func (s *Service) resetCodeHash(accountID stdid.UUID, code string) string {
	m := hmac.New(sha256.New, s.tokens.secret)
	m.Write([]byte(resetCodeHashLabel + accountID.String() + ":" + code))
	return hex.EncodeToString(m.Sum(nil))
}

func newResetCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%0*d", resetCodeDigits, n.Int64()), nil
}

// RequestPasswordReset returns issued=true when a code was created (the
// controller must not reveal it). Unknown emails and rate-limited requests
// return (false, nil).
func (s *Service) RequestPasswordReset(ctx context.Context, email string) (bool, error) {
	email = normalizeEmail(email)
	var accountID stdid.UUID
	err := s.db.QueryRowContext(ctx, `SELECT id FROM accounts WHERE email = $1`, email).Scan(&accountID)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}

	var recent int
	var last sql.NullTime
	if err := s.db.QueryRowContext(ctx, `
		SELECT COUNT(*), MAX(created_at) FROM password_resets
		WHERE account_id = $1 AND created_at > NOW() - INTERVAL '1 hour'
	`, accountID).Scan(&recent, &last); err != nil {
		return false, err
	}
	if recent >= resetMaxPerHour || (last.Valid && time.Since(last.Time) < resetCooldown) {
		return false, nil
	}

	code, err := newResetCode()
	if err != nil {
		return false, err
	}
	// One live code per account: older unused ones stop working.
	if _, err := s.db.ExecContext(ctx, `
		WITH old AS (
			UPDATE password_resets SET used_at = NOW()
			WHERE account_id = $1 AND used_at IS NULL
		)
		INSERT INTO password_resets (account_id, code_hash, expires_at)
		VALUES ($1, $2, NOW() + $3::interval)
	`, accountID, s.resetCodeHash(accountID, code), fmt.Sprintf("%d seconds", int(ResetCodeTTL.Seconds()))); err != nil {
		return false, err
	}
	if s.resetMailer != nil {
		s.resetMailer(ctx, email, code)
	}
	return true, nil
}

// ResetPassword checks the code and sets the new password.
func (s *Service) ResetPassword(ctx context.Context, email, code, newPassword string) (AuthResponse, error) {
	email = normalizeEmail(email)
	if len(code) != resetCodeDigits {
		return AuthResponse{}, ErrResetCodeInvalid
	}
	// Hash first: bcrypt is slow and must not run while the row is locked.
	newHash, err := stdpasswd.Hash(newPassword)
	if err != nil {
		return AuthResponse{}, err
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return AuthResponse{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var (
		accountID stdid.UUID
		resetID   stdid.UUID
		codeHash  string
		attempts  int
		expiresAt time.Time
	)
	err = tx.QueryRowContext(ctx, `
		SELECT a.id, r.id, r.code_hash, r.attempts, r.expires_at
		FROM accounts a
		JOIN password_resets r ON r.account_id = a.id
		WHERE a.email = $1 AND r.used_at IS NULL
		ORDER BY r.created_at DESC
		LIMIT 1
		FOR UPDATE OF r
	`, email).Scan(&accountID, &resetID, &codeHash, &attempts, &expiresAt)
	if errors.Is(err, sql.ErrNoRows) {
		return AuthResponse{}, ErrResetCodeInvalid
	}
	if err != nil {
		return AuthResponse{}, err
	}
	if attempts >= resetMaxAttempts || time.Now().After(expiresAt) {
		return AuthResponse{}, ErrResetCodeInvalid
	}
	if !hmac.Equal([]byte(codeHash), []byte(s.resetCodeHash(accountID, code))) {
		// Count the miss; the 5th one burns the code.
		if _, err := tx.ExecContext(ctx, `
			UPDATE password_resets
			SET attempts = attempts + 1,
			    used_at = CASE WHEN attempts + 1 >= $2 THEN NOW() ELSE used_at END
			WHERE id = $1
		`, resetID, resetMaxAttempts); err != nil {
			return AuthResponse{}, err
		}
		if err := tx.Commit(); err != nil {
			return AuthResponse{}, err
		}
		return AuthResponse{}, ErrResetCodeInvalid
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE accounts SET password_hash = $2, updated_at = NOW() WHERE id = $1
	`, accountID, newHash); err != nil {
		return AuthResponse{}, err
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE password_resets SET used_at = NOW() WHERE id = $1
	`, resetID); err != nil {
		return AuthResponse{}, err
	}
	// Sign out every device: whoever knew the old password loses access.
	// expires_at = NOW() also kills tokens inside Refresh's reuse grace.
	if _, err := tx.ExecContext(ctx, `
		UPDATE refresh_tokens
		SET revoked_at = COALESCE(revoked_at, NOW()), expires_at = NOW()
		WHERE account_id = $1 AND expires_at > NOW()
	`, accountID); err != nil {
		return AuthResponse{}, err
	}
	if err := tx.Commit(); err != nil {
		return AuthResponse{}, err
	}
	return withOutcome("password_reset", s.issueSession, ctx, accountID)
}
