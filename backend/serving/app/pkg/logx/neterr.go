package logx

import (
	"context"
	"errors"
	"io"
	"net"
	"os"
	"strings"
	"syscall"
)

// IsNetworkError reports whether err is a transient connectivity failure
// (DNS lookup, connection refused/reset, timeout, dropped connection) rather
// than a bug. These recover on their own once the network is back, so they
// are logged as one-line warnings instead of errors with stack traces.
func IsNetworkError(err error) bool {
	if err == nil || errors.Is(err, context.Canceled) {
		return false
	}
	var dnsErr *net.DNSError
	var opErr *net.OpError
	if errors.As(err, &dnsErr) || errors.As(err, &opErr) {
		return true
	}
	if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) ||
		errors.Is(err, os.ErrDeadlineExceeded) ||
		errors.Is(err, syscall.ECONNRESET) || errors.Is(err, syscall.ECONNREFUSED) ||
		errors.Is(err, syscall.ECONNABORTED) || errors.Is(err, syscall.EPIPE) ||
		errors.Is(err, syscall.ETIMEDOUT) || errors.Is(err, syscall.ENETUNREACH) ||
		errors.Is(err, syscall.EHOSTUNREACH) {
		return true
	}
	// Drivers sometimes flatten the cause into a string.
	msg := err.Error()
	for _, s := range []string{
		"no such host", "connection reset by peer", "connection refused",
		"broken pipe", "i/o timeout", "network is unreachable",
	} {
		if strings.Contains(msg, s) {
			return true
		}
	}
	return false
}
