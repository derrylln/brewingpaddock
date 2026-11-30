import { NextResponse } from "next/server";
import { getForecastRecord, heldCall } from "@/lib/forecast-record";
import { isOwner } from "@/lib/owner";
import { LIMITS, guard, withGuardHeaders } from "@/lib/rate-limit";

/**
 * The forecast versus the pit log. Frozen calls are read from the forecast log;
 * older rounds are replayed. Cached half an hour, and the build itself now reads
 * the bundled snapshot and fan-outs the live pit logs instead of walking them
 * one at a time, so the first visitor after a deploy does not wait on eight
 * sequential upstream calls.
 */
export async function GET(request: Request) {
  const gate = await guard(request, "forecast", LIMITS.forecast.limit, LIMITS.forecast.windowMs);
  if (!gate.ok) return gate.response;

  try {
    const record = await getForecastRecord();
    // The totals are the pitch; the race-by-race rows are the pass.
    if (!(await isOwner())) {
      return withGuardHeaders(
        // One URL, two payloads: never let a shared or browser cache keep one
        // and hand it to the other. The builder is memoised server-side anyway.
        NextResponse.json(
          { ...record, rows: [], locked: record.locked ? heldCall(record.locked) : null },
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
    console.error("[strategy/record] failed", error);
    return NextResponse.json({ error: "The record could not be built." }, { status: 502 });
  }
}
