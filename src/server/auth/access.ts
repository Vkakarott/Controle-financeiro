export type AccessDecision = "allow" | "redirect-signin" | "redirect-home" | "unauthorized";

const SIGN_IN_PATH = "/signin";
const AUTH_API_PREFIX = "/api/auth";
// Authenticated by the personal access token inside the route, not by the session cookie.
const MCP_PATH = "/api/mcp";

function isPathOrChild(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

export function decideAccess(pathname: string, isAuthenticated: boolean): AccessDecision {
  if (isPathOrChild(pathname, AUTH_API_PREFIX) || pathname === MCP_PATH) return "allow";
  if (pathname === SIGN_IN_PATH) return isAuthenticated ? "redirect-home" : "allow";
  if (isAuthenticated) return "allow";
  return isPathOrChild(pathname, "/api") ? "unauthorized" : "redirect-signin";
}
