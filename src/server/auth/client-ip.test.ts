import { describe, expect, it } from "vitest";
import { UNKNOWN_CLIENT, clientIp } from "./client-ip";

const forwarded = (value: string): Headers => new Headers({ "x-forwarded-for": value });

describe("clientIp", () => {
  it("ignores client headers when no proxy is trusted", () => {
    expect(clientIp(forwarded("203.0.113.7"), 0)).toBe(UNKNOWN_CLIENT);
    expect(clientIp(new Headers({ "x-real-ip": "203.0.113.7" }), 0)).toBe(UNKNOWN_CLIENT);
    expect(clientIp(new Headers(), 0)).toBe(UNKNOWN_CLIENT);
  });

  it("takes the entry written by the single trusted proxy, not the one the client forged", () => {
    expect(clientIp(forwarded("203.0.113.7"), 1)).toBe("203.0.113.7");
    expect(clientIp(forwarded("1.2.3.4, 203.0.113.7"), 1)).toBe("203.0.113.7");
  });

  it("counts hops from the right when several proxies are trusted", () => {
    expect(clientIp(forwarded("1.2.3.4, 203.0.113.7 , 10.0.0.1"), 2)).toBe("203.0.113.7");
  });

  it("falls back when the chain is shorter than the trusted hops", () => {
    expect(clientIp(forwarded("203.0.113.7"), 2)).toBe(UNKNOWN_CLIENT);
    expect(clientIp(new Headers(), 1)).toBe(UNKNOWN_CLIENT);
  });

  it("falls back when the entry is not an IP address", () => {
    for (const value of ["not-an-ip", "203.0.113.7:4711", "999.1.1.1", " ", "a".repeat(500)]) {
      expect(clientIp(forwarded(value), 1)).toBe(UNKNOWN_CLIENT);
    }
  });

  it("accepts IPv6 and normalizes its case", () => {
    expect(clientIp(forwarded("2001:DB8::1"), 1)).toBe("2001:db8::1");
  });

  it("never trusts x-real-ip", () => {
    expect(clientIp(new Headers({ "x-real-ip": "203.0.113.7" }), 1)).toBe(UNKNOWN_CLIENT);
  });
});
