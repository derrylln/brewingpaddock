import { cache } from "react";
import snapshotJson from "@/data/snapshot.json";
import { readArchive, writeArchive } from "@/lib/archive";
import {
  getOpenF1SeasonTable,
  getPitStopsFromOpenF1,
  getRaceResultsFromOpenF1,
  getWeekendQualifying,
  type DriverDirectory,
} from "@/lib/openf1";
import { teamName } from "@/lib/teams";

const BASE = "https://api.jolpi.ca/ergast/f1";
const REVALIDATE = 300;
const TIMEOUT_MS = 12000;
/**
 * Jolpica answers 403 to clients that identify as a bare library (`node`,
 * `Cloudflare-Workers`), so every request names this desk.
 *
 * Measured on the deployed Worker: the identifying header clears the 403, but
 * Cloudflare's shared egress IPs still draw 429s on the busier endpoints
 * (`/qualifying.json`), so this is not enough on its own. The OpenF1 fallbacks in
 * `lib/openf1.ts` are what keep the board current when the throttle is on.
 */
const UA = "BrewingPaddock/1.0 (+https://brewingpaddock.com; f1 data desk)";

export type ApiDriver = {
  driverId: string;
  permanentNumber?: string;
  code?: string;
  givenName: string;
  familyName: string;
  nationality: string;
  dateOfBirth?: string;
  url?: string;
};

export type ApiConstructor = {
  constructorId: string;
  name: string;
  nationality?: string;
  url?: string;
};

export type DriverStanding = {
  position: number;
  points: number;
  wins: number;
  driver: ApiDriver;
  constructor: ApiConstructor;
};

export type ConstructorStanding = {
  position: number;
  points: number;
  wins: number;
  constructor: ApiConstructor;
};

export type RaceSessionTime = { date: string; time?: string };

export type Race = {
  season: string;
  round: string;
  raceName: string;
  Circuit: {
    circuitId: string;
    circuitName: string;
    url?: string;
    Location: { lat: string; long: string; locality: string; country: string };
  };
  date: string;
  time?: string;
  FirstPractice?: RaceSessionTime;
  SecondPractice?: RaceSessionTime;
  ThirdPractice?: RaceSessionTime;
  Qualifying?: RaceSessionTime;
  Sprint?: RaceSessionTime;
  SprintQualifying?: RaceSessionTime;
  SprintShootout?: RaceSessionTime;
};

export type RaceResult = {
  number?: string;
  position: string;
  positionText: string;
  points: string;
  Driver: ApiDriver;
  Constructor: ApiConstructor;
  grid: string;
  laps: string;
  status: string;
  Time?: { millis?: string; time?: string };
  FastestLap?: { rank?: string; lap?: string; Time?: { time?: string } };
};

export type QualifyingResult = {
  number?: string;
  position: string;
  Driver: ApiDriver;
  Constructor: ApiConstructor;
  Q1?: string;
  Q2?: string;
  Q3?: string;
};

export type PitStop = {
  driverId: string;
  duration: string;
  lap: string;
  stop: string;
  time?: string;
};

export type SeasonResults = Array<{ round: number; raceName: string; results: RaceResult[] }>;

type Snapshot = {
  season: number;
  generatedAt: string;
  standings: DriverStanding[];
  constructors: ConstructorStanding[];
  schedule: Race[];
  seasonResults: SeasonResults;
  races: Record<string, { quali: QualifyingResult[]; pits: PitStop[] }>;
};

export const SNAPSHOT = snapshotJson as unknown as Snapshot;

/** Where a panel's rows actually came from. */
export type DataSource = "live" | "openf1" | "archive" | "snapshot" | "none";

type Resolved<T> = { rows: T; source: DataSource };

/**
 * The field as the rest of the site names it: driverId, code, names, constructor.
 * OpenF1 identifies drivers by number and acronym, so this directory is what lets
 * its rows line up with the snapshot and the prediction model.
 */
