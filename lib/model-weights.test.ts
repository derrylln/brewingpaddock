import { describe, expect, it } from "vitest";
import {
  PRACTICE_WEIGHTS,
  QUALI_WEIGHTS,
  WEIGHTS,
  weightsForWeekend,
  type DriverWeights,
} from "./model-weights";

const total = (weights: DriverWeights) =>
  weights.quali +
  weights.form +
  weights.team +
  weights.consistency +
  weights.champ +
  (weights.grid ?? 0);

describe("session-first weight profiles", () => {
  it("switches profile with the weekend state", () => {
    expect(weightsForWeekend("season")).toBe(WEIGHTS);
    expect(weightsForWeekend("practice")).toBe(PRACTICE_WEIGHTS);
    expect(weightsForWeekend("quali")).toBe(QUALI_WEIGHTS);
  });

  it("scores the starting grid only once qualifying is classified", () => {
    expect(WEIGHTS.grid ?? 0).toBe(0);
    expect(PRACTICE_WEIGHTS.grid ?? 0).toBe(0);
    expect(QUALI_WEIGHTS.grid).toBeGreaterThan(0);
  });

  it("cuts season form and championship weight after qualifying", () => {
    expect(QUALI_WEIGHTS.form).toBeLessThan(WEIGHTS.form);
    expect(QUALI_WEIGHTS.champ).toBeLessThan(WEIGHTS.champ);
    expect(QUALI_WEIGHTS.quali + QUALI_WEIGHTS.grid!).toBeGreaterThan(0.5);
  });

  it("keeps every profile a full weighting", () => {
    for (const weights of [WEIGHTS, PRACTICE_WEIGHTS, QUALI_WEIGHTS]) {
      expect(total(weights)).toBeCloseTo(1, 9);
    }
  });
});
