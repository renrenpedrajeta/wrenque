import assert from "node:assert/strict";
import {
  applyAuthCookiePersistence,
  AUTH_SESSION_COOKIE_MAX_AGE_SECONDS,
  shouldPersistAuthCookies,
} from "@/app/wrenque/lib/login-cookie-policy";

assert.equal(shouldPersistAuthCookies(undefined), true, "legacy sessions retain their previous persistence behavior");
assert.equal(shouldPersistAuthCookies("1"), true, "Remember Me enables persistence");
assert.equal(shouldPersistAuthCookies("0"), false, "unchecked Remember Me creates session cookies");

const remember = applyAuthCookiePersistence({ maxAge: 3600, expires: new Date(0) }, true, "session");
assert.equal(remember.maxAge, AUTH_SESSION_COOKIE_MAX_AGE_SECONDS, "persistent auth cookies use the existing 30-day app session cap");
assert.equal(remember.expires, undefined, "persistent auth cookies use Max-Age without stale Expires metadata");

const session = applyAuthCookiePersistence({ maxAge: 3600, expires: new Date(0) }, false, "session");
assert.equal(session.maxAge, undefined, "non-persistent auth cookies omit Max-Age");
assert.equal(session.expires, undefined, "non-persistent auth cookies omit Expires");

const deleted = applyAuthCookiePersistence({ maxAge: 0 }, true, "");
assert.equal(deleted.maxAge, 0, "Supabase deletion cookies preserve their zero-age removal directive");

console.log("PASS login flow: Remember Me cookie persistence, legacy sessions, and auth-cookie deletion");
