"use server";

import crypto from "node:crypto";
import { headers } from "next/headers";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const simulatePaymentSchema = z.object({
  reservationId: z.string().trim().min(1, "Reservation ID is required."),
});

export type SimulatePaymentResult =
  | {
      ok: true;
      paymentId: string;
      idempotent: boolean;
    }
  | {
      ok: false;
      code:
        | "VALIDATION_ERROR"
        | "UNAUTHENTICATED"
        | "FORBIDDEN"
        | "RESERVATION_EXPIRED"
        | "CONFIG_ERROR"
        | "WEBHOOK_ERROR";
      error: string;
    };

async function resolveAppOrigin(): Promise<string> {
  const reqHeaders = await headers();
  const forwardedHost = reqHeaders.get("x-forwarded-host");
  const rawHost = forwardedHost ?? reqHeaders.get("host") ?? "localhost:3000";
  const host = rawHost.replace(/^0\.0\.0\.0(?=:|$)/, "127.0.0.1");
  const proto =
    reqHeaders.get("x-forwarded-proto") ??
    (host.startsWith("localhost") || host.startsWith("127.0.0.1")
      ? "http"
      : "https");
  return `${proto}://${host}`;
}

/**
 * Server-side demo helper that signs a payment webhook payload with
 * PAYMENT_WEBHOOK_SECRET (HMAC-SHA256) and POSTs it to /api/webhooks/payment.
 *
 * The signing secret never leaves the server.
 */
export async function simulateSuccessfulPaymentAction(
  reservationId: string,
): Promise<SimulatePaymentResult> {
  const parsed = simulatePaymentSchema.safeParse({ reservationId });
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: "Invalid reservation ID.",
    };
  }

  const session = await getSession();
  if (!session) {
    return {
      ok: false,
      code: "UNAUTHENTICATED",
      error: "You must be signed in to complete checkout.",
    };
  }

  const reservation = await prisma.reservation.findUnique({
    where: { id: parsed.data.reservationId },
    select: { id: true, userId: true },
  });

  if (!reservation || reservation.userId !== session.userId) {
    return {
      ok: false,
      code: "FORBIDDEN",
      error: "Reservation not found for your account.",
    };
  }

  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret) {
    return {
      ok: false,
      code: "CONFIG_ERROR",
      error: "PAYMENT_WEBHOOK_SECRET is not configured on the server.",
    };
  }

  const paymentId = `sim_pay_${crypto.randomUUID().slice(0, 12)}`;
  const rawBody = JSON.stringify({
    reservationId: reservation.id,
    paymentId,
    status: "SUCCEEDED",
  });

  const signature = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");

  try {
    const origin = await resolveAppOrigin();
    const response = await fetch(`${origin}/api/webhooks/payment`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-signature": signature,
      },
      body: rawBody,
      cache: "no-store",
    });

    const data = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      idempotent?: boolean;
      error?: string;
    };

    if (response.status === 200 && data.ok) {
      return {
        ok: true,
        paymentId,
        idempotent: Boolean(data.idempotent),
      };
    }

    if (response.status === 409) {
      return {
        ok: false,
        code: "RESERVATION_EXPIRED",
        error:
          data.error ??
          "Your hold expired before payment settled. No ticket was issued.",
      };
    }

    return {
      ok: false,
      code: "WEBHOOK_ERROR",
      error:
        data.error ??
        `Payment webhook failed with HTTP ${response.status}.`,
    };
  } catch (err: unknown) {
    console.error("[simulateSuccessfulPaymentAction] Fetch error:", err);
    return {
      ok: false,
      code: "WEBHOOK_ERROR",
      error: "Unable to reach payment webhook endpoint.",
    };
  }
}
