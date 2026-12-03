export type Compound = "soft" | "medium" | "hard" | "inter" | "wet";
export type CircuitKey =
  | "albert_park"
  | "shanghai"
  | "suzuka"
  | "miami"
  | "villeneuve"
  | "monaco"
  | "catalunya"
  | "red_bull_ring"
  | "hungaroring"
  | "madring"
  | "baku"
  | "sepang"
  | "americas"
  | "rodriguez"
  | "interlagos"
  | "las_vegas"
  | "monza"
  | "marina_bay"
  | "silverstone"
  | "spa"
  | "yas_marina"
  | "zandvoort"
  | "qatar";

export type CircuitProfile = {
  name: string;
  laps: number;
  baseLap: number;
  pitLoss: number;
  abrasion: number;
  overtaking: "easy" | "medium" | "hard";
  /** Stops the circuit forces — a rule or a tyre that cannot go the distance.
   *  Shorter plans are not priced at all, instead of being priced and written off. */
  minStops?: number;
  note: string;
};

export const CIRCUITS: Record<CircuitKey, CircuitProfile> = {
  albert_park: {
    name: "Albert Park",
    laps: 58,
    baseLap: 82.5,
    pitLoss: 21.5,
    abrasion: 1.0,
    overtaking: "medium",
    note: "Resurfaced and fast, with a cheap stop: the undercut is live, and the front-left pays for the high-speed sweepers.",
  },
  shanghai: {
    name: "Shanghai",
    laps: 56,
    baseLap: 95.8,
    pitLoss: 23.0,
    abrasion: 1.25,
    overtaking: "medium",
    note: "The long front-left corners grain the tyre early; the back straight is the only place to undo a bad stop.",
  },
  suzuka: {
    name: "Suzuka",
    laps: 53,
    baseLap: 92.8,
    pitLoss: 22.5,
    abrasion: 1.35,
    overtaking: "hard",
    note: "The esses put a continuous load through the front-left, so one stop is a stretch and two is the default.",
  },
  miami: {
    name: "Miami",
    laps: 57,
    baseLap: 92.2,
    pitLoss: 22.0,
    abrasion: 1.05,
    overtaking: "medium",
    note: "A street-style layout with one long straight: traction out of the slow corners decides tyre life.",
  },
  villeneuve: {
    name: "Villeneuve",
    laps: 70,
    baseLap: 74.6,
    pitLoss: 19.5,
    abrasion: 0.85,
    overtaking: "easy",
    note: "Braking, traction and a very short pit lane — the cheapest stop on the calendar makes the undercut automatic.",
  },
  monaco: {
    name: "Monaco",
    laps: 78,
    baseLap: 75.2,
    pitLoss: 21.0,
    abrasion: 0.6,
    overtaking: "hard",
    note: "Degradation is barely a factor; track position and the timing of a safety car decide the race.",
  },
  catalunya: {
    name: "Catalunya",
    laps: 66,
    baseLap: 78.6,
    pitLoss: 22.0,
    abrasion: 1.3,
    overtaking: "medium",
    note: "The long right-handers in the final sector turn this into a front-left management race.",
  },
  red_bull_ring: {
    name: "Red Bull Ring",
    laps: 71,
    baseLap: 67.7,
    pitLoss: 19.0,
    abrasion: 0.9,
    overtaking: "easy",
    note: "A short lap with a cheap stop and three DRS zones: track position is easy to lose and easy to regain.",
  },
  hungaroring: {
    name: "Hungaroring",
    laps: 70,
    baseLap: 78.9,
    pitLoss: 21.0,
    abrasion: 1.2,
    overtaking: "hard",
    note: "Hot, twisty and with almost no straight to cool the tyres — passing is hard, so the stop must be earned.",
  },
  madring: {
    name: "Madring",
    laps: 57,
    baseLap: 92.0,
    pitLoss: 22.0,
    abrasion: 1.05,
    overtaking: "medium",
    // New circuit with no race history yet: kept at a neutral street-circuit
    // estimate rather than pretending to a measured abrasion figure.
    note: "A new Madrid layout with no race history, so its pit loss and wear sit at a neutral street-circuit estimate.",
  },
  baku: {
    name: "Baku",
    laps: 51,
    baseLap: 105.1,
    pitLoss: 20.5,
    abrasion: 0.7,
    overtaking: "easy",
    note: "Smooth asphalt and a huge slipstream: the tyres last, and the tow down the main straight is the passing tool.",
  },
  sepang: {
    name: "Sepang",
    laps: 56,
    baseLap: 96.3,
    pitLoss: 23.5,
    abrasion: 1.35,
    overtaking: "medium",
    note: "Heat and two long fast corners punish the rears; the long pit lane makes each stop expensive.",
  },
  americas: {
    name: "Circuit of the Americas",
    laps: 56,
    baseLap: 98.4,
    pitLoss: 22.0,
    abrasion: 1.2,
    overtaking: "medium",
    note: "The esses load the front-left and the bumps unsettle the rear; the back straight is the reward.",
  },
  rodriguez: {
    name: "Rodriguez",
    laps: 71,
    baseLap: 79.9,
    pitLoss: 20.5,
    abrasion: 0.8,
    overtaking: "easy",
    note: "Thin air at altitude cools the tyres and the brakes; the run to Turn 1 is the only real passing chance.",
  },
  interlagos: {
    name: "Interlagos",
    laps: 71,
    baseLap: 72.6,
    pitLoss: 21.0,
    abrasion: 0.95,
    overtaking: "easy",
    note: "Short lap, long pit lane, but the drag up to Turn 1 makes the undercut live.",
  },
  las_vegas: {
    name: "Las Vegas",
    laps: 50,
    baseLap: 96.4,
    pitLoss: 22.5,
    abrasion: 0.75,
    overtaking: "easy",
    note: "Cold asphalt and a huge straight: tyres take forever to switch on.",
  },
  monza: {
    name: "Monza",
    laps: 53,
    baseLap: 83.2,
    pitLoss: 23.0,
    abrasion: 0.7,
    overtaking: "medium",
    note: "Low degradation, enormous pit loss — track position is king.",
  },
  marina_bay: {
    name: "Marina Bay",
    laps: 62,
    baseLap: 96.2,
    pitLoss: 25.5,
    abrasion: 1.25,
    overtaking: "hard",
    note: "Street circuit, safety cars are a strategy variable, not an accident.",
  },
  silverstone: {
    name: "Silverstone",
    laps: 52,
    baseLap: 89.4,
    pitLoss: 22.0,
    abrasion: 1.15,
    overtaking: "medium",
    note: "High energy corners punish a hot rear tyre very quickly.",
  },
  spa: {
    name: "Spa",
    laps: 44,
    baseLap: 107.2,
    pitLoss: 21.0,
    abrasion: 1.0,
    overtaking: "medium",
    note: "Long lap, weather on two sides of the track, huge stint spread.",
  },
  yas_marina: {
    name: "Yas Marina",
    laps: 58,
    baseLap: 86.4,
    pitLoss: 22.0,
    abrasion: 0.85,
    overtaking: "medium",
    note: "Smooth surface, easy on rubber, hard to follow through the final sector.",
  },
  zandvoort: {
    name: "Zandvoort",
    laps: 72,
    baseLap: 73.4,
    pitLoss: 20.5,
    abrasion: 1.05,
    overtaking: "hard",
    note: "Banked corners and one real passing spot: track position is currency.",
  },
  qatar: {
    name: "Lusail",
    laps: 57,
    baseLap: 84.6,
    pitLoss: 25.0,
    abrasion: 1.4,
    overtaking: "medium",
    // One stint cannot legally or physically cover this race; the long,
    // loaded corners cook the rears well before half distance.
    minStops: 2,
    note: "Lusail is a two-stop circuit: the high-speed load overheats the rears and a single stint does not go the distance.",
  },
};

