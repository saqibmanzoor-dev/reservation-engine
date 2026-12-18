import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import bcrypt from "bcryptjs";
import { Role } from "@prisma/client";

const CONCURRENT_REQUESTS = 50;
const SLOT_CAPACITY = 5;
const LOAD_TEST_SLOT_ID = "slot-load-test-5";
const LOAD_TEST_EVENT_SLUG = "concurrency-stress-test-event";

function loadDotEnvIfPresent(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) {
    return;
  }

  const contents = fs.readFileSync(envPath, "utf8");
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function percentile(sortedValues: number[], p: number): number {
  if (sortedValues.length === 0) {
    return 0;
  }
  const index = Math.min(
    sortedValues.length - 1,
    Math.ceil((p / 100) * sortedValues.length) - 1,
  );
  return sortedValues[index];
}

function formatMs(ms: number): string {
  return `${ms.toFixed(2)} ms`;
}

async function setupLoadTestSlot(
  prisma: typeof import("../src/lib/prisma").prisma,
): Promise<{ userId: string }> {
  const passwordHash = await bcrypt.hash("Password123!", 10);

  const organizer = await prisma.user.upsert({
    where: { email: "organizer@demo.com" },
    update: {},
    create: {
      email: "organizer@demo.com",
      passwordHash,
      role: Role.ORGANIZER,
    },
    select: { id: true },
  });

  const tester = await prisma.user.upsert({
    where: { email: "user1@demo.com" },
    update: {},
    create: {
      email: "user1@demo.com",
      passwordHash,
      role: Role.USER,
    },
    select: { id: true },
  });

  const event = await prisma.event.upsert({
    where: { slug: LOAD_TEST_EVENT_SLUG },
    update: {},
    create: {
      slug: LOAD_TEST_EVENT_SLUG,
      title: "Concurrency Stress Test Event",
      description:
        "Dedicated synthetic event used by scripts/load-test.ts to verify atomic seat reservation invariants under 50x concurrency.",
      organizerId: organizer.id,
    },
    select: { id: true },
  });

  const startTime = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const endTime = new Date(startTime.getTime() + 2 * 60 * 60 * 1000);

  // Clean slate for the load-test slot: remove prior runs' reservations and reset capacity/version.
  await prisma.$transaction(async (tx) => {
    await tx.reservation.deleteMany({
      where: { slotId: LOAD_TEST_SLOT_ID },
    });

    await tx.slot.upsert({
      where: { id: LOAD_TEST_SLOT_ID },
      update: {
        totalCapacity: SLOT_CAPACITY,
        availableSeats: SLOT_CAPACITY,
        version: 0,
        startTime,
        endTime,
      },
      create: {
        id: LOAD_TEST_SLOT_ID,
        eventId: event.id,
        startTime,
        endTime,
        totalCapacity: SLOT_CAPACITY,
        availableSeats: SLOT_CAPACITY,
        version: 0,
      },
    });
  });

  return { userId: tester.id };
}