function openF1Directory(): DriverDirectory {
  const directory: DriverDirectory = new Map();
  const add = (driver: ApiDriver, constructorId: string) => {
    if (!driver.code) return;
    directory.set(driver.code.toUpperCase(), {
      driverId: driver.driverId,
      code: driver.code,
      givenName: driver.givenName,
      familyName: driver.familyName,
      nationality: driver.nationality,
      permanentNumber: driver.permanentNumber,
      constructorId,
    });
  };
  for (const row of SNAPSHOT.standings) add(row.driver, row.constructor.constructorId);
  for (const round of SNAPSHOT.seasonResults) {
    for (const row of round.results) add(row.Driver, row.Constructor.constructorId);
  }
  return directory;
}

type Envelope<T> = { MRData: T };

type StandingsEnvelope = {
  StandingsTable?: {
    season?: string;
    round?: string;
    StandingsLists?: Array<{
      DriverStandings?: Array<{
        position: string;
        points: string;
        wins: string;
        Driver: ApiDriver;
        Constructors: ApiConstructor[];
      }>;
      ConstructorStandings?: Array<{
        position: string;
        points: string;
        wins: string;
        Constructor: ApiConstructor;
      }>;
    }>;
  };
};

type RaceEnvelope = { RaceTable?: { season?: string; Races?: Race[] } };
type ResultsEnvelope = {
  total?: string;
  RaceTable?: { Races?: Array<Race & { Results?: RaceResult[] }> };
};
type QualiEnvelope = {
  RaceTable?: { Races?: Array<Race & { QualifyingResults?: QualifyingResult[] }> };
};
type PitEnvelope = {
  RaceTable?: { Races?: Array<Race & { PitStops?: PitStop[] }> };
};

/**
 * Jolpica rate-limits aggressively, and Cloudflare egress IPs are shared, so the deployed
 * Worker often gets a 429. Requests are throttled, retried with backoff, and after a 429 the
 * whole data layer rests on the bundled snapshot for a minute instead of hammering the API.
 */
let inFlight = 0;
const waiters: Array<() => void> = [];
const MAX_CONCURRENT = 2;
let cooldownUntil = 0;
const COOLDOWN_MS = 60_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function acquire() {
  if (inFlight >= MAX_CONCURRENT) {
    await new Promise<void>((resolve) => waiters.push(resolve));
  }
  inFlight += 1;
}

function release() {
  inFlight = Math.max(0, inFlight - 1);
  const next = waiters.shift();
  if (next) next();
}

async function requestJson<T>(
  path: string,
  revalidate = REVALIDATE,
  options: { ignoreCooldown?: boolean } = {},
): Promise<T | null> {
  if (!options.ignoreCooldown && Date.now() < cooldownUntil) return null;

  await acquire();
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await fetch(`${BASE}/${path}`, {
          headers: { Accept: "application/json", "User-Agent": UA },
          next: { revalidate },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (res.ok) {
          cooldownUntil = 0;
          return (await res.json()) as T;
        }
        if (res.status === 429) {
          cooldownUntil = Date.now() + COOLDOWN_MS;
        }
        if (res.status !== 429 && res.status !== 503 && res.status < 500) return null;
      } catch {
        // network error — retry once below
      }
      await sleep(250 * (attempt + 1));
    }
    return null;
  } finally {
    release();
  }
}

/** Ergast/Jolpica statuses: "Finished" and "Lapped" are classifications, "+1 Lap" also finishes. */
export function isFinisher(status: string): boolean {
  return /^(finished|lapped)$/i.test(status) || status.trim().startsWith("+");
}

function mapStandings(data: Envelope<StandingsEnvelope> | null): DriverStanding[] {
  const list = data?.MRData.StandingsTable?.StandingsLists?.[0]?.DriverStandings ?? [];
  return list.map((row) => ({
    position: Number(row.position),
    points: Number(row.points),
    wins: Number(row.wins),
    driver: row.Driver,
    constructor: row.Constructors?.[0] ?? { constructorId: "unknown", name: "—" },
  }));
}

