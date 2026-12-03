import { describe, expect, it } from "vitest";
import { CIRCUITS, legalDryPlan, type CircuitKey } from "@/lib/strategy";
import { circuitForRace, forecastRace } from "@/lib/strategy-forecast";

/**
 * The dry-race compound rule, checked at every circuit.
 *
 * A car that makes a stop must run at least two different dry compounds. The
 * forecast used to price one-stop plans onto the tyre the car started on — at
 * Miami "medium → medium" came out as the favourite — because the plan set was
 * built without knowing the starting compound. These tests run the real
 * forecast at every circuit in the model and would catch that regression
 * anywhere, not just at the circuit where it was noticed.
 */

const KEYS = Object.keys(CIRCUITS) as CircuitKey[];

const CACHE = new Map<CircuitKey, ReturnType<typeof forecastRace>>();

function forecastFor(key: CircuitKey) {
  const hit = CACHE.get(key);
  if (hit) return hit;
  const profile = CIRCUITS[key];
  const forecast = forecastRace(
    circuitForRace({
      raceName: `${profile.name} Grand Prix`,
      circuitId: key,
      round: 1,
      date: "2026-03-01",
      country: "Test",
    }),
  );
  CACHE.set(key, forecast);
  return forecast;
}

describe("race forecast at every circuit", () => {
  it("prices at least one plan everywhere", () => {
    for (const key of KEYS) {
      expect(forecastFor(key).plans.length, key).toBeGreaterThan(0);
    }
  }, 120_000);

  it("never prices a stopping plan that uses one dry compound", () => {
    for (const key of KEYS) {
      const forecast = forecastFor(key);
      for (const plan of forecast.plans) {
        if (plan.stops === 0) continue;
        // The stints array always includes the starting stint, so a legal
        // one-stop has two entries and two different compounds.
        expect(plan.compounds.length, `${key} ${plan.label}`).toBeGreaterThan(1);
        expect(new Set(plan.compounds).size, `${key} ${plan.label}`).toBeGreaterThan(1);
        expect(
          legalDryPlan(plan.compounds[0], plan.compounds.slice(1).map((compound) => ({ compound }))),
          `${key} ${plan.label}`,
        ).toBe(true);
      }
    }
  }, 120_000);

  it("never returns a one-stop onto the starting tyre", () => {
    for (const key of KEYS) {
      for (const plan of forecastFor(key).plans) {
        if (plan.stops !== 1) continue;
        expect(plan.compounds[0], `${key} ${plan.label}`).not.toBe(plan.compounds[1]);
      }
    }
  }, 120_000);

  it("labels the plan with the shape it actually prices", () => {
    for (const key of KEYS) {
      for (const plan of forecastFor(key).plans) {
        expect(plan.compounds.length, `${key} ${plan.label}`).toBe(plan.stops + 1);
        expect(plan.probability).toBeGreaterThan(0);
        expect(plan.probability).toBeLessThanOrEqual(1.0001);
        for (const lap of plan.pitLaps) {
          expect(lap, `${key} ${plan.label}`).toBeGreaterThan(0);
          expect(lap, `${key} ${plan.label}`).toBeLessThanOrEqual(CIRCUITS[key].laps);
        }
      }
    }
  }, 120_000);
});

describe("legalDryPlan", () => {
  it("rejects a one-stop onto the starting compound", () => {
    expect(legalDryPlan("medium", [{ compound: "medium" }])).toBe(false);
    expect(legalDryPlan("soft", [{ compound: "soft" }])).toBe(false);
    expect(legalDryPlan("hard", [{ compound: "hard" }])).toBe(false);
  });

  it("accepts a one-stop onto a different compound", () => {
    expect(legalDryPlan("medium", [{ compound: "hard" }])).toBe(true);
    expect(legalDryPlan("soft", [{ compound: "medium" }])).toBe(true);
  });

  it("accepts staying out, and any plan that already uses two compounds", () => {
    expect(legalDryPlan("medium", [])).toBe(true);
    expect(legalDryPlan("medium", [{ compound: "soft" }, { compound: "medium" }])).toBe(true);
  });
});
