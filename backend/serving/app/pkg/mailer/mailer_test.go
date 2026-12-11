package mailer

import (
	"net/mail"
	"strings"
	"testing"
)

func TestBuild(t *testing.T) {
	from := &mail.Address{Name: "Swing", Address: "no-reply@swing.test"}
	to := &mail.Address{Address: "a@b.test"}
	raw := string(build(from, to, Message{Subject: "Your code", Text: "line1\nline2", HTML: "<b>x</b>"}))
	for _, want := range []string{
		"From: \"Swing\" <no-reply@swing.test>\r\n",
		"To: <a@b.test>\r\n",
		"Subject: Your code\r\n",
		"line1\r\nline2",
		"Content-Type: text/html; charset=utf-8",
		"@swing.test>",
	} {
		if !strings.Contains(raw, want) {
			t.Fatalf("missing %q in:\n%s", want, raw)
		}
	}
	if strings.Contains(strings.ReplaceAll(raw, "\r\n", ""), "\n") {
		t.Fatal("bare LF in message")
	}
}

func TestNewSMTPRequiresConfig(t *testing.T) {
	if _, err := NewSMTP(Config{}); err != ErrNotConfigured {
		t.Fatalf("err = %v", err)
	}
	s, err := NewSMTP(Config{Host: "smtp-relay.brevo.com", From: "Swing <x@y.test>"})
	if err != nil || s.cfg.Port != "587" {
		t.Fatalf("s=%v err=%v", s, err)
	}
}