type CompoundMeta = { label: string; offset: number; deg: number; life: number; code: string };

/** The dry compounds' tunables, fitted to OpenF1 race data by
 *  `scripts/fit-strategy.py` and scored by `scripts/calibrate-strategy.ts`.
 *
 *  `deg` is seconds a lap per unit of circuit abrasion at 30°C, `life` the lap
 *  at which the tyre's second, steeper phase begins at abrasion 1.0 (see
 *  `tyreLife` for the per-circuit figure), and `offset` the lap-time difference
 *  from the medium. It is one mutable object so the calibration harness can
 *  price alternative fits against the same races without a rebuild.
 *
 *  What the 2026 season supports, over 21,294 green race laps (22 races):
 *
 *  - The pooled dry slope is 0.047s a lap per unit of abrasion, against 0.051 for
 *    these three figures as they were. Scaling the table to that level keeps the
 *    ordering while moving the wear to where the season's laps put it.
 *  - The split between compounds is not identifiable from race stints. Teams
 *    choose the compound and the stint length together, so a soft that lasts is
 *    a well-managed soft; the raw fit puts soft below hard, which is wrong and
 *    is a selection effect. Qualifying pairs are clean but only 13 exist, and
 *    they disagree with the race sample, so the known order and its proportions
 *    stay as they were.
 *  - Tyre life stays close to where it was. Longer lives match more of the
 *    field's stop counts, but they push the called first stop later, and the
 *    replay's window floor rejected that trade: the table that keeps replay's
 *    mean error at 6.75 laps has lives about a fifth shorter than the first
 *    fit. It prices the season's stop counts at 0.901 nats a race, with the
 *    likeliest shape right 59% of the time, once the disruption term in
 *    `lib/stop-counts.ts` is included.
 *  - The offsets cannot be measured from this data either: the same-car race
 *    pairs say the soft is 0.19s slower than the medium at equal age, which is
 *    a statement about who runs softs, not about the tyre.
 *  - The soft's offset is therefore the one number set by what the plans do,
 *    not by what the laps say. At a 0.55s advantage the soft was the fastest
 *    finishing tyre almost everywhere, so the sheet read "medium → soft" at
 *    nearly every circuit and pushed the called first stop late; the season's
 *    stop counts were right 32% of the time. At 0.15s the model finishes on
 *    the hard where the field mostly does and puts more of the season's stop
 *    counts on the right shape (59% against 32%).
 *
 *    That fit is in-sample, but the offset travels: scored on the 2024 and 2025
 *    seasons, which took no part in any fit, the likeliest shape is right 57%
 *    of 42 races against 48% for the 0.55s offset, and log loss is 0.893
 *    against 1.252. What does not travel is the pit window — the means are 9.7
 *    and 11.7 laps at 2025 and 2024 against 8.8 and 11.1 — so this is a
 *    stop-count gain, not a claim that the called stop now lands where the
 *    field's does.
 *
 *  `scripts/calibrate-strategy.ts --sweep` re-runs the whole search, including
 *  the replay floor, so these numbers are reproducible rather than asserted. */
