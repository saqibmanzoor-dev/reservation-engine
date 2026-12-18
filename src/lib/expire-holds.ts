import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";

interface ExpiredHoldRow {
  id: string;
  slotId: string;
}

export interface ExpireHoldsSummary {
  expiredCount: number;
  affectedSlotIds: string[];
  releasedBySlot: Record<string, number>;
}

export interface ExpireHoldsDeps {
  db?: Pick<typeof prisma, "$transaction">;
  cache?: Pick<typeof redis, "del">;
}

/**
 * Atomically transitions stale HELD reservations (`expiresAt <= NOW()`) to EXPIRED
 * and restores the exact count of released seats on each affected Slot.
 *
 * Concurrency guarantee:
 * - The conditional `UPDATE "Reservation" ... WHERE status = 'HELD' AND "expiresAt" <= NOW()`
 *   acquires row-level locks on matching rows inside PostgreSQL.
 * - If a payment webhook confirms a hold at the exact same millisecond, PostgreSQL
 *   serializes the two UPDATEs on that Reservation row: only ONE can observe
 *   `status = 'HELD'`, eliminating double-confirm / phantom seat restoration races.
 * - Affected slots are updated in deterministic ascending `slotId` order to prevent
 *   lock-order deadlocks across concurrent transactions.
 */
export async function expireStaleHolds(
  deps: ExpireHoldsDeps = {},
): Promise<ExpireHoldsSummary> {
  const db = deps.db ?? prisma;
  const cache = deps.cache ?? redis;

  const { expiredRows, releasedBySlot, sortedSlotIds } =
    await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<ExpiredHoldRow[]>`
        UPDATE "Reservation"
        SET "status" = 'EXPIRED'::"ReservationStatus"
        WHERE "status" = 'HELD'::"ReservationStatus"
          AND "expiresAt" <= NOW()
        RETURNING "id", "slotId"
      `;

      if (rows.length === 0) {
        return {
          expiredRows: rows,
          releasedBySlot: {} as Record<string, number>,
          sortedSlotIds: [] as string[],
        };
      }

      const countsBySlot: Record<string, number> = {};
      for (const row of rows) {
        countsBySlot[row.slotId] = (countsBySlot[row.slotId] ?? 0) + 1;
      }

      const orderedSlotIds = Object.keys(countsBySlot).sort();

      for (const slotId of orderedSlotIds) {
        const releaseCount = countsBySlot[slotId];
        await tx.$executeRaw`
          UPDATE "Slot"
          SET "availableSeats" = "availableSeats" + ${releaseCount},
              "version" = "version" + 1
          WHERE "id" = ${slotId}
        `;
      }

      return {
        expiredRows: rows,
        releasedBySlot: countsBySlot,
        sortedSlotIds: orderedSlotIds,
      };
    });

  if (expiredRows.length > 0) {
    try {
      const holdKeys = expiredRows.map((row) => `hold:${row.id}`);
      await cache.del(...holdKeys);
    } catch (redisErr: unknown) {
      console.error("[expire-holds] Failed to delete Redis hold keys:", redisErr);
    }
  }

  return {
    expiredCount: expiredRows.length,
    affectedSlotIds: sortedSlotIds,
    releasedBySlot,
  };
}
