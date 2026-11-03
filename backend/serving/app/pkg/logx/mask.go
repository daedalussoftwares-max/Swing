package logx

import "regexp"

// PII masking, applied to every final rendered log message (not to
// structured extra fields — never put PII in those). Order matters.
type maskRule struct {
	re   *regexp.Regexp
	repl string
}

var maskRules = []maskRule{
	// 1. base64 image blobs (jpeg/png): data URIs and raw JPEG/PNG base64.
	{regexp.MustCompile(`data:image/(?:jpeg|jpg|png);base64,[A-Za-z0-9+/=]+`), `[REDACTED_IMAGE]`},
	{regexp.MustCompile(`(?:/9j/|iVBORw0KGgo)[A-Za-z0-9+/=]{16,}`), `[REDACTED_IMAGE]`},
	// 2. Email: keep the first character and the domain.
	{regexp.MustCompile(`\b([A-Za-z0-9])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b`), `${1}***@${2}`},
	// 3. PAN (ABCDE1234F): fully redacted.
	{regexp.MustCompile(`\b[A-Z]{5}[0-9]{4}[A-Z]\b`), `[REDACTED_PAN]`},
	// 4. Voter EPIC (ABC1234567): fully redacted.
	{regexp.MustCompile(`\b[A-Z]{3}[0-9]{7}\b`), `[REDACTED_EPIC]`},
	// 5. Aadhaar (12 digits, optional space/dash groups): last 4 only.
	{regexp.MustCompile(`\b\d{4}[ -]?\d{4}[ -]?(\d{4})\b`), `XXXX-XXXX-${1}`},
	// 6. Mobile (10 digits, optional +91): last 4 only.
	{regexp.MustCompile(`(?:\+91[ -]?)?\b\d{6}(\d{4})\b`), `XXXXXX${1}`},
}

// Mask applies the PII rules in order. If masking panics for any reason
// the original message is returned — a log line is never dropped.
func Mask(msg string) (out string) {
	out = msg
	defer func() {
		if recover() != nil {
			out = msg
		}
	}()
	s := msg
	for _, r := range maskRules {
		s = r.re.ReplaceAllString(s, r.repl)
	}
	return s
}
