// Limit nieudanych prób logowania administratora.
//
// Czysta, testowalna logika: okno czasowe liczone od pierwszej nieudanej
// próby, po przekroczeniu limitu kolejne próby są odrzucane do końca okna.
// Udane logowanie czyści licznik dla danego klucza (IP).
//
// Uwaga: stan trzymany jest w pamięci procesu. Na Vercel każda instancja
// funkcji ma własny licznik, więc limit jest przybliżony — spowalnia
// zgadywanie PIN-u, ale nie zastępuje podpisanego tokenu sesji ani
// długiego PIN-u.

export interface LoginRateLimiterOptions {
  maxFailures: number;
  windowMs: number;
}

export interface LoginRateLimitStatus {
  allowed: boolean;
  retryAfterSeconds: number;
}

interface Entry {
  failures: number;
  windowStartMs: number;
}

export function createLoginRateLimiter(options: LoginRateLimiterOptions) {
  const entries = new Map<string, Entry>();

  function prune(nowMs: number) {
    for (const [key, entry] of entries) {
      if (nowMs - entry.windowStartMs >= options.windowMs) entries.delete(key);
    }
  }

  return {
    check(key: string, nowMs: number = Date.now()): LoginRateLimitStatus {
      prune(nowMs);
      const entry = entries.get(key);
      if (!entry || entry.failures < options.maxFailures) {
        return { allowed: true, retryAfterSeconds: 0 };
      }
      const retryAfterMs = entry.windowStartMs + options.windowMs - nowMs;
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
      };
    },

    recordFailure(key: string, nowMs: number = Date.now()): void {
      prune(nowMs);
      const entry = entries.get(key);
      if (!entry) {
        entries.set(key, { failures: 1, windowStartMs: nowMs });
      } else {
        entry.failures += 1;
      }
    },

    recordSuccess(key: string): void {
      entries.delete(key);
    },
  };
}

export const ADMIN_LOGIN_MAX_FAILURES = 5;
export const ADMIN_LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minut

/** Współdzielony limiter endpointu logowania. */
export const adminLoginRateLimiter = createLoginRateLimiter({
  maxFailures: ADMIN_LOGIN_MAX_FAILURES,
  windowMs: ADMIN_LOGIN_WINDOW_MS,
});