export const DRY: Record<"soft" | "medium" | "hard", CompoundMeta> = {
  soft: { label: "Soft", offset: -0.15, deg: 0.068, life: 18, code: "S" },
  medium: { label: "Medium", offset: 0, deg: 0.044, life: 26, code: "M" },
  hard: { label: "Hard", offset: 0.35, deg: 0.028, life: 34, code: "H" },
};

/** How the tyre clock moves with track temperature: the share of extra wear per
 *  degree above 30°C, and how much steeper the fall is past the cliff. */
export const TYRE_MODEL = { temperature: 0.013, cliff: 1.4 };

const WET_META: CompoundMeta = { label: "Inter", offset: 0, deg: 0.09, life: 24, code: "I" };
const FULL_WET: CompoundMeta = { label: "Wet", offset: 0, deg: 0.1, life: 26, code: "W" };

export type Rain = "dry" | "drying" | "light" | "heavy";

function meta(compound: Compound): CompoundMeta {
  if (compound === "inter") return WET_META;
  if (compound === "wet") return FULL_WET;
  return DRY[compound];
}

/** How many laps a compound lasts at a circuit's abrasion, cliff included.
 *
 *  Abrasion moves the clock, not the total: a tyre that loses time 40% faster
 *  reaches its cliff in about 1/1.4 of the laps, so the penalty banked by the
 *  end of the stint stays put while a high-abrasion race needs more stops than
 *  a smooth one. Wets run a shorter life than the dry tyres they replace. */
