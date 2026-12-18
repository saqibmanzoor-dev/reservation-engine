import { cacheLife, cacheTag } from "next/cache";
import { prisma } from "@/lib/prisma";

export async function getPublicEvents() {
  "use cache";
  cacheTag("events");
  cacheLife("minutes");

  return prisma.event.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      createdAt: true,
      organizer: {
        select: {
          email: true,
        },
      },
      slots: {
        orderBy: { startTime: "asc" },
        select: {
          id: true,
          startTime: true,
          endTime: true,
        },
      },
    },
  });
}

export async function getEventBySlug(slug: string) {
  "use cache";
  cacheTag("events", `event-${slug}`);
  cacheLife("minutes");

  return prisma.event.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      createdAt: true,
      organizer: {
        select: {
          email: true,
        },
      },
      slots: {
        orderBy: { startTime: "asc" },
        select: {
          id: true,
          startTime: true,
          endTime: true,
        },
      },
    },
  });
}

export async function getSlotAvailability(slotId: string) {
  "use cache";
  cacheTag(`slot-${slotId}`);
  cacheLife("seconds");

  return prisma.slot.findUnique({
    where: { id: slotId },
    select: {
      id: true,
      eventId: true,
      startTime: true,
      endTime: true,
      totalCapacity: true,
      availableSeats: true,
      version: true,
    },
  });
}
