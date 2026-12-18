# SeatEngine — High-Concurrency Event & Seat/Slot Reservation Engine

A production-grade, concurrency-safe event and seat reservation engine built with **Next.js App Router (TypeScript strict mode)**, **PostgreSQL (Prisma + raw atomic SQL + DB `CHECK` invariants)**, and **Redis (`ioredis` Lua sliding-window rate limiting + hold TTL tracking)**.

---

## Problem Statement

Naive seat-booking implementations fail catastrophically under flash-sale traffic due to **Time-of-Check to Time-of-Use (TOCTOU)** race conditions:

```ts
// ❌ BROKEN UNDER CONCURRENCY
const slot = await prisma.slot.findUnique({ where: { id: slotId } });
if (slot.availableSeats > 0) {
  // 20 concurrent requests all read availableSeats = 1 and enter this block!
  await prisma.slot.update({ where: { id: slotId }, data: { availableSeats: slot.availableSeats - 1 } });
  await prisma.reservation.create({ ... });
}
```

Under simultaneous traffic, naive apps suffer from four distinct failure modes:
1. **Overselling:** Multiple concurrent requests observe `availableSeats > 0` before any transaction commits, selling 15 tickets for a 5-seat slot.
2. **Duplicate charges / leaked seats on retry:** Network retries or double-clicks create multiple holds for the same checkout attempt unless guarded by database-enforced **idempotency keys**.
3. **Abandoned hold leakage:** Seats locked by users who close the checkout tab remain unavailable forever without an atomic TTL expiry sweep.
4. **Webhook vs. Expiry race:** A payment confirmation webhook arriving at the exact millisecond an expiry job runs can confirm a reservation whose seat was simultaneously released back to inventory.

**SeatEngine** eliminates all four failure modes using PostgreSQL row-level locking, conditional atomic SQL updates, database-level `CHECK` constraints, idempotency keys, HMAC-SHA256 webhook verification, and atomic Redis Lua rate limiting.

---

## Architecture Diagram

```mermaid
flowchart TB
    Browser["Browser (React 19 + Next.js App Router)"]
    MW["Next.js 16 Proxy (src/proxy.ts)<br/>jose JWT Verification + RBAC Redirects"]
    RSC["Server Components<br/>/, /events/[slug], /checkout/[id], /reservations, /dashboard<br/>'use cache' + cacheTag + Suspense"]
    SA["Server Actions<br/>holdSeatAction, createEventAction,<br/>createSlotAction, cancelReservationAction"]
    RH["Route Handlers<br/>POST /api/webhooks/payment (HMAC-SHA256)<br/>GET & POST /api/cron/expire-holds (CRON_SECRET)"]
    Redis[("Redis (ioredis)<br/>1. Lua Sliding-Window Rate Limiter<br/>2. hold:{id} 300s TTL Keys")]
    PG[("PostgreSQL (Prisma + Raw SQL)<br/>1. UPDATE Slot WHERE availableSeats > 0<br/>2. CHECK (0 <= availableSeats <= totalCapacity)<br/>3. UNIQUE idempotencyKey<br/>4. Atomic HELD -> CONFIRMED / EXPIRED / CANCELLED")]

    Browser --> MW
    MW --> RSC
    Browser --> SA
    Browser -->|"Simulated / External Payment"| RH

    RSC -->|"Cached queries (events, event-slug, slot-id)"| PG
    SA -->|"1. Atomic Lua rate limit"| Redis
    SA -->|"2. Atomic $transaction hold / cancel"| PG
    SA -->|"3. Set/Del hold TTL key"| Redis
    SA -.->|"4. revalidateTag(expire: 0)"| RSC

    RH -->|"Atomic conditional UPDATE"| PG
    RH -->|"Del expired/confirmed hold keys"| Redis
    RH -.->|"revalidateTag(expire: 0)"| RSC
```

---

## Key Engineering Trade-offs

### 1. Atomic Conditional SQL vs. Pessimistic Locking vs. Redis-Only Locks