export function tyreLife(compound: Compound, abrasion: number): number {
  const info = meta(compound);
  const wet = compound === "inter" || compound === "wet";
  return Math.max(8, Math.round((info.life / Math.max(0.4, abrasion)) * (wet ? 0.85 : 1)));
}

function compoundOffset(compound: Compound, rain: Rain): number {
  const wet = compound === "inter" || compound === "wet";
  if (rain === "dry") {
    if (wet) return 12;
    return DRY[compound as "soft" | "medium" | "hard"].offset;
  }
  if (rain === "drying") {
    if (compound === "inter") return -3.2;
    if (compound === "wet") return 1.5;
    return 4.5;
  }
  if (rain === "light") {
    if (compound === "inter") return -1.4;
    if (compound === "wet") return 0.6;
    return 9;
  }
  if (compound === "wet") return -7.5;
  if (compound === "inter") return -3.5;
  return 18;
}

function lapTime(
  circuit: CircuitProfile,
  compound: Compound,
  tyreAge: number,
  trackTemp: number,
  rain: Rain,
): number {
  const info = meta(compound);
  const wet = compound === "inter" || compound === "wet";
  const tempFactor =
    1 + Math.max(-0.25, (trackTemp - 30) * (wet ? 0.004 : TYRE_MODEL.temperature));
  const slope = info.deg * circuit.abrasion * tempFactor;
  const cliff = tyreLife(compound, circuit.abrasion);
  const age = Math.max(0, tyreAge);
  const withinLife = Math.min(age, cliff);
  const beyond = Math.max(0, age - cliff);
  // Past the cliff the tyre keeps falling away, but the loss flattens: no tyre loses
  // a second a lap forever. Cap the steep phase so long stints stay believable.
  const cliffLoss =
    slope * TYRE_MODEL.cliff * Math.min(beyond, 10) +
    slope * 0.25 * Math.max(0, beyond - 10);
  return circuit.baseLap + compoundOffset(compound, rain) + slope * withinLife + cliffLoss;
}

export type StrategyInput = {
  circuit: CircuitKey;
  lap: number;
  totalLaps: number;
  compound: Compound;
  tyreAge: number;
  gapAhead: number;
  gapBehind: number;
  safetyCar: boolean;
  /** Which kind of deployment, which sets how cheap a stop is. Defaults to a
   *  full safety car when a flag is on track but no kind was given. */
  safetyCarKind?: "vsc" | "sc";
  /** A safety car expected inside these laps, rather than one on track right now.
   *  The forecast prices the stop cheaply only if it falls in the window. */
  safetyCarWindow?: { from: number; to: number };
  trackTemp: number;
  rain: Rain;
};

export type Stint = { compound: Compound; fromLap: number; toLap: number };

export type StrategyOption = {
  id: string;
  label: string;
  stops: number;
  stints: Stint[];
  totalTime: number;
  delta: number;
  risk: "low" | "medium" | "high";
  notes: string[];
};

