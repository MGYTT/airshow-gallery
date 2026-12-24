import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ADMIN_SESSION_TTL_SECONDS,
  createAdminSessionToken,
  timingSafeEqualString,
  verifyAdminSessionToken,
} from "../src/lib/auth/adminSession.ts";

const SECRET = "testowy-sekret-sesji-co-najmniej-32-znaki";
const OTHER_SECRET = "inny-sekret-sesji-co-najmniej-32-znaki!";
const NOW = 1_800_000_000;

test("poprawny token przechodzi weryfikację", async () => {
  const token = await createAdminSessionToken(SECRET, NOW);
  assert.ok(token);
  assert.match(token, /^v1\.\d+\.[A-Za-z0-9_-]+$/);
  assert.equal(await verifyAdminSessionToken(token, SECRET, NOW), true);
  assert.equal(
    await verifyAdminSessionToken(token, SECRET, NOW + ADMIN_SESSION_TTL_SECONDS - 1),
    true
  );
});

test("stare, stałe ciasteczko \"true\" jest odrzucane", async () => {
  assert.equal(await verifyAdminSessionToken("true", SECRET, NOW), false);
});

test("podrobiony podpis jest odrzucany", async () => {
  const token = await createAdminSessionToken(SECRET, NOW);
  assert.ok(token);
  const [version, exp, signature] = token.split(".");
  const forgedSignature = (signature[0] === "A" ? "B" : "A") + signature.slice(1);
  assert.equal(
    await verifyAdminSessionToken(`${version}.${exp}.${forgedSignature}`, SECRET, NOW),
    false
  );
});

test("token podpisany innym sekretem jest odrzucany", async () => {
  const token = await createAdminSessionToken(OTHER_SECRET, NOW);
  assert.ok(token);
  assert.equal(await verifyAdminSessionToken(token, SECRET, NOW), false);
});

test("wydłużenie ważności bez podpisu jest odrzucane", async () => {
  const token = await createAdminSessionToken(SECRET, NOW);
  assert.ok(token);
  const [version, exp, signature] = token.split(".");
  const laterExp = String(Number(exp) + 3600);
  assert.equal(
    await verifyAdminSessionToken(`${version}.${laterExp}.${signature}`, SECRET, NOW),
    false
  );
});

test("wygasły token jest odrzucany", async () => {
  const token = await createAdminSessionToken(SECRET, NOW);
  assert.ok(token);
  assert.equal(
    await verifyAdminSessionToken(token, SECRET, NOW + ADMIN_SESSION_TTL_SECONDS),
    false
  );
  assert.equal(
    await verifyAdminSessionToken(token, SECRET, NOW + ADMIN_SESSION_TTL_SECONDS + 3600),
    false
  );
});

test("brak albo zbyt krótki sekret = fail closed", async () => {
  assert.equal(await createAdminSessionToken(undefined, NOW), null);
  assert.equal(await createAdminSessionToken(null, NOW), null);
  assert.equal(await createAdminSessionToken("", NOW), null);
  assert.equal(await createAdminSessionToken("za-krotki", NOW), null);

  const token = await createAdminSessionToken(SECRET, NOW);
  assert.ok(token);
  assert.equal(await verifyAdminSessionToken(token, undefined, NOW), false);
  assert.equal(await verifyAdminSessionToken(token, "", NOW), false);
  assert.equal(await verifyAdminSessionToken(token, "za-krotki", NOW), false);
});

test("pusty i uszkodzony token jest odrzucany", async () => {
  for (const bad of [undefined, null, "", "v1", "v1.123", "v2.9999999999.abc", "v1.abc.def", "v1.9999999999.!!!"]) {
    assert.equal(await verifyAdminSessionToken(bad, SECRET, NOW), false, String(bad));
  }
});

test("timingSafeEqualString porównuje PIN-y", async () => {
  assert.equal(await timingSafeEqualString("123456", "123456"), true);
  assert.equal(await timingSafeEqualString("123456", "123457"), false);
  assert.equal(await timingSafeEqualString("123456", "12345"), false);
  assert.equal(await timingSafeEqualString("", "123456"), false);
});