| Strategy | How It Works | Pros | Cons / Risks | Why Chosen / Rejected |
| :--- | :--- | :--- | :--- | :--- |
| **Atomic Conditional SQL** *(Used)* | `UPDATE "Slot" SET "availableSeats" = "availableSeats" - 1, "version" = "version" + 1 WHERE "id" = $1 AND "availableSeats" > 0 RETURNING *` inside `prisma.$transaction`, backed by a PostgreSQL `CHECK` constraint | Minimal row-lock hold duration (no pre-read round trip); database enforces capacity invariants even if app code has a bug; zero split-brain | Serializes hot-row updates inside Postgres (mitigated by keeping tx sub-10ms) | **Chosen:** Best balance of strict ACID correctness, simplicity, and throughput for single-row inventory counters |
| **Pessimistic Locking** (`SELECT ... FOR UPDATE`) | Explicitly lock slot row, read into app memory, validate in JS, then `UPDATE` | Useful when multi-table business rules require complex branching before deciding whether to update | Extra network round-trip while holding row lock; longer contention window; still relies on app logic unless paired with `CHECK` constraint | **Rejected** for seat decrement because a single conditional `UPDATE ... RETURNING` acquires the exact same row lock with fewer round-trips |
| **Redis-Only Locks / `DECR`** | Decrement a counter in Redis (or acquire Redlock) and asynchronously write to Postgres | Very high raw ops/sec in memory | Split-brain risk on Redis crash/failover; Redis eviction or network partition can desync seats from durable bookings | **Rejected as source of truth:** Redis is used for **rate limiting** (atomic Lua sliding window) and **ephemeral hold TTL tracking**, while PostgreSQL remains the authoritative ledger |

### 2. Server Actions vs. Route Handlers

- **Server Actions (`src/actions/*.ts`)** are used for first-party user-initiated mutations (`signupAction`, `loginAction`, `holdSeatAction`, `createEventAction`, `createSlotAction`, `cancelReservationAction`):
  - End-to-end TypeScript types shared directly with React 19 `useActionState` / `useTransition`.
  - Built-in CSRF origin checks and direct `cookies()` / `revalidateTag(..., { expire: 0 })` integration.
- **Route Handlers (`src/app/api/**`)** are used for external machine-to-machine endpoints (`/api/webhooks/payment`, `/api/cron/expire-holds`):
  - Require raw UTF-8 request body access (`request.text()`) for timing-safe HMAC-SHA256 signature verification (`x-webhook-signature`).
  - Must return explicit HTTP status codes (`401 Unauthorized`, `200 OK` idempotent retry, `409 Conflict` refund signal) for payment providers and cron schedulers.

### 3. Race-Free Webhook vs. Expiry Sweep
Both `/api/webhooks/payment` and `expireStaleHolds()` execute conditional row-locking updates against `"Reservation"` requiring `status = 'HELD'`:
- PostgreSQL serializes concurrent updates to the same `"Reservation"` row via `Read Committed` `EvalPlanQual` re-evaluation.
- Whichever transaction commits first wins; the second observes `0` updated rows.
- If expiry wins first, the webhook returns `409 Conflict` so the payment provider issues a refund. If the webhook wins first, the expiry sweep skips the row and never restores a seat for a confirmed ticket.

---

## Load Test Results

Run the standalone concurrency proof script (`50` simultaneous requests competing for `5` seats via `Promise.allSettled`):

```bash
npx tsx scripts/load-test.ts
```

Actual terminal output verified against **Neon Serverless PostgreSQL (`ap-southeast-1`)**:

```text
Preparing slot "slot-load-test-5" (totalCapacity=5, availableSeats=5)...
Firing 50 simultaneous atomic booking requests via Promise.allSettled...

==============================================================
  HIGH-CONCURRENCY SEAT RESERVATION STRESS-TEST REPORT
==============================================================
┌─────────┬─────────────────────────────┬───────────────────────────────────────┐
│ (index) │ Metric                      │ Value                                 │
├─────────┼─────────────────────────────┼───────────────────────────────────────┤
│ 0       │ 'Test Slot ID'              │ 'slot-load-test-5'                    │
│ 1       │ 'Initial Capacity'          │ 5                                     │
│ 2       │ 'Simultaneous Requests'     │ 50                                    │
│ 3       │ 'Succeeded (HELD)'          │ 5                                     │
│ 4       │ 'Failed (SLOT_SOLD_OUT)'    │ 45                                    │
│ 5       │ 'Other Errors'              │ 0                                     │
│ 6       │ 'Final DB availableSeats'   │ 0                                     │
│ 7       │ 'Final DB HELD Count'       │ 5                                     │
│ 8       │ 'Final DB Slot Version'     │ 5                                     │
│ 9       │ 'Total Wall Time'           │ '2669.70 ms'                          │
│ 10      │ 'Latency (min / p50 / avg)' │ '801.46 ms / 2186.22 ms / 2090.99 ms' │
│ 11      │ 'Latency (p95 / max)'       │ '2474.11 ms / 2668.45 ms'             │
└─────────┴─────────────────────────────┴───────────────────────────────────────┘

Invariant Assertions:
┌─────────┬───────────────────────────────┬──────────┬────────┬────────┐
│ (index) │ Invariant                     │ Expected │ Actual │ Result │
├─────────┼───────────────────────────────┼──────────┼────────┼────────┤
│ 0       │ 'Succeeded bookings'          │ '5'      │ '5'    │ 'PASS' │
│ 1       │ 'Rejected with SLOT_SOLD_OUT' │ '45'     │ '45'   │ 'PASS' │
│ 2       │ 'Unexpected errors'           │ '0'      │ '0'    │ 'PASS' │
│ 3       │ 'DB Slot.availableSeats'      │ '0'      │ '0'    │ 'PASS' │
│ 4       │ 'DB HELD reservations count'  │ '5'      │ '5'    │ 'PASS' │
│ 5       │ 'DB Slot.version increments'  │ '5'      │ '5'    │ 'PASS' │
└─────────┴───────────────────────────────┴──────────┴────────┴────────┘

PASS: Zero overselling verified across 50 simultaneous booking requests.
```

Verified invariants checked automatically by `scripts/load-test.ts`:
- Exactly `5` reservations succeed (`HELD`).
- Exactly `45` fail with `SLOT_SOLD_OUT` (`0` unexpected errors).
- Final PostgreSQL `Slot.availableSeats === 0` (never negative).
- Final PostgreSQL `HELD` reservation count for the slot === `5`.
- Final PostgreSQL `Slot.version === 5`.

---

## Local Setup & Demo Credentials

### Prerequisites
- Node.js 20+
- PostgreSQL 16+
- Redis 7+

### 1. Configure Environment
```bash
npm install
cp .env.example .env
```

### 2. Start PostgreSQL & Redis (Docker Compose)
```bash
docker compose up -d
```

### 3. Migrate, Seed, Test, and Run
```bash
npx prisma migrate dev
npx prisma db seed
npm test
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Scheduled Hold Expiry & CI
- **Vercel Cron (`vercel.json`):** Calls `GET /api/cron/expire-holds` every 5 minutes with `Authorization: Bearer $CRON_SECRET` (`POST` with `x-cron-secret` is also supported for external schedulers).
- **CI (`.github/workflows/ci.yml`):** Runs `prisma generate`, `tsc --noEmit`, `npm run lint`, and `npm test` on pushes and PRs to `main`.
- **Production Organizer Signup Guard:** Self-selecting `ORGANIZER` on `/signup` is enabled in development and disabled by default in production unless `ALLOW_ORGANIZER_SIGNUP="true"` is explicitly set.

### Demo Credentials (Seeded by `prisma/seed.ts`)

| Role | Email | Password | Access |
| :--- | :--- | :--- | :--- |
| **ORGANIZER** | `organizer@demo.com` | `Password123!` | Full access + `/reservations` + `/dashboard` (create events/slots, view occupancy, cancel & restore seats) |
| **USER** | `user1@demo.com` | `Password123!` | Browse events, hold seats, complete checkout, view `/reservations` (`/dashboard` blocked by RBAC) |
| **USER** | `user2@demo.com` | `Password123!` | Browse events, hold seats, complete checkout, view `/reservations` (`/dashboard` blocked by RBAC) |

> On `/login`, you can also use the **1-Click Demo Login** buttons to switch between Organizer and User accounts instantly.
