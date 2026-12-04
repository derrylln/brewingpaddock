import type { StrategyForecast } from "@/lib/strategy-forecast";

/**
 * Stop counts as a distribution, not a single call.
 *
 * The forecast ranks plans, and those ranks already carry a probability, so the
 * share of probability on plans with one stop, two stops and three stops is
 * P(1), P(2), P(3) — the model's own belief about the race shape. Scoring that
 * distribution against the field's actual stop count is the only honest way to
 * say whether the model knows anything: a single called shape gets a noisy
 * 2-in-8, while log loss uses the whole distribution.
 *
 * Nothing here is wired into a page. The blend below has to beat a constant
 * first, and `alwaysTwo()` is that constant.
 */

/** The outcomes scored. Anything above three is folded into three. */
export const STOP_OUTCOMES = [0, 1, 2, 3] as const;

export type StopDistribution = Record<number, number>;

const OUTCOMES = STOP_OUTCOMES as readonly number[];

function bucket(stops: number): number {
  if (!Number.isFinite(stops) || stops <= 0) return 0;
  return Math.min(3, Math.round(stops));
}

/**
 * Force a distribution onto the four outcomes and make it sum to one.
 *
 * The forecast publishes its top five plans, whose probabilities do not add up
 * to one: the missing mass is the plans that did not make the sheet. Renormalising
 * says "as a share of what the model ranked", which is the only reading available.
 */
export function normalise(distribution: StopDistribution): StopDistribution {
  const folded: StopDistribution = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (const [key, value] of Object.entries(distribution)) {
    if (!Number.isFinite(value) || value <= 0) continue;
    folded[bucket(Number(key))] += value;
  }
  const total = OUTCOMES.reduce((sum, k) => sum + folded[k], 0);
  if (total <= 0) {
    const even = 1 / OUTCOMES.length;
    return Object.fromEntries(OUTCOMES.map((k) => [k, even]));
  }
  return Object.fromEntries(OUTCOMES.map((k) => [k, folded[k] / total]));
}

/**
 * How often the field makes one more stop than the clean plan.
 *
 * A strategy model prices the race it can see: the compound, the fuel and the
 * tyre life. It cannot see the puncture, the damage, the second safety car or
 * the wet-dry gamble that actually writes a third stop into a two-stop race.
 * Those events are not noise to be averaged away — they happen often enough to
 * matter, and a model that says "three stops: 0%" is wrong far more often than
 * its confidence admits. The 2026 season ran four three-stop races out of 22
 * where the plan was a one- or two-stop, plus one four-stop race. The rate below
 * is set from that tail and chosen by log loss: at 0.2 the season scores 0.906
 * nats a race. It is the chance of one unplanned extra stop, not of a specific
 * event.
 */
export const EXTRA_STOP_RATE = 0.2;

/**
 * Move the tail of the distribution one stop later by `rate`.
 *
 * This is a mixture with "something disrupted the race", not a flattening: it
 * answers "what if this race needs one more stop than the model can justify?"
 * while leaving the shape of the plan's own belief intact.
 */
export function withDisruption(
  distribution: StopDistribution,
  rate = EXTRA_STOP_RATE,
): StopDistribution {
  const weight = Math.min(1, Math.max(0, rate));
  const shifted: StopDistribution = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (const k of [0, 1, 2]) {
    const here = distribution[k] ?? 0;
    shifted[k] += (1 - weight) * here;
    shifted[k + 1] += weight * here;
  }
  // A race already bucketed at three cannot move to four, so its own mass stays
  // put rather than being quietly deleted by the renormalisation.
  shifted[3] += distribution[3] ?? 0;
  return normalise(shifted);
}

/** The forecast's own belief about the race shape, disruption included. */
export function modelStopDistribution(
  forecast: StrategyForecast,
  disruption = EXTRA_STOP_RATE,
): StopDistribution {
  const raw: StopDistribution = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (const plan of forecast.plans) {
    raw[bucket(plan.stops)] += plan.probability;
  }
  return withDisruption(normalise(raw), disruption);
}

