/**
 * Walk-forward check for the predictor's session-first weights.
 *
 * The live board now changes its weight profile when the weekend's sessions
 * exist: season form before practice, the weekend's running after practice, and
 * the starting grid as its own handicap once qualifying is classified. Those
 * choices have to earn their place, so this script replays complete seasons the
 * way the board would have called them: every round is ranked on the rounds
 * before it plus that round's own qualifying session, never on its result.
 *
 * The grid handicap is fitted on the 2024 and 2025 seasons and then checked on
 * 2026, which is the only order that keeps the newest season honest.
 *
 * Data comes from Jolpica, cached under `/tmp/bp-predict-cache`, and the session
 * scores are the same `qualifyingSessionScores` the live board uses.
 *
 *     npx tsx scripts/backtest-predictor.ts
 */

import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  LATEST_QUALI_WEIGHT,
  WEIGHTS,
  type DriverWeights,
} from "../lib/model-weights";
import { qualifyingSessionScores, simulateField } from "../lib/predict";
import { scoreFromHistory } from "../lib/walk-forward";

const BASE = "https://api.jolpi.ca/ergast/f1";
const CACHE = "/tmp/bp-predict-cache";
const SEASONS = [2024, 2025, 2026];

type JResult = {
  Driver: { driverId: string; code?: string; givenName: string; familyName: string };
  Constructor: { constructorId: string; name: string };
  grid: string;
  position: string;
  positionText: string;
  points: string;
  status: string;
};

type JRace = { round: string; raceName: string; date: string; Results: JResult[] };
type JQuali = {
  position: string;
  Driver: JResult["Driver"];
  Constructor: JResult["Constructor"];
  Q1?: string;
  Q2?: string;
  Q3?: string;
};
type Round = { round: number; raceName: string; date: string; results: JResult[] };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Jolpica throttles bursts hard; one call a second keeps the run honest. */
let lastCall = 0;
async function paced(): Promise<void> {
  const wait = Math.max(0, lastCall + 1100 - Date.now());
  if (wait) await sleep(wait);
  lastCall = Date.now();
}

async function getJson(url: string): Promise<unknown> {
  mkdirSync(CACHE, { recursive: true });
  const file = join(CACHE, encodeURIComponent(url) + ".json");
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  for (let attempt = 0; attempt < 9; attempt += 1) {
    await paced();
    const res = await fetch(url, { headers: { "User-Agent": "brewing-paddock-backtest" } });
    if (res.ok) {
      const data = (await res.json()) as unknown;
      writeFileSync(file, JSON.stringify(data));
      return data;
    }
    if (![429, 500, 502, 503, 504].includes(res.status) || attempt === 8) {
      throw new Error(`${res.status} ${url}`);
    }
    const retryAfter = Number(res.headers.get("retry-after"));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 10000 + attempt * 5000);
  }
  throw new Error(`failed ${url}`);
}

async function seasonRounds(year: number): Promise<Round[]> {
  const byRound = new Map<number, Round>();
  let offset = 0;
  for (;;) {
    const data = (await getJson(
      `${BASE}/${year}/results.json?limit=100&offset=${offset}`,
    )) as { MRData: { total: string; RaceTable: { Races: JRace[] } } };
    const races = data.MRData.RaceTable.Races;
    for (const race of races) {
      const round = Number(race.round);
      if (!byRound.has(round)) {
        byRound.set(round, {
          round,
          raceName: race.raceName,
          date: race.date,
          results: race.Results,
        });
      }
    }
    offset += 100;
    if (offset >= Number(data.MRData.total)) break;
  }
  return [...byRound.values()].sort((a, b) => a.round - b.round);
}

async function qualifying(year: number, round: number): Promise<JQuali[]> {
  const data = (await getJson(`${BASE}/${year}/${round}/qualifying.json?limit=100`)) as {
    MRData: { RaceTable: { Races: Array<{ QualifyingResults?: JQuali[] }> } };
  };
  return data.MRData.RaceTable.Races[0]?.QualifyingResults ?? [];
}

/** A grid handicap of `share`, with the rest of the profile scaled to fit. */
function profile(
  base: Omit<DriverWeights, "grid">,
  share: number,
): DriverWeights {
  const sum = base.quali + base.form + base.team + base.consistency + base.champ;
  const scale = (1 - share) / sum;
  return {
    quali: base.quali * scale,
    form: base.form * scale,
    team: base.team * scale,
    consistency: base.consistency * scale,
    champ: base.champ * scale,
    grid: share,
  };
}

