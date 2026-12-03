import type { CircuitPrior } from "@/lib/race-conditions";
import {
  CIRCUITS,
  STOP_DISCOUNT,
  legalDryPlan,
  pricePlanOn,
  tyreLife,
  type CircuitKey,
  type CircuitProfile,
  type Compound,
  type StrategyOption,
} from "@/lib/strategy";

/**
 * Race-plan forecast.
 *
 * The stint model prices one scenario at a time. A race weekend is not one
 * scenario, so this enumerates every sensible plan across the whole race and
 * prices each one under a small weighted set of conditions (track temperature
 * and safety-car likelihood). Plans are grouped by shape — "one stop, medium to
 * hard" — and the weights become the probability we show. The numbers stay the
 * model's; the grouping is the only thing added here.
 */

export type ForecastRace = {
  name: string;
  round: number;
  circuit: CircuitKey | null;
  circuitName: string;
  laps: number;
  date: string;
  /** Scheduled start, where the calendar has one; the cutoff for a pre-race save. */
  time?: string;
  country: string;
};

export type ForecastPlan = {
  id: string;
  label: string;
  stops: number;
  compounds: Compound[];
  pitLaps: number[];
  probability: number;
  expectedTime: number;
  delta: number;
  risk: StrategyOption["risk"];
  notes: string[];
};

export type StrategyForecast = {
  race: ForecastRace;
  plans: ForecastPlan[];
  scenarios: number;
  assumptions: string[];
  call: string;
};

const ALIASES: Record<string, CircuitKey> = {
  albertpark: "albert_park",
  shanghai: "shanghai",
  suzuka: "suzuka",
  miami: "miami",
  villeneuve: "villeneuve",
  montreal: "villeneuve",
  monaco: "monaco",
  catalunya: "catalunya",
  barcelona: "catalunya",
  redbullring: "red_bull_ring",
  spielberg: "red_bull_ring",
  hungaroring: "hungaroring",
  madring: "madring",
  baku: "baku",
  sepang: "sepang",
  americas: "americas",
  austin: "americas",
  cota: "americas",
  rodriguez: "rodriguez",
  mexicocity: "rodriguez",
  lasvegas: "las_vegas",
  interlagos: "interlagos",
  saopaulo: "interlagos",
  monza: "monza",
  italy: "monza",
  vegas: "las_vegas",
  singapore: "marina_bay",
  marinabay: "marina_bay",
  silverstone: "silverstone",
  britain: "silverstone",
  spa: "spa",
  belgium: "spa",
  yasmarina: "yas_marina",
  abudhabi: "yas_marina",
  zandvoort: "zandvoort",
  netherlands: "zandvoort",
  qatar: "qatar",
  lusail: "qatar",
  losail: "qatar",
};

const LAPS_BY_CIRCUIT: Record<string, number> = {
  albertpark: 58,
  bahrain: 57,
  jeddah: 50,
  melbourne: 58,
  suzuka: 53,
  shanghai: 56,
  miami: 57,
  imola: 63,
  monaco: 78,
  catalunya: 66,
  barcelona: 66,
  villeneuve: 70,
  montreal: 70,
  redbullring: 71,
  spielberg: 71,
  hungaroring: 70,
  spa: 44,
  zandvoort: 72,
  monza: 53,
  baku: 51,
  marina: 62,
  singapore: 62,
  austin: 56,
  mexicocity: 71,
  interlagos: 71,
  saopaulo: 71,
  lasvegas: 50,
  lusail: 57,
  qatar: 57,
  yasmarina: 58,
  abudhabi: 58,
  silverstone: 52,
  vegas: 50,
  americas: 56,
  rodriguez: 71,
  losail: 57,
  sepang: 56,
  madring: 57,
};

function profileFor(key: CircuitKey | null, laps: number, name: string): CircuitProfile {
  if (key) return CIRCUITS[key];
  return {
    name,
    laps,
    baseLap: 90,
    pitLoss: 22,
    abrasion: 1,
    overtaking: "medium",
    note: "No bespoke model for this circuit yet, so default abrasion and pit loss apply.",
  };
}

