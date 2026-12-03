import { describe, expect, it } from "vitest";
import type { StrategyForecast } from "@/lib/strategy-forecast";
import {
  alwaysTwo,
  bestLambda,
  calibrate,
  calibratedWithPrior,
  blend,
  brierScore,
  evaluate,
  logLoss,
  modelStopDistribution,
  normalise,
  smoothedPrior,
} from "@/lib/stop-counts";

/** Only the fields the distribution reads are needed. */
function forecastWith(plans: Array<{ stops: number; probability: number }>): StrategyForecast {
  return { plans } as unknown as StrategyForecast;
}

describe("modelStopDistribution", () => {
  it("sums the plan probabilities by stop count", () => {
    // Rate 0: measured plan weights only, with no disruption mixture.
    const distribution = modelStopDistribution(
      forecastWith([
        { stops: 1, probability: 0.2 },
        { stops: 2, probability: 0.6 },
        { stops: 3, probability: 0.2 },
      ]),
      0,
    );
    expect(distribution[1]).toBeCloseTo(0.2, 5);
    expect(distribution[2]).toBeCloseTo(0.6, 5);
    expect(distribution[3]).toBeCloseTo(0.2, 5);
    expect(distribution[0]).toBeCloseTo(0, 5);
  });

  it("renormalises, because the sheet publishes only its top plans", () => {
    const distribution = modelStopDistribution(
      forecastWith([
        { stops: 2, probability: 0.3 },
        { stops: 2, probability: 0.3 },
      ]),
      0,
    );
    expect(distribution[2]).toBeCloseTo(1, 5);
    expect(Object.values(distribution).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
  });

  it("falls back to uniform when there is nothing ranked", () => {
    const distribution = modelStopDistribution(forecastWith([]), 0);
    for (const k of [0, 1, 2, 3]) expect(distribution[k]).toBeCloseTo(0.25, 5);
  });

  it("moves one stop of weight into the tail, so a third stop is never impossible", () => {
    const distribution = modelStopDistribution(forecastWith([{ stops: 2, probability: 1 }]), 0.2);
    expect(distribution[2]).toBeCloseTo(0.8, 5);
    expect(distribution[3]).toBeCloseTo(0.2, 5);
  });
});

describe("smoothedPrior", () => {
  it("adds one to every outcome so a small sample cannot produce a zero", () => {
    // Three two-stops and one one-stop, smoothed over four outcomes.
    const prior = smoothedPrior([2, 2, 2, 1]);
    expect(prior[2]).toBeCloseTo(4 / 8, 5);
    expect(prior[1]).toBeCloseTo(2 / 8, 5);
    expect(prior[0]).toBeCloseTo(1 / 8, 5);
    expect(prior[3]).toBeCloseTo(1 / 8, 5);
  });

  it("folds anything above three stops into three", () => {
    const prior = smoothedPrior([4, 5]);
    expect(prior[3]).toBeGreaterThan(prior[2]);
  });
});

describe("blend", () => {
  const model = normalise({ 1: 0.2, 2: 0.6, 3: 0.2 });
  const prior = smoothedPrior([2, 2, 2, 2]);

  it("is the model at zero weight", () => {
    expect(blend(model, prior, 0)).toEqual(normalise(model));
  });

  it("is the prior at full weight", () => {
    expect(blend(model, prior, 1)).toEqual(normalise(prior));
  });

  it("always sums to one", () => {
    for (const lambda of [0, 0.25, 0.5, 1]) {
      const total = Object.values(blend(model, prior, lambda)).reduce((a, b) => a + b, 0);
      expect(total).toBeCloseTo(1, 6);
    }
  });
});

describe("calibrate", () => {
  it("flattens an overconfident distribution but keeps its order", () => {
    const sharp = normalise({ 2: 0.97, 1: 0.03 });
    const soft = calibrate(sharp, 2.6);
    expect(soft[2]).toBeLessThan(sharp[2]);
    expect(soft[2]).toBeGreaterThan(soft[1]);
    expect(Object.values(soft).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });

  it("leaves outcomes the model never priced at zero", () => {
    const certain = normalise({ 2: 1 });
    const soft = calibrate(certain, 2.6);
    expect(soft[0]).toBe(0);
    expect(soft[3]).toBe(0);
    expect(soft[2]).toBe(1);
  });

  it("is a no-op at temperature 1", () => {
    const even = { 0: 0.1, 1: 0.2, 2: 0.6, 3: 0.1 };
    const out = calibrate(even, 1);
    ([0, 1, 2, 3] as const).forEach((k) => expect(out[k]).toBeCloseTo(even[k], 9));
  });
});

describe("calibratedWithPrior", () => {
  it("falls back to the calibrated distribution when there is no prior", () => {
    const model = normalise({ 2: 0.9, 1: 0.1 });
    expect(calibratedWithPrior(model, null)).toEqual(calibrate(model));
  });

  it("moves the calibrated shape toward the prior by the fitted weight", () => {
    const model = calibrate(normalise({ 2: 1 }));
    const prior = smoothedPrior([3, 3]);
    const out = calibratedWithPrior(model, prior, 0.35);
    // Prior puts 0.5 on three stops; the model puts none, so 0.35 of it shows through.
    expect(out[3]).toBeCloseTo(0.175, 6);
    expect(out[2]).toBeLessThan(0.75);
    expect(Object.values(out).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });
});

describe("log loss", () => {
  it("is zero for a certain, correct call", () => {
    expect(logLoss(alwaysTwo(), 2)).toBeCloseTo(0, 6);
  });

  it("punishes a confident wrong call hard, without going infinite", () => {
    const loss = logLoss(alwaysTwo(), 3);
    expect(loss).toBeGreaterThan(4);
    expect(Number.isFinite(loss)).toBe(true);
  });

  it("prefers the distribution that puts more mass on the truth", () => {
    const good = normalise({ 2: 0.8, 1: 0.1, 3: 0.1 });
    const bad = normalise({ 1: 0.5, 2: 0.2, 3: 0.3 });
    expect(logLoss(good, 2)).toBeLessThan(logLoss(bad, 2));
  });
});

describe("brier score", () => {
  it("is zero for a certain correct call and higher for a split", () => {
    expect(brierScore(alwaysTwo(), 2)).toBeCloseTo(0, 6);
    expect(brierScore(normalise({ 1: 0.5, 2: 0.5 }), 2)).toBeCloseTo(0.5, 6);
  });
});

describe("evaluate", () => {
  const rounds = [
    { label: "a", actual: 2, model: normalise({ 2: 0.6, 3: 0.4 }), prior: smoothedPrior([2, 2]) },
    { label: "b", actual: 1, model: normalise({ 2: 0.7, 3: 0.3 }), prior: smoothedPrior([1, 1]) },
  ];

  it("scores the model, the blend and the constant", () => {
    const result = evaluate(rounds, 0.5);
    expect(result.model.rounds).toBe(2);
    expect(result.model.accuracy).toBe(0.5);
    expect(result.baseline.accuracy).toBe(0.5);
    expect(result.blended.logLoss).toBeGreaterThan(0);
  });

  it("finds a prior weight and stays inside 0..1", () => {
    const lambda = bestLambda(rounds);
    expect(lambda).toBeGreaterThanOrEqual(0);
    expect(lambda).toBeLessThanOrEqual(1);
  });
});
