package planes

import (
	"fmt"
	"time"
)

// Plane economy:
//   - a new account starts with InitialPlaneBalance planes;
//   - when the balance reaches 0, planes_empty_at is stamped and, RefillDelay
//     later, RefillAmount planes are granted — once, they don't accumulate;
//   - a plane nobody catches before it expires is refunded (+1) without
//     touching the timer.
//
// Refills are lazy: nothing runs on a timer. Reads compute the balance with
// RefilledBalanceSQL; a spend applies the same rule and persists it. All
// times are the database's clock, so devices with a wrong clock can't cheat
// or drift; clients get a relative "seconds until refill".
const (
	InitialPlaneBalance = 3
	RefillAmount        = 2
	RefillDelay         = 24 * time.Hour
)

var refillDelaySeconds = int64(RefillDelay / time.Second)

// refillDueSQL: the timer is running and has elapsed.
func refillDueSQL(emptyAt string) string {
	return fmt.Sprintf("(%[1]s IS NOT NULL AND %[1]s <= NOW() - make_interval(secs => %[2]d))", emptyAt, refillDelaySeconds)
}

// RefilledBalanceSQL is the balance including a due refill.
func RefilledBalanceSQL(bal, emptyAt string) string {
	return fmt.Sprintf("(CASE WHEN %s THEN %s + %d ELSE %s END)", refillDueSQL(emptyAt), bal, RefillAmount, bal)
}

// pendingEmptyAtSQL is the timer after applying a due refill (consumed → NULL).
func pendingEmptyAtSQL(emptyAt string) string {
	return fmt.Sprintf("(CASE WHEN %s THEN NULL ELSE %s END)", refillDueSQL(emptyAt), emptyAt)
}

// SpendEmptyAtSQL is the timer after spending one plane: it starts when the
// balance reaches 0 (an already running timer is kept, e.g. after a refund).
func SpendEmptyAtSQL(bal, emptyAt string) string {
	return fmt.Sprintf("(CASE WHEN %s - 1 <= 0 THEN COALESCE(%s, NOW()) ELSE %s END)",
		RefilledBalanceSQL(bal, emptyAt), pendingEmptyAtSQL(emptyAt), pendingEmptyAtSQL(emptyAt))
}

// RefillInSecondsSQL is seconds until the pending refill (NULL if none),
// computed on the server clock.
func RefillInSecondsSQL(emptyAt string) string {
	return fmt.Sprintf(
		"(CASE WHEN %[1]s IS NULL OR %[2]s THEN NULL ELSE GREATEST(0, CEIL(EXTRACT(EPOCH FROM (%[1]s + make_interval(secs => %[3]d) - NOW()))))::int END)",
		emptyAt, refillDueSQL(emptyAt), refillDelaySeconds,
	)
}