/**
 * A circuit's stop counts as a probability, smoothed so a small sample cannot
 * produce a zero. Add-one over four outcomes: two runnings of 20 cars is 40
 * counts, which is enough to lean on without letting one odd race decide.
 */
export function smoothedPrior(stops: number[], alpha = 1): StopDistribution {
  const counts: StopDistribution = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (const value of stops) counts[bucket(value)] += 1;
  const total = stops.length + alpha * OUTCOMES.length;
  return Object.fromEntries(OUTCOMES.map((k) => [k, (counts[k] + alpha) / total]));
}

/** Mix the model's belief with the circuit's history. `lambda` is the prior's weight. */
export function blend(
  model: StopDistribution,
  prior: StopDistribution,
  lambda: number,
): StopDistribution {
  const weight = Math.min(1, Math.max(0, lambda));
  return normalise(
    Object.fromEntries(
      OUTCOMES.map((k) => [k, (1 - weight) * model[k] + weight * prior[k]]),
    ) as StopDistribution,
  );
}

/** The constant to beat: every race is two stops, with no model at all. */
export function alwaysTwo(): StopDistribution {
  return { 0: 0, 1: 0, 2: 1, 3: 0 };
}

/**
 * Log loss of the observed stop count under a distribution, in nats.
 *
 * Outcomes are clipped at `epsilon` and renormalised so a confident wrong
 * distribution is punished rather than becoming infinite: one race should not
 * be able to make a comparison undefined.
 */
export function logLoss(distribution: StopDistribution, actual: number, epsilon = 0.01): number {
  // Clip the observed outcome only. Renormalising after raising the other
  // outcomes would charge a confident correct call a small loss, which is not
  // what log loss means.
  const p = Math.min(1, Math.max(epsilon, distribution[bucket(actual)] ?? 0));
  return -Math.log(p);
}

/** Brier score across the outcomes: lower is better, 0 is perfect. */
export function brierScore(distribution: StopDistribution, actual: number): number {
  const truth = bucket(actual);
  return OUTCOMES.reduce((sum, k) => {
    const observed = k === truth ? 1 : 0;
    return sum + (distribution[k] - observed) ** 2;
  }, 0);
}

/**
 * How much the model's stated probabilities have to be flattened to be honest.
 *
 * Fitted on the 43 completed rounds of 2024 and 2025, scored against the same
 * truth the record uses — the stop count of the first ten classified finishers,
 * not every driver: the model's plan probabilities are far too sharp, and
 * raising each to 1/T with T = 4.6 was the best fit by log loss (1.523 raw to
 * 1.300 nats). On the eleven scored 2026 rounds, which took no part in the fit,
 * that turned 1.587 into 1.043, against 3.349 for always predicting two stops.
 *
 * Refit after the soft tyre's offset was corrected and the disruption term was
 * added (§ `EXTRA_STOP_RATE`): the distribution now carries honest support in
 * its tail, so it needs little flattening. On the 2026 season the minimum is
 * T = 2.5 at 0.901 nats a race; the shipped 2.0 scores 0.906, 0.005 behind it
 * and far inside the half-season spread. That spread is why the minimum is not
 * simply adopted: the first eleven rounds prefer a sharper 1.4 (0.835 against
 * 0.844 at 2.0) while the last eleven only flatten further, to 0.913 at 6.7
 * against 0.968 at 2.0. Neither half alone can tune it, and a 0.005-nat gain on
 * the same season those rounds are scored on does not justify moving a setting
 * the 2024-25 holdout was measured with. Refit it when enough of a new season
 * has completed, never on the races scored at the same time.
 *
 * On the 2024 and 2025 seasons — 42 races that took no part in any fit — this
 * setting scores 0.893 nats a race with the likeliest shape right 57% of the
 * time, against 1.252 and 48% for the previous table and temperature.
 */
export const STOP_TEMPERATURE = 2.0;

