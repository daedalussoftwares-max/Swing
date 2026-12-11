package controllers

import (
	"errors"
	"net/http"
	"strings"

	"serving/app/cmd/auth"
	"serving/app/cmd/common"
	"serving/app/pkg/analytics"
	"serving/app/pkg/httpx"
	"serving/app/pkg/securitylog"
)

type forgotPasswordBody struct {
	Email string `json:"email"`
}

type resetPasswordBody struct {
	Email       string `json:"email"`
	Code        string `json:"code"`
	NewPassword string `json:"newPassword"`
}

// ForgotPassword emails a 6-digit reset code. The answer is the same
// whether or not the email has an account (no account enumeration); the
// mail itself is sent off the request path so timing doesn't tell either.
func ForgotPassword(w http.ResponseWriter, r *http.Request) {
	var body forgotPasswordBody
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.Error(w, r, http.StatusBadRequest, "INVALID_BODY", "Invalid request body.")
		return
	}
	email := strings.TrimSpace(body.Email)
	if email == "" || !strings.Contains(email, "@") || len(email) > 254 {
		httpx.Error(w, r, http.StatusBadRequest, "INVALID_INPUT", "Please enter a valid email.")
		return
	}
	issued, err := common.Auth.RequestPasswordReset(r.Context(), email)
	if err != nil {
		writeServiceError(w, r, "auth.password_forgot", err)
		return
	}
	securitylog.Log(r, "auth.password_reset_requested",
		"issued", issued, "email_domain", analytics.EmailDomain(email))
	httpx.JSON(w, http.StatusOK, map[string]any{
		"ok":               true,
		"expiresInSeconds": int(auth.ResetCodeTTL.Seconds()),
	})
}

// ResetPassword sets a new password with the emailed code and signs the
// user in (every other device is signed out).
func ResetPassword(w http.ResponseWriter, r *http.Request) {
	var body resetPasswordBody
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.Error(w, r, http.StatusBadRequest, "INVALID_BODY", "Invalid request body.")
		return
	}
	if msg := validateNewCredentials(body.Email, body.NewPassword); msg != "" {
		httpx.Error(w, r, http.StatusBadRequest, "INVALID_INPUT", msg)
		return
	}
	code := strings.TrimSpace(body.Code)
	resp, err := common.Auth.ResetPassword(r.Context(), body.Email, code, body.NewPassword)
	if err != nil {
		if errors.Is(err, auth.ErrResetCodeInvalid) {
			securitylog.Log(r, "auth.password_reset_failed",
				"email_domain", analytics.EmailDomain(body.Email))
			httpx.Error(w, r, http.StatusBadRequest, "RESET_CODE_INVALID",
				"That code is wrong or has expired. Check the email or ask for a new code.")
			return
		}
		writeServiceError(w, r, "auth.password_reset", err)
		return
	}
	securitylog.Log(r, "auth.password_reset_succeeded", "account_id", resp.User.ID)
	trackSession(r, "password_reset", resp)
	httpx.JSON(w, http.StatusOK, resp)
}
