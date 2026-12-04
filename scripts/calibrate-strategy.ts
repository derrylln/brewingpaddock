/**
 * Score the stint model on real races and refit the stop-count calibration.
 *
 * Two checks, because they pull in opposite directions:
 *
 * - **Replay.** Every completed 2026 round in `data/replay-check.json`, priced
 *   through `circuitForRace` + `forecastRace` exactly as `lib/replay-accuracy.test.ts`
 *   does, giving the favourite's stop count and first-stop error.
 * - **Stop counts.** Every completed 2026 race, comparing the model's whole stop
 *   distribution against the field's actual count (the median of the top ten
 *   finishers, as `lib/forecast-record.ts` scores it) by log loss. `STOP_TEMPERATURE`
 *   is the flattening exponent in `lib/stop-counts.ts`; it is refitted here.
 *
 * The answer key is produced by `python3 scripts/fit-strategy.py --calibration`.
 * This is a calibration tool, not a test: it mutates the exported tyre table to
 * price alternatives, and prints numbers instead of asserting.
 *
 *     npx tsx scripts/calibrate-strategy.ts
 *     npx tsx scripts/calibrate-strategy.ts --sweep
 */

import { readFileSync } from "node:fs";
import { CIRCUITS, DRY, TYRE_MODEL } from "../lib/strategy";
import { circuitForRace, forecastRace } from "../lib/strategy-forecast";
import { STOP_TEMPERATURE, calibrate, logLoss, modelStopDistribution } from "../lib/stop-counts";

type SeasonRace = {
  circuit: keyof typeof CIRCUITS;
  date: string;
  laps: number;
  fieldStops: number | null;
  firstPitLap: number | null;
};

type ReplayRound = {
  round: number;
  circuitId: string;
  raceName: string;
  date: string;
  country: string;
  time?: string;
  fieldStops: number | null;
  firstPitLap: number | null;
};

function read<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

let season: SeasonRace[];
let replay: ReplayRound[];
try {
  season = read<SeasonRace[]>("/tmp/bp-strategy-caldb.json");
  replay = read<{ rounds: ReplayRound[] }>("data/replay-check.json").rounds;
} catch {
  console.error("Missing answer key. Run: python3 scripts/fit-strategy.py --calibration");
  process.exit(1);
}

/**
 * The replay floors pinned in `lib/replay-accuracy.test.ts`. The sweep is only
 * worth reading if it accepts the same calls the test accepts, so keep these in
 * step with `FLOOR` there (14 of 22 stop counts, 8.7 laps of mean window error).
 */
const REPLAY_FLOOR = { stopHits: 14, meanPitError: 8.7 };

const original = JSON.parse(JSON.stringify(DRY)) as typeof DRY;

function restore() {
  for (const compound of ["soft", "medium", "hard"] as const) {
    Object.assign(DRY[compound], original[compound]);
  }
}

function replayScore() {
  let stopHits = 0;
  let pitError = 0;
  let pitRounds = 0;
  for (const round of replay) {
    const forecast = forecastRace(
      circuitForRace({
        raceName: round.raceName,
        circuitId: round.circuitId,
        round: round.round,
        date: round.date,
        time: round.time,
        country: round.country,
      }),
    );
    const favourite = forecast.plans[0];
    if (!favourite) continue;
    if (round.fieldStops !== null && favourite.stops === round.fieldStops) stopHits += 1;
    const called = favourite.pitLaps[0];
    if (typeof called === "number" && round.firstPitLap !== null) {
      pitError += Math.abs(round.firstPitLap - called);
      pitRounds += 1;
    }
  }
  return {
    stopHits,
    rounds: replay.length,
    meanPitError: Math.round((pitError / Math.max(1, pitRounds)) * 100) / 100,
  };
}

/** The model's stop distribution per race, before any temperature is applied. */
function seasonDistributions() {
  const out: Array<{ race: SeasonRace; model: Record<number, number> }> = [];
  for (const race of season) {
    const profile = CIRCUITS[race.circuit];
    if (!profile || race.fieldStops === null) continue;
    const forecast = forecastRace({
      name: race.circuit,
      round: 0,
      circuit: race.circuit,
      circuitName: profile.name,
      laps: race.laps,
      date: race.date,
      country: "",
    });
    out.push({ race, model: modelStopDistribution(forecast) });
  }
  return out;
}

function seasonLossAt(temperature: number) {
  const rounds = seasonDistributions();
  let loss = 0;
  let brier = 0;
  let hits = 0;
  for (const { race, model } of rounds) {
    const distribution = calibrate(model as never, temperature);
    loss += logLoss(distribution, race.fieldStops as number);
    hits +=
      Object.entries(distribution).sort((a, b) => b[1] - a[1])[0][0] ===
      String(Math.min(3, Math.round(race.fieldStops as number)))
        ? 1
        : 0;
    const truth = Math.min(3, Math.round(race.fieldStops as number));
    for (const key of [0, 1, 2, 3]) {
      brier += ((distribution[key] ?? 0) - (key === truth ? 1 : 0)) ** 2;
    }
  }
  const n = Math.max(1, rounds.length);
  return {
    n: rounds.length,
    logLoss: Math.round((loss / n) * 1000) / 1000,
    brier: Math.round((brier / n) * 1000) / 1000,
    accuracy: Math.round((hits / n) * 100) / 100,
  };
}