export function circuitForRace(race: {
  raceName: string;
  circuitId: string;
  round: number;
  date: string;
  country: string;
  time?: string;
  laps?: number;
}): ForecastRace {
  const id = race.circuitId.toLowerCase().replace(/[^a-z]/g, "");
  const key = ALIASES[id] ?? null;
  const laps = race.laps ?? LAPS_BY_CIRCUIT[id] ?? 57;
  const profile = profileFor(key, laps, race.raceName.replace(" Grand Prix", ""));

  return {
    name: race.raceName,
    round: race.round,
    circuit: key,
    circuitName: profile.name,
    laps: profile.laps,
    date: race.date,
    time: race.time,
    country: race.country,
  };
}

type Scenario = {
  safetyCar: boolean;
  /** A virtual safety car is cheaper than green but dearer than a full one. */
  safetyCarKind?: "vsc" | "sc";
  window?: { from: number; to: number };
  trackTemp: number;
  weight: number;
  note: string;
};

/**
 * Safety-car exposure per circuit: the chance of at least one deployment.
 * Street tracks and low-grip layouts where passing is hard sit high; the
 * permanent, low-degradation circuits sit low. This replaces the flat 28% the
 * forecast used to apply to every race.
 */
const SC_PROBABILITY: Partial<Record<CircuitKey, number>> = {
  marina_bay: 0.6,
  monaco: 0.55,
  baku: 0.5,
  zandvoort: 0.46,
  villeneuve: 0.45,
  albert_park: 0.4,
  interlagos: 0.4,
  spa: 0.36,
  miami: 0.35,
  sepang: 0.35,
  madring: 0.35,
  silverstone: 0.32,
  suzuka: 0.3,
  red_bull_ring: 0.3,
  americas: 0.3,
  rodriguez: 0.3,
  las_vegas: 0.26,
  shanghai: 0.25,
  hungaroring: 0.25,
  monza: 0.22,
  catalunya: 0.2,
  yas_marina: 0.2,
};

function safetyCarProbability(key: CircuitKey | null, profile: CircuitProfile): number {
  const explicit = key ? SC_PROBABILITY[key] : undefined;
  if (explicit !== undefined) return explicit;
  const overtaking =
    profile.overtaking === "hard" ? 0.16 : profile.overtaking === "medium" ? 0.06 : 0.02;
  return Math.min(0.6, 0.16 + overtaking + Math.max(0, profile.abrasion - 1) * 0.16);
}

/**
 * The scenario set, weighted by late-race conditions rather than a flat average.
 *
 * Two things move the weights:
 *
 * - Degradation pressure. On a high-abrasion circuit the hot-track outcomes are
 *   likelier and the cool ones less so, because the race is decided by who
 *   manages the tyre at the end.
 * - Safety cars, timed where they happen. Most deployments fall in the second
 *   half, and a cheap stop only exists if the stop falls inside the window, so
 *   the window is passed to the model instead of a lap-1 flag.
 */
function scenariosFor(
  profile: CircuitProfile,
  key: CircuitKey | null,
  measuredRate?: number | null,
): Scenario[] {
  const laps = profile.laps;
  // A circuit's own recent runnings beat the hand-written table when we have
  // them: the table is a prior too, just one nobody measured.
  const scProb =
    typeof measuredRate === "number" ? Math.min(0.75, Math.max(0.05, measuredRate)) : safetyCarProbability(key, profile);
  const deg = profile.abrasion;

  // Hotter races push weight towards fresh rubber late; cool ones towards track position.
  const cool = Math.max(0.08, 0.34 - (deg - 0.9) * 0.22);
  const typical = 0.46;
  const hot = Math.max(0.08, 0.2 + (deg - 0.9) * 0.24);
  const cleanBudget = 1 - scProb;
  const tempTotal = cool + typical + hot;

  const thirdQuarter = { from: Math.round(laps * 0.5), to: Math.round(laps * 0.72) };
  const finalQuarter = { from: Math.round(laps * 0.72), to: laps };
  // An early deployment is the one that rewrites a race: it turns a planned
  // one-stop into a cheap extra stop, which is how teams abandoned the lap-24
  // plan at Lusail to pit on lap 11. It is less likely than a late one, but it
  // is priced rather than assumed away.
  const earlyWindow = { from: Math.round(laps * 0.2), to: Math.round(laps * 0.4) };
  const lateVscWindow = { from: Math.round(laps * 0.6), to: Math.round(laps * 0.82) };
  const lateShare = 0.72;

  return [
    {
      safetyCar: false,
      trackTemp: 22,
      weight: (cleanBudget * cool) / tempTotal,
      note: "cool track, clean race",
    },
    {
      safetyCar: false,
      trackTemp: 30,
      weight: (cleanBudget * typical) / tempTotal,
      note: "typical track temperature",
    },
    {
      safetyCar: false,
      trackTemp: 40,
      weight: (cleanBudget * hot) / tempTotal,
      note: "hot track, faster degradation",
    },
    {
      safetyCar: true,
      safetyCarKind: "vsc",
      window: earlyWindow,
      trackTemp: 28,
      weight: scProb * 0.24,
      note: "early virtual safety car",
    },
    {
      safetyCar: true,
      safetyCarKind: "vsc",
      window: lateVscWindow,
      trackTemp: 32,
      weight: scProb * 0.14,
      note: "late virtual safety car",
    },
    {
      safetyCar: true,
      safetyCarKind: "sc",
      window: thirdQuarter,
      trackTemp: 30,
      weight: scProb * 0.28,
      note: "safety car in the third quarter",
    },
    {
      safetyCar: true,
      safetyCarKind: "sc",
      window: finalQuarter,
      trackTemp: 34,
      weight: scProb * 0.34,
      note: "safety car in the final quarter",
    },
  ];
}

