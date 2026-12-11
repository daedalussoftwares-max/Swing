package moderation

import "testing"

func TestNotifyText(t *testing.T) {
	if got := notifyText(1, "fake_profile"); got != "1 new report (fake profile). Review it in the reports table." {
		t.Fatal(got)
	}
	if got := notifyText(3, "harassment, spam"); got != "3 new reports (harassment, spam). Review them in the reports table." {
		t.Fatal(got)
	}
}

func TestNewServiceNormalizesAdmins(t *testing.T) {
	s := NewService(nil, nil, nil, []string{" A@X.com ", "", "b@y.com"})
	if len(s.adminEmails) != 2 || s.adminEmails[0] != "a@x.com" {
		t.Fatalf("%v", s.adminEmails)
	}
}
