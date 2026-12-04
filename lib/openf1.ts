import { readArchive, writeArchive } from "@/lib/archive";
import { cached } from "@/lib/cache";
import type { ConstructorStanding, DriverStanding, PitStop, RaceResult } from "@/lib/f1";
import {
  priorFrom,
  summariseConditions,
  type CircuitPrior,
  type ControlRow,
  type PitRow,
  type RaceConditions,
  type StintRow,
} from "@/lib/race-conditions";
import {
  CACHED_TELEMETRY,
  downsample,
  withDistance,
  type LapTrace,
  type TelemetryPayload,
  type TelemetryPoint,
} from "@/lib/telemetry";

const BASE = "https://api.openf1.org/v1";
const UA = "BrewingPaddock/1.0 (telemetry desk)";
/** Laps quicker or slower than this are out-laps, in-laps or red-flag junk. */
const MIN_LAP = 55;
const MAX_LAP = 200;

const TTL = {
  sessions: 15 * 60_000,
  laps: 30 * 60_000,
  drivers: 30 * 60_000,
  traces: 60 * 60_000,
  pair: 5 * 60_000,
  table: 30 * 60_000,
  weekend: 5 * 60_000,
};

type OpenF1Session = {
  session_key: number;
  meeting_key: number;
  session_name: string;
  session_type: string;
  date_start: string;
  date_end: string;
  year: number;
  circuit_short_name: string;
  country_name: string;
  is_cancelled?: boolean;
};

type OpenF1Driver = {
  driver_number: number;
  full_name: string;
  first_name?: string;
  last_name?: string;
  name_acronym: string;
  team_name: string;
  team_colour: string;
};

type OpenF1Lap = {
  driver_number: number;
  lap_number: number;
  date_start: string;
  lap_duration: number | null;
  duration_sector_1: number | null;
  duration_sector_2: number | null;
  duration_sector_3: number | null;
  is_pit_out_lap: boolean;
  is_pit_in_lap?: boolean;
};

/** One row of a session's starting grid, with the lap that set it. */
type OpenF1GridRow = {
  position: number;
  driver_number: number;
  lap_duration: number | null;
};

type OpenF1CarSample = {
  date: string;
  speed: number | null;
  throttle: number | null;
  brake: number | null;
  n_gear: number | null;
  drs: number | null;
};

/** What the picker needs to offer a session. */
export type SessionOption = {
  key: number;
  name: string;
  type: string;
  circuit: string;
  country: string;
  date: string;
  year: number;
};

export type LapOption = { lap: number; time: number };

export type DriverOption = {
  number: number;
  code: string;
  name: string;
  team: string;
  colour: string;
  laps: LapOption[];
};

/**
 * OpenF1 allows a handful of requests a second, and one page render asks for
 * several (a race classification, its grid, its pit log, a whole weekend). A
 * burst of them is exactly what earns a 429, so calls are spaced from a single
 * clock instead of leaving together.
 */
let nextSlot = 0;
const MIN_GAP_MS = 350;

async function pace(): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + MIN_GAP_MS;
  if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
}

async function of1<T>(path: string, timeout = 9000, attempts = 1): Promise<T | null> {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    await pace();
    try {
      const res = await fetch(`${BASE}${path}`, {
        headers: { Accept: "application/json", "User-Agent": UA },
        cache: "no-store",
        signal: AbortSignal.timeout(timeout),
      });
      if (res.ok) return (await res.json()) as T;
      // 429 is OpenF1 throttling a burst, not a dead endpoint: wait and retry.
      if (res.status !== 429 && res.status < 500) return null;
    } catch {
      if (attempt === attempts) return null;
    }
    if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 450 * attempt));
  }
  return null;
}

/**
 * OpenF1 reports one value per qualifying stage (`[Q1, Q2, Q3]`) for that session
 * and a plain number for every other one. The fastest — the last stage the driver
 * set — is the number the board shows; reading the array straight into a lap
 * formatter produced `NaN:NaN.NaN` for every qualifying row.
 */
