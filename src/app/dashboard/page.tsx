import type { ReservationStatus } from "@prisma/client";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { formatSlotWindow } from "@/components/slot-availability-card";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { CancelReservationButton } from "./cancel-reservation-button";
import { CreateEventForm } from "./create-event-form";
import { CreateSlotForm } from "./create-slot-form";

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

async function DashboardContent() {
  const session = await getSession();

  if (!session) {
    redirect("/login?next=/dashboard");
  }

  if (session.role !== "ORGANIZER") {
    redirect("/?error=unauthorized");
  }

  const events = await prisma.event.findMany({
    where: { organizerId: session.userId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      title: true,
      slug: true,
      slots: {
        orderBy: { startTime: "asc" },
        select: {
          id: true,
          startTime: true,
          endTime: true,
          totalCapacity: true,
          availableSeats: true,
          version: true,
        },
      },
    },
  });

  const allSlots = events.flatMap((event) =>
    event.slots.map((slot) => ({
      ...slot,
      eventTitle: event.title,
      eventSlug: event.slug,
    })),
  );

  const slotIds = allSlots.map((slot) => slot.id);

  const [statusCounts, reservations] = await Promise.all([
    slotIds.length > 0
      ? prisma.reservation.groupBy({
          by: ["slotId", "status"],
          where: {
            slotId: { in: slotIds },
            status: { in: ["HELD", "CONFIRMED"] },
          },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    slotIds.length > 0
      ? prisma.reservation.findMany({
          where: { slotId: { in: slotIds } },
          orderBy: { createdAt: "desc" },
          take: 50,
          select: {
            id: true,
            status: true,
            expiresAt: true,
            createdAt: true,
            user: {
              select: { email: true },
            },
            slot: {
              select: {
                id: true,
                startTime: true,
                endTime: true,
                event: {
                  select: { title: true, slug: true },
                },
              },
            },
          },
        })
      : Promise.resolve([]),
  ]);

  const countsBySlot = new Map<string, { held: number; confirmed: number }>();
  let totalHeld = 0;
  let totalConfirmed = 0;

  for (const row of statusCounts) {
    const entry = countsBySlot.get(row.slotId) ?? { held: 0, confirmed: 0 };
    if (row.status === "HELD") {
      entry.held = row._count._all;
      totalHeld += row._count._all;
    } else if (row.status === "CONFIRMED") {
      entry.confirmed = row._count._all;
      totalConfirmed += row._count._all;
    }
    countsBySlot.set(row.slotId, entry);
  }

  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
          Organizer Control Plane
        </p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          Organizer Dashboard
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Signed in as <span className="font-medium">{session.email}</span> ·
          Manage events, slots, live occupancy, and atomic cancellations.
        </p>
      </div>

      {/* KPI Summary */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Events</p>
          <p className="mt-1 text-2xl font-bold text-zinc-900 dark:text-zinc-50">
            {events.length}
          </p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Slots</p>
          <p className="mt-1 text-2xl font-bold text-zinc-900 dark:text-zinc-50">
            {allSlots.length}
          </p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Active Holds</p>
          <p className="mt-1 text-2xl font-bold text-blue-600 dark:text-blue-400">
            {totalHeld}
          </p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Confirmed</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
            {totalConfirmed}
          </p>
        </div>
      </section>

      {/* Create Event & Add Slot Forms */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CreateEventForm />
        <CreateSlotForm
          events={events.map((e) => ({ id: e.id, title: e.title }))}
        />
      </section>

      {/* Live Occupancy Table */}
      <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-950">
        <div className="border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Live Slot Occupancy
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Real-time breakdown of capacity, available seats, active holds, and
            confirmed tickets per slot.
          </p>
        </div>

        {allSlots.length === 0 ? (
          <p className="p-6 text-sm text-zinc-500 dark:text-zinc-400">
            No slots yet. Add a slot above to start accepting reservations.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                <tr>
                  <th className="px-6 py-3">Event &amp; Slot</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Available</th>
                  <th className="px-4 py-3 text-right">HELD</th>
                  <th className="px-4 py-3 text-right">CONFIRMED</th>
                  <th className="px-4 py-3 text-right">Version</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {allSlots.map((slot) => {
                  const counts = countsBySlot.get(slot.id) ?? {
                    held: 0,
                    confirmed: 0,
                  };
                  return (
                    <tr
                      key={slot.id}
                      className="hover:bg-zinc-50/80 dark:hover:bg-zinc-900/50"
                    >
                      <td className="px-6 py-3.5">
                        <Link
                          href={`/events/${slot.eventSlug}`}
                          className="font-medium text-zinc-900 hover:underline dark:text-zinc-100"
                        >
                          {slot.eventTitle}
                        </Link>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">
                          {formatSlotWindow(slot.startTime, slot.endTime)}
                        </div>
                        <div className="font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
                          {slot.id}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-medium">
                        {slot.totalCapacity}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                        {slot.availableSeats}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-medium text-blue-700 dark:text-blue-400">
                        {counts.held}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-medium text-zinc-900 dark:text-zinc-100">
                        {counts.confirmed}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-zinc-500">
                        v{slot.version}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Reservations Management Table */}
      <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-950">
        <div className="border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Reservations (Latest 50)
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Cancelling a <span className="font-semibold">HELD</span> or{" "}
            <span className="font-semibold">CONFIRMED</span> reservation
            atomically transitions it to{" "}
            <span className="font-semibold">CANCELLED</span> and restores 1 seat.
          </p>
        </div>

        {reservations.length === 0 ? (
          <p className="p-6 text-sm text-zinc-500 dark:text-zinc-400">
            No reservations recorded yet for your events.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                <tr>
                  <th className="px-6 py-3">Reservation &amp; Attendee</th>
                  <th className="px-4 py-3">Event / Slot</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {reservations.map((res) => {
                  const canCancel =
                    res.status === "HELD" || res.status === "CONFIRMED";
                  return (
                    <tr
                      key={res.id}
                      className="hover:bg-zinc-50/80 dark:hover:bg-zinc-900/50"
                    >
                      <td className="px-6 py-3.5">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">
                          {res.user.email}
                        </div>
                        <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                          {res.id}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-zinc-800 dark:text-zinc-200">
                          {res.slot.event.title}
                        </div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">
                          {formatSlotWindow(res.slot.startTime, res.slot.endTime)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(
                            res.status,
                          )}`}
                        >
                          {res.status}
                        </span>
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        {canCancel ? (
                          <CancelReservationButton reservationId={res.id} />
                        ) : (
                          <span className="text-xs text-zinc-400 dark:text-zinc-500">
                            —
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <Suspense
        fallback={
          <div className="space-y-6">
            <div className="h-10 w-64 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
            <div className="grid grid-cols-4 gap-4">
              <div className="h-20 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
              <div className="h-20 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
              <div className="h-20 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
              <div className="h-20 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
            </div>
            <div className="h-64 animate-pulse rounded-2xl bg-zinc-200 dark:bg-zinc-800" />
          </div>
        }
      >
        <DashboardContent />
      </Suspense>
    </main>
  );
}
