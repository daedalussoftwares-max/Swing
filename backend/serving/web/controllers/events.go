package controllers

import (
	"net/http"
	"strings"

	"lib/stdid"

	"serving/app/cmd/common"
	"serving/app/pkg/analytics"
	"serving/app/pkg/httpx"
)

// IngestEvents accepts a batch of app analytics events (POST /v1/events).
// Works before sign-in (anonymous id from the X-Anonymous-Id header). When
// a valid access token is present the events are attributed to that user —
// user_id is never taken from the body. Invalid events are skipped, not
// fatal, so one bad event can't lose the batch.
func IngestEvents(w http.ResponseWriter, r *http.Request) {
	var body analytics.ClientBatch
	if err := httpx.DecodeJSONLenient(r, &body); err != nil || len(body.Events) == 0 {
		httpx.Error(w, r, http.StatusBadRequest, "INVALID_BODY", "Invalid events batch.")
		return
	}
	if len(body.Events) > analytics.MaxBatch {
		body.Events = body.Events[:analytics.MaxBatch]
	}

	var userID stdid.UUID
	if h := r.Header.Get("Authorization"); strings.HasPrefix(h, "Bearer ") && common.Tokens != nil {
		if id, err := common.Tokens.ParseAccess(strings.TrimPrefix(h, "Bearer ")); err == nil {
			userID = id
		}
	}

	rc := analytics.FromContext(r.Context())
	device := analytics.CleanDeviceContext(body.Context)
	for k, v := range rc.Device {
		device[k] = v
	}

	events := make([]analytics.Event, 0, len(body.Events))
	for _, e := range body.Events {
		name, props, ts, err := analytics.ParseClientEvent(e)
		if err != nil {
			continue
		}
		session := rc.SessionID
		if s := strings.TrimSpace(e.SessionID); s != "" && len(s) <= 64 {
			session = s
		}
		events = append(events, analytics.Event{
			Name: name, UserID: userID,
			AnonymousID: rc.AnonymousID, SessionID: session,
			Platform: rc.Platform, AppVersion: rc.AppVersion,
			Props: props, Context: device, ClientTS: ts,
		})
	}
	analytics.Ingest(events)
	httpx.JSON(w, http.StatusAccepted, map[string]any{"accepted": len(events)})
}
