/**
 * The predictor's tunables, in one place.
 *
 * Both scoring paths read them: the live board (`lib/predict.ts`) and the
 * walk-forward replay (`lib/walk-forward.ts`). They were separate constants once,
 * and the live board's qualifying blend drifted from the replay's, so the sanity
 * check stopped testing the model that actually ships.
 */

export type DriverWeights = {
  quali: number;
  form: number;
  team: number;
  consistency: number;
  champ: number;
  /**
   * Share of the score given to the starting position itself, 0 when the grid
   * is not set. This is track position, not pace: it is what makes a back-row
   * start cost more than the qualifying lap that produced it.
   */
  grid?: number;
};

export const WEIGHTS: DriverWeights = {
  quali: 0.28,
  form: 0.36,
  team: 0.14,
  consistency: 0.12,
  champ: 0.1,
};

/**
 * After qualifying: the weekend owns the board.
 *
 * The grid is set hours before the race, in this car, at this track, and it is
 * the strongest single fact on the table. Once it exists the season's form and
 * championship weight are cut to a fifth of the score, and the starting
 * position is scored as its own handicap — a car starting P22 gives away most
 * of that factor no matter how quick its qualifying lap was.
 *
 * The 0.28 share comes from `scripts/backtest-predictor.ts`, which replays 2024,
 * 2025 and 2026 race by race on the rounds before each one plus its own
 * qualifying. Fitted on 2024-25 and checked on 2026, this profile scores 1.365
 * nats a race against 1.502 for the season weights and 1.412 for the same
 * profile without a grid term; on 2026 it scores 1.529 against 1.640. The
 * 2024-25 fit keeps rewarding more grid up to 0.40 (1.355), but 2026 flattens
 * out, so the milder 0.28 is used — the same choice `LATEST_QUALI_WEIGHT` made.
 */
export const QUALI_WEIGHTS: DriverWeights = {
  quali: 0.3,
  form: 0.18,
  team: 0.12,
  consistency: 0.06,
  champ: 0.06,
  grid: 0.28,
};

/**
 * After practice, before the grid: the weekend's running starts to outweigh
 * the season, but there is no starting position to score yet.
 */
export const PRACTICE_WEIGHTS: DriverWeights = {
  quali: 0.36,
  form: 0.28,
  team: 0.14,
  consistency: 0.1,
  champ: 0.12,
};

/** Which sessions the weekend has run, and therefore which profile applies. */
export type WeekendState = "season" | "practice" | "quali";

/** The profile for a weekend state. The switch is the model's contract. */
export function weightsForWeekend(state: WeekendState): DriverWeights {
  if (state === "quali") return QUALI_WEIGHTS;
  if (state === "practice") return PRACTICE_WEIGHTS;
  return WEIGHTS;
}

/** Recency weights, oldest round first. */
export const W_RECENCY = [0.1, 0.15, 0.2, 0.25, 0.3];

/**
 * Share of the qualifying factor that the freshest session owns.
 *
 * The grid is set hours before the race, in this car, at this track, so it is the
 * strongest single input on the board. Diluting it with a rolling average of past
 * grids made a back-row start barely matter: last place still scored most of a
 * pole lap's factor, and the simulation kept handing that car a podium. The
 * rolling average is the season-long signal, and it still carries the remainder.
 *
 * Replayed over the 2026 rounds that have qualifying archived, 0.85 names the
 * real winner in 6 of 16 races against 4 at the old 0.4 blend, and ranks that
 * winner higher on average (2.44 against 2.88); 0.9 is identical, so the milder
 * setting is used.
 */
export const LATEST_QUALI_WEIGHT = 0.85;

/**
 * Share of the qualifying factor that the weekend's latest practice session
 * owns before qualifying has run.
 *
 * Practice is a weaker signal than the grid — fuel loads, tyre compounds and
 * run plans differ — so it gets less authority than a qualifying classification
 * and only stands in until Saturday's session lands. Replayed over the 2026
 * rounds, the latest practice classification put 19 of 27 top-three places on
 * the same drivers as the actual qualifying order. Against race results it was
 * neutral at 0.35 on the nine rounds with a usable classification (three winner
 * calls, seven winners in the top three, matching the practice-free ranking's
 * totals); higher weights moved the winner up the order but called no more of
 * them. 0.35 keeps practice influential without letting a Friday run plan
 * outrank a season of form.
 */
export const PRACTICE_QUALI_WEIGHT = 0.35;
