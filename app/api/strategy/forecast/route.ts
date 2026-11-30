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

  try {
    const forecast = await getNextForecast();
    // The leading plan is the free sample; the rest of the sheet is the pass.
    if (!(await isOwner())) {
      return withGuardHeaders(
        NextResponse.json(
          {
            ...forecast,
            plans: forecast.plans.slice(0, 1),
            // The call names the leading plan and its closest rival: keep the
            // sentence the public head shows, drop the rest.
            call: `${forecast.call.split(".")[0]}.`,
          },
          {
            // One URL, two payloads: keep every cache out of the decision.
            headers: { "Cache-Control": "private, no-store" },
          },
        ),
        gate,
      );
    }
    // A pass holder's copy is their own: never let an edge cache hand it on.
    return withGuardHeaders(
      NextResponse.json(forecast, { headers: { "Cache-Control": "private, no-store" } }),
      gate,
    );
  } catch (error) {
    console.error("[strategy/forecast] failed", error);
    return NextResponse.json({ error: "The forecast could not be built." }, { status: 502 });
  }
}