/** The starting-tyre prior: how likely each compound is to be the one a car
 *  begins on. Counted from the compound every car actually started on in the
 *  2026 races — 58% medium, 32% soft, 10% hard over 449 starts — rather than
 *  the round halves the model opened with. Re-scored against the pit log by
 *  `scripts/calibrate-strategy.ts`, the prior does not move the stop count, so
 *  it is the measured shares that ship. Exported so the calibration can price an
 *  alternative prior over the same races. */
export const STARTS: Array<{ compound: Compound; weight: number }> = [
  { compound: "medium", weight: 0.58 },
  { compound: "soft", weight: 0.32 },
  { compound: "hard", weight: 0.1 },
];

type Sample = { option: StrategyOption; scenario: Scenario; start: Compound };

/** Whether three stops are physically on the table at this circuit: the hardest
 *  dry tyre cannot cover the race in two stints. Read off the profile, so the
 *  plan set follows abrasion instead of a hand-written list of circuits. */
function hardLifePlausible(profile: CircuitProfile, totalLaps: number): boolean {
  return (profile.minStops ?? 0) < 3 && tyreLife("hard", profile.abrasion) * 1.15 < totalLaps;
}

function planShapes(
  totalLaps: number,
  minStops = 0,
  abrasion = 1,
): Array<Array<{ lap: number; compound: Compound }>> {
  const plans: Array<Array<{ lap: number; compound: Compound }>> = [];
  const dry: Compound[] = ["soft", "medium", "hard"];
  const firstWindow = { from: Math.round(totalLaps * 0.18), to: Math.round(totalLaps * 0.72) };
  // Opened up from 42%: a two-stop race can put its first stop a third of the
  // way in, and the old floor made that shape unpricable.
  const secondWindow = { from: Math.round(totalLaps * 0.28), to: Math.round(totalLaps * 0.85) };

  // A circuit can rule a plan out entirely. Qatar is a two-stop race, so no
  // single-stop shape is even priced there: it would win on paper and lose to
  // the rulebook, which is exactly how the forecast used to be wrong.
  if (minStops < 2) {
    for (const compound of dry) {
      for (let lap = firstWindow.from; lap <= firstWindow.to; lap += 2) {
        plans.push([{ lap, compound }]);
      }
    }
  }
  for (const first of dry) {
    for (const second of dry) {
      if (first === second) continue;
      for (let a = secondWindow.from; a <= secondWindow.to - 10; a += 4) {
        for (let b = a + 10; b <= secondWindow.to; b += 6) {
          plans.push([
            { lap: a, compound: first },
            { lap: b, compound: second },
          ]);
        }
      }
    }
  }

  // A three-stop race is not an odd call on a high-abrasion circuit; it is the
  // only way the stints fit. This is read off the tyre life rather than listed
  // per circuit, so a profile that says "the hard cannot go two thirds of the
  // race" automatically unlocks the shapes that admit it. The first window
  // opens early because that is where those stops actually fall.
  const hardLife = tyreLife("hard", abrasion);
  if (minStops < 3 && hardLife * 1.15 < totalLaps) {
    const sequences: Compound[][] = [
      ["medium", "soft", "medium"],
      ["soft", "medium", "soft"],
      ["medium", "hard", "medium"],
      ["soft", "medium", "hard"],
    ];
    for (const sequence of sequences) {
      for (let a = Math.round(totalLaps * 0.1); a <= Math.round(totalLaps * 0.42); a += 5) {
        for (let b = a + 8; b <= Math.round(totalLaps * 0.7); b += 6) {
          for (let c = b + 8; c <= Math.round(totalLaps * 0.93); c += 8) {
            plans.push([
              { lap: a, compound: sequence[0] },
              { lap: b, compound: sequence[1] },
              { lap: c, compound: sequence[2] },
            ]);
          }
        }
      }
    }
  }
  return plans;
}

