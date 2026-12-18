import bcrypt from "bcryptjs";
import { PrismaClient, Role } from "@prisma/client";

const prisma = new PrismaClient();

const DEMO_PASSWORD = "Password123!";

async function main(): Promise<void> {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  const organizer = await prisma.user.upsert({
    where: { email: "organizer@demo.com" },
    update: {},
    create: {
      email: "organizer@demo.com",
      passwordHash,
      role: Role.ORGANIZER,
    },
  });

  const user1 = await prisma.user.upsert({
    where: { email: "user1@demo.com" },
    update: {},
    create: {
      email: "user1@demo.com",
      passwordHash,
      role: Role.USER,
    },
  });

  const user2 = await prisma.user.upsert({
    where: { email: "user2@demo.com" },
    update: {},
    create: {
      email: "user2@demo.com",
      passwordHash,
      role: Role.USER,
    },
  });

  const systemsSummit = await prisma.event.upsert({
    where: { slug: "systems-engineering-summit" },
    update: {},
    create: {
      slug: "systems-engineering-summit",
      title: "Systems Engineering Summit",
      description:
        "Deep-dive sessions on high-concurrency reservation architectures, locking, and idempotency.",
      organizerId: organizer.id,
    },
  });

  const distributedWorkshop = await prisma.event.upsert({
    where: { slug: "distributed-databases-workshop" },
    update: {},
    create: {
      slug: "distributed-databases-workshop",
      title: "Distributed Databases Workshop",
      description:
        "Hands-on workshop covering PostgreSQL MVCC, optimistic concurrency control, and Redis locks.",
      organizerId: organizer.id,
    },
  });

  const dayMs = 24 * 60 * 60 * 1000;
  const hourMs = 60 * 60 * 1000;
  const baseTime = new Date(Date.now() + 7 * dayMs);
  baseTime.setMinutes(0, 0, 0);

  const slots = [
    {
      id: "slot-high-contention-5",
      eventId: systemsSummit.id,
      startTime: new Date(baseTime.getTime()),
      endTime: new Date(baseTime.getTime() + 2 * hourMs),
      totalCapacity: 5,
      availableSeats: 5,
    },
    {
      id: "slot-systems-summit-afternoon",
      eventId: systemsSummit.id,
      startTime: new Date(baseTime.getTime() + 3 * hourMs),
      endTime: new Date(baseTime.getTime() + 5 * hourMs),
      totalCapacity: 50,
      availableSeats: 50,
    },
    {
      id: "slot-distributed-workshop-morning",
      eventId: distributedWorkshop.id,
      startTime: new Date(baseTime.getTime() + dayMs),
      endTime: new Date(baseTime.getTime() + dayMs + 2 * hourMs),
      totalCapacity: 25,
      availableSeats: 25,
    },
    {
      id: "slot-distributed-workshop-afternoon",
      eventId: distributedWorkshop.id,
      startTime: new Date(baseTime.getTime() + dayMs + 3 * hourMs),
      endTime: new Date(baseTime.getTime() + dayMs + 5 * hourMs),
      totalCapacity: 30,
      availableSeats: 30,
    },
  ];

  for (const slot of slots) {
    await prisma.slot.upsert({
      where: { id: slot.id },
      update: {},
      create: slot,
    });
  }

  console.log("Seed completed successfully:");
  console.log(`- Organizer: ${organizer.email} (password: ${DEMO_PASSWORD})`);
  console.log(`- Users: ${user1.email}, ${user2.email} (password: ${DEMO_PASSWORD})`);
  console.log(`- Events: ${systemsSummit.slug}, ${distributedWorkshop.slug}`);
  console.log(
    `- Slots: ${slots.length} created (high-contention 5-seat slot id: "slot-high-contention-5")`,
  );
}

main()
  .catch((error: unknown) => {
    console.error("Failed to seed database:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
