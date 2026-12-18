import { Prisma, ReservationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const HOLD_TTL_SECONDS = 300; // 5 minutes

export interface ReserveSeatParams {
  slotId: string;
  userId: string;
  idempotencyKey: string;
}

export interface AtomicReservationRecord {
  id: string;
  slotId: string;
  userId: string;
  status: ReservationStatus;
  idempotencyKey: string;
  expiresAt: Date;
  createdAt: Date;
}

export type AtomicReserveOutcome =
  | {
      ok: true;
      reservation: AtomicReservationRecord;
      idempotentReplay: boolean;
    }
  | {
      ok: false;
      code: "IDEMPOTENCY_CONFLICT" | "SLOT_NOT_FOUND" | "SLOT_SOLD_OUT";
      error: string;
    };

interface UpdatedSlotRow {
  id: string;
  eventId: string;
  availableSeats: number;
  totalCapacity: number;
  version: number;
}

export class BookingDomainError extends Error {
  readonly code: "SLOT_SOLD_OUT" | "SLOT_NOT_FOUND";

  constructor(code: "SLOT_SOLD_OUT" | "SLOT_NOT_FOUND", message: string) {
    super(message);
    this.name = "BookingDomainError";
    this.code = code;
  }
}

export interface ReserveSeatDeps {
  db?: Pick<typeof prisma, "reservation" | "slot" | "$transaction">;
}

/**
 * Core concurrency-safe seat reservation engine.
 *
 * Guarantees:
 * - Zero JavaScript-side capacity checks: PostgreSQL row lock + conditional
 *   `WHERE "availableSeats" > 0` + DB CHECK constraint prevent overselling.
 * - Idempotency fast-path plus P2002 rollback recovery for concurrent duplicates.
 */
export async function reserveSeatAtomically(
  { slotId, userId, idempotencyKey }: ReserveSeatParams,
  deps: ReserveSeatDeps = {},
): Promise<AtomicReserveOutcome> {
  const db = deps.db ?? prisma;

  // 1. Idempotency fast-path: return existing reservation without touching capacity.
  const existing = await db.reservation.findUnique({
    where: { idempotencyKey },
  });

  if (existing) {
    if (existing.userId !== userId || existing.slotId !== slotId) {
      return {
        ok: false,
        code: "IDEMPOTENCY_CONFLICT",
        error: "Idempotency key is already associated with another request.",
      };
    }

    return {
      ok: true,
      reservation: existing,
      idempotentReplay: true,
    };
  }

  // 2. Atomic seat decrement + HELD reservation insert inside a single transaction.
  const expiresAt = new Date(Date.now() + HOLD_TTL_SECONDS * 1000);

  try {
    const reservation = await db.$transaction(
      async (tx) => {
        const updatedSlots = await tx.$queryRaw<UpdatedSlotRow[]>`
          UPDATE "Slot"
          SET "availableSeats" = "availableSeats" - 1,
              "version" = "version" + 1
          WHERE "id" = ${slotId}
            AND "availableSeats" > 0
          RETURNING "id", "eventId", "availableSeats", "totalCapacity", "version"
        `;

        if (updatedSlots.length === 0) {
          return null;
        }

        return tx.reservation.create({
          data: {
            slotId,
            userId,
            status: ReservationStatus.HELD,
            idempotencyKey,
            expiresAt,
          },
        });
      },
      {
        maxWait: 15_000,
        timeout: 15_000,
      },
    );

    if (!reservation) {
      const slotExists = await db.slot.findUnique({
        where: { id: slotId },
        select: { id: true },
      });

      if (!slotExists) {
        throw new BookingDomainError("SLOT_NOT_FOUND", "Slot not found.");
      }

      throw new BookingDomainError(
        "SLOT_SOLD_OUT",
        "SLOT_SOLD_OUT: No seats remaining for this slot.",
      );
    }

    return {
      ok: true,
      reservation,
      idempotentReplay: false,
    };
  } catch (err: unknown) {
    if (err instanceof BookingDomainError) {
      return {
        ok: false,
        code: err.code,
        error: err.message,
      };
    }

    // Concurrent duplicate request with identical idempotencyKey:
    // PostgreSQL rolled back the Slot decrement when INSERT hit P2002.
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      const replay = await db.reservation.findUnique({
        where: { idempotencyKey },
      });

      if (replay && replay.userId === userId && replay.slotId === slotId) {
        return {
          ok: true,
          reservation: replay,
          idempotentReplay: true,
        };
      }

      return {
        ok: false,
        code: "IDEMPOTENCY_CONFLICT",
        error: "Idempotency key is already associated with another request.",
      };
    }

    throw err;
  }
}
