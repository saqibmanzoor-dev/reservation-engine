"use server";

import { Prisma, ReservationStatus } from "@prisma/client";
import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { AuthError, requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";

export interface OrganizerFormState {
  ok?: boolean;
  message?: string;
  error?: string;
  fieldErrors?: Record<string, string[] | undefined>;
}

const createEventSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, "Title must be at least 3 characters.")
    .max(120, "Title must be at most 120 characters."),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "Slug must be at least 3 characters.")
    .max(80, "Slug must be at most 80 characters.")
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Slug must contain only lowercase letters, numbers, and hyphens.",
    ),
  description: z
    .string()
    .trim()
    .min(10, "Description must be at least 10 characters.")
    .max(1000, "Description must be at most 1000 characters."),
});

const createSlotSchema = z
  .object({
    eventId: z.string().trim().min(1, "Please select an event."),
    startTime: z
      .string()
      .trim()
      .min(1, "Start time is required.")
      .refine((v) => !Number.isNaN(Date.parse(v)), "Invalid start time."),
    endTime: z
      .string()
      .trim()
      .min(1, "End time is required.")
      .refine((v) => !Number.isNaN(Date.parse(v)), "Invalid end time."),
    totalCapacity: z.coerce
      .number()
      .int("Capacity must be a whole number.")
      .min(1, "Capacity must be at least 1 seat.")
      .max(10000, "Capacity cannot exceed 10,000 seats."),
  })
  .refine(
    (data) => new Date(data.endTime).getTime() > new Date(data.startTime).getTime(),
    {
      message: "End time must be after start time.",
      path: ["endTime"],
    },
  );

const cancelReservationSchema = z.object({
  reservationId: z.string().trim().min(1, "Reservation ID is required."),
});

export interface CancelReservationInput {
  reservationId: string;
}

export type CancelReservationResult =
  | {
      ok: true;
      reservationId: string;
      slotId: string;
      status: "CANCELLED";
    }
  | {
      ok: false;
      code:
        | "VALIDATION_ERROR"
        | "UNAUTHENTICATED"
        | "FORBIDDEN"
        | "NOT_FOUND"
        | "ALREADY_TERMINAL"
        | "INTERNAL_ERROR";
      error: string;
    };

interface CancelledReservationRow {
  id: string;
  slotId: string;
  status: ReservationStatus;
}

export async function createEventAction(
  _prevState: OrganizerFormState,
  formData: FormData,
): Promise<OrganizerFormState> {
  let session;
  try {
    session = await requireRole("ORGANIZER");
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { ok: false, error: err.message };
    }
    throw err;
  }

  const parsed = createEventSchema.safeParse({
    title: formData.get("title"),
    slug: formData.get("slug"),
    description: formData.get("description"),
  });

  if (!parsed.success) {
    const { fieldErrors } = z.flattenError(parsed.error);
    return {
      ok: false,
      error: "Please fix the highlighted event fields.",
      fieldErrors,
    };
  }

  const { title, slug, description } = parsed.data;

  try {
    const event = await prisma.event.create({
      data: {
        title,
        slug,
        description,
        organizerId: session.userId,
      },
      select: { id: true, title: true, slug: true },
    });

    revalidateTag("events", { expire: 0 });
    revalidateTag(`event-${event.slug}`, { expire: 0 });
    revalidatePath("/dashboard");

    return {
      ok: true,
      message: `Created event "${event.title}" (/${event.slug}).`,
    };
  } catch (err: unknown) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return {
        ok: false,
        error: "An event with that slug already exists.",
        fieldErrors: { slug: ["This slug is already in use."] },
      };
    }

    console.error("[createEventAction] Unexpected error:", err);
    return {
      ok: false,
      error: "Unable to create event right now.",
    };
  }
}

