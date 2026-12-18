"use server";

import type { ReservationStatus } from "@prisma/client";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import {
  HOLD_TTL_SECONDS,
  reserveSeatAtomically,
  type AtomicReservationRecord,
} from "@/lib/booking-engine";
import { checkBookingRateLimit } from "@/lib/rate-limit";
import { redis } from "@/lib/redis";

const holdSeatSchema = z.object({
  slotId: z.string().trim().min(1, "Slot ID is required."),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, "Idempotency key must be at least 8 characters.")
    .max(128, "Idempotency key must be at most 128 characters."),
});

export interface HoldSeatInput {
  slotId: string;
  idempotencyKey: string;
}

export interface SerializedReservation {
  id: string;
  slotId: string;
  userId: string;
  status: ReservationStatus;
  idempotencyKey: string;
  expiresAt: string;
  createdAt: string;
}

export type HoldSeatResult =
  | {
      ok: true;
      reservation: SerializedReservation;
      idempotentReplay: boolean;
    }
  | {
      ok: false;
      code:
        | "VALIDATION_ERROR"
        | "UNAUTHENTICATED"
        | "RATE_LIMITED"
        | "RATE_LIMITER_UNAVAILABLE"
        | "IDEMPOTENCY_CONFLICT"
        | "SLOT_NOT_FOUND"
        | "SLOT_SOLD_OUT"
        | "INTERNAL_ERROR";
      error: string;
      retryAfterSeconds?: number;
    };

function serializeReservation(
  r: AtomicReservationRecord,
): SerializedReservation {
  return {
    id: r.id,
    slotId: r.slotId,
    userId: r.userId,
    status: r.status,
    idempotencyKey: r.idempotencyKey,
    expiresAt: r.expiresAt.toISOString(),
    createdAt: r.createdAt.toISOString(),
  };
}

export async function holdSeatAction(
  input: HoldSeatInput,
): Promise<HoldSeatResult> {
  const parsed = holdSeatSchema.safeParse(input);
  if (!parsed.success) {
    const firstIssue =
      parsed.error.issues[0]?.message ?? "Invalid booking input.";
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: firstIssue,
    };
  }

  const session = await getSession();
  if (!session) {
    return {
      ok: false,
      code: "UNAUTHENTICATED",
      error: "You must be signed in to reserve a seat.",
    };
  }

  const { slotId, idempotencyKey } = parsed.data;

  // 1. Redis sliding-window rate limit per authenticated user.
  const rateLimit = await checkBookingRateLimit(session.userId);
  if (!rateLimit.allowed) {
    return {
      ok: false,
      code: rateLimit.errorCode ?? "RATE_LIMITED",
      error:
        rateLimit.errorCode === "RATE_LIMITER_UNAVAILABLE"
          ? "Booking rate limiter is temporarily unavailable. Please retry shortly."
          : `Too many booking attempts. Try again in ${rateLimit.retryAfterSeconds}s.`,
      retryAfterSeconds: rateLimit.retryAfterSeconds,
    };
  }

  // 2. Execute atomic DB hold (idempotency + conditional SQL UPDATE + INSERT).
  let outcome;
  try {
    outcome = await reserveSeatAtomically({
      slotId,
      userId: session.userId,
      idempotencyKey,
    });
  } catch (err: unknown) {
    console.error("[holdSeatAction] Unexpected transaction error:", err);
    return {
      ok: false,
      code: "INTERNAL_ERROR",
      error: "Unable to reserve seat right now. Please try again.",
    };
  }

  if (!outcome.ok) {
    return outcome;
  }

  const { reservation, idempotentReplay } = outcome;

  if (idempotentReplay) {
    return {
      ok: true,
      reservation: serializeReservation(reservation),
      idempotentReplay: true,
    };
  }

  // 3. Record Redis hold key with 300s TTL (best-effort; DB is source of truth).
  try {
    await redis.set(
      `hold:${reservation.id}`,
      JSON.stringify({
        reservationId: reservation.id,
        slotId: reservation.slotId,
        userId: reservation.userId,
        expiresAt: reservation.expiresAt.toISOString(),
      }),
      "EX",
      HOLD_TTL_SECONDS,
    );
  } catch (redisErr: unknown) {
    console.error("[holdSeatAction] Failed to set Redis hold key:", redisErr);
  }

  // 4. Revalidate cached event list and slot availability views immediately.
  revalidateTag("events", { expire: 0 });
  revalidateTag(`slot-${slotId}`, { expire: 0 });

  return {
    ok: true,
    reservation: serializeReservation(reservation),
    idempotentReplay: false,
  };
}
