import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import {
  isOrganizerSignupEnabled,
  verifyCronSecret,
  verifyWebhookSignature,
} from "@/lib/request-auth";

describe("verifyWebhookSignature", () => {
  const secret = "webhook-test-secret-123456";
  const rawBody = JSON.stringify({
    reservationId: "res_1",
    paymentId: "pay_1",
    status: "SUCCEEDED",
  });

  function sign(body: string, key = secret): string {
    return crypto.createHmac("sha256", key).update(body, "utf8").digest("hex");
  }

  it("accepts a valid raw hex HMAC-SHA256 signature", () => {
    assert.equal(verifyWebhookSignature(rawBody, sign(rawBody), secret), true);
  });

  it("accepts a valid sha256= prefixed signature", () => {
    assert.equal(
      verifyWebhookSignature(rawBody, `sha256=${sign(rawBody)}`, secret),
      true,
    );
  });

  it("rejects tampered payloads", () => {
    const sig = sign(rawBody);
    const modifiedBody = rawBody.replace("res_1", "res_2");
    assert.equal(verifyWebhookSignature(modifiedBody, sig, secret), false);
  });

  it("rejects wrong secrets, malformed hex, or missing headers", () => {
    assert.equal(
      verifyWebhookSignature(rawBody, sign(rawBody, "wrong-secret"), secret),
      false,
    );
    assert.equal(verifyWebhookSignature(rawBody, "not-valid-hex", secret), false);
    assert.equal(verifyWebhookSignature(rawBody, null, secret), false);
    assert.equal(verifyWebhookSignature(rawBody, sign(rawBody), ""), false);
  });
});

describe("verifyCronSecret", () => {
  const secret = "cron-super-secret-value";

  it("accepts matching x-cron-secret header", () => {
    const headers = new Headers({ "x-cron-secret": secret });
    assert.equal(verifyCronSecret(headers, secret), true);
  });

  it("accepts matching Authorization Bearer header (Vercel Cron format)", () => {
    const headers = new Headers({ authorization: `Bearer ${secret}` });
    assert.equal(verifyCronSecret(headers, secret), true);
  });

  it("rejects missing, empty, or mismatched secrets", () => {
    assert.equal(verifyCronSecret(new Headers(), secret), false);
    assert.equal(
      verifyCronSecret(new Headers({ "x-cron-secret": "wrong" }), secret),
      false,
    );
    assert.equal(
      verifyCronSecret(
        new Headers({ authorization: "Basic dXNlcjpwYXNz" }),
        secret,
      ),
      false,
    );
    assert.equal(
      verifyCronSecret(new Headers({ "x-cron-secret": secret }), ""),
      false,
    );
  });
});

describe("isOrganizerSignupEnabled", () => {
  it("honors explicit ALLOW_ORGANIZER_SIGNUP flag over NODE_ENV", () => {
    assert.equal(
      isOrganizerSignupEnabled({
        NODE_ENV: "production",
        ALLOW_ORGANIZER_SIGNUP: "true",
      }),
      true,
    );
    assert.equal(
      isOrganizerSignupEnabled({
        NODE_ENV: "development",
        ALLOW_ORGANIZER_SIGNUP: "false",
      }),
      false,
    );
  });

  it("defaults to false in production and true in development", () => {
    assert.equal(isOrganizerSignupEnabled({ NODE_ENV: "production" }), false);
    assert.equal(isOrganizerSignupEnabled({ NODE_ENV: "development" }), true);
  });
});
