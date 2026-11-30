import { NextResponse } from "next/server";
import { getNextForecast } from "@/lib/forecast";
import { isOwner } from "@/lib/owner";
import { LIMITS, guard, withGuardHeaders } from "@/lib/rate-limit";

/**
 * The next race on the calendar, priced plan by plan.
 *
 * The forecast is deterministic, so it is cached per round for ten minutes
 * (isolate memory + the Next data cache on R2) instead of being recomputed for
 * every visitor, and each visitor is limited to 20 calls a minute.
 */
export async function GET(request: Request) {
  const gate = await guard(request, "forecast", LIMITS.forecast.limit, LIMITS.forecast.windowMs);
  if (!gate.ok) return gate.response;

  // The sheet is what the pass sells; visitors are given nothing to read.
  if (!(await isOwner())) {
    return NextResponse.json(
      { error: "The plan sheet is part of the paddock pass." },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  try {
    const forecast = await getNextForecast();
    return withGuardHeaders(
      NextResponse.json(forecast, { headers: { "Cache-Control": "private, no-store" } }),
      gate,
    );
  } catch (error) {
    console.error("[strategy/forecast] failed", error);
    return NextResponse.json({ error: "The forecast could not be built." }, { status: 502 });
  }
}
