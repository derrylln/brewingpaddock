/**
 * What actually happened in a race, read from OpenF1's raw feeds.
 *
 * The forecast currently assumes a clean dry race: fixed safety-car odds per
 * circuit, an idealised pit loss, and no idea how many stops the field really
 * made. Everything here is measured instead — the stints give the stop counts
 * and the first-stop laps, the pit log gives the real lane loss, and race
 * control gives the safety-car and virtual-safety-car windows.
 *
 * The summariser is pure so it can be tested against hand-built rows; the
 * fetching lives in `lib/openf1.ts` next to the rest of that API's client code.
 */

import { smoothedPrior, type StopDistribution } from "@/lib/stop-counts";

export type StintRow = {
  driverNumber: number;
  /** 1-based stint number within the race. */
  stint: number;
  compound: string | null;
  lapStart: number;
  /** Null while a stint is still running; a finished race has an end. */
  lapEnd: number | null;
};

export type PitRow = {
  driverNumber: number;
  lap: number;
  /** Time in the pit lane, the closest thing to a full pit loss. */
  laneDuration: number | null;
  stopDuration: number | null;
};

export type ControlRow = {
  date: string;
  category: string;
  message: string;
  flag: string | null;
  lap: number | null;
};

export type SafetyCarPeriod = {
  kind: "sc" | "vsc";
  fromLap: number | null;
  toLap: number | null;
};

export type RaceConditions = {
  /** One stop count per driver that ran a stint. */
  stops: number[];
  /** First pit lap per driver, ignoring cars that never stopped. */
  firstStops: number[];
  /** Median time spent in the pit lane, in seconds. */
  pitLoss: number | null;
  periods: SafetyCarPeriod[];
  /** Share of the race distance run behind a safety car, 0..1, when known. */
  safetyCarShare: number | null;
  drivers: number;
  totalLaps: number;
};

/**
 * OpenF1's race-control wording, not the FIA app's. A deployment is reported
 * as `flag: null` with the message "VSC DEPLOYED" or "SAFETY CAR DEPLOYED", and
 * it ends with "VSC ENDING" — so matching on the flag alone found nothing and
 * read a race with a lap-11 virtual safety car as a clean one.
 */
const START = /\b(VSC|SC)\b\s+DEPLOYED|VIRTUAL SAFETY CAR DEPLOYED|SAFETY CAR DEPLOYED|SAFETY CAR IS OUT/i;
/**
 * Only the safety car's own ending closes a period.
 *
 * "CLEAR" is not enough: `flag: "CLEAR"` is also published for every sector as it
 * reopens ("CLEAR IN TRACK SECTOR 12"), so matching it cut Baku's lap 31–35 safety
 * car short at the first sector clear and invented a second one-lap period.
 * "PIT LANE CLEAR" is not the track either.
 */
const END =
  /\b(VSC|SC)\b\s+ENDING|VIRTUAL SAFETY CAR ENDING|SAFETY CAR ENDING|SAFETY CAR IN THIS LAP|TRACK CLEAR/i;
const IS_VSC = /\bVSC\b|VIRTUAL SAFETY CAR/i;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 100) / 100
    : sorted[mid];
}

/**
 * Safety-car windows from race control.
 *
 * OpenF1 flags a deployment as `flag: "SC"` or `"VSC"` and a clear track as
 * `"CLEAR"`, but the message text is the more stable signal across seasons, so
 * both are read. A period with no closing message keeps `toLap: null` rather
 * than being dropped: an unfinished deployment still happened.
 */
export function safetyCarPeriods(control: ControlRow[]): SafetyCarPeriod[] {
  const periods: SafetyCarPeriod[] = [];
  let open: SafetyCarPeriod | null = null;

  for (const row of [...control].sort((a, b) => a.date.localeCompare(b.date))) {
    const flag = (row.flag ?? "").toUpperCase();
    const message = `${row.category} ${row.message}`.toUpperCase();

    // A closing message must be read before an opening one: "VSC ENDING" also
    // contains the letters of a deployment and would otherwise reopen the period.
    if (open && !START.test(message) && END.test(message)) {
      open.toLap = row.lap;
      periods.push(open);
      open = null;
      continue;
    }

    if (!open && (flag === "SC" || flag === "VSC" || START.test(message))) {
      open = {
        kind: flag === "VSC" || IS_VSC.test(message) ? "vsc" : "sc",
        fromLap: row.lap,
        toLap: null,
      };
      continue;
    }


  }

  if (open) periods.push(open);
  return periods;
}

