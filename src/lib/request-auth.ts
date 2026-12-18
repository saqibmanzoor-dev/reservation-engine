import crypto from "node:crypto";

/**
 * Verifies an HMAC-SHA256 webhook signature against the exact raw UTF-8 body
 * using constant-time comparison to prevent timing side-channel leaks.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
): boolean {
  if (!signatureHeader || !secret) {
    return false;
  }

  const normalizedSig = signatureHeader.startsWith("sha256=")
    ? signatureHeader.slice("sha256=".length).trim()
    : signatureHeader.trim();

  if (!/^[a-fA-F0-9]{64}$/.test(normalizedSig)) {
    return false;
  }

  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");

  const providedBuf = Buffer.from(normalizedSig, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");

  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Verifies a cron authorization secret provided via either `x-cron-secret`
 * or `Authorization: Bearer <secret>` using constant-time comparison.
 */
export function verifyCronSecret(
  headers: Pick<Headers, "get">,
  expectedSecret: string,
): boolean {
  if (!expectedSecret) {
    return false;
  }

  const headerSecret = headers.get("x-cron-secret");
  const authHeader = headers.get("authorization");
  const bearerSecret = authHeader?.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : null;

  const candidate = headerSecret?.trim() || bearerSecret;
  if (!candidate) {
    return false;
  }

  const providedBuf = Buffer.from(candidate, "utf8");
  const expectedBuf = Buffer.from(expectedSecret, "utf8");

  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Determines whether public self-signup may choose the ORGANIZER role.
 * - Explicit ALLOW_ORGANIZER_SIGNUP="true" enables it (e.g. live portfolio demo).
 * - Explicit ALLOW_ORGANIZER_SIGNUP="false" disables it everywhere.
 * - Otherwise, enabled in development/test and disabled by default in production.
 */
export function isOrganizerSignupEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (env.ALLOW_ORGANIZER_SIGNUP === "true") {
    return true;
  }
  if (env.ALLOW_ORGANIZER_SIGNUP === "false") {
    return false;
  }
  return env.NODE_ENV !== "production";
}
