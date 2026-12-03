/**
 * Score the stint model against the 2026 pit logs.
 *
 * The record panel already shows, race by race, whether the forecast's favourite
 * stopped as often as the field did. This runs the same check over every race of
 * the season for alternative fits, so a change to the tyre numbers is chosen on
 * evidence instead of on how the first race looks.
 *
 * `scripts/fit-strategy.py --calibration` writes the answer key: for every race,
 * the circuit, the distance, and the median stop count and first pit lap of the
 * top ten finishers — the same definition `lib/forecast-record.ts` scores.
 *
 *     npx tsx scripts/calibrate-strategy.ts
 *     npx tsx scripts/calibrate-strategy.ts --json
 *
 * It is a calibration tool, not a test: it mutates the exported tunables, prices
 * the season for each candidate and prints the hit rates.
 */

import { readFileSync } from "node:fs";
import { CIRCUITS, DRY, TYRE_MODEL, type CircuitKey } from "../lib/strategy";
import { forecastRace, STARTS } from "../lib/strategy-forecast";

type Actual = {
  circuit: CircuitKey;
  date: string;
  laps: number;
  winnerStops: number;
  fieldStops: number | null;
  firstPitLap: number | null;
  finishers: number;
};

const key = process.argv.includes("--json") ? "/tmp/bp-strategy-caldb.json" : "/tmp/bp-strategy-caldb.json";
let actual: Actual[];
try {
  actual = JSON.parse(readFileSync(key, "utf8")) as Actual[];
} catch {
  console.error(`No answer key at ${key}. Run: python3 scripts/fit-strategy.py --calibration`);
  process.exit(1);
}

type Candidate = {
  name: string;
  apply: () => void;
};

const base = JSON.parse(JSON.stringify({ dry: DRY, model: TYRE_MODEL, starts: STARTS }));

function restore() {
  for (const compound of ["soft", "medium", "hard"] as const) {
    Object.assign(DRY[compound], base.dry[compound]);
  }
  Object.assign(TYRE_MODEL, base.model);
  STARTS.splice(0, STARTS.length, ...base.starts);
}

const candidates: Candidate[] = [
  { name: "shipped", apply: () => {} },
  {
    name: "fitted offsets and slopes",
    apply: () => {
      DRY.soft.offset = 0.028;
      DRY.medium.offset = 0.028;
      DRY.hard.offset = 0.028;
      DRY.soft.deg = 0.0468;
      DRY.medium.deg = 0.0468;
      DRY.hard.deg = 0.0468;
    },
  },
  {
    name: "fitted lives only",
    apply: () => {
      DRY.soft.life = 40;
      DRY.medium.life = 27;
      DRY.hard.life = 8;
    },
  },
  {
    name: "fitted slopes only",
    apply: () => {
      DRY.soft.deg = 0.0406;
      DRY.medium.deg = 0.0514;
      DRY.hard.deg = 0.0485;
    },
  },
  {
    name: "fitted offsets only (qualifying)",
    apply: () => {
      DRY.soft.offset = -1.128;
      DRY.medium.offset = 0;
      DRY.hard.offset = 0;
    },
  },
];

type Score = {
  name: string;
  stopHits: number;
  stopError: number;
  firstPitError: number;
  rows: Array<{ race: string; predicted: number; actual: number; pitDelta: number | null }>;
};

