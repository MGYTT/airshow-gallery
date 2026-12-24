import { test } from "node:test";
import assert from "node:assert/strict";

import { createLoginRateLimiter } from "../src/lib/auth/loginRateLimit.ts";

const WINDOW_MS = 15 * 60 * 1000;
const T0 = 1_800_000_000_000;

test("po 5 nieudanych próbach kolejne są blokowane na 15 minut", () => {
  const limiter = createLoginRateLimiter({ maxFailures: 5, windowMs: WINDOW_MS });

  for (let i = 0; i < 5; i++) {
    assert.equal(limiter.check("1.2.3.4", T0 + i * 1000).allowed, true);
    limiter.recordFailure("1.2.3.4", T0 + i * 1000);
  }

  const blocked = limiter.check("1.2.3.4", T0 + 5000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);
  assert.ok(blocked.retryAfterSeconds <= WINDOW_MS / 1000);

  // Inne IP nie jest blokowane.
  assert.equal(limiter.check("5.6.7.8", T0 + 5000).allowed, true);

  // Po upływie okna blokada znika.
  assert.equal(limiter.check("1.2.3.4", T0 + WINDOW_MS).allowed, true);
});

test("udane logowanie czyści licznik niepowodzeń", () => {
  const limiter = createLoginRateLimiter({ maxFailures: 5, windowMs: WINDOW_MS });

  for (let i = 0; i < 4; i++) limiter.recordFailure("1.2.3.4", T0 + i);
  limiter.recordSuccess("1.2.3.4");

  for (let i = 0; i < 4; i++) {
    assert.equal(limiter.check("1.2.3.4", T0 + 100 + i).allowed, true);
    limiter.recordFailure("1.2.3.4", T0 + 100 + i);
  }
  assert.equal(limiter.check("1.2.3.4", T0 + 200).allowed, true);
});

test("okno liczy się od pierwszej nieudanej próby", () => {
  const limiter = createLoginRateLimiter({ maxFailures: 2, windowMs: WINDOW_MS });

  limiter.recordFailure("1.2.3.4", T0);
  limiter.recordFailure("1.2.3.4", T0 + WINDOW_MS - 1000);
  assert.equal(limiter.check("1.2.3.4", T0 + WINDOW_MS - 500).allowed, false);
  assert.equal(limiter.check("1.2.3.4", T0 + WINDOW_MS).allowed, true);
});
