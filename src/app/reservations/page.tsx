import type { ReservationStatus } from "@prisma/client";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { formatSlotWindow } from "@/components/slot-availability-card";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

function getEffectiveStatus(
  status: ReservationStatus,
  expiresAt: Date,
  nowMs: number,
): ReservationStatus {
  if (status === "HELD" && expiresAt.getTime() <= nowMs) {
    return "EXPIRED";
  }
  return status;
}

function statusBadgeClass(status: ReservationStatus): string {
  switch (status) {
    case "CONFIRMED":
      return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300";
    case "HELD":
      return "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300";
    case "EXPIRED":
      return "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300";
    case "CANCELLED":
      return "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300";
  }
}

async function loadUserReservations(userId: string) {
  const reservations = await prisma.reservation.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      status: true,
      expiresAt: true,
      createdAt: true,
      slot: {
        select: {
          id: true,
          startTime: true,
          endTime: true,
          event: {
            select: {
              title: true,
              slug: true,
            },
          },
        },
      },
    },
  });

  return {
    reservations,
    serverNowMs: Date.now(),
  };
}

async function ReservationsContent() {
  const session = await getSession();
  if (!session) {
    redirect("/login?next=/reservations");
  }

  const { reservations, serverNowMs } = await loadUserReservations(
    session.userId,
  );

  const enriched = reservations.map((res) => ({
    ...res,
    effectiveStatus: getEffectiveStatus(res.status, res.expiresAt, serverNowMs),
  }));

  const activeHoldCount = enriched.filter(
    (r) => r.effectiveStatus === "HELD",
  ).length;
  const confirmedCount = enriched.filter(
    (r) => r.effectiveStatus === "CONFIRMED",
  ).length;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
            Attendee Wallet
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            My Reservations
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Signed in as <span className="font-medium">{session.email}</span> ·
            Track active seat holds, confirmed tickets, and booking history.
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex items-center rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          Browse Events →
        </Link>
      </div>

      {/* KPI Summary */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Active Holds
          </p>
          <p className="mt-1 text-2xl font-bold text-blue-600 dark:text-blue-400">
            {activeHoldCount}
          </p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Confirmed Tickets
          </p>
          <p className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
            {confirmedCount}
          </p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Total Bookings
          </p>
          <p className="mt-1 text-2xl font-bold text-zinc-900 dark:text-zinc-50">
            {enriched.length}
          </p>
        </div>
      </section>

      {enriched.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-12 text-center dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-base font-medium text-zinc-900 dark:text-zinc-100">
            No reservations yet
          </p>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Explore upcoming events and hold a seat to see your tickets here.
          </p>
          <Link
            href="/"
            className="mt-4 inline-flex items-center rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            Explore Events
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {enriched.map((res) => {
            const isActiveHold = res.effectiveStatus === "HELD";
            const isConfirmed = res.effectiveStatus === "CONFIRMED";
            const remainingMinutes = isActiveHold
              ? Math.max(
                  1,
                  Math.ceil((res.expiresAt.getTime() - serverNowMs) / 60_000),
                )
              : 0;

            return (
              <article
                key={res.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center dark:border-zinc-800 dark:bg-zinc-950"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(
                        res.effectiveStatus,
                      )}`}
                    >
                      {res.effectiveStatus}
                    </span>
                    {isActiveHold && (
                      <span className="text-xs font-medium text-blue-700 dark:text-blue-400">
                        ~{remainingMinutes} min remaining
                      </span>
                    )}
                  </div>

                  <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                    <Link
                      href={`/events/${res.slot.event.slug}`}
                      className="hover:underline underline-offset-4"
                    >
                      {res.slot.event.title}
                    </Link>
                  </h2>

                  <p className="text-sm text-zinc-600 dark:text-zinc-400">
                    {formatSlotWindow(res.slot.startTime, res.slot.endTime)}
                  </p>
                  <p className="font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
                    Ticket ID: {res.id}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {isActiveHold ? (
                    <Link
                      href={`/checkout/${res.id}`}
                      className="inline-flex items-center rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700"
                    >
                      Complete Checkout →
                    </Link>
                  ) : isConfirmed ? (
                    <Link
                      href={`/checkout/${res.id}`}
                      className="inline-flex items-center rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                    >
                      View Ticket →
                    </Link>
                  ) : (
                    <Link
                      href={`/events/${res.slot.event.slug}`}
                      className="inline-flex items-center rounded-lg border border-zinc-300 px-3.5 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      Book Again
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function ReservationsPage() {
  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <Suspense
        fallback={
          <div className="space-y-4">
            <div className="h-9 w-56 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="h-20 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
              <div className="h-20 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
              <div className="h-20 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
            </div>
            <div className="h-28 animate-pulse rounded-2xl bg-zinc-200 dark:bg-zinc-800" />
          </div>
        }
      >
        <ReservationsContent />
      </Suspense>
    </main>
  );
}
