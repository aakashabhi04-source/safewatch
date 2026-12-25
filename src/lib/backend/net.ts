/**
 * True when an error means the server could not be reached (no connection, DNS, captive portal),
 * as opposed to the server answering with an error. Browsers report this differently:
 * "Failed to fetch" (Chrome), "Load failed" (Safari), "NetworkError when attempting…" (Firefox).
 */
export function isNetworkError(e: unknown): boolean {
  if (!e) return false;
  const err = e as { name?: string; message?: string };
  if (err.name === "AuthRetryableFetchError" || err.name === "FetchError") return true;
  const msg = String(err.message ?? e);
  return /failed to fetch|load failed|networkerror|network request failed|fetch failed|network connection was lost|internet connection appears to be offline/i.test(msg);
}