/** What a lap spent stuck behind a car costs, by how hard passing is. */
export const DIRTY_AIR: Record<CircuitProfile["overtaking"], number> = {
  easy: 0.12,
  medium: 0.3,
  hard: 0.55,
};

/**
 * How much of a green-flag pit loss is still paid when the stop is cheap.
 *
 * A virtual safety car slows the whole field, so the pit lane is relatively
 * cheaper but not free; a full safety car bunches the pack and costs less
 * again. Teams measure the saving at roughly 35–45% under a VSC, which puts
 * the remaining cost between 0.55 and 0.65 of a green-flag stop.
 */
export const STOP_DISCOUNT: Record<"green" | "vsc" | "sc", number> = {
  green: 1,
  vsc: 0.62,
  sc: 0.45,
};

/** Seconds of fuel weight on board at the start, burned off over the race. */
const FUEL_PENALTY_TOTAL = 3.0;

/** Laps of dirty air charged when a stop rejoins into a train. */
const TRAIN_LAPS = 3;

/**
 * Fuel burn, priced per lap of the race distance still to run.
 *
 * A car starts with the fuel weight on board and burns it off over the
 * distance, so the same tyre is quicker on lap 50 than on lap 5. Without this
 * the model ignored the free lap time every car gets late in the race, which
 * biases every stop later than it should be.
 */
function fuelPenalty(lap: number, totalLaps: number): number {
  return (FUEL_PENALTY_TOTAL * Math.max(0, totalLaps - lap + 1)) / Math.max(1, totalLaps);
}

/**
 * Formula 1's dry-race rule: a car that makes a stop must run at least two
 * different dry compounds. A one-stop plan that pits onto the tyre it started
 * on is illegal, however quick it looks on paper.
 */
export function legalDryPlan(start: Compound, stops: Array<{ compound: Compound }>): boolean {
  const isDry = (compound: Compound) =>
    compound === "soft" || compound === "medium" || compound === "hard";
  if (stops.length === 0) return true;
  if (!isDry(start) || stops.some((stop) => !isDry(stop.compound))) return true;
  const used = new Set<Compound>([start, ...stops.map((stop) => stop.compound)]);
  return used.size >= 2;
}

/** The neutral car's stops: evenly spaced, as many as the tyre life forces. */
function neutralStops(circuit: CircuitProfile, totalLaps: number): number[] {
  const natural =
    circuit.minStops ?? (tyreLife("hard", circuit.abrasion) * 1.15 < totalLaps ? 2 : 1);
  const count = Math.max(1, natural);
  return Array.from({ length: count }, (_, index) =>
    Math.round(((index + 1) * totalLaps) / (count + 1)),
  );
}

/** Cumulative race time of the neutral car, lap by lap from the same start.
 *
 *  This is the other half of an undercut: without a rival, an extra second of
 *  clean air is worth nothing, so the optimiser always takes the balanced split.
 *  The rival stops where the tyre life says a sensible car stops, and every lap
 *  our plan spends behind it is charged at the circuit's cost of following. */
function neutralTimeline(circuit: CircuitProfile, input: StrategyInput): number[] {
  const stops = new Map(neutralStops(circuit, input.totalLaps).map((lap) => [lap, "medium" as Compound]));
  const timeline: number[] = [];
  let cumulative = 0;
  let compound: Compound = input.compound === "inter" || input.compound === "wet" ? input.compound : "medium";
  let age = 0;
  for (let lap = input.lap; lap <= input.totalLaps; lap += 1) {
    if (stops.has(lap) && lap > 1) {
      cumulative += circuit.pitLoss;
      compound = stops.get(lap) as Compound;
      age = 0;
    }
    cumulative += lapTime(circuit, compound, age, input.trackTemp, input.rain);
    cumulative += fuelPenalty(lap, input.totalLaps);
    age += 1;
    timeline.push(cumulative);
  }
  return timeline;
}

type Plan = { stops: Array<{ lap: number; compound: Compound }> };