const SEASON_PROFILE = {
  quali: WEIGHTS.quali,
  form: WEIGHTS.form,
  team: WEIGHTS.team,
  consistency: WEIGHTS.consistency,
  champ: WEIGHTS.champ,
};
const WEEKEND_PROFILE = {
  quali: 0.3,
  form: 0.18,
  team: 0.12,
  consistency: 0.06,
  champ: 0.06,
};

type Score = {
  n: number;
  top3: number;
  called: number;
  meanRank: number;
  logLoss: number;
};

function empty(): Score {
  return { n: 0, top3: 0, called: 0, meanRank: 0, logLoss: 0 };
}

function add(total: Score, rank: number, win: number): void {
  total.n += 1;
  total.top3 += rank <= 3 ? 1 : 0;
  total.called += rank === 1 ? 1 : 0;
  total.meanRank += rank;
  total.logLoss += -Math.log(Math.max(1e-9, win));
}

function finish(score: Score): string {
  return (
    `${((score.top3 / score.n) * 100).toFixed(0)}% top3, ` +
    `${score.called}/${score.n} called, ` +
    `rank ${(score.meanRank / score.n).toFixed(2)}, ` +
    `log loss ${(score.logLoss / score.n).toFixed(3)}`
  );
}

async function main() {
  const configs: Array<{ label: string; weights: DriverWeights }> = [
    { label: "shipped (no grid term)", weights: WEIGHTS },
  ];
  for (const share of [0, 0.1, 0.16, 0.22, 0.28, 0.34, 0.4]) {
    configs.push({
      label: `season weights, grid ${share.toFixed(2)}`,
      weights: profile(SEASON_PROFILE, share),
    });
    configs.push({
      label: `session weights, grid ${share.toFixed(2)}`,
      weights: profile(WEEKEND_PROFILE, share),
    });
  }

  const bySeason = new Map<number, Round[]>();
  for (const year of SEASONS) {
    bySeason.set(year, await seasonRounds(year));
    console.log(`${year}: ${bySeason.get(year)!.length} rounds`);
  }

  console.log("\nWalk-forward: rank each race on earlier rounds plus its own qualifying");
  const results = new Map<string, Map<number, Score>>();
  for (const config of configs) {
    const perSeason = new Map<number, Score>();
    for (const year of SEASONS) {
      const rounds = bySeason.get(year)!;
      const score = empty();
      for (let index = 0; index < rounds.length; index += 1) {
        const target = rounds[index];
        const history = rounds.slice(0, index);
        const entrants = target.results;
        const quali = await qualifying(year, target.round);
        const latestQuali =
          quali.length > 0
            ? qualifyingSessionScores(quali as never)
            : undefined;
        const ranked = scoreFromHistory(
          history as never,
          entrants as never,
          config.weights,
          [0.1, 0.15, 0.2, 0.25, 0.3],
          { latestQuali },
        );
        const winnerIndex = ranked.findIndex(
          (row) => row.code === (target.results.find((r) => r.position === "1")?.Driver.code ?? ""),
        );
        if (winnerIndex < 0) continue;
        // Score the same simulated win probabilities the board shows, with the
        // same DNF risks, instead of a softmax fitted only for this script.
        const outcomes = simulateField(
          ranked.map((row) => ({ score: row.score, dnfRisk: row.dnfRisk })),
          4000,
        );
        add(score, winnerIndex + 1, outcomes[winnerIndex].win);
      }
      perSeason.set(year, score);
    }
    results.set(config.label, perSeason);
  }

  for (const [label, perSeason] of results) {
    const early = perSeason.get(2024)!;
    const later = perSeason.get(2025)!;
    const pool = empty();
    for (const one of [early, later]) {
      pool.n += one.n;
      pool.top3 += one.top3;
      pool.called += one.called;
      pool.meanRank += one.meanRank;
      pool.logLoss += one.logLoss;
    }
    const now = perSeason.get(2026)!;
    console.log(`\n${label}`);
    console.log(`  2024  ${finish(early)}`);
    console.log(`  2025  ${finish(later)}`);
    console.log(`  2024-25 fit set  ${finish(pool)}`);
    console.log(`  2026 holdout    ${finish(now)}`);
  }

  const races = SEASONS.reduce((sum, year) => sum + bySeason.get(year)!.length, 0);
  console.log(`\n${races} races across ${SEASONS.length} seasons; grid share chosen on 2024-25.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
