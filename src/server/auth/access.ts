export type AccessDecision = "allow" | "redirect-signin" | "redirect-home" | "unauthorized";

const SIGN_IN_PATH = "/signin";
const AUTH_API_PREFIX = "/api/auth";

function isPathOrChild(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

export function decideAccess(pathname: string, isAuthenticated: boolean): AccessDecision {
  if (isPathOrChild(pathname, AUTH_API_PREFIX)) return "allow";
  if (pathname === SIGN_IN_PATH) return isAuthenticated ? "redirect-home" : "allow";
  if (isAuthenticated) return "allow";
  return isPathOrChild(pathname, "/api") ? "unauthorized" : "redirect-signin";
}