function simulate(input: StrategyInput, circuit: CircuitProfile, plan: Plan): StrategyOption {
  const stints: Stint[] = [];
  const notes: string[] = [];
  let total = 0;
  let compound = input.compound;
  let age = input.tyreAge;
  let stintStart = Math.max(1, input.lap - input.tyreAge);
  let stopsDone = 0;
  const perLap: number[] = [];
  const pitLaps = new Map(plan.stops.map((stop) => [stop.lap, stop.compound]));
  const window = input.safetyCarWindow;
  const kind = input.safetyCarKind ?? "sc";
  // A forecasted safety car is only cheap while it is actually out; a flag on
  // track right now still covers the next few laps from the current one.
  const cheapStop = (lap: number) =>
    window
      ? lap >= window.from && lap <= window.to
      : input.safetyCar && lap <= input.lap + 3;
  // The neutral car's race, priced once: the plan is compared with it lap by lap
  // both for track position and for the traffic a stop drops it into.
  const rival = neutralTimeline(circuit, input);

  for (let lap = input.lap; lap <= input.totalLaps; lap += 1) {
    if (pitLaps.has(lap) && lap > 1) {
      stints.push({ compound, fromLap: stintStart, toLap: lap - 1 });
      const loss = cheapStop(lap)
        ? circuit.pitLoss * STOP_DISCOUNT[kind]
        : circuit.pitLoss;
      total += loss;
      stopsDone += 1;
      compound = pitLaps.get(lap) as Compound;
      age = 0;
      stintStart = lap;
      if (cheapStop(lap)) {
        notes.push(
          window
            ? `Stop on lap ${lap} falls inside the ${
                kind === "vsc" ? "virtual safety car" : "safety car"
              } window: pit loss drops to roughly ${Math.round(
                STOP_DISCOUNT[kind] * 100,
              )}% of a green-flag stop.`
            : `${kind === "vsc" ? "Virtual safety car" : "Safety car"} on track: pit loss drops to roughly ${Math.round(
                STOP_DISCOUNT[kind] * 100,
              )}% of a green-flag stop.`,
        );
      }
      if (input.gapBehind < 2.2 && lap === input.lap) {
        notes.push("Rejoining in traffic — you will lose around 1.2s behind the car you just covered.");
        total += 1.2;
      }
      // Pit-exit traffic: a stop drops the car back into whatever is passing at
      // that moment. If it rejoins within a couple of seconds of the neutral
      // car, it is in a train, and the laps it spends behind that car are the
      // price of the stop — higher the harder passing is at this circuit.
      const rejoinGap = total - (rival[lap - input.lap] ?? total);
      if (rejoinGap > 0.4 && rejoinGap < 3.2) {
        const trainCost = DIRTY_AIR[circuit.overtaking] * TRAIN_LAPS;
        total += trainCost;
        notes.push(
          `Pit exit on lap ${lap} rejoins ${rejoinGap.toFixed(1)}s behind the neutral car: about ${trainCost.toFixed(
            1,
          )}s lost in the train, because passing is ${circuit.overtaking} here.`,
        );
      }
    }
    total += lapTime(circuit, compound, age, input.trackTemp, input.rain);
    total += fuelPenalty(lap, input.totalLaps);
    age += 1;
    perLap.push(total);
  }
  stints.push({ compound, fromLap: stintStart, toLap: input.totalLaps });

  // Two-car undercut: pay for the laps spent in the dirty air of the neutral
  // car. A plan that stops early gets clean air; a plan that waits inherits the
  // traffic it rejoins into, which is the cost a one-car model cannot see.
  let behindLaps = 0;
  for (let index = 0; index < perLap.length; index += 1) {
    if (perLap[index] > rival[index] + 0.5) behindLaps += 1;
  }
  const trafficCost = behindLaps * DIRTY_AIR[circuit.overtaking];
  if (trafficCost >= 0.5) {
    total += trafficCost;
    notes.push(
      `Track position: ${behindLaps} laps in the dirty air of the neutral car, charged at ${DIRTY_AIR[circuit.overtaking].toFixed(2)}s a lap because passing is ${circuit.overtaking} here.`,
    );
  }

  const finalCompound = stints[stints.length - 1].compound;
  // Every stint is checked, not just the last one. A first stint 8 laps past the
  // cliff costs the same as a last one, and on a high-abrasion circuit it is how
  // an over-long one-stop wins on paper.
  let overLife = 0;
  let overStint: Stint | null = null;
  for (const stint of stints) {
    const laps = stint.toLap - stint.fromLap + 1;
    const over = Math.max(0, laps - tyreLife(stint.compound, circuit.abrasion));
    if (over > overLife) {
      overLife = over;
      overStint = stint;
    }
  }

  if (overStint) {
    const laps = overStint.toLap - overStint.fromLap + 1;
    const life = tyreLife(overStint.compound, circuit.abrasion);
    notes.push(
      `${laps} laps on the ${meta(overStint.compound).label.toLowerCase()} is ${overLife} past its ${life}-lap cliff at this circuit — that stint gives away time before the stop.`,
    );
  }
  if (input.rain === "drying" && finalCompound !== "inter") {
    notes.push("Track is drying: staying on a dry tyre is quick now, but a late shower flips this call.");
  }
  if (input.rain === "light" && finalCompound !== "inter") {
    notes.push("Standing water on a dry tyre — this only works if the rain stops.");
  }

  const risk: StrategyOption["risk"] =
    overLife > 4 || (input.rain === "heavy" && finalCompound !== "wet") || (input.rain === "dry" && (finalCompound === "inter" || finalCompound === "wet"))
      ? "high"
      : overLife > 0 || input.rain !== "dry" || stopsDone > 1
        ? "medium"
        : "low";

  // A plan that runs a tyre into the cliff is not really "faster" if it falls off a cliff in
  // the last ten laps. Price the risk into the projected race time instead of hiding it.
  const riskPenalty = risk === "high" ? 8 : risk === "medium" ? 2 : 0;
  total += riskPenalty;
  if (riskPenalty > 0) {
    notes.push(`Risk allowance: ${riskPenalty.toFixed(1)}s added for a ${risk}-risk stint profile.`);
  }

  const label =
    plan.stops.length === 0
      ? `Stay out on ${meta(input.compound).label.toLowerCase()}`
      : `Pit L${plan.stops[0].lap} → ${meta(plan.stops[0].compound).label}` +
        (plan.stops[1] ? `, L${plan.stops[1].lap} → ${meta(plan.stops[1].compound).label}` : "");

  return {
    id: `${plan.stops.map((s) => `${s.lap}${s.compound[0]}`).join("-") || "stay"}`,
    label,
    stops: plan.stops.length,
    stints,
    totalTime: total,
    delta: 0,
    risk,
    notes,
  };
}

/** Price one explicit pit plan. Used by the race forecast, which enumerates
 *  windows across the whole race rather than a 30-lap horizon from now. */
export function pricePlan(
  input: StrategyInput,
  stops: Array<{ lap: number; compound: Compound }>,
): StrategyOption {
  const circuit = CIRCUITS[input.circuit];
  const totalLaps = Math.min(input.totalLaps, circuit.laps);
  return simulate({ ...input, totalLaps }, circuit, { stops });
}

/** Price a plan against an explicit circuit profile (used for circuits with no
 *  bespoke entry in CIRCUITS, which the forecast builds from calendar metadata). */
export function pricePlanOn(
  profile: CircuitProfile,
  input: StrategyInput,
  stops: Array<{ lap: number; compound: Compound }>,
): StrategyOption {
  const totalLaps = Math.min(input.totalLaps, profile.laps);
  return simulate({ ...input, totalLaps }, profile, { stops });
}
