import { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_SECRET_MIN_LENGTH,
  ADMIN_SESSION_TTL_SECONDS,
  createAdminSessionToken,
  getAdminSessionSecret,
  timingSafeEqualString,
} from "@/lib/auth/adminSession";
import { adminLoginRateLimiter } from "@/lib/auth/loginRateLimit";

function clientKey(req: NextRequest): string {
  // Na Vercel x-forwarded-for ustawia platforma; pierwszy adres to klient.
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

export async function POST(req: NextRequest) {
  const key = clientKey(req);

  const limit = adminLoginRateLimiter.check(key);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Za dużo nieudanych prób logowania. Spróbuj ponownie później." },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSeconds) },
      }
    );
  }

  let pin: unknown;
  try {
    ({ pin } = await req.json());
  } catch {
    return NextResponse.json({ error: "Nieprawidłowe dane logowania" }, { status: 400 });
  }

  // PIN sprawdzany TYLKO po stronie serwera — nigdy nie trafia do klienta
  const correctPin = process.env.ADMIN_PIN;
  if (!correctPin) {
    return NextResponse.json(
      { error: "ADMIN_PIN nie jest ustawiony w zmiennych środowiskowych" },
      { status: 500 }
    );
  }

  // Bez sekretu sesji logowanie jest niedostępne (fail closed) — nie
  // wydajemy żadnego słabszego ciasteczka zastępczego.
  const sessionSecret = getAdminSessionSecret();
  if (!sessionSecret) {
    return NextResponse.json(
      {
        error:
          `ADMIN_SESSION_SECRET nie jest ustawiony albo jest za krótki ` +
          `(minimum ${ADMIN_SESSION_SECRET_MIN_LENGTH} znaków) w zmiennych środowiskowych`,
      },
      { status: 500 }
    );
  }

  const pinMatches =
    typeof pin === "string" && (await timingSafeEqualString(pin, correctPin));
  if (!pinMatches) {
    adminLoginRateLimiter.recordFailure(key);
    return NextResponse.json({ error: "Nieprawidłowy PIN" }, { status: 401 });
  }

  const token = await createAdminSessionToken(sessionSecret);
  if (!token) {
    return NextResponse.json(
      { error: "Nie udało się utworzyć sesji administratora" },
      { status: 500 }
    );
  }

  adminLoginRateLimiter.recordSuccess(key);

  const res = NextResponse.json({ ok: true });

  // Podpisany token sesji w httpOnly cookie — niedostępny z JS,
  // a podrobienie wartości bez sekretu serwera jest niemożliwe.
  res.cookies.set(ADMIN_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: ADMIN_SESSION_TTL_SECONDS, // 8 godzin
    path: "/",
  });

  return res;
}