function labelFor(option: StrategyOption): string {
  if (option.stops === 0) return "No stop";
  const stops = option.stops === 1 ? "One stop" : option.stops === 2 ? "Two stops" : "Three stops";
  return `${stops} · ${option.stints
    .map((stint) => stint.compound[0].toUpperCase())
    .join("→")}`;
}

function meanLap(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export function forecastRace(race: ForecastRace, prior?: CircuitPrior | null): StrategyForecast {
  // The prior's pit loss is deliberately not used. OpenF1's `lane_duration` is
  // time spent in the pit lane (Lusail 28.6s, Interlagos 41.2s), not the time
  // lost against staying out, which is what the model charges — feeding it in
  // pushed every stop later and made the replay worse. The profile keeps its
  // own estimate until a real loss can be measured.
  const profile = profileFor(race.circuit, race.laps || 57, race.circuitName);
  const totalLaps = profile.laps;
  const minStops = profile.minStops ?? 0;
  const plans = planShapes(totalLaps, minStops, profile.abrasion);
  const scenarios = scenariosFor(profile, race.circuit, prior?.safetyCarRate ?? null);

  const groups = new Map<
    string,
    { weight: number; best: Sample; laps: number[][]; notes: Set<string> }
  >();
  let weightTotal = 0;

  for (const scenario of scenarios) {
    for (const start of STARTS) {
      const weight = scenario.weight * start.weight;
      weightTotal += weight;

      let best: Sample | null = null;
      for (const stops of plans) {
        // F1's dry-race rule: a car that stops must run two different dry
        // compounds. A one-stop onto the tyre it started on wins on paper and
        // would be illegal on Sunday, so it is not priced at all.
        if (!legalDryPlan(start.compound, stops)) continue;
        const option = pricePlanOn(
          profile,
          {
            circuit: race.circuit ?? "interlagos",
            lap: 1,
            totalLaps,
            compound: start.compound,
            tyreAge: 0,
            gapAhead: 1.5,
            gapBehind: 1.5,
            safetyCar: scenario.safetyCar,
            safetyCarKind: scenario.safetyCarKind,
            safetyCarWindow: scenario.window,
            trackTemp: scenario.trackTemp,
            rain: "dry",
          },
          stops,
        );
        if (!best || option.totalTime < best.option.totalTime) {
          best = { option, scenario, start: start.compound };
        }
      }
      if (!best) continue;

      const label = labelFor(best.option);
      const group = groups.get(label) ?? {
        weight: 0,
        best,
        laps: [],
        notes: new Set<string>(),
      };
      group.weight += weight;
      if (best.option.totalTime < group.best.option.totalTime) group.best = best;
      group.laps.push(
        best.option.stints.slice(0, -1).map((stint) => stint.toLap + 1),
      );
      for (const note of best.option.notes) group.notes.add(note);
      groups.set(label, group);
    }
  }

  const ranked = [...groups.entries()]
    .map<ForecastPlan>(([label, group]) => {
      const pitLaps = Array.from({ length: group.best.option.stops }, (_, index) =>
        meanLap(group.laps.map((laps) => laps[index] ?? 0).filter((lap) => lap > 0)),
      );
      return {
        id: label.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        label,
        stops: group.best.option.stops,
        compounds: group.best.option.stints.map((stint) => stint.compound),
        pitLaps,
        probability: group.weight / Math.max(weightTotal, 0.0001),
        expectedTime: group.best.option.totalTime,
        delta: 0,
        risk: group.best.option.risk,
        notes: [...group.notes].slice(0, 3),
      };
    })
    .sort((a, b) => b.probability - a.probability || a.expectedTime - b.expectedTime)
    .slice(0, 5);

  const bestTime = Math.min(...ranked.map((plan) => plan.expectedTime));
  ranked.forEach((plan) => {
    plan.delta = plan.expectedTime - bestTime;
  });

  const favourite = ranked[0];
  const alternative = ranked[1];
  const scProb = scenarios
    .filter((scenario) => scenario.safetyCar)
    .reduce((sum, scenario) => sum + scenario.weight, 0);
  const call = favourite
    ? `${favourite.label} leads the forecast at ${Math.round(favourite.probability * 100)}% across ${
        scenarios.length * STARTS.length
      } weather, safety-car and starting-tyre scenarios${
        favourite.stops === 0
          ? ", with no stop priced"
          : favourite.stops === 1
            ? `, with the stop around lap ${favourite.pitLaps[0]}`
            : `, with stops around laps ${favourite.pitLaps.join(" and ")}`
      }. ${alternative ? `${alternative.label} is the live alternative at ${Math.round(
          alternative.probability * 100,
        )}%.` : "No credible alternative emerged."}`
    : "The model found no plan for this race.";

  return {
    race,
    plans: ranked,
    scenarios: scenarios.length * STARTS.length,
    assumptions: [
      ...(minStops > 0
        ? [
            `${profile.name} requires at least ${minStops} stops, so ${
              minStops === 2 ? "single-stop" : "shorter"
            } plans are not priced at all.`,
          ]
        : []),
      `Track temperature modelled at ${scenarios
        .filter((scenario) => !scenario.safetyCar)
        .map((scenario) => `${scenario.trackTemp}°C`)
        .join(", ")}, weighted by the circuit's degradation pressure (abrasion ${profile.abrasion.toFixed(
        2,
      )}). At ${profile.name} the soft lasts ${tyreLife(
        "soft",
        profile.abrasion,
      )} laps to the cliff, the medium ${tyreLife(
        "medium",
        profile.abrasion,
      )} and the hard ${tyreLife("hard", profile.abrasion)}, ${
        hardLifePlausible(profile, totalLaps)
          ? "so three-stop plans are priced as well."
          : "enough for the distance in two stints, so one- and two-stop plans only."
      }`,
      "The plan is a clean-air optimum: tyre life, fuel burn and the pit loss, with no charge for traffic. A neutral-car traffic term was removed after it turned out to price distance rather than proximity — it made an early stop pay for laps spent 10–20 seconds back in clean air, and held the called first stop several laps late on every season it was scored against.",
      `Safety car priced at ${Math.round(scProb * 100)}% for ${profile.name}, never lap one: an early window (laps ${Math.round(
        totalLaps * 0.2,
      )}–${Math.round(totalLaps * 0.4)}) for the cheap stop that rewrites a race, plus late windows. A virtual safety car keeps ${Math.round(
        STOP_DISCOUNT.vsc * 100,
      )}% of the green-flag pit loss and a full safety car ${Math.round(
        STOP_DISCOUNT.sc * 100,
      )}%, so a stop inside the window is only taken when it is genuinely cheap.`,
      "Fuel burn is priced: a full tank costs about 3.0s and is burned off over the race distance, so late laps are cheaper for everyone and an early stop buys fewer of those cheap laps than a later one.",
      ...(prior
        ? [
            `Safety-car odds and pit loss come from ${prior.races} earlier running${
              prior.races === 1 ? "" : "s"
            } at this circuit, not from the race being forecast: ${
              prior.safetyCarRate === null
                ? "no measured rate"
                : `${Math.round(prior.safetyCarRate * 100)}% of them had a safety car or VSC`
            } and the field most often stopped ${prior.stopMode ?? "—"} time${
              prior.stopMode === 1 ? "" : "s"
            }.`,
          ]
        : []),
      "Every plan obeys the dry-race compound rule: a car that stops must run at least two different dry tyres, so a one-stop onto the tyre it started on is never priced.",
      "Dry running only, so this is the baseline plan rather than a wet-race call. Percentages are the share of scenarios that pick a plan shape (one, two or three stops), not a bookmaker's price.",
    ],
    call,
  };
}