export async function createSlotAction(
  _prevState: OrganizerFormState,
  formData: FormData,
): Promise<OrganizerFormState> {
  let session;
  try {
    session = await requireRole("ORGANIZER");
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { ok: false, error: err.message };
    }
    throw err;
  }

  const parsed = createSlotSchema.safeParse({
    eventId: formData.get("eventId"),
    startTime: formData.get("startTime"),
    endTime: formData.get("endTime"),
    totalCapacity: formData.get("totalCapacity"),
  });

  if (!parsed.success) {
    const { fieldErrors } = z.flattenError(parsed.error);
    return {
      ok: false,
      error: "Please fix the highlighted slot fields.",
      fieldErrors,
    };
  }

  const { eventId, startTime, endTime, totalCapacity } = parsed.data;

  try {
    const event = await prisma.event.findFirst({
      where: {
        id: eventId,
        organizerId: session.userId,
      },
      select: { id: true, slug: true, title: true },
    });

    if (!event) {
      return {
        ok: false,
        error: "Selected event not found or not owned by your account.",
      };
    }

    const slot = await prisma.slot.create({
      data: {
        eventId: event.id,
        startTime: new Date(startTime),
        endTime: new Date(endTime),
        totalCapacity,
        availableSeats: totalCapacity,
      },
      select: { id: true },
    });

    revalidateTag("events", { expire: 0 });
    revalidateTag(`event-${event.slug}`, { expire: 0 });
    revalidateTag(`slot-${slot.id}`, { expire: 0 });
    revalidatePath("/dashboard");

    return {
      ok: true,
      message: `Added ${totalCapacity}-seat slot to "${event.title}".`,
    };
  } catch (err: unknown) {
    console.error("[createSlotAction] Unexpected error:", err);
    return {
      ok: false,
      error: "Unable to create slot right now.",
    };
  }
}

export async function cancelReservationAction(
  input: CancelReservationInput,
): Promise<CancelReservationResult> {
  const parsed = cancelReservationSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Invalid reservation ID.",
    };
  }

  let session;
  try {
    session = await requireRole("ORGANIZER");
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return {
        ok: false,
        code: err.code,
        error: err.message,
      };
    }
    throw err;
  }

  const { reservationId } = parsed.data;

  type CancelTxOutcome =
    | { ok: true; slotId: string }
    | {
        ok: false;
        code: "NOT_FOUND" | "FORBIDDEN" | "ALREADY_TERMINAL";
        error: string;
      };

  let outcome: CancelTxOutcome;
  try {
    outcome = await prisma.$transaction<CancelTxOutcome>(async (tx) => {
      // Atomically verify organizer ownership AND transition CONFIRMED/HELD -> CANCELLED
      // under a single PostgreSQL row-level lock.
      const cancelled = await tx.$queryRaw<CancelledReservationRow[]>`
        UPDATE "Reservation" AS r
        SET "status" = 'CANCELLED'::"ReservationStatus"
        FROM "Slot" AS s
        INNER JOIN "Event" AS e ON e."id" = s."eventId"
        WHERE r."id" = ${reservationId}
          AND r."slotId" = s."id"
          AND e."organizerId" = ${session.userId}
          AND r."status" IN ('CONFIRMED'::"ReservationStatus", 'HELD'::"ReservationStatus")
        RETURNING r."id", r."slotId", r."status"
      `;

      if (cancelled.length === 1) {
        const { slotId } = cancelled[0];
        await tx.$executeRaw`
          UPDATE "Slot"
          SET "availableSeats" = "availableSeats" + 1,
              "version" = "version" + 1
          WHERE "id" = ${slotId}
        `;
        return { ok: true, slotId };
      }

      // 0 rows updated: inspect why without modifying slot capacity.
      const existing = await tx.reservation.findUnique({
        where: { id: reservationId },
        select: {
          id: true,
          status: true,
          slot: {
            select: {
              event: {
                select: { organizerId: true },
              },
            },
          },
        },
      });

      if (!existing) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Reservation not found.",
        };
      }

      if (existing.slot.event.organizerId !== session.userId) {
        return {
          ok: false,
          code: "FORBIDDEN",
          error: "You do not own the event for this reservation.",
        };
      }

      return {
        ok: false,
        code: "ALREADY_TERMINAL",
        error: `Reservation cannot be cancelled from status "${existing.status}".`,
      };
    });
  } catch (err: unknown) {
    console.error("[cancelReservationAction] Unexpected error:", err);
    return {
      ok: false,
      code: "INTERNAL_ERROR",
      error: "Failed to cancel reservation right now.",
    };
  }

  if (!outcome.ok) {
    return outcome;
  }

  // Best-effort cleanup of any active hold key in Redis.
  try {
    await redis.del(`hold:${reservationId}`);
  } catch (redisErr: unknown) {
    console.error(
      "[cancelReservationAction] Failed to delete Redis hold key:",
      redisErr,
    );
  }

  revalidateTag("events", { expire: 0 });
  revalidateTag(`slot-${outcome.slotId}`, { expire: 0 });
  revalidatePath("/dashboard");

  return {
    ok: true,
    reservationId,
    slotId: outcome.slotId,
    status: "CANCELLED",
  };
}
