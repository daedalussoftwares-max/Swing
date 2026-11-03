package sideeffects

import (
	"context"
	"fmt"
	"strings"
	"time"

	"lib/stdid"

	"serving/app/cmd/chats"
	"serving/app/cmd/notifications"
	"serving/app/cmd/planes"
	"serving/app/cmd/push"
	"serving/app/pkg/background"
	"serving/app/pkg/logx"
	"serving/app/pkg/realtime"
)

const pushTimeout = 15 * time.Second

// PlaneSink wires plane lifecycle events to notifications, chat seeding
// and mobile push.
type PlaneSink struct {
	Notifications *notifications.Service
	Chats         *chats.Service
	Hub           *realtime.Hub
	Push          push.Pusher
}

func (p *PlaneSink) PlaneDelivered(
	ctx context.Context,
	recipientID stdid.UUID,
	senderName, planeID, preview string,
) error {
	p.pushAsync(ctx, recipientID, push.Notification{
		Title: "You have a new paper plane",
		Body:  pushPreview(preview, "Someone sent you a note. Open Swing to read it."),
		Data: map[string]string{
			"type":    "plane_received",
			"planeId": planeID,
		},
	})
	if p.Notifications == nil {
		return nil
	}
	title := fmt.Sprintf("New paper plane from %s", senderName)
	_, err := p.Notifications.Create(
		ctx,
		recipientID,
		notifications.KindPlaneReceived,
		title,
		preview,
		senderName,
		fmt.Sprintf("/plane/%s", planeID),
	)
	if err != nil {
		return err
	}
	if p.Hub != nil {
		p.Hub.BroadcastToUser(recipientID, "plane.inbox.updated", map[string]string{
			"planeId": planeID,
		})
	}
	return nil
}

func (p *PlaneSink) PlaneAccepted(
	ctx context.Context,
	senderID, recipientID stdid.UUID,
	accepterName, planeID, chatID, planeMessage string,
	sentAt time.Time,
) error {
	chatUUID, err := stdid.Parse(chatID)
	if err != nil {
		return err
	}
	if p.Chats != nil {
		if err := p.Chats.SeedPlaneMessage(ctx, chatUUID, senderID, planeMessage, sentAt); err != nil {
			return err
		}
		_ = p.Chats.MarkRead(ctx, recipientID, chatUUID, 0)
	}
	name := strings.TrimSpace(accepterName)
	if name == "" {
		name = "Someone"
	}
	p.pushAsync(ctx, senderID, push.Notification{
		Title: fmt.Sprintf("%s caught your plane", name),
		Body:  "Your chat is open. Say hello.",
		Data: map[string]string{
			"type":    "plane_accepted",
			"planeId": planeID,
			"chatId":  chatID,
		},
		ThreadID: chatID,
	})
	if p.Notifications != nil {
		title := fmt.Sprintf("%s caught your plane", accepterName)
		_, err := p.Notifications.Create(
			ctx,
			senderID,
			notifications.KindPlaneAccepted,
			title,
			"Your chat is open. Say hello.",
			accepterName,
			fmt.Sprintf("/chat/%s", chatID),
		)
		return err
	}
	return nil
}

// PlanesRefilled tells the user their planes are back: a realtime event so an
// open app updates its balance at once, and a push when the app isn't open.
func (p *PlaneSink) PlanesRefilled(ctx context.Context, accountID stdid.UUID, amount int) error {
	if p.Hub != nil {
		p.Hub.BroadcastToUser(accountID, "planes.refilled", map[string]int{"amount": amount})
	}
	p.pushAsync(ctx, accountID, push.Notification{
		Title: "Your planes are back",
		Body:  fmt.Sprintf("You have %d new planes. Write a note and send it off.", amount),
		Data: map[string]string{
			"type": "planes_refilled",
		},
	})
	return nil
}

// pushAsync sends a push off the request path, only when the user's app
// is not in the foreground (the WebSocket covers foreground delivery).
func (p *PlaneSink) pushAsync(_ context.Context, userID stdid.UUID, n push.Notification) {
	if p.Push == nil || userID.IsZero() {
		return
	}
	if p.Hub != nil && p.Hub.IsForeground(userID) {
		return
	}
	// Bounded worker pool (panics are recovered there); the job context is
	// detached from the dispatcher/request and only cancelled if shutdown
	// times out.
	background.Submit("push.plane", func(bg context.Context) {
		ctx, cancel := context.WithTimeout(bg, pushTimeout)
		defer cancel()
		if err := p.Push.Notify(ctx, userID, n); err != nil {
			logx.WarnCtx(ctx, "push: plane notification failed", "type", n.Data["type"], "err", err.Error())
		}
	})
}

func pushPreview(s, fallback string) string {
	s = strings.Join(strings.Fields(s), " ")
	if s == "" {
		return fallback
	}
	r := []rune(s)
	if len(r) > 120 {
		return string(r[:119]) + "…"
	}
	return s
}

func NewPlaneSink(
	n *notifications.Service,
	c *chats.Service,
	hub *realtime.Hub,
	pusher push.Pusher,
) planes.EventSink {
	if pusher == nil {
		pusher = push.Noop{}
	}
	return &PlaneSink{Notifications: n, Chats: c, Hub: hub, Push: pusher}
}
