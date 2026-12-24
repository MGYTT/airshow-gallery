// Podpisana sesja administratora.
//
// Token ma format: v1.<exp>.<podpis>
//   exp    — czas wygaśnięcia (sekundy Unix),
//   podpis — base64url(HMAC-SHA256(sekret, "v1.admin.<exp>")).
//
// Sekret pochodzi wyłącznie ze zmiennej serwerowej ADMIN_SESSION_SECRET.
// Bez niego (albo przy zbyt krótkim) sesji nie da się utworzyć ani
// zweryfikować — admin jest wtedy niedostępny (fail closed), bez żadnego
// słabego fallbacku.
//
// Kod używa wyłącznie Web Crypto, więc działa tak samo w middleware
// (edge runtime) i w route handlerach (Node). Nie importować tu node:crypto.

export const ADMIN_SESSION_COOKIE = "admin_session";
export const ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 8; // 8 godzin
export const ADMIN_SESSION_SECRET_MIN_LENGTH = 32;

const TOKEN_VERSION = "v1";
const TOKEN_SUBJECT = "admin";
// Tolerancja na rozjazd zegarów przy sprawdzaniu, czy token nie jest
// „z przyszłości” dalej niż jedna sesja.
const CLOCK_SKEW_SECONDS = 60;

function isUsableSecret(secret: string | undefined | null): secret is string {
  return typeof secret === "string" && secret.length >= ADMIN_SESSION_SECRET_MIN_LENGTH;
}

export function getAdminSessionSecret(): string | null {
  const secret = process.env.ADMIN_SESSION_SECRET;
  return isUsableSecret(secret) ? secret : null;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

async function hmacSha256(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message)
  );
  return new Uint8Array(signature);
}

/** Porównanie w stałym czasie (długości mogą się różnić). */
export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  const length = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < length; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Porównanie napisów w stałym czasie — przez skróty SHA-256, żeby czas
 * nie zależał od długości ani wspólnego prefiksu (np. przy sprawdzaniu PIN-u).
 */
export async function timingSafeEqualString(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  return timingSafeEqualBytes(new Uint8Array(digestA), new Uint8Array(digestB));
}

export async function createAdminSessionToken(
  secret: string | undefined | null,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): Promise<string | null> {
  if (!isUsableSecret(secret)) return null;
  const exp = nowSeconds + ADMIN_SESSION_TTL_SECONDS;
  const signature = await hmacSha256(secret, `${TOKEN_VERSION}.${TOKEN_SUBJECT}.${exp}`);
  return `${TOKEN_VERSION}.${exp}.${base64UrlEncode(signature)}`;
}

export async function verifyAdminSessionToken(
  token: string | undefined | null,
  secret: string | undefined | null,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): Promise<boolean> {
  if (!isUsableSecret(secret) || !token) return false;

  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== TOKEN_VERSION) return false;

  const exp = Number(parts[1]);
  if (!Number.isInteger(exp) || String(exp) !== parts[1]) return false;
  if (exp <= nowSeconds) return false; // wygasła
  if (exp > nowSeconds + ADMIN_SESSION_TTL_SECONDS + CLOCK_SKEW_SECONDS) return false;

  const provided = base64UrlDecode(parts[2]);
  if (!provided) return false;

  const expected = await hmacSha256(secret, `${TOKEN_VERSION}.${TOKEN_SUBJECT}.${exp}`);
  return timingSafeEqualBytes(provided, expected);
}

interface CookieReader {
  cookies: { get(name: string): { value: string } | undefined };
}

/** Czy żądanie niesie ważną, podpisaną sesję administratora. */
export async function isAdminRequest(req: CookieReader): Promise<boolean> {
  const token = req.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  return verifyAdminSessionToken(token, getAdminSessionSecret());
}
