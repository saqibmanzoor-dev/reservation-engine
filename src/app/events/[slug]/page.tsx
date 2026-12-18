import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  SlotAvailabilityCard,
  SlotCardSkeleton,
} from "@/components/slot-availability-card";
import { getEventBySlug } from "@/lib/queries";

async function EventDetailContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const event = await getEventBySlug(slug);

  if (!event) {
    notFound();
  }

  return (
    <div>
      <div className="mb-8">
        <Link
          href="/"
          className="text-sm font-medium text-zinc-600 transition hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
        >
          ← Back to all events
        </Link>

        <h1 className="mt-4 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          {event.title}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
          {event.description}
        </p>
        <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
          Organized by <span className="font-medium">{event.organizer.email}</span>{" "}
          · Holds lock a seat for 5 minutes while payment completes.
        </p>
      </div>

      <section aria-labelledby="slots-heading" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2
            id="slots-heading"
            className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100"
          >
            Available Time Slots
          </h2>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            {event.slots.length}{" "}
            {event.slots.length === 1 ? "slot" : "slots"} listed
          </span>
        </div>

        {event.slots.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
            No slots have been added to this event yet.
          </div>
        ) : (
          <div className="space-y-4">
            {event.slots.map((slot) => (
              <Suspense key={slot.id} fallback={<SlotCardSkeleton />}>
                <SlotAvailabilityCard
                  slotId={slot.id}
                  eventSlug={event.slug}
                  showReserveButton
                />
              </Suspense>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default function EventDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <Suspense
        fallback={
          <div className="space-y-4">
            <div className="h-8 w-64 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-4 w-96 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
            <SlotCardSkeleton />
            <SlotCardSkeleton />
          </div>
        }
      >
        <EventDetailContent params={params} />
      </Suspense>
    </main>
  );
}
