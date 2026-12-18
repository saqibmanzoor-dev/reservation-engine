"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { holdSeatAction } from "@/actions/booking";

interface ReserveSeatButtonProps {
  slotId: string;
  eventSlug: string;
  soldOut: boolean;
}

export function ReserveSeatButton({
  slotId,
  eventSlug,
  soldOut,
}: ReserveSeatButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const inFlightKeyRef = useRef<string | null>(null);

  function handleReserve() {
    if (isPending || soldOut) {
      return;
    }

    setError(null);
    const idempotencyKey = inFlightKeyRef.current ?? crypto.randomUUID();
    inFlightKeyRef.current = idempotencyKey;

    startTransition(async () => {
      try {
        const result = await holdSeatAction({ slotId, idempotencyKey });

        if (result.ok) {
          inFlightKeyRef.current = null;
          router.push(`/checkout/${result.reservation.id}`);
          return;
        }

        inFlightKeyRef.current = null;

        if (result.code === "UNAUTHENTICATED") {
          router.push(`/login?next=${encodeURIComponent(`/events/${eventSlug}`)}`);
          return;
        }

        setError(result.error);
        router.refresh();
      } catch {
        inFlightKeyRef.current = null;
        setError("Network error while holding seat. Please retry.");
      }
    });
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      <button
        type="button"
        onClick={handleReserve}
        disabled={soldOut || isPending}
        className="inline-flex items-center justify-center rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-600 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500"
      >
        {soldOut
          ? "Sold Out"
          : isPending
            ? "Holding Seat..."
            : "Reserve Seat"}
      </button>
      {error && (
        <p role="alert" className="max-w-xs text-right text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
