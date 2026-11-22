export type AccessDecision = "allow" | "redirect-signin" | "redirect-home" | "unauthorized";

// Pages for visitors without a session; a signed-in user is sent home from them.
const PUBLIC_PAGES = ["/signin", "/signup"];
const AUTH_API_PREFIX = "/api/auth";
// Authenticated by the personal access token inside the route, not by the session cookie.
const MCP_PATH = "/api/mcp";

function isPathOrChild(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

export function decideAccess(pathname: string, isAuthenticated: boolean): AccessDecision {
  if (isPathOrChild(pathname, AUTH_API_PREFIX) || pathname === MCP_PATH) return "allow";
  if (PUBLIC_PAGES.includes(pathname)) return isAuthenticated ? "redirect-home" : "allow";
  if (isAuthenticated) return "allow";
  return isPathOrChild(pathname, "/api") ? "unauthorized" : "redirect-signin";
}
