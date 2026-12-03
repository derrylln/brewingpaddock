import replayCheck from "@/data/replay-check.json";
import { describe, expect, it } from "vitest";
import { circuitForRace, forecastRace } from "@/lib/strategy-forecast";

/**
 * The model's replay accuracy, pinned.
 *
 * These are every completed round of the 2026 season with an official pit log,
 * captured from the live record (`data/replay-check.json`). The test reruns
 * today's model on the data of the time and scores the favourite against what
 * the field actually did: the stop count, and how close the called first stop
 * was to the median first stop of the top ten.
 *
 * The floors are the numbers the model produced when the set was widened from
 * the eight rounds the test started with to the whole season: 14 of 22 stop
 * counts and an 8.6-lap mean window error. The window looks worse than the
 * eight-round figure (4 of 8 and 6.4 laps) because the season includes the
 * races a clean plan cannot explain: Monaco ran a five-stop median, Zandvoort's
 * field stopped on lap 2, Monza on lap 3. The wider set is the honest number,
 * and 22 races hold a small change better than eight did.
 *
 * If a change is meant to improve the model, raise these floors only after the
 * new numbers are measured, never to make a failing build green.
 */

type Round = {
  round: number;
  circuitId: string;
  raceName: string;
  date: string;
  country: string;
  time?: string;
  fieldStops: number | null;
  firstPitLap: number | null;
};

const ROUNDS = (replayCheck as { rounds: Round[] }).rounds;

const FLOOR = {
  /** Stop counts the favourite must get exactly right. */
  stopHits: 14,
  /** Mean absolute error, in laps, between the called and actual first stop. */
  meanPitError: 8.7,
};

function score() {
  let stopHits = 0;
  let pitError = 0;
  let pitRounds = 0;

  for (const round of ROUNDS) {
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
    expect(favourite, `R${round.round} priced no plan`).toBeDefined();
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
    meanPitError: Math.round((pitError / Math.max(1, pitRounds)) * 100) / 100,
  };
}

describe("replay accuracy on the recorded rounds", () => {
  it("scores every completed round", () => {
    expect(ROUNDS.length).toBe(22);
  });

  it("keeps at least the stop-call accuracy it shipped with", () => {
    expect(score().stopHits).toBeGreaterThanOrEqual(FLOOR.stopHits);
  }, 120_000);

  it("keeps the pit-window error at or below what it shipped with", () => {
    expect(score().meanPitError).toBeLessThanOrEqual(FLOOR.meanPitError);
  }, 120_000);

  it("still prices legal plans at every captured circuit", () => {
    for (const round of ROUNDS) {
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
      for (const plan of forecast.plans) {
        if (plan.stops === 0) continue;
        expect(new Set(plan.compounds).size, `R${round.round} ${plan.label}`).toBeGreaterThan(1);
      }
    }
  }, 120_000);
});