function lastNumber(value: number | number[] | null | undefined): number | null {
  if (Array.isArray(value)) {
    for (let index = value.length - 1; index >= 0; index -= 1) {
      const entry = value[index];
      if (typeof entry === "number" && Number.isFinite(entry)) return entry;
    }
    return null;
  }
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Valid green-flag laps only: no out-laps, in-laps, red flags or safety-car crawls. */
function usableLap(lap: OpenF1Lap): boolean {
  const time = lap.lap_duration;
  if (!time || lap.is_pit_out_lap || lap.is_pit_in_lap) return false;
  return time >= MIN_LAP && time <= MAX_LAP;
}

function traceFrom(lap: OpenF1Lap, driver: OpenF1Driver, points: TelemetryPoint[]): LapTrace {
  return {
    number: driver.driver_number,
    code: driver.name_acronym,
    name: driver.full_name,
    team: driver.team_name,
    colour: `#${driver.team_colour || "888888"}`,
    lapNumber: lap.lap_number,
    lapTime: lap.lap_duration ?? 0,
    sectors: [
      lap.duration_sector_1 ?? 0,
      lap.duration_sector_2 ?? 0,
      lap.duration_sector_3 ?? 0,
    ],
    points,
  };
}

async function rawSessions(includeUpcoming = false): Promise<OpenF1Session[]> {
  const year = new Date().getUTCFullYear();
  return cached(
    `openf1:sessions:${year}${includeUpcoming ? ":all" : ""}`,
    TTL.sessions,
    async () => {
      let sessions = await of1<OpenF1Session[]>(`/sessions?year=${year}`, 12000, 2);
      if (!sessions || sessions.length === 0) {
        sessions = await of1<OpenF1Session[]>(`/sessions?year=${year - 1}`, 12000, 2);
      }
      if (!sessions || sessions.length === 0) throw new Error("OpenF1 session list unavailable");
      return sessions
        .filter(
          (s) =>
            !s.is_cancelled && (includeUpcoming || Date.parse(s.date_start) < Date.now()),
        )
        .sort((a, b) => Date.parse(b.date_start) - Date.parse(a.date_start));
    },
  );
}

/**
 * Every completed session of one year, newest first.
 *
 * `rawSessions` only answers for the current year, which is enough for the
 * telemetry picker but not for a prior that has to reach back a season or two.
 */
async function sessionsForYear(year: number): Promise<OpenF1Session[]> {
  return cached(`openf1:sessions:${year}:year`, TTL.sessions, async () => {
    const list = await of1<OpenF1Session[]>(`/sessions?year=${year}`, 15000, 2);
    if (!list || list.length === 0) throw new Error(`OpenF1 session list unavailable for ${year}`);
    return list
      .filter((session) => !session.is_cancelled)
      .sort((a, b) => Date.parse(b.date_start) - Date.parse(a.date_start));
  });
}

function cachedSessions(): SessionOption[] {
  return [
    {
      key: CACHED_TELEMETRY.session.sessionKey,
      name: CACHED_TELEMETRY.session.name,
      type: "Race",
      circuit: CACHED_TELEMETRY.session.circuit,
      country: CACHED_TELEMETRY.session.country,
      date: CACHED_TELEMETRY.session.date,
      year: CACHED_TELEMETRY.session.year,
    },
  ];
}

function cachedDrivers(): DriverOption[] {
  return CACHED_TELEMETRY.drivers.map((driver) => ({
    number: driver.number,
    code: driver.code,
    name: driver.name,
    team: driver.team,
    colour: driver.colour,
    laps: [{ lap: driver.lapNumber, time: driver.lapTime }],
  }));
}

/** Sessions a visitor can pick from: the latest races, qualifying and sprints. */
export async function getSessionOptions(): Promise<{ options: SessionOption[]; live: boolean }> {
  try {
    const sessions = await rawSessions();
    const picked = sessions
      .filter((s) =>
        ["Race", "Qualifying", "Sprint", "Sprint Qualifying", "Sprint Shootout"].includes(s.session_name),
      )
      .slice(0, 12)
      .map<SessionOption>((s) => ({
        key: s.session_key,
        name: s.session_name,
        type: s.session_type,
        circuit: s.circuit_short_name,
        country: s.country_name,
        date: s.date_start,
        year: s.year,
      }));

    if (picked.length === 0) return { options: cachedSessions(), live: false };
    return { options: picked, live: true };
  } catch {
    return { options: cachedSessions(), live: false };
  }
}

async function sessionLaps(sessionKey: number): Promise<OpenF1Lap[] | null> {
  try {
    return await cached(
      `openf1:laps:${sessionKey}`,
      TTL.laps,
      async () => {
        const laps = await of1<OpenF1Lap[]>(`/laps?session_key=${sessionKey}`, 14000, 2);
        if (!laps || laps.length === 0) throw new Error("OpenF1 lap list unavailable");
        return laps;
      },
    );
  } catch {
    return null;
  }
}

async function sessionDrivers(sessionKey: number): Promise<OpenF1Driver[] | null> {
  try {
    return await cached(
      `openf1:drivers:${sessionKey}`,
      TTL.drivers,
      async () => {
        const drivers = await of1<OpenF1Driver[]>(`/drivers?session_key=${sessionKey}`, 12000, 2);
        if (!drivers || drivers.length === 0) throw new Error("OpenF1 driver list unavailable");
        return drivers;
      },
    );
  } catch {
    return null;
  }
}

/** Every driver in a session, with the laps they actually set. */
export async function getDriverOptions(sessionKey: number): Promise<{ options: DriverOption[]; session: SessionOption | null; live: boolean }> {
  const [drivers, laps] = await Promise.all([
    sessionDrivers(sessionKey),
    sessionLaps(sessionKey),
  ]);

  if (!drivers || !laps) {
    const sessions = await getSessionOptions();
    return {
      options: cachedDrivers(),
      session: sessions.options.find((s) => s.key === sessionKey) ?? sessions.options[0] ?? null,
      live: false,
    };
  }

  const byDriver = new Map<number, LapOption[]>();
  for (const lap of laps) {
    if (!usableLap(lap)) continue;
    const list = byDriver.get(lap.driver_number) ?? [];
    list.push({ lap: lap.lap_number, time: lap.lap_duration as number });
    byDriver.set(lap.driver_number, list);
  }

  const options = drivers
    .map<DriverOption>((driver) => ({
      number: driver.driver_number,
      code: driver.name_acronym,
      name: driver.full_name,
      team: driver.team_name,
      colour: `#${driver.team_colour || "888888"}`,
      laps: (byDriver.get(driver.driver_number) ?? []).sort((a, b) => a.lap - b.lap),
    }))
    .filter((driver) => driver.laps.length > 0)
    .sort((a, b) => a.code.localeCompare(b.code));

  if (options.length === 0) {
    const sessions = await getSessionOptions();
    return { options: cachedDrivers(), session: sessions.options[0] ?? null, live: false };
  }

  const sessions = await getSessionOptions();
  return {
    options,
    session: sessions.options.find((s) => s.key === sessionKey) ?? null,
    live: true,
  };
}

export type WeekendGridRow = { position: number; code: string; lap: number | null };

/**
 * The grid for the meeting whose race is on `race.date`, as the race will be
 * started, plus the qualifying lap that set each time.
 *
 * This reads OpenF1's `starting_grid`, which is the official grid including
 * pre-race penalties, not the raw qualifying classification: it is keyed to the
 * qualifying session but published for the race, so a driver penalised three
 * places appears three places lower than their qualifying position. Jolpica is
 * the primary source for session results, but Cloudflare's shared egress IPs sit
 * over its quota often enough that this weekend's qualifying answers 429. The
 * board therefore uses this grid as its starting grid and only falls back to
 * Jolpica's qualifying order when OpenF1 has not published it.
 */
export async function getWeekendQualifying(race: { date: string }): Promise<WeekendGridRow[] | null> {
  try {
    return await cached(`openf1:grid:${race.date}`, TTL.weekend, async () => {
      const raceDay = Date.parse(`${race.date}T00:00:00Z`);
      if (!Number.isFinite(raceDay)) return null;
      const sessions = await rawSessions();
      const session = sessions.find((s) => {
        if (s.session_name !== "Qualifying") return false;
        const at = Date.parse(s.date_start);
        return at <= raceDay + 4 * 3600_000 && at >= raceDay - 3 * 86_400_000;
      });
      if (!session) return null;

      const [grid, drivers] = await Promise.all([
        of1<OpenF1GridRow[]>(`/starting_grid?session_key=${session.session_key}`, 12000, 3),
        sessionDrivers(session.session_key),
      ]);
      // A throttled grid is not a session without one: throw so the blank is not
      // cached and the next request can read it.
      if (!grid) throw new Error("OpenF1 starting grid unavailable");
      if (grid.length === 0 || !drivers) return null;

      const codeByNumber = new Map(
        drivers.map((driver) => [driver.driver_number, driver.name_acronym]),
      );
      const rows = grid
        .filter((row) => codeByNumber.has(row.driver_number))
        .sort((a, b) => a.position - b.position)
        .map((row) => ({
          position: row.position,
          code: codeByNumber.get(row.driver_number) as string,
          lap: row.lap_duration ?? null,
        }));
      return rows.length > 0 ? rows : null;
    });
  } catch {
    return null;
  }
}

/** One row of a weekend session's classification, as the board shows it. */
export type WeekendSessionRow = {
  position: number;
  code: string;
  name: string;
  team: string;
  colour: string;
  /** Fastest lap of the session, already formatted (m:ss.mmm). */
  lap: string | null;
  /** Seconds behind the session's fastest lap. */
  gap: number | null;
  laps: number | null;
};

export type WeekendSession = {
  key: number;
  name: string;
  kind: "practice" | "qualifying" | "sprint" | "race";
  startsAt: string;
  status: "complete" | "live" | "upcoming";
  rows: WeekendSessionRow[];
};

function weekendKind(name: string): WeekendSession["kind"] {
  if (name.startsWith("Practice")) return "practice";
  if (name === "Qualifying" || name === "Sprint Qualifying" || name === "Sprint Shootout") {
    return "qualifying";
  }
  if (name === "Sprint") return "sprint";
  return "race";
}

/**
 * Every session of the meeting whose race is on `race.date`, newest last.
 *
 * The race page used to jump from the calendar straight to the classification:
 * a weekend in progress showed nothing until the race was over. OpenF1 keeps a
 * classification for every session, including practice, so the board can show
 * the weekend as it happens.
 *
 * Results for all of a meeting's started sessions come back in one batched
 * request (repeating `session_key` returns every session at once), and one
 * driver list covers the meeting. Sessions that have not started carry no rows:
 * they are listed so the reader can see what is still to come.
 */
export async function getWeekendSessions(race: { date: string }): Promise<WeekendSession[] | null> {
  const live = await weekendSessionsLive(race);
  if (live && live.some((session) => session.rows.length > 0)) {
    await writeArchive(`weekend-${race.date}`, live).catch(() => {});
    return live;
  }
  // A throttled read is not an empty weekend: a completed session's times do not
  // change, so the last good copy is still the truth.
  const saved = await readArchive<WeekendSession[]>(`weekend-${race.date}`).catch(() => null);
  if (saved && saved.length > 0) return saved;
  return live;
}

async function weekendSessionsLive(race: { date: string }): Promise<WeekendSession[] | null> {
  try {
    return await cached(`openf1:weekend:${race.date}`, TTL.weekend, async () => {
      const day = Date.parse(`${race.date}T00:00:00Z`);
      if (!Number.isFinite(day)) return null;

      // Upcoming sessions are wanted here, so this asks for the unfiltered list.
      const sessions = await rawSessions(true);
      const gap = (s: OpenF1Session) => Math.abs(Date.parse(s.date_start) - day);
      const around = sessions.filter(
        (s) => Number.isFinite(Date.parse(s.date_start)) && gap(s) <= 4 * 86_400_000,
      );
      const raceSession =
        around
          .filter((s) => s.session_name === "Race")
          .sort((a, b) => gap(a) - gap(b))[0] ?? null;
      const anchor = raceSession ?? around.sort((a, b) => gap(a) - gap(b))[0] ?? null;
      if (!anchor) return null;

      const meeting = sessions
        .filter((s) => s.meeting_key === anchor.meeting_key)
        .sort((a, b) => Date.parse(a.date_start) - Date.parse(b.date_start));
      if (meeting.length === 0) return null;

      const now = Date.now();
      const started = meeting.filter((s) => Date.parse(s.date_start) <= now);
      if (started.length === 0) return null;

      const keys = started.map((s) => `session_key=${s.session_key}`).join("&");
      const [results, drivers] = await Promise.all([
        of1<Array<OpenF1SessionResultRow & { session_key: number }>>(
          `/session_result?${keys}`,
          20000,
          3,
        ),
        of1<OpenF1Driver[]>(`/drivers?${keys}`, 14000, 3),
      ]);
      // Both calls failing is an upstream outage, not an empty weekend. Throwing
      // keeps `cached` from storing the blank result for its whole half hour.
      if (!results && !drivers) throw new Error("OpenF1 weekend sessions unavailable");

      const byNumber = new Map<number, OpenF1Driver>();
      for (const driver of drivers ?? []) {
        if (!byNumber.has(driver.driver_number)) byNumber.set(driver.driver_number, driver);
      }

      const rowsBySession = new Map<number, WeekendSessionRow[]>();
      for (const row of results ?? []) {
        if (typeof row.position !== "number") continue;
        const driver = byNumber.get(row.driver_number);
        if (!driver) continue;
        const duration = lastNumber(row.duration);
        const list = rowsBySession.get(row.session_key) ?? [];
        list.push({
          position: row.position,
          code: driver.name_acronym,
          name: driver.full_name,
          team: driver.team_name,
          colour: `#${driver.team_colour || "888888"}`,
          lap: duration !== null ? raceTime(duration) : null,
          gap: duration === null ? null : lastNumber(row.gap_to_leader),
          laps: row.number_of_laps,
        });
        rowsBySession.set(row.session_key, list);
      }

      // OpenF1 does not publish a classification for every practice session. Its
      // lap list does cover them, so an empty session is ranked on each driver's
      // fastest clean lap instead of being shown as "no times". One batched
      // request covers every empty session of the meeting.
      const empty = started.filter((s) => (rowsBySession.get(s.session_key)?.length ?? 0) === 0);
      if (empty.length > 0) {
        const lapKeys = empty.map((s) => `session_key=${s.session_key}`).join("&");
        const laps = await of1<Array<OpenF1Lap & { session_key: number }>>(
          `/laps?${lapKeys}`,
          20000,
          2,
        );
        const best = new Map<string, { session: number; number: number; lap: number }>();
        for (const lap of laps ?? []) {
          if (!usableLap(lap)) continue;
          const key = `${lap.session_key}:${lap.driver_number}`;
          const current = best.get(key);
          if (!current || current.lap > (lap.lap_duration as number)) {
            best.set(key, {
              session: lap.session_key,
              number: lap.driver_number,
              lap: lap.lap_duration as number,
            });
          }
        }
        for (const session of empty) {
          const rows = [...best.values()]
            .filter((entry) => entry.session === session.session_key)
            .sort((a, b) => a.lap - b.lap);
          if (rows.length === 0) continue;
          const fastest = rows[0].lap;
          rowsBySession.set(
            session.session_key,
            rows.flatMap<WeekendSessionRow>((entry, index) => {
              const driver = byNumber.get(entry.number);
              if (!driver) return [];
              return [
                {
                  position: index + 1,
                  code: driver.name_acronym,
                  name: driver.full_name,
                  team: driver.team_name,
                  colour: `#${driver.team_colour || "888888"}`,
                  lap: raceTime(entry.lap),
                  gap: entry.lap - fastest,
                  laps: null,
                },
              ];
            }),
          );
        }
      }

      return meeting.map<WeekendSession>((session) => {
        const start = Date.parse(session.date_start);
        const end = Date.parse(session.date_end);
        const status: WeekendSession["status"] =
          start > now ? "upcoming" : end > now ? "live" : "complete";
        return {
          key: session.session_key,
          name: session.session_name,
          kind: weekendKind(session.session_name),
          startsAt: session.date_start,
          status,
          rows: (rowsBySession.get(session.session_key) ?? []).sort(
            (a, b) => a.position - b.position,
          ),
        };
      });
    });
  } catch {
    return null;
  }
}

/** A driver as the rest of the site knows them, keyed by OpenF1 acronym. */
export type DirectoryDriver = {
  driverId: string;
  code: string;
  givenName: string;
  familyName: string;
  nationality: string;
  permanentNumber?: string;
  constructorId: string;
};

export type DriverDirectory = Map<string, DirectoryDriver>;

type OpenF1SessionResultRow = {
  position: number | null;
  driver_number: number;
  number_of_laps: number | null;
  points: number | null;
  dnf: boolean;
  dns: boolean;
  dsq: boolean;
  /** A number, or one per qualifying stage (Q1, Q2, Q3). */
  duration: number | number[] | null;
  gap_to_leader: number | number[] | null;
};

type OpenF1ChampionshipDriverRow = {
  driver_number: number;
  position_start: number | null;
  position_current: number | null;
  points_start: number | null;
  points_current: number | null;
};

type OpenF1ChampionshipTeamRow = {
  team_name: string;
  position_start: number | null;
  position_current: number | null;
  points_start: number | null;
  points_current: number | null;
};

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** 5262.198 → "1:27:42.198"; shorter races keep the minute field. */
function raceTime(seconds: number): string {
  const ms = Math.round(seconds * 1000);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const rem = ms % 1000;
  const tail = `${String(s).padStart(2, "0")}.${String(rem).padStart(3, "0")}`;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${tail}` : `${m}:${tail}`;
}

/** Constructor id per OpenF1 team name, learned from the drivers in that session. */
function teamLookup(drivers: OpenF1Driver[], directory: DriverDirectory): Map<string, string> {
  const lookup = new Map<string, string>();
  for (const driver of drivers) {
    const known = directory.get(driver.name_acronym.toUpperCase());
    if (known && !lookup.has(driver.team_name)) lookup.set(driver.team_name, known.constructorId);
  }
  return lookup;
}

function driverFor(
  driver: OpenF1Driver,
  directory: DriverDirectory,
): { driverId: string; code: string; givenName: string; familyName: string; nationality: string; permanentNumber?: string } {
  const known = directory.get(driver.name_acronym.toUpperCase());
  if (known) {
    return {
      driverId: known.driverId,
      code: known.code,
      givenName: known.givenName,
      familyName: known.familyName,
      nationality: known.nationality,
      permanentNumber: known.permanentNumber,
    };
  }
  return {
    driverId: slug(driver.name_acronym || String(driver.driver_number)),
    code: driver.name_acronym,
    givenName: driver.first_name ?? driver.full_name,
    familyName: driver.last_name ?? driver.full_name,
    nationality: "",
  };
}

/** Nearest session of a kind to a calendar day, within a window either side. */
async function sessionNear(
  name: string,
  dayMs: number,
  windowMs: number,
): Promise<OpenF1Session | null> {
  const sessions = await rawSessions();
  let best: OpenF1Session | null = null;
  let bestGap = Infinity;
  for (const session of sessions) {
    if (session.session_name !== name) continue;
    const at = Date.parse(session.date_start);
    if (!Number.isFinite(at) || Math.abs(at - dayMs) > windowMs) continue;
    const gap = Math.abs(at - dayMs);
    if (gap < bestGap) {
      best = session;
      bestGap = gap;
    }
  }
  return best;
}

/**
 * The grid a race started from. OpenF1's race-session grid is empty in most
 * meetings, so the meeting's qualifying order is read first and the race grid
 * only fills in when qualifying has none.
 */
async function gridFor(session: OpenF1Session): Promise<Map<number, number>> {
  const read = async (key: number) =>
    (await of1<OpenF1GridRow[]>(`/starting_grid?session_key=${key}`, 12000, 2)) ?? [];

  const sessions = await rawSessions();
  const quali = sessions.find(
    (s) => s.meeting_key === session.meeting_key && s.session_name === "Qualifying",
  );
  let rows = quali ? await read(quali.session_key) : [];
  if (rows.length === 0) rows = await read(session.session_key);
  return new Map(rows.map((row) => [row.driver_number, row.position]));
}

/**
 * A race classification from OpenF1, shaped like Ergast's.
 *
 * Jolpica throttles Cloudflare's shared egress, and when it does the bundled
 * snapshot freezes the results at its build date. OpenF1 is a separate host and
 * its `session_result` carries the finishing order, points and gaps, so a race
 * that Jolpica will not serve can still be classified on the board.
 *
 * It has no fastest-lap field and the grid comes from the meeting's qualifying
 * order, so those two columns are approximations rather than official data.
 */
export async function getRaceResultsFromOpenF1(
  race: { date: string },
  directory: DriverDirectory,
): Promise<RaceResult[] | null> {
  try {
    return await cached(`openf1:race-result:v3:${race.date}`, TTL.table, async () => {
      const day = Date.parse(`${race.date}T00:00:00Z`);
      if (!Number.isFinite(day)) return null;
      const session = await sessionNear("Race", day, 3 * 86_400_000);
      if (!session) return null;

      // Sequential, not parallel: three requests in one tick is exactly the burst
      // OpenF1 throttles, and a throttled driver list used to leave the race page
      // with no classification at all.
      const rows = await of1<OpenF1SessionResultRow[]>(
        `/session_result?session_key=${session.session_key}`,
        16000,
        3,
      );
      // A null read is a throttled upstream, not an unclassified race: throwing
      // keeps the blank out of the cache so the next request can fill it.
      if (!rows) throw new Error("OpenF1 session result unavailable");
      if (rows.length === 0) return null;
      const drivers =
        (await sessionDrivers(session.session_key)) ??
        (await of1<OpenF1Driver[]>(`/drivers?meeting_key=${session.meeting_key}`, 14000, 3));
      // A failure here is an outage, not a race without names: throw so the blank
      // is not cached, and the caller falls back to another source for this view.
      if (!drivers) throw new Error("OpenF1 driver list unavailable");
      const grid = await gridFor(session);

      const byNumber = new Map(drivers.map((driver) => [driver.driver_number, driver]));
      const teams = teamLookup(drivers, directory);

      // OpenF1 leaves `position` null for cars that retired, so filtering on it
      // dropped them from the classification (a 22-car race showed 19). They are
      // ranked behind the classified runners, longest distance first, as a
      // classification does, and marked R the way Ergast marks a retirement.
      const placed = rows
        .filter((row) => typeof row.position === "number")
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
      const retired = rows
        .filter((row) => typeof row.position !== "number")
        .sort((a, b) => (b.number_of_laps ?? 0) - (a.number_of_laps ?? 0));

      const results = [...placed, ...retired].flatMap<RaceResult>((row, index) => {
        const openf1Driver = byNumber.get(row.driver_number);
        if (!openf1Driver) return [];
        const classified = typeof row.position === "number";
        const position = row.position ?? index + 1;
        const gap = lastNumber(row.gap_to_leader);
        const duration = lastNumber(row.duration);
        const time =
          row.position === 1 && duration !== null
            ? raceTime(duration)
            : gap !== null && gap > 0
              ? `+${gap.toFixed(3)}`
              : undefined;
        return [
          {
            number: String(row.driver_number),
            position: String(position),
            positionText: classified ? String(position) : "R",
              points: String(row.points ?? 0),
              Driver: driverFor(openf1Driver, directory),
              Constructor: {
                constructorId: teams.get(openf1Driver.team_name) ?? slug(openf1Driver.team_name),
                name: openf1Driver.team_name,
              },
              grid: String(grid.get(row.driver_number) ?? 0),
              laps: String(row.number_of_laps ?? 0),
              status: row.dsq
                ? "Disqualified"
                : row.dnf
                  ? "Retired"
                  : row.dns
                    ? "Did not start"
                    : "Finished",
              Time: time ? { time } : undefined,
            },
          ];
        });

      return results.length > 0 ? results : null;
    });
  } catch {
    return null;
  }
}

type OpenF1PitRow = {
  date: string;
  driver_number: number;
  lap_number: number;
  pit_duration: number | null;
  stop_duration: number | null;
  lane_duration: number | null;
};

/**
 * A race's pit log from OpenF1, shaped like Ergast's.
 *
 * The strategist's track record is scored against the pit log, and Jolpica — the
 * primary source — throttles this deployment's shared egress often enough that
 * the newest race came back without one and was dropped from the panel entirely.
 * OpenF1's `/pit` carries the same stops for a session, so the record can still
 * score a race it cannot read from Jolpica.
 */
export async function getPitStopsFromOpenF1(
  race: { date: string },
  directory: DriverDirectory,
): Promise<PitStop[] | null> {
  try {
    return await cached(`openf1:pits:v2:${race.date}`, TTL.table, async () => {
      const day = Date.parse(`${race.date}T00:00:00Z`);
      if (!Number.isFinite(day)) return null;
      const session = await sessionNear("Race", day, 3 * 86_400_000);
      if (!session) return null;

      const rows = await of1<OpenF1PitRow[]>(
        `/pit?session_key=${session.session_key}`,
        16000,
        3,
      );
      if (!rows) throw new Error("OpenF1 pit log unavailable");
      if (rows.length === 0) return null;
      const drivers =
        (await sessionDrivers(session.session_key)) ??
        (await of1<OpenF1Driver[]>(`/drivers?meeting_key=${session.meeting_key}`, 14000, 3));
      if (!drivers) throw new Error("OpenF1 driver list unavailable");

      const byNumber = new Map(drivers.map((driver) => [driver.driver_number, driver]));
      const counts = new Map<number, number>();
      const stops: PitStop[] = [];
      for (const row of [...rows].sort((a, b) => (a.lap_number ?? 0) - (b.lap_number ?? 0))) {
        const driver = byNumber.get(row.driver_number);
        if (!driver) continue;
        const stop = (counts.get(row.driver_number) ?? 0) + 1;
        counts.set(row.driver_number, stop);
        // Stationary time is what the record's stop call is about; the lane figure
        // is the fallback when a car's stop time was not published.
        const seconds = row.stop_duration ?? row.pit_duration ?? row.lane_duration;
        const known = directory.get(driver.name_acronym.toUpperCase());
        stops.push({
          driverId: known?.driverId ?? slug(driver.name_acronym || String(row.driver_number)),
          duration: seconds === null || seconds === undefined ? "0" : seconds.toFixed(3),
          lap: String(row.lap_number),
          stop: String(stop),
          time: row.date,
        });
      }
      return stops.length > 0 ? stops : null;
    });
  } catch {
    return null;
  }
}

type OpenF1StintRow = {
  driver_number: number;
  stint_number: number;
  compound: string | null;
  lap_start: number;
  lap_end: number | null;
};

type OpenF1ControlRow = {
  date: string;
  category: string;
  message: string;
  flag: string | null;
  lap_number: number | null;
};

/**
 * What really happened in a completed race: stint lengths and compounds, real
 * pit-lane loss, and the safety-car windows from race control.
 *
 * The forecast has been a dry, clean-race optimum with hardcoded safety-car
 * odds. These three feeds are the inputs that turn it into a model of the race
 * that was run: how many stops the field actually made, where the first one
 * fell, what a stop really cost and when the track went yellow.
 *
 * All three come from the same session and are cached together, so a page that
 * wants conditions does not fan out into three throttled calls every time.
 */
export async function getRaceConditions(race: {
  date: string;
  totalLaps?: number;
}): Promise<RaceConditions | null> {
  try {
    const day = Date.parse(`${race.date}T00:00:00Z`);
    if (!Number.isFinite(day)) return null;
    const year = new Date(day).getUTCFullYear();
    const session = (await sessionsForYear(year)).find(
      (entry) => entry.session_name === "Race" && Math.abs(Date.parse(entry.date_start) - day) <= 3 * 86_400_000,
    );
    if (!session) return null;

    return await cached(`openf1:conditions:v3:${race.date}`, TTL.table, async () => {
      const [stints, pits, control] = await Promise.all([
        of1<OpenF1StintRow[]>(`/stints?session_key=${session.session_key}`, 16000, 3),
        of1<OpenF1PitRow[]>(`/pit?session_key=${session.session_key}`, 16000, 3),
        of1<OpenF1ControlRow[]>(`/race_control?session_key=${session.session_key}`, 16000, 3),
      ]);
      // Stints are the spine of the summary: without them there are no stop
      // counts at all. A null read is a throttled host, not an empty race, so
      // throw and keep the blank out of the cache.
      if (!stints) throw new Error("OpenF1 stints unavailable");
      if (stints.length === 0) return null;

      const stintRows: StintRow[] = stints.map((row) => ({
        driverNumber: row.driver_number,
        stint: row.stint_number,
        compound: row.compound,
        lapStart: row.lap_start,
        lapEnd: row.lap_end,
      }));
      const pitRows: PitRow[] = (pits ?? []).map((row) => ({
        driverNumber: row.driver_number,
        lap: row.lap_number,
        laneDuration: row.lane_duration,
        stopDuration: row.stop_duration,
      }));
      const controlRows: ControlRow[] = (control ?? []).map((row) => ({
        date: row.date,
        category: row.category,
        message: row.message,
        flag: row.flag,
        lap: row.lap_number,
      }));

      const distance =
        race.totalLaps ??
        Math.max(...stintRows.map((row) => row.lapEnd ?? row.lapStart), 0);

      return summariseConditions({
        stints: stintRows,
        pits: pitRows,
        control: controlRows,
        totalLaps: distance,
      });
    });
  } catch {
    return null;
  }
}

/**
 * What this circuit usually does, from runnings *before* the one being
 * forecast. The race's own session is only used to learn which circuit it is;
 * its race control and stints never enter the prior, so a replay cannot peek at
 * the yellow flags it is supposed to predict.
 *
 * Not on any request path at the moment. Measured safety-car odds changed the
 * forecast's probabilities but never its call, and the pit-lane figure it can
 * offer is not a pit loss, so it was taken off the live sheet rather than left
 * buying nothing. It is kept because the stop-count work needs the same
 * earlier-runnings lookup with different arithmetic.
 */
export async function getCircuitPrior(race: { date: string }): Promise<CircuitPrior | null> {
  try {
    const day = Date.parse(`${race.date}T00:00:00Z`);
    if (!Number.isFinite(day)) return null;
    const year = new Date(day).getUTCFullYear();
    const own = (await sessionsForYear(year)).find(
      (entry) => entry.session_name === "Race" && Math.abs(Date.parse(entry.date_start) - day) <= 3 * 86_400_000,
    );
    if (!own) return null;

    return await cached(`openf1:prior:v2:${race.date}`, TTL.table, async () => {
      const years = [own.year - 1, own.year - 2];
      const lists = await Promise.all(
        years.map((priorYear) => sessionsForYear(priorYear).catch(() => [])),
      );
      const earlier = lists
        .flatMap((list) => list)
        .filter(
          (session) =>
            session.session_name === "Race" &&
            session.circuit_short_name === own.circuit_short_name &&
            Date.parse(session.date_start) < day,
        )
        .sort((a, b) => Date.parse(b.date_start) - Date.parse(a.date_start))
        .slice(0, 2);
      if (earlier.length === 0) return null;

      const history: RaceConditions[] = [];
      for (const session of earlier) {
        const conditions = await getRaceConditions({ date: session.date_start.slice(0, 10) });
        if (conditions) history.push(conditions);
      }
      return priorFrom(history);
    });
  } catch {
    return null;
  }
}

export type OpenF1SeasonTable = {
  standings: DriverStanding[];
  constructors: ConstructorStanding[];
};

/**
 * Drivers' and constructors' standings from OpenF1's championship endpoints.
 *
 * Those endpoints answer for a session, not for a season, so this reads the
 * newest completed race and counts wins from the season's race results. It is
 * only asked for when Jolpica's standings are unavailable; the result is cached
 * for half an hour so the walk back through race results is paid once.
 */
export async function getOpenF1SeasonTable(
  directory: DriverDirectory,
): Promise<OpenF1SeasonTable | null> {
  try {
    const year = new Date().getUTCFullYear();
    return await cached<OpenF1SeasonTable | null>(`openf1:season-table:${year}`, TTL.table, async () => {
      const sessions = await rawSessions();
      // A race that is still running has partial points; only settled races count.
      const races = sessions.filter(
        (session) =>
          session.session_name === "Race" &&
          Date.parse(session.date_start) + 3 * 3_600_000 < Date.now(),
      );

      for (const race of races.slice(0, 3)) {
        const [driverRows, teamRows, drivers] = await Promise.all([
          of1<OpenF1ChampionshipDriverRow[]>(`/championship_drivers?session_key=${race.session_key}`, 12000, 2),
          of1<OpenF1ChampionshipTeamRow[]>(`/championship_teams?session_key=${race.session_key}`, 12000, 2),
          sessionDrivers(race.session_key),
        ]);
        if (!driverRows?.length || !teamRows?.length || !drivers) continue;

        // One request, many sessions: repeating `session_key` returns every race's
        // classification at once, so counting wins does not hammer a throttled host.
        const keys = races.map((entry) => `session_key=${entry.session_key}`).join("&");
        const raceRows = await of1<OpenF1SessionResultRow[]>(`/session_result?${keys}`, 20000, 2);
        if (!raceRows) return null;

        const byNumber = new Map(drivers.map((driver) => [driver.driver_number, driver]));
        const teams = teamLookup(drivers, directory);
        const wins = new Map<number, number>();
        const teamWins = new Map<string, number>();
        for (const row of raceRows) {
          if (row.position !== 1) continue;
          wins.set(row.driver_number, (wins.get(row.driver_number) ?? 0) + 1);
          const team = byNumber.get(row.driver_number)?.team_name;
          if (team) teamWins.set(team, (teamWins.get(team) ?? 0) + 1);
        }

        const standings = driverRows
          .flatMap<DriverStanding>((row, index) => {
            const openf1Driver = byNumber.get(row.driver_number);
            if (!openf1Driver) return [];
            return [
              {
                position: row.position_current ?? row.position_start ?? index + 1,
                points: row.points_current ?? row.points_start ?? 0,
                wins: wins.get(row.driver_number) ?? 0,
                driver: driverFor(openf1Driver, directory),
                constructor: {
                  constructorId: teams.get(openf1Driver.team_name) ?? slug(openf1Driver.team_name),
                  name: openf1Driver.team_name,
                },
              },
            ];
          })
          .sort((a, b) => a.position - b.position);

        const constructors = teamRows
          .map<ConstructorStanding>((row, index) => ({
            position: row.position_current ?? row.position_start ?? index + 1,
            points: row.points_current ?? row.points_start ?? 0,
            wins: teamWins.get(row.team_name) ?? 0,
            constructor: {
              constructorId: teams.get(row.team_name) ?? slug(row.team_name),
              name: row.team_name,
            },
          }))
          .sort((a, b) => a.position - b.position);

        if (standings.length > 0 && constructors.length > 0) {
          return { standings, constructors };
        }
      }
      return null;
    });
  } catch {
    return null;
  }
}

function fallback(note: string): TelemetryPayload {
  return {
    ...CACHED_TELEMETRY,
    source: "cached",
    fetchedAt: new Date().toISOString(),
    note,
  };
}

function pickFastestLaps(laps: OpenF1Lap[]): OpenF1Lap[] {
  const best = new Map<number, OpenF1Lap>();
  for (const lap of laps) {
    if (!usableLap(lap)) continue;
    const current = best.get(lap.driver_number);
    if (!current || (current.lap_duration ?? 999) > (lap.lap_duration ?? 999)) {
      best.set(lap.driver_number, lap);
    }
  }
  return [...best.values()].sort((a, b) => (a.lap_duration ?? 999) - (b.lap_duration ?? 999));
}

async function carTrace(
  sessionKey: number,
  lap: OpenF1Lap,
  driver: OpenF1Driver,
): Promise<LapTrace | null> {
  try {
    return await cached(
      `openf1:trace:${sessionKey}:${lap.driver_number}:${lap.lap_number}`,
      TTL.traces,
      async () => {
        const start = new Date(lap.date_start).getTime();
        const end = start + ((lap.lap_duration ?? 90) + 4) * 1000;
        const params =
          `/car_data?session_key=${sessionKey}&driver_number=${lap.driver_number}` +
          `&date%3E=${new Date(start).toISOString()}&date%3C=${new Date(end).toISOString()}`;

        let samples: OpenF1CarSample[] | null = null;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          samples = await of1<OpenF1CarSample[]>(params, 20000);
          if (samples && samples.length >= 20) break;
          samples = null;
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
        if (!samples) throw new Error("OpenF1 car data unavailable for that lap");

        const raw = samples.map((s) => ({
          ts: Date.parse(s.date),
          v: s.speed ?? 0,
          th: s.throttle ?? 0,
          br: s.brake ?? 0,
          g: s.n_gear ?? 0,
          drs: s.drs ?? 0,
        }));
        return traceFrom(lap, driver, downsample(withDistance(raw), 320));
      },
    );
  } catch {
    return null;
  }
}

/** The pair a visitor asked for, by session + driver + lap. */
export async function getSelectedTelemetry(request: {
  sessionKey: number;
  a: number;
  lapA: number;
  b: number;
  lapB: number;
}): Promise<TelemetryPayload> {
  const { sessionKey, a, lapA, b, lapB } = request;

  if (sessionKey === CACHED_TELEMETRY.session.sessionKey) {
    // The bundled pair is the same race; anything else on that session needs the network.
    const cachedMatch =
      CACHED_TELEMETRY.drivers.find((d) => d.number === a && d.lapNumber === lapA) &&
      CACHED_TELEMETRY.drivers.find((d) => d.number === b && d.lapNumber === lapB);
    if (cachedMatch) {
      return fallback("Bundled Interlagos pair — instant, no network needed.");
    }
  }

  return cached(
    `telemetry:pair:${sessionKey}:${a}:${lapA}:${b}:${lapB}`,
    TTL.pair,
    async () => {
      const [drivers, laps] = await Promise.all([
        sessionDrivers(sessionKey),
        sessionLaps(sessionKey),
      ]);
      if (!drivers || !laps) {
        throw new Error("OpenF1 is throttling right now. Try again in a few seconds.");
      }

      const driverA = drivers.find((d) => d.driver_number === a);
      const driverB = drivers.find((d) => d.driver_number === b);
      const lapAEntry = laps.find((l) => l.driver_number === a && l.lap_number === lapA && usableLap(l));
      const lapBEntry = laps.find((l) => l.driver_number === b && l.lap_number === lapB && usableLap(l));
      if (!driverA || !driverB || !lapAEntry || !lapBEntry) {
        throw new Error("That lap is not a clean flying lap. Pick another lap.");
      }

      // Sequential on purpose: two car_data calls in the same tick is exactly the
      // burst OpenF1 throttles.
      const traceA = await carTrace(sessionKey, lapAEntry, driverA);
      const traceB = traceA ? await carTrace(sessionKey, lapBEntry, driverB) : null;
      if (!traceA || !traceB) {
        throw new Error("OpenF1 has no car data for one of those laps. Try another lap.");
      }

      const sessions = await getSessionOptions();
      const meta = sessions.options.find((s) => s.key === sessionKey);
      return {
        source: "live" as const,
        session: {
          sessionKey,
          year: meta?.year ?? new Date().getUTCFullYear(),
          name: meta?.name ?? "Session",
          circuit: meta?.circuit ?? "Circuit",
          country: meta?.country ?? "",
          date: meta?.date ?? new Date().toISOString(),
        },
        drivers: [traceA, traceB],
        fetchedAt: new Date().toISOString(),
        note: "Chosen laps, distance-aligned and sampled at ~3.7 Hz from OpenF1.",
      };
    },
  );
}

/** Default view: the two fastest laps of the latest race. */
async function liveTelemetry(): Promise<TelemetryPayload> {
  const sessions = await rawSessions();
  const races = sessions.filter((s) => s.session_name === "Race");
  if (races.length === 0) throw new Error("No completed race in the OpenF1 window");
  const session = races[0];

  const [drivers, laps] = await Promise.all([
    sessionDrivers(session.session_key),
    sessionLaps(session.session_key),
  ]);
  if (!drivers || !laps) throw new Error("OpenF1 is throttling right now.");

  const fastest = pickFastestLaps(laps).slice(0, 2);
  if (fastest.length < 2) throw new Error("No clean pair in the latest race");

  const traces: LapTrace[] = [];
  for (const lap of fastest) {
    const driver = drivers.find((d) => d.driver_number === lap.driver_number);
    if (!driver) continue;
    const trace = await carTrace(session.session_key, lap, driver);
    if (trace) traces.push(trace);
  }
  if (traces.length < 2) throw new Error("The fastest pair has incomplete car data");

  return {
    source: "live",
    session: {
      sessionKey: session.session_key,
      year: session.year,
      name: session.session_name,
      circuit: session.circuit_short_name,
      country: session.country_name,
      date: session.date_start,
    },
    drivers: [traces[0], traces[1]],
    fetchedAt: new Date().toISOString(),
    note: "Fastest race lap of each driver, sampled at ~3.7 Hz from OpenF1.",
  };
}

export async function getTelemetry(): Promise<TelemetryPayload> {
  try {
    return await cached("telemetry:default", TTL.pair, () => liveTelemetry());
  } catch {
    return fallback("Live OpenF1 feed unavailable — showing the cached Interlagos 2026 pair.");
  }
}
