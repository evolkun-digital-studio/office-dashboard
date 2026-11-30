import { NextResponse, type NextRequest } from "next/server";
import { verifySessionCookieEdge } from "@/lib/session-edge";
import { SESSION_COOKIE } from "@/lib/constants";

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const cookie = req.cookies.get(SESSION_COOKIE)?.value;
  const session = cookie ? await verifySessionCookieEdge(cookie) : null;

  const toLogin = () => {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    const res = NextResponse.redirect(url);
    if (cookie) res.cookies.delete(SESSION_COOKIE);
    return res;
  };
  const home = (role: "admin" | "employee" | "client") => {
    const url = req.nextUrl.clone();
    url.pathname = role === "admin" ? "/admin" : role === "client" ? "/client" : "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  };

  if (pathname.startsWith("/admin")) {
    if (!session?.role) return toLogin();
    if (session.role !== "admin") return home(session.role);
  }

  if (pathname.startsWith("/dashboard")) {
    if (!session?.role) return toLogin();
    if (session.role !== "employee") return home(session.role);
  }

  if (pathname.startsWith("/client")) {
    if (!session?.role) return toLogin();
    if (session.role !== "client") return home(session.role);
  }

  if (pathname === "/") {
    return session?.role ? home(session.role) : toLogin();
  }

  if (pathname === "/login" && session?.role && !req.nextUrl.searchParams.has("reason")) {
    return home(session.role);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/login", "/admin/:path*", "/dashboard/:path*", "/client/:path*"],
};
