import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { checkBookingRateLimit, checkRateLimit } from "@/lib/rate-limit";
import { redis } from "@/lib/redis";

describe("Redis sliding-window rate limiter", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it("allows requests when Lua script returns permitted", async () => {
    mock.method(redis, "eval", async () => [1, 9, 0]);

    const result = await checkBookingRateLimit("user_1");
    assert.deepEqual(result, {
      allowed: true,
      limit: 10,
      remaining: 9,
      retryAfterSeconds: 0,
    });
  });

  it("throttles requests with rounded-up retryAfterSeconds when limit exceeded", async () => {
    mock.method(redis, "eval", async () => [0, 0, 12_340]);

    const result = await checkRateLimit("user_1", {
      limit: 5,
      windowMs: 30_000,
      prefix: "ratelimit:test",
    });

    assert.deepEqual(result, {
      allowed: false,
      limit: 5,
      remaining: 0,
      retryAfterSeconds: 13,
      errorCode: "RATE_LIMITED",
    });
  });

  it("fails closed with RATE_LIMITER_UNAVAILABLE when Redis throws", async () => {
    mock.method(console, "error", () => {});
    mock.method(redis, "eval", async () => {
      throw new Error("ECONNREFUSED");
    });

    const result = await checkBookingRateLimit("user_1");
    assert.equal(result.allowed, false);
    assert.equal(result.errorCode, "RATE_LIMITER_UNAVAILABLE");
    assert.equal(result.remaining, 0);
    assert.equal(result.retryAfterSeconds, 5);
  });
});