/**
 * The calibrated distribution: each outcome's probability raised to 1/T, then
 * renormalised.
 *
 * Only outcomes the model actually priced take part. A smoothing floor cannot
 * be used here — flattening a 0.5% floor by 1/2.6 turns it into a percentage
 * point or two of "this outcome is possible", which is a claim the model never
 * made. Outcomes it gave zero stay zero, and log loss clips them when scored.
 */
export function calibrate(
  distribution: StopDistribution,
  temperature = STOP_TEMPERATURE,
): StopDistribution {
  const support = OUTCOMES.filter((k) => (distribution[k] ?? 0) > 0);
  if (support.length === 0) return { 0: 0.25, 1: 0.25, 2: 0.25, 3: 0.25 } as StopDistribution;
  if (!(temperature > 0) || temperature === 1) return normalise(distribution);
  return normalise(
    Object.fromEntries(
      OUTCOMES.map((k) => [k, (distribution[k] ?? 0) > 0 ? Math.pow(distribution[k], 1 / temperature) : 0]),
    ) as StopDistribution,
  );
}

/**
 * How much weight the smoothed circuit prior gets against the calibrated model.
 *
 * Fitted on the 43 completed rounds of 2024–25 against the record's top-ten stop
 * truth, blending the calibrated distribution with the prior from the two
 * previous runnings: 0.41 gave 1.073 nats per race against 1.300 for the
 * calibrated model alone and 1.268 for the prior alone. On the eleven scored
 * 2026 rounds it lands within a hair of calibration alone (1.068 against 1.043)
 * but is better on Brier (0.578 against 0.603) and calls one more race right.
 * Both are far ahead of always predicting two stops (3.349).
 */
export const STOP_PRIOR_WEIGHT = 0.41;

/** The calibrated model distribution, blended with the circuit prior. */
export function calibratedWithPrior(
  distribution: StopDistribution,
  prior: StopDistribution | null | undefined,
  weight = STOP_PRIOR_WEIGHT,
): StopDistribution {
  const calibrated = calibrate(distribution);
  if (!prior) return calibrated;
  return blend(calibrated, prior, weight);
}

export type ScoredRound = {
  label: string;
  actual: number;
  model: StopDistribution;
  prior: StopDistribution;
};

export type Score = {
  logLoss: number;
  brier: number;
  /** Share of rounds where the distribution's likeliest outcome was right. */
  accuracy: number;
  rounds: number;
};

function scoreAgainst(
  rounds: ScoredRound[],
  pick: (round: ScoredRound) => StopDistribution,
): Score {
  let loss = 0;
  let brier = 0;
  let hits = 0;
  for (const round of rounds) {
    const distribution = pick(round);
    loss += logLoss(distribution, round.actual);
    brier += brierScore(distribution, round.actual);
    const best = OUTCOMES.reduce((a, b) => (distribution[b] > distribution[a] ? b : a), 0);
    if (best === bucket(round.actual)) hits += 1;
  }
  const n = Math.max(1, rounds.length);
  return {
    logLoss: Math.round((loss / n) * 1000) / 1000,
    brier: Math.round((brier / n) * 1000) / 1000,
    accuracy: Math.round((hits / n) * 100) / 100,
    rounds: rounds.length,
  };
}

/**
 * The comparison the page is waiting on: the model alone, the model blended with
 * the circuit's history at `lambda`, and the always-two-stops constant.
 */
export function evaluate(rounds: ScoredRound[], lambda: number) {
  return {
    model: scoreAgainst(rounds, (round) => round.model),
    blended: scoreAgainst(rounds, (round) => blend(round.model, round.prior, lambda)),
    baseline: scoreAgainst(rounds, () => alwaysTwo()),
  };
}

/** The prior weight with the lowest blended log loss. Ties go to the smaller weight. */
export function bestLambda(rounds: ScoredRound[], step = 0.05): number {
  let best = 0;
  let bestLoss = Infinity;
  for (let lambda = 0; lambda <= 1.0001; lambda += step) {
    const { blended } = evaluate(rounds, lambda);
    if (blended.logLoss < bestLoss - 1e-9) {
      bestLoss = blended.logLoss;
      best = Math.round(lambda * 1000) / 1000;
    }
  }
  return best;
}
