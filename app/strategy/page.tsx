import type { Metadata } from "next";
import ForecastRecordPanel from "@/components/ForecastRecordPanel";
import PapersNote from "@/components/PapersNote";
import PaywallGate from "@/components/PaywallGate";
import StrategyForecastPanel from "@/components/StrategyForecastPanel";
import StopCountOdds from "@/components/StopCountOdds";
import StrategyLastRound from "@/components/StrategyLastRound";
import StrategyPreview from "@/components/StrategyPreview";
import { getNextForecast } from "@/lib/forecast";
import { getForecastRecord } from "@/lib/forecast-record";
import { isOwner } from "@/lib/owner";
import { passPrice } from "@/lib/pricing";
import { calibratedWithPrior, modelStopDistribution } from "@/lib/stop-counts";

/** The pass decides what is in the HTML, so this shell renders per request. */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Race strategist",
  description:
    "The most likely race plan for the next grand prix, priced across weather and safety-car scenarios, then scored against the actual pit stops of past rounds.",
};

export default async function StrategyPage() {
  const owner = await isOwner();
  const price = passPrice();
  // Visitors without the pass get the last completed round in full, so the
  // model can be judged on a real call without giving away this weekend's sheet.
  const lastRound = owner
    ? null
    : (await getForecastRecord().catch(() => null))?.rows[0] ?? null;
  // The race shape is a summary, not the plan sheet: it stays public for a
  // visitor and pass holder alike. The prior is cached alongside the forecast.
  const nextForecast = await getNextForecast().catch(() => null);
  const shapeOdds = nextForecast
    ? calibratedWithPrior(modelStopDistribution(nextForecast), nextForecast.prior)
    : null;

  return (
    <div className="page">
      <div className="shell">
        <header className="page-head">
          <p className="mono kicker-red">03 / Race strategist</p>
          <h1 className="page-title">
            The call,
            <br />
            <em>priced.</em>
          </h1>
          <p className="page-deck">
            First the forecast: every sensible plan for the next race, priced across track
            temperature and late-race safety-car windows, so you can see what the grid is most
            likely to do before a wheel turns. Below it, the record: each pre-race call frozen when it
            was made and scored against the pit log, with older rounds replayed and labelled as such.
          </p>
        </header>
        <PapersNote />
        {shapeOdds && nextForecast ? (
          <StopCountOdds
            distribution={shapeOdds}
            raceLabel={`R${nextForecast.race.round} · ${nextForecast.race.circuitName}`}
          />
        ) : null}
        {owner ? (
          <StrategyForecastPanel />
        ) : (
          <>
            <StrategyLastRound row={lastRound} />
            <PaywallGate
              title="The plan sheet, behind the pass"
              copy="Every priced plan for this weekend, the desk's written read and the assumptions behind the call. Last round's call and the model's track record stay public."
              price={price}
              height={620}
            >
              <StrategyPreview />
            </PaywallGate>
          </>
        )}
        <ForecastRecordPanel locked={!owner} />
      </div>
    </div>
  );
}
