import { describe, expect, it } from "vitest";
import { clientIp } from "./client-ip";

describe("clientIp", () => {
  it("takes the first address of x-forwarded-for", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": " 203.0.113.7 , 10.0.0.1" }))).toBe("203.0.113.7");
  });

  it("falls back to x-real-ip", () => {
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
  });

  it("answers 'unknown' without either header or with an empty one", () => {
    expect(clientIp(new Headers())).toBe("unknown");
    expect(clientIp(new Headers({ "x-forwarded-for": " " }))).toBe("unknown");
  });

  it("caps the length so a forged header cannot create huge keys", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "a".repeat(500) }))).toHaveLength(64);
  });
});
