/**
 * PII masking for every final rendered log message (same rules and order
 * as the Go backend's logx). Structured extra fields are NOT masked —
 * never put PII in them.
 */

const RULES: [RegExp, string][] = [
  // 1. base64 image blobs (jpeg/png): data URIs and raw JPEG/PNG base64.
  [/data:image\/(?:jpeg|jpg|png);base64,[A-Za-z0-9+/=]+/g, '[REDACTED_IMAGE]'],
  [/(?:\/9j\/|iVBORw0KGgo)[A-Za-z0-9+/=]{16,}/g, '[REDACTED_IMAGE]'],
  // 2. Email: keep the first character and the domain.
  [/\b([A-Za-z0-9])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, '$1***@$2'],
  // 3. PAN (ABCDE1234F): fully redacted.
  [/\b[A-Z]{5}[0-9]{4}[A-Z]\b/g, '[REDACTED_PAN]'],
  // 4. Voter EPIC (ABC1234567): fully redacted.
  [/\b[A-Z]{3}[0-9]{7}\b/g, '[REDACTED_EPIC]'],
  // 5. Aadhaar (12 digits, optional space/dash groups): last 4 only.
  [/\b\d{4}[ -]?\d{4}[ -]?(\d{4})\b/g, 'XXXX-XXXX-$1'],
  // 6. Mobile (10 digits, optional +91): last 4 only.
  [/(?:\+91[ -]?)?\b\d{6}(\d{4})\b/g, 'XXXXXX$1'],
];

/** Applies the rules in order; on any failure returns the original text. */
export function maskPII(message: string): string {
  try {
    let out = message;
    for (const [re, repl] of RULES) out = out.replace(re, repl);
    return out;
  } catch {
    return message;
  }
}
