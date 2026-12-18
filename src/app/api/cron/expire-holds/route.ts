import { revalidateTag } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { expireStaleHolds } from "@/lib/expire-holds";
import { verifyCronSecret } from "@/lib/request-auth";

async function handleExpireHolds(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    console.error("[cron/expire-holds] CRON_SECRET is not configured.");
    return NextResponse.json(
      { ok: false, error: "Cron secret is not configured." },
      { status: 500 },
    );
  }

  if (!verifyCronSecret(request.headers, cronSecret)) {
    return NextResponse.json(
      { ok: false, code: "UNAUTHORIZED", error: "Invalid cron secret." },
      { status: 401 },
    );
  }

  try {
    const summary = await expireStaleHolds();

    if (summary.expiredCount > 0) {
      revalidateTag("events", { expire: 0 });
      for (const slotId of summary.affectedSlotIds) {
        revalidateTag(`slot-${slotId}`, { expire: 0 });
      }
    }

    return NextResponse.json(
      {
        ok: true,
        ...summary,
      },
      { status: 200 },
    );
  } catch (err: unknown) {
    console.error("[cron/expire-holds] Cleanup failed:", err);
    return NextResponse.json(
      { ok: false, code: "INTERNAL_ERROR", error: "Failed to expire holds." },
      { status: 500 },
    );
  }
}

/**
 * Supports GET for Vercel Cron (`Authorization: Bearer $CRON_SECRET`)
 * and POST for external schedulers / manual invocations.
 */
export async function GET(request: NextRequest) {
  return handleExpireHolds(request);
}

export async function POST(request: NextRequest) {
  return handleExpireHolds(request);
}