/** Laps covered by the safety-car windows, ignoring periods with no laps. */
function safetyCarLaps(periods: SafetyCarPeriod[]): number {
  return periods.reduce((sum, period) => {
    if (period.fromLap === null || period.toLap === null) return sum;
    return sum + Math.max(0, period.toLap - period.fromLap + 1);
  }, 0);
}

/**
 * The measured race, from the raw feeds.
 *
 * Stop count comes from the stint list rather than the pit log, because a stint
 * ends when a car enters the pit lane even if the stop itself was not published.
 * A car with one stint made no stop. First-stop laps come from the end of each
 * driver's first stint, which is the lap they entered the pits.
 */
export function summariseConditions(input: {
  stints: StintRow[];
  pits: PitRow[];
  control: ControlRow[];
  totalLaps: number;
}): RaceConditions {
  const byDriver = new Map<number, StintRow[]>();
  for (const stint of input.stints) {
    const list = byDriver.get(stint.driverNumber) ?? [];
    list.push(stint);
    byDriver.set(stint.driverNumber, list);
  }

  const stops: number[] = [];
  const firstStops: number[] = [];
  for (const stints of byDriver.values()) {
    const ordered = [...stints].sort((a, b) => a.stint - b.stint);
    stops.push(Math.max(0, ordered.length - 1));
    const first = ordered[0];
    if (first && first.lapEnd !== null && first.lapEnd < input.totalLaps) {
      firstStops.push(first.lapEnd);
    }
  }

  const periods = safetyCarPeriods(input.control);
  const scLaps = safetyCarLaps(periods);

  return {
    stops,
    firstStops,
    pitLoss: median(
      input.pits
        .map((pit) => pit.laneDuration ?? pit.stopDuration)
        .filter((value): value is number => typeof value === "number" && value > 0),
    ),
    periods,
    safetyCarShare: input.totalLaps > 0 && scLaps > 0 ? scLaps / input.totalLaps : null,
    drivers: byDriver.size,
    totalLaps: input.totalLaps,
  };
}

/** The most common value, or null when there is nothing to count. */
export function mode(values: number[]): number | null {
  if (values.length === 0) return null;
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best: number | null = null;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount || (count === bestCount && best !== null && value < best)) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

/**
 * A circuit's recent behaviour, as a forecast input.
 *
 * This is deliberately built from *earlier* runnings at the same circuit, never
 * from the race being forecast: a replay that read its own safety-car windows
 * would be hindsight dressed up as a model. Everything here is ex-ante.
 */
export type CircuitPrior = {
  /** Runnings the prior is built from. */
  races: number;
  /** Share of those runnings that had at least one safety car or VSC. */
  safetyCarRate: number | null;
  pitLoss: number | null;
  /** Most common stop count across all those runnings. */
  stopMode: number | null;
  /** Every driver's stop count, smoothed into P(0/1/2/3 stops). */
  stopDistribution: StopDistribution;
  medianFirstStop: number | null;
};

/** Fold earlier runnings into one prior. Null when there is nothing to fold. */
export function priorFrom(history: RaceConditions[]): CircuitPrior | null {
  if (history.length === 0) return null;
  const stopped = history.flatMap((race) => race.stops);
  const firstStops = history.flatMap((race) => race.firstStops);
  const withSafetyCar = history.filter((race) => race.periods.length > 0).length;
  return {
    races: history.length,
    safetyCarRate: withSafetyCar / history.length,
    pitLoss: median(
      history.map((race) => race.pitLoss).filter((value): value is number => value !== null),
    ),
    stopMode: mode(stopped),
    stopDistribution: smoothedPrior(stopped),
    medianFirstStop: median(firstStops),
  };
}

/** One line the forecast can show next to its assumptions. */
export function conditionsNote(conditions: RaceConditions, circuitName: string): string {
  const typical = mode(conditions.stops);
  const first = median(conditions.firstStops);
  const parts: string[] = [];
  if (typical !== null) parts.push(`the field stopped ${typical} time${typical === 1 ? "" : "s"}`);
  if (first !== null) parts.push(`first stops around lap ${first}`);
  if (conditions.pitLoss !== null) parts.push(`pit lane ${conditions.pitLoss.toFixed(1)}s`);
  if (conditions.periods.length > 0) {
    parts.push(
      `${conditions.periods.length} safety-car period${conditions.periods.length === 1 ? "" : "s"}`,
    );
  } else {
    parts.push("no safety car");
  }
  return `Measured at ${circuitName}: ${parts.join(", ")}.`;
}
