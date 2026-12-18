import { getSlotAvailability } from "@/lib/queries";
import { ReserveSeatButton } from "./reserve-seat-button";

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

const timeOnlyFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

export function formatSlotWindow(startTime: Date, endTime: Date): string {
  return `${dateTimeFormatter.format(startTime)} – ${timeOnlyFormatter.format(endTime)} UTC`;
}

export function SlotCardSkeleton() {
  return (
    <div className="animate-pulse rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2.5">
          <div className="h-4 w-56 rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-3 w-36 rounded bg-zinc-200 dark:bg-zinc-800" />
        </div>
        <div className="h-9 w-28 rounded-lg bg-zinc-200 dark:bg-zinc-800" />
      </div>
      <div className="mt-4 h-2 w-full rounded-full bg-zinc-200 dark:bg-zinc-800" />
    </div>
  );
}

export function CompactSlotSkeleton() {
  return (
    <div className="h-8 animate-pulse rounded-lg border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900" />
  );
}

interface SlotAvailabilityCardProps {
  slotId: string;
  eventSlug: string;
  showReserveButton?: boolean;
}

export async function SlotAvailabilityCard({
  slotId,
  eventSlug,
  showReserveButton = true,
}: SlotAvailabilityCardProps) {
  const slot = await getSlotAvailability(slotId);

  if (!slot) {
    return null;
  }

  const start = new Date(slot.startTime);
  const end = new Date(slot.endTime);
  const soldOut = slot.availableSeats <= 0;
  const takenSeats = Math.max(0, slot.totalCapacity - slot.availableSeats);
  const occupancyPct =
    slot.totalCapacity > 0
      ? Math.min(100, Math.round((takenSeats / slot.totalCapacity) * 100))
      : 100;

  if (!showReserveButton) {
    return (
      <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-900">
        <span className="truncate font-medium text-zinc-700 dark:text-zinc-300">
          {formatSlotWindow(start, end)}
        </span>
        <span
          className={`ml-3 shrink-0 rounded-full px-2 py-0.5 font-semibold ${
            soldOut
              ? "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300"
              : slot.availableSeats <= 5
                ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
          }`}
        >
          {soldOut
            ? "Sold out"
            : `${slot.availableSeats} / ${slot.totalCapacity} left`}
        </span>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-xs dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {formatSlotWindow(start, end)}
            </h3>
            <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
              v{slot.version}
            </span>
            {slot.totalCapacity <= 5 && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                High-Contention Slot
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">
              {slot.availableSeats}
            </span>{" "}
            of {slot.totalCapacity} seats available
          </p>
        </div>

        <ReserveSeatButton
          slotId={slot.id}
          eventSlug={eventSlug}
          soldOut={soldOut}
        />
      </div>

      <div className="mt-4">
        <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
          <div
            className={`h-full rounded-full transition-all ${
              soldOut
                ? "bg-red-500"
                : occupancyPct >= 80
                  ? "bg-amber-500"
                  : "bg-emerald-500"
            }`}
            style={{ width: `${occupancyPct}%` }}
          />
        </div>
        <div className="mt-1.5 flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
          <span>Slot ID: {slot.id}</span>
          <span>{occupancyPct}% claimed</span>
        </div>
      </div>
    </div>
  );
}
