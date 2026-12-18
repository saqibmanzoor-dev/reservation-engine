import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma, ReservationStatus } from "@prisma/client";
import {
  reserveSeatAtomically,
  type ReserveSeatDeps,
} from "@/lib/booking-engine";
import { expireStaleHolds, type ExpireHoldsDeps } from "@/lib/expire-holds";

function makeReservation(
  overrides: Partial<{
    id: string;
    slotId: string;
    userId: string;
    status: ReservationStatus;
    idempotencyKey: string;
  }> = {},
) {
  const now = new Date();
  return {
    id: overrides.id ?? "res_1",
    slotId: overrides.slotId ?? "slot_1",
    userId: overrides.userId ?? "user_1",
    status: overrides.status ?? ReservationStatus.HELD,
    idempotencyKey: overrides.idempotencyKey ?? "idem-key-12345678",
    expiresAt: new Date(now.getTime() + 300_000),
    createdAt: now,
  };
}

describe("reserveSeatAtomically", () => {
  it("replays existing reservation on idempotency fast-path without starting a transaction", async () => {
    const existing = makeReservation();
    let txCalls = 0;

    const fakeDb = {
      reservation: {
        findUnique: async () => existing,
      },
      slot: {
        findUnique: async () => null,
      },
      $transaction: async () => {
        txCalls += 1;
        throw new Error("should not run transaction on fast-path replay");
      },
    } as unknown as NonNullable<ReserveSeatDeps["db"]>;

    const outcome = await reserveSeatAtomically(
      {
        slotId: existing.slotId,
        userId: existing.userId,
        idempotencyKey: existing.idempotencyKey,
      },
      { db: fakeDb },
    );

    assert.equal(txCalls, 0);
    assert.equal(outcome.ok, true);
    if (outcome.ok) {
      assert.equal(outcome.idempotentReplay, true);
      assert.equal(outcome.reservation.id, existing.id);
    }
  });

  it("returns IDEMPOTENCY_CONFLICT when key belongs to a different user or slot", async () => {
    const existing = makeReservation({ userId: "other_user" });

    const fakeDb = {
      reservation: { findUnique: async () => existing },
      slot: { findUnique: async () => null },
      $transaction: async () => {
        throw new Error("should not run transaction on conflict");
      },
    } as unknown as NonNullable<ReserveSeatDeps["db"]>;

    const outcome = await reserveSeatAtomically(
      {
        slotId: existing.slotId,
        userId: "user_1",
        idempotencyKey: existing.idempotencyKey,
      },
      { db: fakeDb },
    );

    assert.equal(outcome.ok, false);
    if (!outcome.ok) {
      assert.equal(outcome.code, "IDEMPOTENCY_CONFLICT");
    }
  });

  it("decrements slot and inserts HELD reservation atomically", async () => {
    const created = makeReservation({ id: "res_new" });

    const fakeDb = {
      reservation: { findUnique: async () => null },
      slot: { findUnique: async () => null },
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
        callback({
          $queryRaw: async () => [
            {
              id: created.slotId,
              eventId: "evt_1",
              availableSeats: 4,
              totalCapacity: 5,
              version: 1,
            },
          ],
          reservation: {
            create: async () => created,
          },
        }),
    } as unknown as NonNullable<ReserveSeatDeps["db"]>;

    const outcome = await reserveSeatAtomically(
      {
        slotId: created.slotId,
        userId: created.userId,
        idempotencyKey: created.idempotencyKey,
      },
      { db: fakeDb },
    );

    assert.equal(outcome.ok, true);
    if (outcome.ok) {
      assert.equal(outcome.idempotentReplay, false);
      assert.equal(outcome.reservation.id, "res_new");
    }
  });

  it("returns SLOT_SOLD_OUT when conditional UPDATE affects 0 rows on an existing slot", async () => {
    const fakeDb = {
      reservation: { findUnique: async () => null },
      slot: { findUnique: async () => ({ id: "slot_1" }) },
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
        callback({
          $queryRaw: async () => [],
          reservation: { create: async () => null },
        }),
    } as unknown as NonNullable<ReserveSeatDeps["db"]>;

    const outcome = await reserveSeatAtomically(
      {
        slotId: "slot_1",
        userId: "user_1",
        idempotencyKey: "idem-key-soldout-1",
      },
      { db: fakeDb },
    );

    assert.equal(outcome.ok, false);
    if (!outcome.ok) {
      assert.equal(outcome.code, "SLOT_SOLD_OUT");
    }
  });

  it("returns SLOT_NOT_FOUND when conditional UPDATE affects 0 rows and slot does not exist", async () => {
    const fakeDb = {
      reservation: { findUnique: async () => null },
      slot: { findUnique: async () => null },
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
        callback({
          $queryRaw: async () => [],
          reservation: { create: async () => null },
        }),
    } as unknown as NonNullable<ReserveSeatDeps["db"]>;

    const outcome = await reserveSeatAtomically(
      {
        slotId: "missing_slot",
        userId: "user_1",
        idempotencyKey: "idem-key-missing-1",
      },
      { db: fakeDb },
    );

    assert.equal(outcome.ok, false);
    if (!outcome.ok) {
      assert.equal(outcome.code, "SLOT_NOT_FOUND");
    }
  });

  it("recovers cleanly as idempotent replay on concurrent P2002 unique constraint race", async () => {
    const existing = makeReservation({ id: "res_race" });
    let findCalls = 0;

    const fakeDb = {
      reservation: {
        findUnique: async () => {
          findCalls += 1;
          return findCalls === 1 ? null : existing;
        },
      },
      slot: { findUnique: async () => null },
      $transaction: async () => {
        throw new Prisma.PrismaClientKnownRequestError("Unique constraint", {
          code: "P2002",
          clientVersion: "6.19.3",
        });
      },
    } as unknown as NonNullable<ReserveSeatDeps["db"]>;

    const outcome = await reserveSeatAtomically(
      {
        slotId: existing.slotId,
        userId: existing.userId,
        idempotencyKey: existing.idempotencyKey,
      },
      { db: fakeDb },
    );

    assert.equal(outcome.ok, true);
    if (outcome.ok) {
      assert.equal(outcome.idempotentReplay, true);
      assert.equal(outcome.reservation.id, "res_race");
    }
  });
});

