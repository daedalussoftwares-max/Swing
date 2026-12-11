package auth

import (
	"testing"
	"time"

	"lib/stdid"
)

func TestResetCodeFormatAndHash(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 200; i++ {
		c, err := newResetCode()
		if err != nil || len(c) != 6 {
			t.Fatalf("code %q err %v", c, err)
		}
		for _, r := range c {
			if r < '0' || r > '9' {
				t.Fatalf("non-digit code %q", c)
			}
		}
		seen[c] = true
	}
	if len(seen) < 150 {
		t.Fatalf("codes not random enough: %d unique of 200", len(seen))
	}

	s := &Service{tokens: NewTokenService("secret-a", time.Minute, time.Hour)}
	s2 := &Service{tokens: NewTokenService("secret-b", time.Minute, time.Hour)}
	a, _ := stdid.New()
	b, _ := stdid.New()
	h := s.resetCodeHash(a, "123456")
	if h != s.resetCodeHash(a, "123456") {
		t.Fatal("hash not stable")
	}
	if h == s.resetCodeHash(b, "123456") || h == s.resetCodeHash(a, "123457") || h == s2.resetCodeHash(a, "123456") {
		t.Fatal("hash must depend on account, code and secret")
	}
}
