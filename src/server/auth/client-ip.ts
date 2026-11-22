import { isIP } from "node:net";

/** One shared key for every client whose address cannot be established. */
export const UNKNOWN_CLIENT = "unknown";

/**
 * The client's address for the per-address sign-in limit.
 *
 * `x-forwarded-for` is whatever the client sent unless a proxy we trust wrote it, so by default
 * (`trustedProxyHops` = 0) it is ignored and every client shares `UNKNOWN_CLIENT`. With N trusted
 * proxies in front of the app, each one appends the address it received the request from, so the
 * client is the Nth entry counting from the right; anything to the left of it is client-supplied.
 * An entry that is missing or is not an IP address also falls back to `UNKNOWN_CLIENT`.
 */
export function clientIp(headers: Headers, trustedProxyHops: number): string {
  if (trustedProxyHops < 1) return UNKNOWN_CLIENT;

  const chain = (headers.get("x-forwarded-for") ?? "").split(",").map((entry) => entry.trim());
  const candidate = chain[chain.length - trustedProxyHops];
  return candidate && isIP(candidate) !== 0 ? candidate.toLowerCase() : UNKNOWN_CLIENT;
}
