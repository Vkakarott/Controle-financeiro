import { describe, expect, it } from "vitest";
import { decideAccess } from "./access";

describe("decideAccess", () => {
  it("redirects anonymous visitors of protected pages to sign-in", () => {
    expect(decideAccess("/", false)).toBe("redirect-signin");
    expect(decideAccess("/historico", false)).toBe("redirect-signin");
  });

  it("answers 401 to anonymous API calls", () => {
    expect(decideAccess("/api/changes", false)).toBe("unauthorized");
  });

  it("lets anonymous visitors reach sign-in and the auth endpoints", () => {
    expect(decideAccess("/signin", false)).toBe("allow");
    expect(decideAccess("/api/auth/callback/credentials", false)).toBe("allow");
  });

  it("does not treat look-alike paths as public", () => {
    expect(decideAccess("/api/authx", false)).toBe("unauthorized");
    expect(decideAccess("/signin-admin", false)).toBe("redirect-signin");
  });

  it("sends signed-in users away from sign-in and allows everything else", () => {
    expect(decideAccess("/signin", true)).toBe("redirect-home");
    expect(decideAccess("/", true)).toBe("allow");
    expect(decideAccess("/api/changes", true)).toBe("allow");
  });
});