async function fetchStandingsLive(season: number): Promise<DriverStanding[] | null> {
  const data = await requestJson<Envelope<StandingsEnvelope>>(
    `${season}/driverstandings.json?limit=40`,
  );
  if (!data) return null;
  return mapStandings(data);
}

async function fetchConstructorsLive(season: number): Promise<ConstructorStanding[] | null> {
  const data = await requestJson<Envelope<StandingsEnvelope>>(
    `${season}/constructorstandings.json?limit=20`,
  );
  if (!data) return null;
  const list = data.MRData.StandingsTable?.StandingsLists?.[0]?.ConstructorStandings ?? [];
  return list.map((row) => ({
    position: Number(row.position),
    points: Number(row.points),
    wins: Number(row.wins),
    constructor: row.Constructor,
  }));
}

async function fetchScheduleLive(season: number): Promise<Race[] | null> {
  const data = await requestJson<Envelope<RaceEnvelope>>(`${season}/races.json?limit=40`);
  if (!data) return null;
  return data.MRData.RaceTable?.Races ?? [];
}

function bundled<T>(rows: T[]): Resolved<T[]> {
  return { rows, source: rows.length > 0 ? "snapshot" : "none" };
}

const resolveDriverStandings = cache(
  async (season: number): Promise<Resolved<DriverStanding[]>> => {
    const live = await fetchStandingsLive(season);
    if (live && live.length > 0) return { rows: live, source: "live" };
    // Jolpica is the primary source; OpenF1's championship table is the second.
    const second = await getOpenF1SeasonTable(openF1Directory());
    if (second && second.standings.length > 0) {
      return { rows: second.standings, source: "openf1" };
    }
    return bundled(season === SNAPSHOT.season ? SNAPSHOT.standings : []);
  },
);

export const getDriverStandings = cache(
  async (season: number): Promise<DriverStanding[]> => (await resolveDriverStandings(season)).rows,
);

const resolveConstructorStandings = cache(
  async (season: number): Promise<Resolved<ConstructorStanding[]>> => {
    const live = await fetchConstructorsLive(season);
    if (live && live.length > 0) return { rows: live, source: "live" };
    const second = await getOpenF1SeasonTable(openF1Directory());
    if (second && second.constructors.length > 0) {
      return { rows: second.constructors, source: "openf1" };
    }
    return bundled(season === SNAPSHOT.season ? SNAPSHOT.constructors : []);
  },
);

export const getConstructorStandings = cache(
  async (season: number): Promise<ConstructorStanding[]> =>
    (await resolveConstructorStandings(season)).rows,
);

const resolveSchedule = cache(async (season: number): Promise<Resolved<Race[]>> => {
  const live = await fetchScheduleLive(season);
  if (live && live.length > 0) return { rows: live, source: "live" };
  return bundled(season === SNAPSHOT.season ? SNAPSHOT.schedule : []);
});

export const getSchedule = cache(
  async (season: number): Promise<Race[]> => (await resolveSchedule(season)).rows,
);

const resolveRaceResults = cache(
  async (season: number, round: number | string): Promise<Resolved<RaceResult[]>> => {
    const data = await requestJson<Envelope<ResultsEnvelope>>(
      `${season}/${round}/results.json?limit=40`,
    );
    const archiveKey = `results-${season}-${round}`;
    const live = data?.MRData.RaceTable?.Races?.[0]?.Results ?? [];
    if (live.length > 0) {
      await writeArchive(archiveKey, live).catch(() => {});
      return { rows: live, source: "live" };
    }

    // Same second source as qualifying: OpenF1 classifies the race when Jolpica will not.
    const race = (await getSchedule(season)).find((entry) => entry.round === String(round));
    if (race) {
      const second = await getRaceResultsFromOpenF1({ date: race.date }, openF1Directory());
      if (second && second.length > 0) {
        await writeArchive(archiveKey, second).catch(() => {});
        return { rows: second, source: "openf1" };
      }
    }

    // A finished classification is stable, so the last good copy beats a blank.
    const archived = await readArchive<RaceResult[]>(archiveKey).catch(() => null);
    if (archived && archived.length > 0) return { rows: archived, source: "archive" };

    return bundled(
      season === SNAPSHOT.season
        ? (SNAPSHOT.seasonResults.find((entry) => entry.round === Number(round))?.results ?? [])
        : [],
    );
  },
);

