import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { decideAccess } from "@/server/auth/access";

export const proxy = auth((request) => {
  const { nextUrl } = request;
  const decision = decideAccess(nextUrl.pathname, Boolean(request.auth));

  if (decision === "unauthorized") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (decision === "redirect-signin") return NextResponse.redirect(new URL("/signin", nextUrl));
  if (decision === "redirect-home") return NextResponse.redirect(new URL("/", nextUrl));
  return NextResponse.next();
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