async function runLoadTest(): Promise<void> {
  loadDotEnvIfPresent();

  if (!process.env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL is not set. Create .env (cp .env.example .env) before running the load test.",
    );
  }

  // Import Prisma & booking engine after .env is loaded so DATABASE_URL is visible at client init.
  const [{ prisma }, { reserveSeatAtomically }] = await Promise.all([
    import("../src/lib/prisma"),
    import("../src/lib/booking-engine"),
  ]);

  try {
    console.log(
      `\nPreparing slot "${LOAD_TEST_SLOT_ID}" (totalCapacity=${SLOT_CAPACITY}, availableSeats=${SLOT_CAPACITY})...`,
    );
    const { userId } = await setupLoadTestSlot(prisma);

    console.log(
      `Firing ${CONCURRENT_REQUESTS} simultaneous atomic booking requests via Promise.allSettled...\n`,
    );

    const runPrefix = `loadtest-${Date.now()}`;
    const startAll = performance.now();

    const settled = await Promise.allSettled(
      Array.from({ length: CONCURRENT_REQUESTS }, (_, idx) => {
        const idempotencyKey = `${runPrefix}-${idx}-${crypto.randomUUID()}`;
        const reqStart = performance.now();

        return reserveSeatAtomically({
          slotId: LOAD_TEST_SLOT_ID,
          userId,
          idempotencyKey,
        }).then((outcome) => ({
          outcome,
          latencyMs: performance.now() - reqStart,
        }));
      }),
    );

    const totalTimeMs = performance.now() - startAll;

    let succeeded = 0;
    let soldOut = 0;
    let otherFailures = 0;
    const latencies: number[] = [];

    for (const item of settled) {
      if (item.status === "rejected") {
        otherFailures += 1;
        console.error("Unexpected promise rejection:", item.reason);
        continue;
      }

      latencies.push(item.value.latencyMs);
      if (item.value.outcome.ok) {
        succeeded += 1;
      } else if (item.value.outcome.code === "SLOT_SOLD_OUT") {
        soldOut += 1;
      } else {
        otherFailures += 1;
        console.error("Unexpected failure outcome:", item.value.outcome);
      }
    }

    latencies.sort((a, b) => a - b);
    const minMs = latencies[0] ?? 0;
    const avgMs =
      latencies.length > 0
        ? latencies.reduce((acc, v) => acc + v, 0) / latencies.length
        : 0;
    const p50Ms = percentile(latencies, 50);
    const p95Ms = percentile(latencies, 95);
    const maxMs = latencies[latencies.length - 1] ?? 0;

    // Query PostgreSQL directly after all 50 requests settle.
    const [slotAfter, heldCountInDb] = await Promise.all([
      prisma.slot.findUniqueOrThrow({
        where: { id: LOAD_TEST_SLOT_ID },
        select: {
          id: true,
          totalCapacity: true,
          availableSeats: true,
          version: true,
        },
      }),
      prisma.reservation.count({
        where: {
          slotId: LOAD_TEST_SLOT_ID,
          status: "HELD",
        },
      }),
    ]);

    const assertions: Array<{
      name: string;
      expected: string;
      actual: string;
      pass: boolean;
    }> = [
      {
        name: "Succeeded bookings",
        expected: String(SLOT_CAPACITY),
        actual: String(succeeded),
        pass: succeeded === SLOT_CAPACITY,
      },
      {
        name: "Rejected with SLOT_SOLD_OUT",
        expected: String(CONCURRENT_REQUESTS - SLOT_CAPACITY),
        actual: String(soldOut),
        pass: soldOut === CONCURRENT_REQUESTS - SLOT_CAPACITY,
      },
      {
        name: "Unexpected errors",
        expected: "0",
        actual: String(otherFailures),
        pass: otherFailures === 0,
      },
      {
        name: "DB Slot.availableSeats",
        expected: "0",
        actual: String(slotAfter.availableSeats),
        pass: slotAfter.availableSeats === 0,
      },
      {
        name: "DB HELD reservations count",
        expected: String(SLOT_CAPACITY),
        actual: String(heldCountInDb),
        pass: heldCountInDb === SLOT_CAPACITY,
      },
      {
        name: "DB Slot.version increments",
        expected: String(SLOT_CAPACITY),
        actual: String(slotAfter.version),
        pass: slotAfter.version === SLOT_CAPACITY,
      },
    ];

    const allPassed = assertions.every((a) => a.pass);

    console.log("==============================================================");
    console.log("  HIGH-CONCURRENCY SEAT RESERVATION STRESS-TEST REPORT");
    console.log("==============================================================");
    console.table([
      { Metric: "Test Slot ID", Value: slotAfter.id },
      { Metric: "Initial Capacity", Value: SLOT_CAPACITY },
      { Metric: "Simultaneous Requests", Value: CONCURRENT_REQUESTS },
      { Metric: "Succeeded (HELD)", Value: succeeded },
      { Metric: "Failed (SLOT_SOLD_OUT)", Value: soldOut },
      { Metric: "Other Errors", Value: otherFailures },
      { Metric: "Final DB availableSeats", Value: slotAfter.availableSeats },
      { Metric: "Final DB HELD Count", Value: heldCountInDb },
      { Metric: "Final DB Slot Version", Value: slotAfter.version },
      { Metric: "Total Wall Time", Value: formatMs(totalTimeMs) },
      {
        Metric: "Latency (min / p50 / avg)",
        Value: `${formatMs(minMs)} / ${formatMs(p50Ms)} / ${formatMs(avgMs)}`,
      },
      {
        Metric: "Latency (p95 / max)",
        Value: `${formatMs(p95Ms)} / ${formatMs(maxMs)}`,
      },
    ]);

    console.log("\nInvariant Assertions:");
    console.table(
      assertions.map((a) => ({
        Invariant: a.name,
        Expected: a.expected,
        Actual: a.actual,
        Result: a.pass ? "PASS" : "FAIL",
      })),
    );

    if (!allPassed) {
      console.error("\nFAIL: One or more concurrency invariants were violated!");
      process.exitCode = 1;
      return;
    }

    console.log(
      "\nPASS: Zero overselling verified across 50 simultaneous booking requests.",
    );
  } finally {
    await prisma.$disconnect();
  }
}

runLoadTest().catch((err: unknown) => {
  console.error("\nLoad test crashed:", err);
  process.exitCode = 1;
});
