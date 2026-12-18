import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  getSessionCookieOptions,
  signSessionToken,
  verifySessionToken,
} from "@/lib/session";

const TEST_SECRET = "test-jwt-secret-at-least-32-characters-long";

describe("session JWT utilities", () => {
  const originalSecret = process.env.JWT_SECRET;

  beforeEach(() => {
    process.env.JWT_SECRET = TEST_SECRET;
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalSecret;
    }
  });

  it("signs and verifies a valid session payload", async () => {
    const token = await signSessionToken({
      userId: "user_123",
      email: "user@demo.com",
      role: "USER",
    });

    const verified = await verifySessionToken(token);
    assert.deepEqual(verified, {
      userId: "user_123",
      email: "user@demo.com",
      role: "USER",
    });
  });

  it("rejects a tampered JWT", async () => {
    const token = await signSessionToken({
      userId: "user_123",
      email: "user@demo.com",
      role: "ORGANIZER",
    });

    const tampered = `${token.slice(0, -4)}xxxx`;
    const verified = await verifySessionToken(tampered);
    assert.equal(verified, null);
  });

  it("rejects a token signed with a different secret", async () => {
    const token = await signSessionToken({
      userId: "user_123",
      email: "user@demo.com",
      role: "USER",
    });

    process.env.JWT_SECRET = "completely-different-secret-32-chars-min";
    const verified = await verifySessionToken(token);
    assert.equal(verified, null);
  });

  it("throws when JWT_SECRET is too short or missing", async () => {
    process.env.JWT_SECRET = "short";
    await assert.rejects(
      () =>
        signSessionToken({
          userId: "user_1",
          email: "a@b.com",
          role: "USER",
        }),
      /JWT_SECRET/,
    );
  });

  it("returns secure HTTP-only cookie defaults", () => {
    const opts = getSessionCookieOptions();
    assert.equal(SESSION_COOKIE_NAME, "reservation_session");
    assert.equal(opts.httpOnly, true);
    assert.equal(opts.sameSite, "lax");
    assert.equal(opts.path, "/");
    assert.equal(opts.maxAge, SESSION_MAX_AGE_SECONDS);
  });
});
