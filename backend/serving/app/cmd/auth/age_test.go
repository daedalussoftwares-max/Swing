package auth

import (
	"errors"
	"testing"
	"time"
)

func TestValidateDob(t *testing.T) {
	now := time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC)
	d := func(s string) time.Time {
		v, err := time.Parse("2006-01-02", s)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	cases := []struct {
		dob  string
		want error
	}{
		{"2013-12-20", nil},         // 13 today
		{"2013-12-21", ErrUnderage}, // 13 tomorrow
		{"2016-06-01", ErrUnderage}, // 10
		{"2008-12-21", nil},         // 17
		{"1990-01-15", nil},
		{"2027-01-01", ErrInvalidInput}, // future
		{"1890-01-01", ErrInvalidInput}, // > 120
		{"2012-02-29", nil},             // leap-day birthday, 14 by now
	}
	for _, c := range cases {
		if got := ValidateDob(d(c.dob), now); !errors.Is(got, c.want) && !(got == nil && c.want == nil) {
			t.Errorf("ValidateDob(%s) = %v, want %v", c.dob, got, c.want)
		}
	}
}