export const getRaceResults = cache(
  async (season: number, round: number | string): Promise<RaceResult[]> =>
    (await resolveRaceResults(season, round)).rows,
);

/** 81.695 → "1:21.695", the shape `parseLap` and the tables expect. */
function lapClock(seconds: number): string {
  const ms = Math.round(seconds * 1000);
  const minutes = Math.floor(ms / 60_000);
  const secs = Math.floor((ms % 60_000) / 1000);
  const rem = ms % 1000;
  return `${minutes}:${String(secs).padStart(2, "0")}.${String(rem).padStart(3, "0")}`;
}

const resolveQualifying = cache(
  async (season: number, round: number | string): Promise<Resolved<QualifyingResult[]>> => {
    const data = await requestJson<Envelope<QualiEnvelope>>(
      `${season}/${round}/qualifying.json?limit=40`,
    );
    const live = data?.MRData.RaceTable?.Races?.[0]?.QualifyingResults ?? [];
    if (live.length > 0) return { rows: live, source: "live" };

    const bundledRows =
      season === SNAPSHOT.season ? (SNAPSHOT.races[String(round)]?.quali ?? []) : [];
    if (bundledRows.length > 0) return bundled(bundledRows);

    // OpenF1 carries the session grid for a round the snapshot does not cover,
    // so a throttled Jolpica does not leave Saturday's session blank.
    const race = (await getSchedule(season)).find((entry) => entry.round === String(round));
    if (race) {
      const grid = await getWeekendQualifying({ date: race.date }).catch(() => null);
      if (grid && grid.length > 0) {
        const directory = openF1Directory();
        const rows = grid.flatMap<QualifyingResult>((row) => {
          const known = directory.get(row.code.toUpperCase());
          if (!known) return [];
          return [
            {
              position: String(row.position),
              Driver: {
                driverId: known.driverId,
                code: known.code,
                givenName: known.givenName,
                familyName: known.familyName,
                nationality: known.nationality,
                permanentNumber: known.permanentNumber,
              },
              Constructor: {
                constructorId: known.constructorId,
                name: teamName(known.constructorId),
              },
              Q3: row.lap !== null ? lapClock(row.lap) : undefined,
            },
          ];
        });
        if (rows.length > 0) return { rows, source: "openf1" };
      }
    }

    return bundled([]);
  },
);

export const getQualifying = cache(
  async (season: number, round: number | string): Promise<QualifyingResult[]> =>
    (await resolveQualifying(season, round)).rows,
);

/**
 * One round's pit log, fetched even while the shared cooldown is active.
 *
 * The record panel cannot be silently short a round, and that is exactly what
 * happens when a burst of season requests trips Jolpica's rate limit: the
 * cooldown answers every later call with null. A single round is cheap enough to
 * ask for directly.
 */
export async function fetchPitStopsDirect(
  season: number,
  round: number | string,
): Promise<PitStop[]> {
  const data = await requestJson<Envelope<PitEnvelope>>(
    `${season}/${round}/pitstops.json?limit=200`,
    REVALIDATE,
    { ignoreCooldown: true },
  );
  return data?.MRData.RaceTable?.Races?.[0]?.PitStops ?? [];
}

const resolvePitStops = cache(
  async (season: number, round: number | string): Promise<Resolved<PitStop[]>> => {
    const data = await requestJson<Envelope<PitEnvelope>>(
      `${season}/${round}/pitstops.json?limit=200`,
    );
    const archiveKey = `pits-${season}-${round}`;
    const live = data?.MRData.RaceTable?.Races?.[0]?.PitStops ?? [];
    if (live.length > 0) {
      await writeArchive(archiveKey, live).catch(() => {});
      return { rows: live, source: "live" };
    }

    // Same second source as results: the strategist's record cannot score a race
    // without a pit log, and Jolpica throttling used to drop the newest round.
    const race = (await getSchedule(season)).find((entry) => entry.round === String(round));
    if (race) {
      const second = await getPitStopsFromOpenF1({ date: race.date }, openF1Directory());
      if (second && second.length > 0) {
        await writeArchive(archiveKey, second).catch(() => {});
        return { rows: second, source: "openf1" };
      }
    }

    // A pit log does not change after the race, so the last good copy stands in.
    const archived = await readArchive<PitStop[]>(archiveKey).catch(() => null);
    if (archived && archived.length > 0) return { rows: archived, source: "archive" };

    return bundled(
      season === SNAPSHOT.season ? (SNAPSHOT.races[String(round)]?.pits ?? []) : [],
    );
  },
);