function score(name: string): Score {
  let stopHits = 0;
  let stopError = 0;
  let pitError = 0;
  let pitCount = 0;
  const rows: Score["rows"] = [];

  for (const race of actual) {
    const profile = CIRCUITS[race.circuit];
    if (!profile) continue;
    const forecast = forecastRace({
      name: race.circuit,
      round: 0,
      circuit: race.circuit,
      circuitName: profile.name,
      laps: race.laps,
      date: race.date,
      country: "",
    });
    const favourite = forecast.plans[0];
    if (!favourite) continue;
    const hit = race.fieldStops !== null && favourite.stops === race.fieldStops;
    if (hit) stopHits += 1;
    const predicted = favourite.pitLaps[0] ?? null;
    const delta =
      predicted !== null && race.firstPitLap !== null ? race.firstPitLap - predicted : null;
    if (delta !== null) {
      pitError += Math.abs(delta);
      pitCount += 1;
    }
    if (race.fieldStops !== null) stopError += Math.abs(favourite.stops - race.fieldStops);
    rows.push({
      race: `${race.date} ${race.circuit}`,
      predicted: favourite.stops,
      actual: race.fieldStops ?? -1,
      pitDelta: delta,
    });
  }

  return {
    name,
    stopHits,
    stopError,
    firstPitError: pitCount === 0 ? 0 : pitError / pitCount,
    rows,
  };
}

const results: Score[] = [];
for (const candidate of candidates) {
  restore();
  candidate.apply();
  const result = score(candidate.name);
  results.push(result);
  console.log(
    `${result.name.padEnd(34)} stops hit ${String(result.stopHits).padStart(2)}/${actual.length}` +
      `  |stop error| ${String(result.stopError).padStart(2)}` +
      `  mean |first pit| ${result.firstPitError.toFixed(1)} laps`,
  );
}

// Temperature and the starting-tyre prior are only worth moving if the
// calibration prefers them: track temperature is not identifiable from lap
// times (every car sees the same one), so the pit log is the evidence.
restore();
const chosen = results.slice().sort((a, b) => b.stopHits - a.stopHits || a.stopError - b.stopError)[0];
console.log(`\nBest on stop count: ${chosen.name}`);

console.log("\nTemperature coefficient");
for (const temperature of [0.008, 0.013, 0.02, 0.03]) {
  TYRE_MODEL.temperature = temperature;
  const result = score(`temperature ${temperature}`);
  console.log(
    `  ${temperature.toFixed(3)}  stops hit ${result.stopHits}/${actual.length}` +
      `  |stop error| ${result.stopError}  mean |first pit| ${result.firstPitError.toFixed(1)}`,
  );
}
TYRE_MODEL.temperature = base.model.temperature;

console.log("\nStarting-tyre prior");
const priors: Array<{ name: string; weights: Array<[string, number]> }> = [
  { name: "hand (M .5 S .3 H .2)", weights: [["medium", 0.5], ["soft", 0.3], ["hard", 0.2]] },
  { name: "fitted (M .58 S .32 H .1)", weights: [["medium", 0.58], ["soft", 0.32], ["hard", 0.1]] },
  { name: "medium only", weights: [["medium", 1], ["soft", 0], ["hard", 0]] },
  { name: "fitted, no hard", weights: [["medium", 0.64], ["soft", 0.36], ["hard", 0]] },
];
for (const prior of priors) {
  const byCompound = new Map(prior.weights);
  for (const entry of STARTS) entry.weight = byCompound.get(entry.compound) ?? entry.weight;
  const result = score(`prior ${prior.name}`);
  console.log(
    `  ${prior.name.padEnd(30)} stops hit ${result.stopHits}/${actual.length}` +
      `  |stop error| ${result.stopError}  mean |first pit| ${result.firstPitError.toFixed(1)}`,
  );
}

// Shrinking the fit towards the hand-written table: the data's compound split is
// inverted (soft stints are short and well-managed, hard stints are long and
// light on fuel), so how far to trust it is a real choice, not a detail. The pit
// log decides the weight.
const fitted = {
  offset: { soft: 0.194, medium: 0, hard: -0.108 },
  deg: { soft: 0.0406, medium: 0.0514, hard: 0.0485 },
  life: { soft: 40, medium: 27, hard: 8 },
};
const hand = base.dry as typeof DRY;