describe("expireStaleHolds", () => {
  it("restores seat counts per slot in ascending slotId order and cleans Redis hold keys", async () => {
    const executedSlotUpdates: Array<{ count: number; slotId: string }> = [];
    const deletedKeys: string[][] = [];

    const fakeDb = {
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
        callback({
          $queryRaw: async () => [
            { id: "res_b1", slotId: "slot_b" },
            { id: "res_a1", slotId: "slot_a" },
            { id: "res_b2", slotId: "slot_b" },
          ],
          $executeRaw: async (
            _strings: TemplateStringsArray,
            count: number,
            slotId: string,
          ) => {
            executedSlotUpdates.push({ count, slotId });
            return 1;
          },
        }),
    } as unknown as NonNullable<ExpireHoldsDeps["db"]>;

    const fakeCache = {
      del: async (...keys: string[]) => {
        deletedKeys.push(keys);
        return keys.length;
      },
    } as unknown as NonNullable<ExpireHoldsDeps["cache"]>;

    const summary = await expireStaleHolds({ db: fakeDb, cache: fakeCache });

    assert.equal(summary.expiredCount, 3);
    assert.deepEqual(summary.affectedSlotIds, ["slot_a", "slot_b"]);
    assert.deepEqual(summary.releasedBySlot, { slot_a: 1, slot_b: 2 });
    assert.deepEqual(executedSlotUpdates, [
      { count: 1, slotId: "slot_a" },
      { count: 2, slotId: "slot_b" },
    ]);
    assert.deepEqual(deletedKeys, [["hold:res_b1", "hold:res_a1", "hold:res_b2"]]);
  });

  it("returns zeroed summary and skips Redis when no holds are stale", async () => {
    let delCalls = 0;

    const fakeDb = {
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
        callback({
          $queryRaw: async () => [],
          $executeRaw: async () => 0,
        }),
    } as unknown as NonNullable<ExpireHoldsDeps["db"]>;

    const fakeCache = {
      del: async () => {
        delCalls += 1;
        return 0;
      },
    } as unknown as NonNullable<ExpireHoldsDeps["cache"]>;

    const summary = await expireStaleHolds({ db: fakeDb, cache: fakeCache });

    assert.deepEqual(summary, {
      expiredCount: 0,
      affectedSlotIds: [],
      releasedBySlot: {},
    });
    assert.equal(delCalls, 0);
  });
});
