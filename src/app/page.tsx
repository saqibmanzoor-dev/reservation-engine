import Link from "next/link";
import { Suspense } from "react";
import {
  CompactSlotSkeleton,
  SlotAvailabilityCard,
} from "@/components/slot-availability-card";
import { getPublicEvents } from "@/lib/queries";

async function UnauthorizedNotice({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const resolved = await searchParams;
  if (resolved.error !== "unauthorized") {
    return null;
  }

  return (
    <div
      role="alert"
      className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
    >
      Organizer access is required to view the dashboard. Sign in with an{" "}
      <span className="font-semibold">ORGANIZER</span> account to continue.
    </div>
  );
}

async function EventCatalogList() {
  const events = await getPublicEvents();

  if (events.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-12 text-center dark:border-zinc-800 dark:bg-zinc-950">
        <p className="text-base font-medium text-zinc-900 dark:text-zinc-100">
          No events published yet
        </p>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Seed the database or sign in as an Organizer to create your first
          event and slots.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
      {events.map((event) => (
        <article
          key={event.id}
          className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-6 shadow-xs transition hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-700"
        >
          <div>
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
                <Link
                  href={`/events/${event.slug}`}
                  className="hover:underline underline-offset-4"
                >
                  {event.title}
                </Link>
              </h2>
              <span className="shrink-0 rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                {event.slots.length}{" "}
                {event.slots.length === 1 ? "slot" : "slots"}
              </span>
            </div>

            <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
              {event.description}
            </p>

            <div className="mt-4 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Live Slot Availability
              </p>
              {event.slots.length === 0 ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  No time slots scheduled yet.
                </p>
              ) : (
                event.slots.map((slot) => (
                  <Suspense key={slot.id} fallback={<CompactSlotSkeleton />}>
                    <SlotAvailabilityCard
                      slotId={slot.id}
                      eventSlug={event.slug}
                      showReserveButton={false}
                    />
                  </Suspense>
                ))
              )}
            </div>
          </div>

          <div className="mt-6 flex items-center justify-between border-t border-zinc-100 pt-4 dark:border-zinc-900">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Host: {event.organizer.email}
            </span>
            <Link
              href={`/events/${event.slug}`}
              className="inline-flex items-center rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              View Slots &amp; Reserve →
            </Link>
          </div>
        </article>
      ))}
    </div>
  );
}

export default function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <Suspense fallback={null}>
        <UnauthorizedNotice searchParams={searchParams} />
      </Suspense>

      <section className="mb-10">
        <p className="text-xs font-semibold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
          High-Concurrency Reservation Engine
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-zinc-900 sm:text-4xl dark:text-zinc-50">
          Upcoming Events &amp; Live Seats
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
          Every seat hold is protected by PostgreSQL atomic row updates,
          database-level capacity invariants, idempotency keys, and Redis
          sliding-window rate limiting.
        </p>
      </section>

      <Suspense
        fallback={
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="h-64 animate-pulse rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950" />
            <div className="h-64 animate-pulse rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950" />
          </div>
        }
      >
        <EventCatalogList />
      </Suspense>
    </main>
  );
}