export const getPitStops = cache(
  async (season: number, round: number | string): Promise<PitStop[]> =>
    (await resolvePitStops(season, round)).rows,
);

/** Everything a race debrief needs, with the provenance of each panel. */
export type RaceData = {
  results: RaceResult[];
  quali: QualifyingResult[];
  stops: PitStop[];
  sources: { results: DataSource; quali: DataSource; pits: DataSource };
};

export const getRaceData = cache(
  async (season: number, round: number | string): Promise<RaceData> => {
    const [results, quali, stops] = await Promise.all([
      resolveRaceResults(season, round),
      resolveQualifying(season, round),
      resolvePitStops(season, round),
    ]);
    return {
      results: results.rows,
      quali: quali.rows,
      stops: stops.rows,
      sources: { results: results.source, quali: quali.source, pits: stops.source },
    };
  },
);

/**
 * Every result row of the season. Jolpica paginates result ROWS (max 100 per page), so a race
 * can span pages: fetch every page, then merge the partial classifications back by round.
 */
/** Jolpica paginates result rows, so a season can span several pages. */
async function fetchSeasonResultPages(season: number): Promise<SeasonResults> {
  const path = (offset: number) => `${season}/results.json?limit=100&offset=${offset}`;
  const first = await requestJson<Envelope<ResultsEnvelope>>(path(0), 600);
  if (!first) return [];

  const total = Number(first.MRData.total ?? 0);
  const extraPages = Math.max(0, Math.ceil(total / 100) - 1);
  // Offsets are known once the total is in, so the remaining pages go out together
  // instead of one after another. The request gate still caps concurrency.
  const rest = await Promise.all(
    Array.from({ length: extraPages }, (_, index) =>
      requestJson<Envelope<ResultsEnvelope>>(path((index + 1) * 100), 600),
    ),
  );

  const byRound = new Map<number, { round: number; raceName: string; results: RaceResult[] }>();
  for (const page of [first, ...rest]) {
    for (const race of page?.MRData.RaceTable?.Races ?? []) {
      const round = Number(race.round);
      const entry = byRound.get(round) ?? { round, raceName: race.raceName, results: [] };
      for (const result of race.Results ?? []) {
        if (!entry.results.some((row) => row.Driver.driverId === result.Driver.driverId)) {
          entry.results.push(result);
        }
      }
      byRound.set(round, entry);
    }
  }

  return [...byRound.values()]
    .map((entry) => ({
      ...entry,
      results: entry.results.sort((a, b) => Number(a.position) - Number(b.position)),
    }))
    .sort((a, b) => a.round - b.round);
}

export const getSeasonResults = cache(async (season: number): Promise<SeasonResults> => {
  // The bundled snapshot already holds every result it covers, so the live walk
  // only has to complete the rounds since. Paging the whole season cost five
  // Jolpica requests on every model build — on this deployment's shared egress
  // that is how a page ends up with a partial season.
  const base = season === SNAPSHOT.season ? [...SNAPSHOT.seasonResults] : [];
  const schedule = await getSchedule(season).catch(() => [] as Race[]);
  const known = new Set(base.map((entry) => entry.round));

  if (base.length === 0) {
    for (const entry of await fetchSeasonResultPages(season)) {
      if (known.has(entry.round)) continue;
      base.push(entry);
      known.add(entry.round);
    }
  }

  // Jolpica throttles the shared egress often enough that the newest completed
  // round can be missing. Its own round endpoint is asked first, and that call
  // already falls through to OpenF1 — so the season the model and the records
  // walk is completed from the second source instead of ending a round early.
  const missing = schedule
    .filter((race) => raceFinished(race) && !known.has(Number(race.round)))
    .slice(-3);
  for (const race of missing) {
    const round = Number(race.round);
    const results = await getRaceResults(season, race.round).catch(() => [] as RaceResult[]);
    if (results.length === 0) continue;
    base.push({ round, raceName: race.raceName, results });
    known.add(round);
  }

  return base.sort((a, b) => a.round - b.round);
});

