import { NextResponse } from "next/server";
import { getPredictRecord, heldRanking } from "@/lib/predict-record";
import { isOwner } from "@/lib/owner";
import { LIMITS, guard, withGuardHeaders } from "@/lib/rate-limit";

/**
 * The predictor's accuracy across the completed rounds: frozen rankings where
 * they exist, replays where they do not. Cached half an hour, because it only
 * changes when a race finishes.
 */
export async function GET(request: Request) {
  const gate = await guard(request, "forecast", LIMITS.forecast.limit, LIMITS.forecast.windowMs);
  if (!gate.ok) return gate.response;

  try {
    const record = await getPredictRecord();
    // Hit rates stay public; the round-by-round rows are for pass holders.
    if (!(await isOwner())) {
      return withGuardHeaders(
        // One URL, two payloads: a cached copy would cross the wall.
        NextResponse.json(
          { ...record, rows: [], locked: record.locked ? heldRanking(record.locked) : null },
          { headers: { "Cache-Control": "private, no-store" } },
        ),
        gate,
      );
    }
    return withGuardHeaders(
      NextResponse.json(record, { headers: { "Cache-Control": "private, no-store" } }),
      gate,
    );
  } catch (error) {
    console.error("[predict/record] failed", error);
    return NextResponse.json({ error: "The record could not be built." }, { status: 502 });
  }
}
