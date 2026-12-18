import crypto from "node:crypto";
import { redis } from "@/lib/redis";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  errorCode?: "RATE_LIMITED" | "RATE_LIMITER_UNAVAILABLE";
}

export interface RateLimitOptions {
  /** Maximum number of requests allowed inside the sliding window. */
  limit?: number;
  /** Sliding window duration in milliseconds. */
  windowMs?: number;
  /** Key namespace prefix in Redis. */
  prefix?: string;
}

const DEFAULT_BOOKING_LIMIT = 10;
const DEFAULT_WINDOW_MS = 60_000;

/**
 * Atomic Redis sliding-window log rate limiter.
 *
 * Runs as a single Lua script so ZREMRANGEBYSCORE + ZCARD + ZADD execute
 * atomically without TOCTOU races under high concurrency.
 */
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call("ZREMRANGEBYSCORE", key, 0, now - window)
local current = redis.call("ZCARD", key)

if current >= limit then
  local oldest = redis.call("ZRANGE", key, 0, 0, "WITHSCORES")
  local retryAfterMs = window
  if oldest[2] then
    retryAfterMs = math.max(1, (tonumber(oldest[2]) + window) - now)
  end
  return {0, 0, retryAfterMs}
end

redis.call("ZADD", key, now, member)
redis.call("PEXPIRE", key, window)
return {1, limit - current - 1, 0}
`;

export async function checkRateLimit(
  identifier: string,
  options: RateLimitOptions = {},
): Promise<RateLimitResult> {
  const limit = options.limit ?? DEFAULT_BOOKING_LIMIT;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const prefix = options.prefix ?? "ratelimit:booking";

  const key = `${prefix}:${identifier}`;
  const nowMs = Date.now();
  const uniqueMember = `${nowMs}:${crypto.randomUUID()}`;

  try {
    const result = (await redis.eval(
      SLIDING_WINDOW_LUA,
      1,
      key,
      String(nowMs),
      String(windowMs),
      String(limit),
      uniqueMember,
    )) as [number, number, number];

    const allowed = Number(result[0]) === 1;
    const remaining = Math.max(0, Number(result[1]));
    const retryAfterMs = Math.max(0, Number(result[2]));

    if (!allowed) {
      return {
        allowed: false,
        limit,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
        errorCode: "RATE_LIMITED",
      };
    }

    return {
      allowed: true,
      limit,
      remaining,
      retryAfterSeconds: 0,
    };
  } catch (err: unknown) {
    console.error("[rate-limit] Redis error:", err);
    return {
      allowed: false,
      limit,
      remaining: 0,
      retryAfterSeconds: 5,
      errorCode: "RATE_LIMITER_UNAVAILABLE",
    };
  }
}

export async function checkBookingRateLimit(
  userId: string,
): Promise<RateLimitResult> {
  return checkRateLimit(userId, {
    limit: DEFAULT_BOOKING_LIMIT,
    windowMs: DEFAULT_WINDOW_MS,
    prefix: "ratelimit:booking",
  });
}