function bestTemperature() {
  let best = { temperature: 1, logLoss: Infinity };
  for (let temperature = 1; temperature <= 10.0001; temperature += 0.1) {
    const { logLoss: loss } = seasonLossAt(temperature);
    if (loss < best.logLoss - 1e-9) {
      best = { temperature: Math.round(temperature * 10) / 10, logLoss: loss };
    }
  }
  return best;
}

const handMean = (original.soft.deg + original.medium.deg + original.hard.deg) / 3;

function apply(wearScale: number, lifeScale: number) {
  const level = (0.0468 / handMean) * wearScale;
  for (const compound of ["soft", "medium", "hard"] as const) {
    DRY[compound].deg = Math.round(original[compound].deg * level * 1000) / 1000;
    DRY[compound].life = Math.round(original[compound].life * lifeScale);
  }
}

console.log("Baseline (table as it ships)");
{
  restore();
  const r = replayScore();
  const loss = seasonLossAt(STOP_TEMPERATURE);
  console.log(
    `  replay  ${r.stopHits}/${r.rounds} stops, mean |first pit| ${r.meanPitError}` +
      `  | season log loss ${loss.logLoss} (T ${STOP_TEMPERATURE}), accuracy ${loss.accuracy}, brier ${loss.brier}`,
  );
}

if (process.argv.includes("--sweep")) {
  console.log("\nWear scale x life scale");
  const rows: Array<{
    wear: number;
    life: number;
    stopHits: number;
    meanPitError: number;
    logLoss: number;
  }> = [];
  for (const wear of [0.85, 0.91, 1, 1.1]) {
    for (const life of [0.8, 0.9, 1, 1.1, 1.2]) {
      restore();
      apply(wear, life);
      const r = replayScore();
      const loss = seasonLossAt(STOP_TEMPERATURE);
      rows.push({ wear, life, ...r, logLoss: loss.logLoss });
      console.log(
        `  wear x${wear.toFixed(2)} life x${life.toFixed(1)}  replay ${r.stopHits}/${r.rounds}` +
          `  pit ${r.meanPitError.toFixed(2)}  season log loss ${loss.logLoss}`,
      );
    }
  }
  // The loop left the table at its last row; everything below (the temperature
  // fit especially) is about the shipped table, so put it back.
  restore();

  const passing = rows.filter(
    (row) =>
      row.meanPitError <= REPLAY_FLOOR.meanPitError && row.stopHits >= REPLAY_FLOOR.stopHits,
  );
  const best = passing.sort((a, b) => a.logLoss - b.logLoss)[0];
  console.log(
    best
      ? `\nBest passing the replay floor: wear x${best.wear}, life x${best.life} ` +
          `(replay ${best.stopHits}/${replay.length}, pit ${best.meanPitError}, log loss ${best.logLoss})`
      : "\nNo candidate keeps the replay floor.",
  );
}

// The temperature is refitted on earlier rounds and checked on later ones: the
// whole season in one fit would be scoring the same races it learned from.
console.log("\nSTOP_TEMPERATURE (fit on the first half of the season, checked on the second)");
const half = Math.floor(season.length / 2);
function lossOver(races: SeasonRace[], temperature: number) {
  let loss = 0;
  let scored = 0;
  for (const race of races) {
    const profile = CIRCUITS[race.circuit];
    if (!profile || race.fieldStops === null) continue;
    const forecast = forecastRace({
      name: race.circuit,
      round: 0,
      circuit: race.circuit,
      circuitName: profile.name,
      laps: race.laps,
      date: race.date,
      country: "",
    });
    const distribution = calibrate(modelStopDistribution(forecast) as never, temperature);
    loss += logLoss(distribution, race.fieldStops);
    scored += 1;
  }
  return Math.round((loss / Math.max(1, scored)) * 1000) / 1000;
}
const early = season.slice(0, half);
const late = season.slice(half);
let chosen = { temperature: 4.6, logLoss: Infinity };
for (let temperature = 1; temperature <= 10.0001; temperature += 0.1) {
  const loss = lossOver(early, temperature);
  if (loss < chosen.logLoss - 1e-9) {
    chosen = { temperature: Math.round(temperature * 10) / 10, logLoss: loss };
  }
}
for (const temperature of [1, 1.5, 2, 3, 4.6, 6.7]) {
  console.log(
    `  T ${temperature.toFixed(1)}  early ${lossOver(early, temperature)}` +
      `  late ${lossOver(late, temperature)}`,
  );
}
console.log(
  `Best early: T ${chosen.temperature} (early ${chosen.logLoss}), ` +
    `late ${lossOver(late, chosen.temperature)} against ${lossOver(late, STOP_TEMPERATURE)} at shipped ${STOP_TEMPERATURE}`,
);
console.log(`Season as a whole: best T ${bestTemperature().temperature}`);

// The prior weight needs earlier runnings at the same circuit, and 2026 has one
// running per circuit, so the season cannot refit it: every prior is null and
// every lambda scores the same. Say so rather than reporting a number.
console.log(
  "\nSTOP_PRIOR_WEIGHT: not identifiable on a single season — it needs earlier " +
    "runnings at the same circuit, and the 2026 prior is null at every round (kept at 0.41).",
);
console.log(`\nTyre table now: ${JSON.stringify(original)}`);
console.log(`Tyre temperature (track °C): ${TYRE_MODEL.temperature}`);
