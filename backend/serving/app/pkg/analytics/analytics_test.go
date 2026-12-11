package analytics

import (
	"encoding/json"
	"testing"
	"time"
)

func TestParseClientEvent(t *testing.T) {
	ok := ClientEvent{Name: "signup_failed", Props: json.RawMessage(`{"method":"email","reason":"EMAIL_IN_USE","http_status":409}`), Timestamp: time.Now().Format(time.RFC3339)}
	name, props, ts, err := ParseClientEvent(ok)
	if err != nil || name != "signup_failed" || props["reason"] != "EMAIL_IN_USE" || ts == nil {
		t.Fatalf("valid event rejected: %v %v %v", err, props, ts)
	}
	bad := []ClientEvent{
		{Name: "drop_table"},
		{Name: "signup_failed", Props: json.RawMessage(`{"Email":"x"}`)},
		{Name: "signup_failed", Props: json.RawMessage(`{"nested":{"a":1}}`)},
		{Name: "signup_failed", Props: json.RawMessage(`[1,2]`)},
	}
	for _, e := range bad {
		if _, _, _, err := ParseClientEvent(e); err == nil {
			t.Errorf("expected rejection for %s %s", e.Name, e.Props)
		}
	}
	_, _, ts, _ = ParseClientEvent(ClientEvent{Name: "app_opened", Timestamp: "2001-01-01T00:00:00Z"})
	if ts != nil {
		t.Error("implausible timestamp should be dropped")
	}
}

func TestEmailDomain(t *testing.T) {
	if EmailDomain("A@Gmail.COM") != "gmail.com" || EmailDomain("nope") != "" {
		t.Fatal("EmailDomain")
	}
}

func TestCleanDeviceContext(t *testing.T) {
	got := CleanDeviceContext(map[string]string{"timezone": "Asia/Kolkata", "locale": "en-IN", "evil": "x", "device_model": "<script>"})
	if got["timezone"] != "Asia/Kolkata" || got["locale"] != "en-IN" || got["evil"] != "" || got["device_model"] != "" {
		t.Fatalf("CleanDeviceContext = %v", got)
	}
}