export type SeasonSources = {
  standings: DataSource;
  constructors: DataSource;
  schedule: DataSource;
  results: DataSource;
};

export type SeasonOverview = {
  season: number;
  /** Which source each part of the board is actually showing. */
  sources: SeasonSources;
  /** Build date of the bundled snapshot, for when a panel falls back to it. */
  snapshotAt: string;
  standings: DriverStanding[];
  constructors: ConstructorStanding[];
  schedule: Race[];
  nextRace: Race | null;
  lastRace: Race | null;
  lastPodium: RaceResult[];
  completedRounds: number;
  today: string;
};

function isoToday(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Generous race window: a Sunday race is only counted as run after this. */
const RACE_WINDOW_MS = 3 * 60 * 60 * 1000;

/**
 * When the race actually starts, in UTC. Dates alone are not enough: a race can
 * run and finish on its own calendar date, and a page that only moves on at
 * midnight keeps forecasting a race that has already been won.
 */
export function raceStart(race: { date: string; time?: string }): Date {
  const time = race.time?.trim();
  if (time) {
    const stamp = `${race.date}T${time}`;
    const parsed = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(stamp) ? stamp : `${stamp}Z`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  const fallback = new Date(`${race.date}T00:00:00Z`);
  return Number.isNaN(fallback.getTime()) ? new Date() : fallback;
}

export function raceFinished(race: { date: string; time?: string }, now = new Date()): boolean {
  return raceStart(race).getTime() + RACE_WINDOW_MS <= now.getTime();
}

/** Pick the newest season that actually has standings, so a fresh January still renders. */
export const resolveSeason = cache(async (): Promise<number> => {
  const year = new Date().getUTCFullYear();
  const live = await fetchStandingsLive(year);
  if (live && live.length > 0) return year;
  const second = await getOpenF1SeasonTable(openF1Directory());
  if (second && second.standings.length > 0) return year;
  if (year === SNAPSHOT.season && SNAPSHOT.standings.length > 0) return year;
  return year - 1;
});

export const getSeasonOverview = cache(async (): Promise<SeasonOverview> => {
  const season = await resolveSeason();

  const [driverTable, constructorTable, scheduleTable] = await Promise.all([
    resolveDriverStandings(season),
    resolveConstructorStandings(season),
    resolveSchedule(season),
  ]);

  const standings = driverTable.rows;
  const constructors = constructorTable.rows;
  const schedule = scheduleTable.rows;

  const today = isoToday();
  const now = new Date();
  // Start times, not dates: once the lights go out the page rolls on to the next
  // round instead of forecasting a race that is already running.
  const nextRace = schedule.find((race) => raceStart(race).getTime() > now.getTime()) ?? null;
  const past = schedule.filter((race) => raceFinished(race, now));
  const lastRace = past.length > 0 ? past[past.length - 1] : null;
  const lastResults = lastRace ? await resolveRaceResults(season, lastRace.round) : null;
  const lastPodium = lastResults ? lastResults.rows.slice(0, 3) : [];

  return {
    season,
    sources: {
      standings: driverTable.source,
      constructors: constructorTable.source,
      schedule: scheduleTable.source,
      results: lastResults?.source ?? "none",
    },
    snapshotAt: SNAPSHOT.generatedAt,
    standings,
    constructors,
    schedule,
    nextRace,
    lastRace,
    lastPodium,
    completedRounds: past.length,
    today,
  };
});
