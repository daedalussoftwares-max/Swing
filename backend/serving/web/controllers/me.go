package controllers

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"lib/stdid"

	"serving/app/cmd/auth"
	"serving/app/cmd/common"
	"serving/app/pkg/httpx"
	"serving/app/pkg/logx"
	"serving/app/pkg/r2storage"
	"serving/web/middlewares/bearer"
)

type patchMeBody struct {
	Username        *string `json:"username"`
	Name            *string `json:"name"`
	Dob             *string `json:"dob"`
	Gender          *string `json:"gender"`
	Bio             *string `json:"bio"`
	Interests       *string `json:"interests"`
	City            *string `json:"city"`
	Country         *string `json:"country"`
	AvatarURL       *string `json:"avatarUrl"`
	ProfileComplete *bool   `json:"profileComplete"`
}

func Me(w http.ResponseWriter, r *http.Request) {
	accountID, ok := bearer.UserIDFromContext(r.Context())
	if !ok {
		httpx.Error(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Not signed in.")
		return
	}
	u, err := common.Auth.GetMe(r.Context(), accountID)
	if err != nil {
		writeServiceError(w, r, "auth.me", err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"user": u})
}

func PatchMe(w http.ResponseWriter, r *http.Request) {
	accountID, ok := bearer.UserIDFromContext(r.Context())
	if !ok {
		httpx.Error(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Not signed in.")
		return
	}
	var body patchMeBody
	if err := httpx.DecodeJSONLenient(r, &body); err != nil {
		httpx.Error(w, r, http.StatusBadRequest, "INVALID_BODY", "Invalid request body.")
		return
	}
	if body.AvatarURL != nil && common.R2 != nil {
		if err := r2storage.ValidateAvatarURL(*body.AvatarURL, common.R2.PublicBaseURL(), accountID); err != nil {
			if errors.Is(err, r2storage.ErrInvalidAvatarURL) {
				httpx.Error(w, r, http.StatusBadRequest, "INVALID_INPUT", "Invalid avatar URL.")
				return
			}
			writeServiceError(w, r, "auth.patch_me.avatar", err)
			return
		}
		// Profile photos are public: strip location/camera data first.
		if key := common.R2.AvatarKeyFromURL(*body.AvatarURL); key != "" {
			if code, msg := sanitizeUploadedImage(r.Context(), key); code != 0 {
				if code >= http.StatusInternalServerError {
					writeServiceError(w, r, "auth.patch_me.avatar_sanitize", errors.New(msg))
					return
				}
				httpx.Error(w, r, code, "INVALID_INPUT", msg)
				return
			}
		}
	}

	u, err := common.Auth.UpdateProfile(r.Context(), accountID, auth.ProfilePatch{
		Username:        body.Username,
		Name:            body.Name,
		Dob:             body.Dob,
		Gender:          body.Gender,
		Bio:             body.Bio,
		Interests:       body.Interests,
		City:            body.City,
		Country:         body.Country,
		AvatarURL:       body.AvatarURL,
		ProfileComplete: body.ProfileComplete,
	})
	if err != nil {
		writeServiceError(w, r, "auth.patch_me", err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"user": u})
}

func DeleteMe(w http.ResponseWriter, r *http.Request) {
	accountID, ok := bearer.UserIDFromContext(r.Context())
	if !ok {
		httpx.Error(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Not signed in.")
		return
	}
	// Media first: if R2 fails the account stays and the user can retry,
	// instead of leaving photos behind with no account to delete them from.
	if err := purgeAccountMedia(r.Context(), accountID); err != nil {
		logx.ErrorCtx(r.Context(), "account media purge failed", err, append(logx.RequestAttrs(r), "account_id", accountID.String())...)
		httpx.Error(w, r, http.StatusServiceUnavailable, "TRY_AGAIN", "Couldn't delete your photos right now. Please try again in a minute.")
		return
	}
	if err := common.Auth.DeleteAccount(r.Context(), accountID); err != nil {
		writeServiceError(w, r, "auth.delete_me", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// purgeAccountMedia deletes the account's photos, voice notes and stories
// from R2, plus what partners sent into its chats (those chats are deleted
// with the account). No-op when R2 isn't configured.
func purgeAccountMedia(ctx context.Context, accountID stdid.UUID) error {
	if common.R2 == nil {
		return nil
	}
	chatRefs, err := common.Chats.AccountChatRefs(ctx, accountID)
	if err != nil {
		return fmt.Errorf("list chats: %w", err)
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second) // under the 30s server write timeout
	defer cancel()
	n, err := common.R2.PurgeAccountMedia(ctx, accountID, chatRefs)
	if err != nil {
		return err
	}
	logx.InfoCtx(ctx, "account media purged", "account_id", accountID.String(), "objects", n, "chats", len(chatRefs))
	return nil
}

func UsernameAvailable(w http.ResponseWriter, r *http.Request) {
	username := r.PathValue("username")
	available, err := common.Auth.IsUsernameAvailable(r.Context(), username)
	if err != nil {
		writeServiceError(w, r, "auth.username_available", err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"available": available})
}
