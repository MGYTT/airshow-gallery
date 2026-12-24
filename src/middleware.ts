import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/auth/adminSession";

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Przepuść stronę logowania i API auth bez sprawdzania
  if (
    pathname === "/admin/login" ||
    pathname.startsWith("/api/auth/")
  ) {
    return NextResponse.next();
  }

  // Chroń wszystkie trasy /admin/* — wymagana ważna, podpisana sesja.
  // Samo ustawienie ciasteczka admin_session (np. na "true") nie wystarcza.
  if (pathname.startsWith("/admin")) {
    if (!(await isAdminRequest(req))) {
      const loginUrl = new URL("/admin/login", req.url);
      // Zapamiętaj dokąd chciał trafić użytkownik
      loginUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*"],
};