console.log("\nPrior weight (1 = the fit, 0 = the hand table)");
let bestWeight: { weight: number; hit: number; error: number; pit: number } | null = null;
for (const weight of [0, 0.25, 0.5, 0.75, 1]) {
  restore();
  for (const compound of ["soft", "medium", "hard"] as const) {
    DRY[compound].offset =
      hand[compound].offset * (1 - weight) + fitted.offset[compound] * weight;
    DRY[compound].deg = hand[compound].deg * (1 - weight) + fitted.deg[compound] * weight;
    DRY[compound].life = Math.round(
      hand[compound].life * (1 - weight) + fitted.life[compound] * weight,
    );
  }
  const result = score(`prior weight ${weight}`);
  if (
    bestWeight === null ||
    result.stopHits > bestWeight.hit ||
    (result.stopHits === bestWeight.hit && result.stopError < bestWeight.error)
  ) {
    bestWeight = {
      weight,
      hit: result.stopHits,
      error: result.stopError,
      pit: result.firstPitError,
    };
  }
  console.log(
    `  ${weight.toFixed(2)}  stops hit ${result.stopHits}/${actual.length}` +
      `  |stop error| ${result.stopError}  mean |first pit| ${result.firstPitError.toFixed(1)}`,
  );
}
console.log(`Best prior weight: ${bestWeight?.weight}`);

// The fit says the pool of dry compounds loses about 0.047s a lap per unit of
// abrasion. It does not say how that splits between them: the race data inverts
// the known order (soft faster-wearing than hard), because the teams choose the
// stint length along with the compound. So the level is fitted and the split is
// kept, and only directions that preserve the order are searched here.
console.log("\nFitted level, ordering kept (wear scale, life scale)");
const handDegMean =
  (hand.soft.deg + hand.medium.deg + hand.hard.deg) / 3;
let bestLevel: { wear: number; life: number; hit: number; error: number } | null = null;
for (const wear of [0.91, 1]) {
  for (const lifeScale of [1, 1.1, 1.2, 1.4, 1.6]) {
    restore();
    const level = (0.0468 / handDegMean) * wear;
    for (const compound of ["soft", "medium", "hard"] as const) {
      DRY[compound].deg = hand[compound].deg * level;
      DRY[compound].life = Math.round(hand[compound].life * lifeScale);
    }
    const result = score(`wear ${wear} life ${lifeScale}`);
    if (
      bestLevel === null ||
      result.stopHits > bestLevel.hit ||
      (result.stopHits === bestLevel.hit && result.stopError < bestLevel.error)
    ) {
      bestLevel = { wear, life: lifeScale, hit: result.stopHits, error: result.stopError };
    }
    console.log(
      `  wear x${wear.toFixed(2)}  life x${lifeScale.toFixed(1)}  stops hit ` +
        `${result.stopHits}/${actual.length}  |stop error| ${result.stopError}` +
        `  mean |first pit| ${result.firstPitError.toFixed(1)}`,
    );
  }
}
console.log(
  `Best: wear x${bestLevel?.wear}, life x${bestLevel?.life} (${bestLevel?.hit}/${actual.length})`,
);
restore();

if (process.argv.includes("--rows") && bestWeight) {
  for (const weight of [0, bestWeight.weight]) {
    restore();
    for (const compound of ["soft", "medium", "hard"] as const) {
      DRY[compound].offset =
        hand[compound].offset * (1 - weight) + fitted.offset[compound] * weight;
      DRY[compound].deg = hand[compound].deg * (1 - weight) + fitted.deg[compound] * weight;
      DRY[compound].life = Math.round(
        hand[compound].life * (1 - weight) + fitted.life[compound] * weight,
      );
    }
    const result = score(`prior weight ${weight}`);
    console.log(`\n${result.name}`);
    for (const row of result.rows) {
      console.log(
        `  ${row.race.padEnd(28)} predicted ${row.predicted}  actual ${row.actual}` +
          `  pit delta ${row.pitDelta === null ? "-" : row.pitDelta.toFixed(1)}`,
      );
    }
  }
}
restore();

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(results, null, 2));
}
