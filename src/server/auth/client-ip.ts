import { isIP } from "node:net";

/** What clientIp answers when the address cannot be established. It is not an address: limits per address must not count it. */
export const UNKNOWN_CLIENT = "unknown";

let warned = false;

/**
 * Says once per process, in the log, that requests are arriving without a known address. Callers
 * use it when they have to skip or loosen a per-address limit because of that.
 */
export function warnUnknownAddress(log: { warn: (message: string) => void }): void {
  if (warned) return;
  warned = true;
  log.warn("Client address unknown: per-address limits are relaxed. Behind a proxy, set TRUSTED_PROXY_HOPS.");
}

/** For tests. */
export function resetUnknownAddressWarning(): void {
  warned = false;
}

/**
 * The client's address for the per-address sign-in limit.
 *
 * `x-forwarded-for` is whatever the client sent unless a proxy we trust wrote it, so by default
 * (`trustedProxyHops` = 0) it is ignored and the answer is `UNKNOWN_CLIENT`. With N trusted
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
