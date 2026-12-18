import { ReservationStatus } from "@prisma/client";
import { revalidateTag } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { verifyWebhookSignature } from "@/lib/request-auth";

const webhookPayloadSchema = z.object({
  reservationId: z.string().trim().min(1, "reservationId is required."),
  paymentId: z.string().trim().min(1, "paymentId is required."),
  status: z
    .string()
    .trim()
    .transform((val) => val.toUpperCase())
    .pipe(z.enum(["SUCCEEDED", "PAID", "CONFIRMED", "FAILED"])),
});

interface ConfirmedReservationRow {
  id: string;
  slotId: string;
  status: ReservationStatus;
}

export async function POST(request: NextRequest) {
  const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.error("[payment-webhook] PAYMENT_WEBHOOK_SECRET is not configured.");
    return NextResponse.json(
      { ok: false, error: "Webhook secret is not configured." },
      { status: 500 },
    );
  }

  // Always verify HMAC-SHA256 against the exact raw request body.
  const rawBody = await request.text();
  const signature = request.headers.get("x-webhook-signature");

  if (!verifyWebhookSignature(rawBody, signature, webhookSecret)) {
    return NextResponse.json(
      { ok: false, code: "INVALID_SIGNATURE", error: "Invalid webhook signature." },
      { status: 401 },
    );
  }

  let jsonBody: unknown;
  try {
    jsonBody = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { ok: false, code: "INVALID_JSON", error: "Malformed JSON body." },
      { status: 400 },
    );
  }

  const parsed = webhookPayloadSchema.safeParse(jsonBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        code: "VALIDATION_ERROR",
        error: parsed.error.issues[0]?.message ?? "Invalid webhook payload.",
      },
      { status: 400 },
    );
  }

  const { reservationId, paymentId, status } = parsed.data;

  if (status === "FAILED") {
    return NextResponse.json(
      {
        ok: true,
        action: "ignored_failed_payment",
        reservationId,
        paymentId,
      },
      { status: 200 },
    );
  }

  type TxOutcome =
    | { kind: "CONFIRMED"; slotId: string; idempotent: false }
    | { kind: "ALREADY_CONFIRMED"; slotId: string; idempotent: true }
    | { kind: "CONFLICT"; currentStatus: ReservationStatus | "NOT_FOUND" };

  let outcome: TxOutcome;
  try {
    outcome = await prisma.$transaction<TxOutcome>(async (tx) => {
      // Atomic conditional update: PostgreSQL row-level locking ensures zero race
      // condition with concurrent expiry cleanup running at the exact same millisecond.
      const updated = await tx.$queryRaw<ConfirmedReservationRow[]>`
        UPDATE "Reservation"
        SET "status" = 'CONFIRMED'::"ReservationStatus"
        WHERE "id" = ${reservationId}
          AND "status" = 'HELD'::"ReservationStatus"
          AND "expiresAt" > NOW()
        RETURNING "id", "slotId", "status"
      `;

      if (updated.length === 1) {
        return {
          kind: "CONFIRMED",
          slotId: updated[0].slotId,
          idempotent: false,
        };
      }

      const existing = await tx.reservation.findUnique({
        where: { id: reservationId },
        select: { id: true, slotId: true, status: true },
      });

      if (existing?.status === ReservationStatus.CONFIRMED) {
        return {
          kind: "ALREADY_CONFIRMED",
          slotId: existing.slotId,
          idempotent: true,
        };
      }

      return {
        kind: "CONFLICT",
        currentStatus: existing?.status ?? "NOT_FOUND",
      };
    });
  } catch (err: unknown) {
    console.error("[payment-webhook] Transaction error:", err);
    return NextResponse.json(
      { ok: false, code: "INTERNAL_ERROR", error: "Failed to process webhook." },
      { status: 500 },
    );
  }

  if (outcome.kind === "CONFLICT") {
    return NextResponse.json(
      {
        ok: false,
        code: "RESERVATION_UNCONFIRMABLE",
        currentStatus: outcome.currentStatus,
        error:
          "Reservation is expired, cancelled, or not found. Trigger payment refund.",
      },
      { status: 409 },
    );
  }

  // Delete the Redis hold TTL key (best-effort) and invalidate cached slot/event views.
  try {
    await redis.del(`hold:${reservationId}`);
  } catch (redisErr: unknown) {
    console.error("[payment-webhook] Failed to delete Redis hold key:", redisErr);
  }

  if (!outcome.idempotent) {
    revalidateTag("events", { expire: 0 });
    revalidateTag(`slot-${outcome.slotId}`, { expire: 0 });
  }

  return NextResponse.json(
    {
      ok: true,
      status: ReservationStatus.CONFIRMED,
      reservationId,
      paymentId,
      idempotent: outcome.idempotent,
    },
    { status: 200 },
  );
}
