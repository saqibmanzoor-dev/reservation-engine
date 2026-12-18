import { NextResponse, type NextRequest } from "next/server";
import {
  SESSION_COOKIE_NAME,
  getSessionCookieOptions,
  verifySessionToken,
} from "@/lib/session";

/**
 * Defense-in-depth Layer 1 (Next.js 16 Proxy).
 *
 * Proxy provides fast redirects for protected route trees, while every
 * Server Component, Server Action, and Route Handler MUST still enforce
 * `getSession()` / `requireRole()` independently.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;

  const isDashboardRoute =
    pathname === "/dashboard" || pathname.startsWith("/dashboard/");
  const isCheckoutRoute =
    pathname === "/checkout" || pathname.startsWith("/checkout/");
  const isReservationsRoute =
    pathname === "/reservations" || pathname.startsWith("/reservations/");

  if (!isDashboardRoute && !isCheckoutRoute && !isReservationsRoute) {
    return NextResponse.next();
  }

  if (!session) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);

    const response = NextResponse.redirect(loginUrl);
    if (token) {
      // Clear expired or tampered cookie so the client starts fresh.
      response.cookies.set(SESSION_COOKIE_NAME, "", getSessionCookieOptions(0));
    }
    return response;
  }

  if (isDashboardRoute && session.role !== "ORGANIZER") {
    const homeUrl = new URL("/", request.url);
    homeUrl.searchParams.set("error", "unauthorized");
    return NextResponse.redirect(homeUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/checkout/:path*",
    "/reservations/:path*",
  ],
};
