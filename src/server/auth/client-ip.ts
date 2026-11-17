const MAX_LENGTH = 64;

/**
 * The client's address as reported by the proxy in front of the app. On Vercel the platform sets
 * `x-forwarded-for` itself, so its first entry is the client. Without a trusted proxy the header can
 * be forged; the per-account limit still holds in that case.
 */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const address = forwarded || headers.get("x-real-ip")?.trim();
  return address ? address.slice(0, MAX_LENGTH) : "unknown";
}
