"use client";

import type { ReservationStatus } from "@prisma/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { simulateSuccessfulPaymentAction } from "@/actions/payment-simulator";

interface CheckoutClientProps {
  reservationId: string;
  initialStatus: ReservationStatus;
  expiresAt: string;
  serverNowMs: number;
  eventTitle: string;
  eventSlug: string;
  slotWindow: string;
  userEmail: string;
  initiallyExpired: boolean;
}

function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function CheckoutClient({
  reservationId,
  initialStatus,
  expiresAt,
  serverNowMs,
  eventTitle,
  eventSlug,
  slotWindow,
  userEmail,
  initiallyExpired,
}: CheckoutClientProps) {
  const router = useRouter();
  const [status, setStatus] = useState<ReservationStatus>(
    initialStatus === "HELD" && initiallyExpired ? "EXPIRED" : initialStatus,
  );
  const [remainingMs, setRemainingMs] = useState<number>(() =>
    Math.max(0, new Date(expiresAt).getTime() - serverNowMs),
  );
  const [paymentId, setPaymentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (status !== "HELD") {
      return;
    }

    const deadlineMs = new Date(expiresAt).getTime();

    const tick = () => {
      const nextRemaining = Math.max(0, deadlineMs - Date.now());
      setRemainingMs(nextRemaining);
      if (nextRemaining === 0) {
        setStatus("EXPIRED");
      }
    };

    tick();
    const intervalId = window.setInterval(tick, 500);
    return () => window.clearInterval(intervalId);
  }, [expiresAt, status]);

  function handleSimulatePayment() {
    if (isPending || status !== "HELD") {
      return;
    }

    setError(null);

    startTransition(async () => {
      const result = await simulateSuccessfulPaymentAction(reservationId);
      if (result.ok) {
        setPaymentId(result.paymentId);
        setStatus("CONFIRMED");
        router.refresh();
        return;
      }

      if (result.code === "RESERVATION_EXPIRED") {
        setStatus("EXPIRED");
        setError(result.error);
        router.refresh();
        return;
      }

      setError(result.error);
    });
  }

  if (status === "CONFIRMED") {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-white p-8 shadow-sm dark:border-emerald-900/60 dark:bg-zinc-950">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
            CONFIRMED TICKET
          </span>
          <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
            {reservationId}
          </span>
        </div>

        <h1 className="mt-4 text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          Your seat is confirmed
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Payment webhook verified via HMAC-SHA256 and reservation transitioned
          atomically to <span className="font-semibold">CONFIRMED</span>.
        </p>

        <dl className="mt-6 space-y-3 rounded-xl border border-zinc-200 bg-zinc-50 p-5 text-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500 dark:text-zinc-400">Event</dt>
            <dd className="font-medium text-zinc-900 dark:text-zinc-100">
              {eventTitle}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500 dark:text-zinc-400">Time Slot</dt>
            <dd className="font-medium text-zinc-900 dark:text-zinc-100">
              {slotWindow}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500 dark:text-zinc-400">Attendee</dt>
            <dd className="font-medium text-zinc-900 dark:text-zinc-100">
              {userEmail}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500 dark:text-zinc-400">Ticket ID</dt>
            <dd className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100">
              {reservationId}
            </dd>
          </div>
          {paymentId && (
            <div className="flex justify-between gap-4">
              <dt className="text-zinc-500 dark:text-zinc-400">Payment Ref</dt>
              <dd className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100">
                {paymentId}
              </dd>
            </div>
          )}
        </dl>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/reservations"
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            My Reservations
          </Link>
          <Link
            href={`/events/${eventSlug}`}
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Back to Event
          </Link>
          <Link
            href="/"
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Browse All Events
          </Link>
        </div>
      </div>
    );
  }

  if (status === "EXPIRED" || status === "CANCELLED") {
    const isCancelled = status === "CANCELLED";
    return (
      <div className="rounded-2xl border border-amber-200 bg-white p-8 shadow-sm dark:border-amber-900/60 dark:bg-zinc-950">
        <span className="inline-flex items-center rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
          {isCancelled ? "RESERVATION CANCELLED" : "HOLD EXPIRED"}
        </span>

        <h1 className="mt-4 text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          {isCancelled
            ? "This reservation was cancelled"
            : "Your 5-minute seat hold has expired"}
        </h1>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          {isCancelled
            ? "An organizer cancelled this reservation and returned the seat to available inventory."
            : "Payment was not completed before the hold window closed. The seat is released back to the slot when the expiry sweep runs."}
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href={`/events/${eventSlug}`}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            Return to {eventTitle} →
          </Link>
          <Link
            href="/"
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            All Events
          </Link>
        </div>
      </div>
    );
  }

  const isLowTime = remainingMs <= 60_000;

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="inline-flex items-center rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-800 dark:bg-blue-950/70 dark:text-blue-300">
          SEAT HELD — PENDING PAYMENT
        </span>
        <div
          className={`rounded-lg px-3 py-1.5 font-mono text-lg font-bold tabular-nums ${
            isLowTime
              ? "bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300"
              : "bg-zinc-100 text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
          }`}
          aria-live="polite"
        >
          {formatCountdown(remainingMs)}
        </div>
      </div>

      <h1 className="mt-4 text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
        Complete your reservation
      </h1>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        Your seat is atomically reserved until the timer reaches{" "}
        <span className="font-mono font-medium">00:00</span>.
      </p>

      <dl className="mt-6 space-y-3 rounded-xl border border-zinc-200 bg-zinc-50 p-5 text-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex justify-between gap-4">
          <dt className="text-zinc-500 dark:text-zinc-400">Event</dt>
          <dd className="font-medium text-zinc-900 dark:text-zinc-100">
            {eventTitle}
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-zinc-500 dark:text-zinc-400">Time Slot</dt>
          <dd className="font-medium text-zinc-900 dark:text-zinc-100">
            {slotWindow}
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-zinc-500 dark:text-zinc-400">Account</dt>
          <dd className="font-medium text-zinc-900 dark:text-zinc-100">
            {userEmail}
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-zinc-500 dark:text-zinc-400">Reservation ID</dt>
          <dd className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100">
            {reservationId}
          </dd>
        </div>
      </dl>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      )}

      <div className="mt-6 rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 p-4 dark:border-zinc-700 dark:bg-zinc-900/50">
        <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          Demo Payment Webhook Simulator
        </p>
        <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
          Triggers a server-side HMAC-SHA256 signed POST request to{" "}
          <code className="rounded bg-zinc-200 px-1 py-0.5 text-[11px] dark:bg-zinc-800">
            /api/webhooks/payment
          </code>
          .
        </p>
        <button
          type="button"
          onClick={handleSimulatePayment}
          disabled={isPending}
          className="mt-3 w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending
            ? "Verifying Webhook & Confirming..."
            : "Simulate Successful Payment"}
        </button>
      </div>

      <div className="mt-4 text-center">
        <Link
          href={`/events/${eventSlug}`}
          className="text-xs font-medium text-zinc-500 underline underline-offset-4 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
        >
          Back to {eventTitle}
        </Link>
      </div>
    </div>
  );
}
