import { describe, expect, it } from "vitest";
import { PRACTICE_WEIGHTS, QUALI_WEIGHTS, WEIGHTS, W_RECENCY } from "./model-weights";
import { scoreFromHistory } from "./walk-forward";

/**
 * Synthetic history only: the grid handicap is a scoring rule, so it should be
 * provable without a network, a season archive or a simulation.
 */

function driver(id: string, grid: number, position: number) {
  return {
    Driver: { driverId: id, code: id.toUpperCase(), givenName: id, familyName: id },
    Constructor: { constructorId: "team-a", name: "Team A" },
    grid: String(grid),
    position: String(position),
    positionText: String(position),
    points: "0",
    status: "Finished",
  };
}

const history = [
  {
    round: 1,
    raceName: "Test Grand Prix",
    results: [driver("aaa", 3, 2), driver("bbb", 4, 3)],
  },
];

function score(entrant: ReturnType<typeof driver>, weights: typeof WEIGHTS): number {
  const ranked = scoreFromHistory(
    history as never,
    [entrant] as never,
    weights,
    W_RECENCY,
    { latestQuali: new Map([["aaa", 0.9]]) },
  );
  return ranked[0].score;
}

describe("starting position as a race handicap", () => {
  it("prices a back-row start against a pole start for the same car", () => {
    const pole = score(driver("aaa", 1, 2), QUALI_WEIGHTS);
    const back = score(driver("aaa", 22, 2), QUALI_WEIGHTS);
    expect(pole - back).toBeCloseTo(QUALI_WEIGHTS.grid!, 9);
  });

  it("leaves the same car unpenalised when no grid weight applies", () => {
    const pole = score(driver("aaa", 1, 2), WEIGHTS);
    const back = score(driver("aaa", 22, 2), WEIGHTS);
    expect(pole - back).toBeCloseTo(0, 9);
    expect(score(driver("aaa", 1, 2), PRACTICE_WEIGHTS)).toBeCloseTo(
      score(driver("aaa", 22, 2), PRACTICE_WEIGHTS),
      9,
    );
  });

  it("makes a back-row start cost more than any single season factor", () => {
    const gap = score(driver("aaa", 1, 2), QUALI_WEIGHTS) -
      score(driver("aaa", 22, 2), QUALI_WEIGHTS);
    expect(gap).toBeGreaterThan(QUALI_WEIGHTS.form);
    expect(gap).toBeGreaterThan(QUALI_WEIGHTS.champ);
    expect(gap).toBeGreaterThan(QUALI_WEIGHTS.team);
  });
});
