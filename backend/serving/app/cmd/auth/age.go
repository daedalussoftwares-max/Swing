package auth

import "time"

// MinAge is the youngest a Swing user may be (Terms: 13+, under 18 with a
// parent's permission; under 13 would fall under Play's Families policy).
const MinAge = 13

// maxAge rejects obviously wrong dates of birth (e.g. year typos).
const maxAge = 120

// AgeOn returns the age in whole years on day `on` of someone born on dob.
// Both are compared as calendar dates; someone born on 29 Feb turns a year
// older on 1 Mar in non-leap years.
func AgeOn(dob, on time.Time) int {
	y1, m1, d1 := dob.Date()
	y2, m2, d2 := on.Date()
	age := y2 - y1
	if m2 < m1 || (m2 == m1 && d2 < d1) {
		age--
	}
	return age
}

// ValidateDob returns ErrUnderage for anyone under MinAge on `now`, and
// ErrInvalidInput for dates in the future or impossibly long ago.
func ValidateDob(dob, now time.Time) error {
	age := AgeOn(dob, now)
	if dob.After(now) || age > maxAge {
		return ErrInvalidInput
	}
	if age < MinAge {
		return ErrUnderage
	}
	return nil
}
