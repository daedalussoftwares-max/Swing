/**
 * The server sends "seconds until the next plane refill" measured on its own
 * clock. Convert it to a local timestamp the moment the response arrives, so
 * the countdown is right even when the phone's clock is wrong.
 */
export function refillAtFromSeconds(seconds: unknown): number | undefined {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return undefined;
  }
  return Date.now() + seconds * 1000;
}
