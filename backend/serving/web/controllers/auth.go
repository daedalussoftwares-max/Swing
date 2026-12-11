package controllers

import (
	"errors"
	"net/http"
	"strings"

	"lib/stdid"

	"serving/app/cmd/auth"
	"serving/app/cmd/common"
	"serving/app/pkg/analytics"
	"serving/app/pkg/httpx"
	"serving/app/pkg/securitylog"
)

// trackSession records the server-side outcome of a successful sign-in.
// Server events are the source of truth; the app only reports UI intent.
func trackSession(r *http.Request, method string, resp auth.AuthResponse) {
	userID, err := stdid.Parse(resp.User.ID)
	if err != nil {
		return
	}
	switch resp.Outcome {
	case "created":
		analytics.Track(r.Context(), "account_created", userID, analytics.Props{
			"method":       method,
			"email_domain": analytics.EmailDomain(resp.User.Email),
		})
	case "password_reset":
		analytics.Track(r.Context(), "password_reset_completed", userID, nil)
		analytics.Track(r.Context(), "login_succeeded", userID, analytics.Props{
			"method":           method,
			"profile_complete": resp.User.ProfileComplete,
		})
	case "linked":
		analytics.Track(r.Context(), "google_account_linked", userID, nil)
		securitylog.Log(r, "auth.google_linked_existing_email", "account_id", resp.User.ID)
		fallthrough
	default:
		analytics.Track(r.Context(), "login_succeeded", userID, analytics.Props{
			"method":           method,
			"profile_complete": resp.User.ProfileComplete,
		})
	}
}

type emailPasswordBody struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type refreshBody struct {
	RefreshToken string `json:"refreshToken"`
}

type googleBody struct {
	IDToken string `json:"idToken"`
}

func Register(w http.ResponseWriter, r *http.Request) {
	var body emailPasswordBody
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.Error(w, r, http.StatusBadRequest, "INVALID_BODY", "Invalid request body.")
		return
	}
	if msg := validateNewCredentials(body.Email, body.Password); msg != "" {
		httpx.Error(w, r, http.StatusBadRequest, "INVALID_INPUT", msg)
		return
	}
	resp, err := common.Auth.Register(r.Context(), body.Email, body.Password)
	if err != nil {
		writeServiceError(w, r, "auth.register", err)
		return
	}
	trackSession(r, "email", resp)
	httpx.JSON(w, http.StatusCreated, resp)
}

func Login(w http.ResponseWriter, r *http.Request) {
	var body emailPasswordBody
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.Error(w, r, http.StatusBadRequest, "INVALID_BODY", "Invalid request body.")
		return
	}
	if msg := validateCredentials(body.Email, body.Password); msg != "" {
		httpx.Error(w, r, http.StatusBadRequest, "INVALID_INPUT", msg)
		return
	}
	resp, err := common.Auth.Login(r.Context(), body.Email, body.Password)
	if err != nil {
		if errors.Is(err, auth.ErrInvalidCredentials) {
			// Wrong password or unknown email (indistinguishable on purpose).
			securitylog.Log(r, "auth.login_failed", "reason", "invalid_credentials",
				"email_domain", analytics.EmailDomain(body.Email))
		}
		writeServiceError(w, r, "auth.login", err)
		return
	}
	trackSession(r, "email", resp)
	httpx.JSON(w, http.StatusOK, resp)
}

func LoginGoogle(w http.ResponseWriter, r *http.Request) {
	var body googleBody
	if err := httpx.DecodeJSON(r, &body); err != nil || strings.TrimSpace(body.IDToken) == "" {
		httpx.Error(w, r, http.StatusBadRequest, "INVALID_BODY", "idToken is required.")
		return
	}
	resp, err := common.Auth.LoginGoogle(r.Context(), body.IDToken)
	if err != nil {
		if errors.Is(err, auth.ErrGoogleTokenInvalid) {
			securitylog.Log(r, "auth.google_token_invalid")
		}
		writeServiceError(w, r, "auth.google", err)
		return
	}
	trackSession(r, "google", resp)
	httpx.JSON(w, http.StatusOK, resp)
}

func Refresh(w http.ResponseWriter, r *http.Request) {
	var body refreshBody
	if err := httpx.DecodeJSON(r, &body); err != nil || body.RefreshToken == "" {
		httpx.Error(w, r, http.StatusBadRequest, "INVALID_BODY", "refreshToken is required.")
		return
	}
	resp, err := common.Auth.Refresh(r.Context(), body.RefreshToken)
	if err != nil {
		if errors.Is(err, auth.ErrInvalidToken) {
			// Expired, revoked or reused after the grace window — the user
			// gets signed out; repeated hits from one source are suspicious.
			securitylog.Log(r, "auth.refresh_rejected")
		}
		writeServiceError(w, r, "auth.refresh", err)
		return
	}
	httpx.JSON(w, http.StatusOK, resp)
}

func Logout(w http.ResponseWriter, r *http.Request) {
	var body refreshBody
	if err := httpx.DecodeJSON(r, &body); err != nil || body.RefreshToken == "" {
		httpx.Error(w, r, http.StatusBadRequest, "INVALID_BODY", "refreshToken is required.")
		return
	}
	_ = common.Auth.Logout(r.Context(), body.RefreshToken)
	w.WriteHeader(http.StatusNoContent)
}

// Limits for new passwords. Login keeps the old 6-char minimum so existing
// accounts can still sign in; bcrypt only accepts up to 72 bytes.
const (
	minNewPasswordLen = 8
	maxPasswordBytes  = 72
)

func validateNewCredentials(email, password string) string {
	if msg := validateCredentials(email, password); msg != "" {
		return msg
	}
	if len(password) < minNewPasswordLen {
		return "Password must be at least 8 characters."
	}
	if len(password) > maxPasswordBytes {
		return "Password must be at most 72 characters."
	}
	return ""
}

func validateCredentials(email, password string) string {
	email = strings.TrimSpace(email)
	if email == "" || !strings.Contains(email, "@") {
		return "Please enter a valid email."
	}
	if len(password) < 6 {
		return "Password must be at least 6 characters."
	}
	return ""
}
