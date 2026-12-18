import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { formatSlotWindow } from "@/components/slot-availability-card";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { CheckoutClient } from "./checkout-client";

async function loadUserReservation(reservationId: string, userId: string) {
  const reservation = await prisma.reservation.findUnique({
    where: { id: reservationId },
    select: {
      id: true,
      userId: true,
      status: true,
      expiresAt: true,
      slot: {
        select: {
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

  if (!reservation || reservation.userId !== userId) {
    return null;
  }

  return {
    reservation,
    serverNowMs: Date.now(),
  };
}

async function CheckoutContent({
  params,
}: {
  params: Promise<{ reservationId: string }>;
}) {
  const { reservationId } = await params;
  const session = await getSession();

  if (!session) {
    redirect(`/login?next=${encodeURIComponent(`/checkout/${reservationId}`)}`);
  }

  const loaded = await loadUserReservation(reservationId, session.userId);
  if (!loaded) {
    notFound();
  }

  const { reservation, serverNowMs } = loaded;
  const initiallyExpired =
    reservation.status === "HELD" &&
    reservation.expiresAt.getTime() <= serverNowMs;

  return (
    <CheckoutClient
      reservationId={reservation.id}
      initialStatus={reservation.status}
      expiresAt={reservation.expiresAt.toISOString()}
      serverNowMs={serverNowMs}
      eventTitle={reservation.slot.event.title}
      eventSlug={reservation.slot.event.slug}
      slotWindow={formatSlotWindow(
        reservation.slot.startTime,
        reservation.slot.endTime,
      )}
      userEmail={session.email}
      initiallyExpired={initiallyExpired}
    />
  );
}

export default function CheckoutPage({
  params,
}: {
  params: Promise<{ reservationId: string }>;
}) {
  return (
    <main className="mx-auto max-w-xl px-4 py-12 sm:px-6">
      <Suspense
        fallback={
          <div className="h-80 animate-pulse rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950" />
        }
      >
        <CheckoutContent params={params} />
      </Suspense>
    </main>
  );
}
