package mailer

import (
	"fmt"
	"html"
	"time"
)

// PasswordResetMessage is the "here is your code" email.
func PasswordResetMessage(to, code string, ttl time.Duration) Message {
	mins := int(ttl.Minutes())
	text := fmt.Sprintf(`Your Swing password reset code is: %s

Enter it in the app within %d minutes to choose a new password.

If you didn't ask for this, you can ignore this email. Your password stays the same.

- Swing`, code, mins)
	htmlBody := fmt.Sprintf(`<!doctype html><html><body style="margin:0;padding:24px;background:#f5f5f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1d1d1f">
<div style="max-width:420px;margin:0 auto;background:#fff;border-radius:16px;padding:28px">
<p style="margin:0 0 8px;font-size:17px;font-weight:600">Reset your Swing password</p>
<p style="margin:0 0 20px;font-size:15px;color:#6e6e73">Enter this code in the app within %d minutes.</p>
<p style="margin:0 0 20px;font-size:32px;font-weight:700;letter-spacing:8px">%s</p>
<p style="margin:0;font-size:13px;color:#6e6e73">If you didn't ask for this, ignore this email. Your password stays the same.</p>
</div></body></html>`, mins, html.EscapeString(code))
	return Message{
		To:      to,
		Subject: "Your Swing password reset code",
		Text:    text,
		HTML:    htmlBody,
	}
}
