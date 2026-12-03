#!/usr/bin/env python3
"""Fit the stint model in lib/strategy.ts to real OpenF1 race data.

The DRY table in lib/strategy.ts (compound offset, degradation slope, tyre life),
the track-temperature coefficient in `lapTime` and the starting-tyre prior in
lib/strategy-forecast.ts were hand-written. This reads every completed race of the
season from OpenF1, joins each stint to the laps it produced and the track
temperature at the time, and fits them.

How the fit stays honest:

- **Same lap, same car.** Everything common to the field at one moment — fuel
  load, rubber going down, the track cooling, a safety car elsewhere — is removed
  with a (session, lap) fixed effect, and the car is removed with a
  (session, driver) fixed effect. Degradation is then identified from cars on
  different tyre ages at the same lap, which is the only comparison in which the
  tyre is the difference. Fitting raw lap times instead gave a hard-tyre slope of
  -0.007s a lap, i.e. tyres getting faster with age, because track evolution and
  fuel burn are larger than tyre wear.
- **Fuel and temperature are not fitted.** Fuel burn (~0.035s a lap) is inside
  the lap fixed effect, so it cannot be mistaken for wear. Track temperature is
  the same for every car on a lap, so the data cannot separate its effect from
  the field-wide one; the model's coefficient is held and only its sensitivity
  is printed.
- **Tyre life is the break in the age profile**, in abrasion-adjusted laps, so it
  comes out in the same units `tyreLife` uses.
- **Compound offsets come from paired stints**: only the same car in the same
  race is compared, on the first five laps of a stint.

Writes /tmp/bp-strategy-fit.json and prints the numbers to place in the model.
Run:

    python3 scripts/fit-strategy.py                 # the whole season
    python3 scripts/fit-strategy.py --year 2026
"""

import argparse
import json
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime

BASE = "https://api.openf1.org/v1"
UA = {"User-Agent": "BrewingPaddock/1.0 (stint fit)"}
CACHE = "/tmp/bp-openf1"

# OpenF1's `circuit_short_name` → the CIRCUITS key in lib/strategy.ts. Races
# without a bespoke profile (Bahrain, Jeddah) are priced from calendar metadata
# and are skipped here rather than given a fabricated slope.
CIRCUIT_KEY = {
    "Melbourne": "albert_park",
    "Shanghai": "shanghai",
    "Suzuka": "suzuka",
    "Sakhir": None,
    "Jeddah": None,
    "Miami": "miami",
    "Montreal": "villeneuve",
    "Monte Carlo": "monaco",
    "Catalunya": "catalunya",
    "Spielberg": "red_bull_ring",
    "Silverstone": "silverstone",
    "Spa-Francorchamps": "spa",
    "Hungaroring": "hungaroring",
    "Zandvoort": "zandvoort",
    "Monza": "monza",
    "Madring": "madring",
    "Baku": "baku",
    "Kuala Lumpur": "sepang",
    "Singapore": "marina_bay",
    "Austin": "americas",
    "Mexico City": "rodriguez",
    "Interlagos": "interlagos",
    "Las Vegas": "las_vegas",
    "Lusail": "qatar",
    "Yas Marina Circuit": "yas_marina",
}

# Abrasion and base lap from lib/strategy.ts, so the fit is expressed in the
# model's own units. Kept in step by hand.
CIRCUIT = {
    "albert_park": (1.0, 82.5),
    "shanghai": (1.25, 95.8),
    "suzuka": (1.35, 92.8),
    "miami": (1.05, 92.2),
    "villeneuve": (0.85, 74.6),
    "monaco": (0.6, 75.2),
    "catalunya": (1.3, 78.6),
    "red_bull_ring": (0.9, 67.7),
    "hungaroring": (1.2, 78.9),
    "madring": (1.05, 92.0),
    "baku": (0.7, 105.1),
    "sepang": (1.35, 96.3),
    "americas": (1.2, 98.4),
    "rodriguez": (0.8, 79.9),
    "interlagos": (0.95, 72.6),
    "las_vegas": (0.75, 96.4),
    "monza": (0.7, 83.2),
    "marina_bay": (1.25, 96.2),
    "silverstone": (1.15, 89.4),
    "spa": (1.0, 107.2),
    "yas_marina": (0.85, 86.4),
    "zandvoort": (1.05, 73.4),
    "qatar": (1.4, 84.6),
}

# The compounds the model prices. Intermediates and wets are excluded: a wet
# race is a different model, and mixing it in would drag the dry slopes.
DRY = {"SOFT": "soft", "MEDIUM": "medium", "HARD": "hard"}
COMPOUNDS = ("soft", "medium", "hard")

# Fuel burn, for the offset estimate only — it is worth roughly this much a lap
# and is the same for every car, so it has to be added back before comparing a
# hard stint run early with a medium stint run late.
FUEL_BURN = 0.035

# The model's track-temperature coefficient: how much faster the tyre wears per
# degree above 30°C. Held, not fitted — see the module docstring.
TEMPERATURE = 0.013

_last_call = 0.0


def get(path, attempts=4):
    """One GET, paced, cached on disk, with the retries OpenF1's limits need."""
    global _last_call
    os.makedirs(CACHE, exist_ok=True)
    key = urllib.parse.quote(path, safe="")
    cached_path = os.path.join(CACHE, key + ".json")
    if os.path.exists(cached_path):
        with open(cached_path) as fh:
            return json.load(fh)
    for attempt in range(attempts):
        wait = max(0.0, _last_call + 0.45 - time.time())
        if wait:
            time.sleep(wait)
        _last_call = time.time()
        req = urllib.request.Request(BASE + path, headers=UA)
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                data = json.load(res)
            with open(cached_path, "w") as fh:
                json.dump(data, fh)
            return data
        except urllib.error.HTTPError as error:
            if error.code not in (429, 500, 502, 503, 504) or attempt == attempts - 1:
                raise
            # OpenF1 counts a burst across a minute; a short backoff just earns
            # another 429, so this waits long enough to fall out of the window.
            time.sleep(8 * (attempt + 1))
        except (urllib.error.URLError, TimeoutError):
            if attempt == attempts - 1:
                raise
            time.sleep(2 * (attempt + 1))
    return []


def solve(matrix, vector):
    """Gaussian elimination with partial pivoting; small dense systems only."""
    n = len(vector)
    a = [list(row) + [vector[i]] for i, row in enumerate(matrix)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(a[r][col]))
        if abs(a[pivot][col]) < 1e-12:
            continue
        a[col], a[pivot] = a[pivot], a[col]
        for row in range(col + 1, n):
            factor = a[row][col] / a[col][col]
            for k in range(col, n + 1):
                a[row][k] -= factor * a[col][k]
    out = [0.0] * n
    for row in range(n - 1, -1, -1):
        if abs(a[row][row]) < 1e-12:
            continue
        acc = a[row][n] - sum(a[row][k] * out[k] for k in range(row + 1, n))
        out[row] = acc / a[row][row]
    return out


def normal_equations(columns, target):
    """OLS normal equations from a list of feature columns and a target column."""
    n = len(columns)
    ata = [[0.0] * n for _ in range(n)]
    atb = [0.0] * n
    for row in zip(*columns, target):
        features = row[:-1]
        y = row[-1]
        for i in range(n):
            atb[i] += features[i] * y
            for j in range(i, n):
                ata[i][j] += features[i] * features[j]
    for i in range(n):
        for j in range(i):
            ata[i][j] = ata[j][i]
    return solve(ata, atb)


def group_codes(keys):
    codes = {}
    out = []
    for key in keys:
        if key not in codes:
            codes[key] = len(codes)
        out.append(codes[key])
    return out, len(codes)


def residualise(columns, codes_a, count_a, codes_b, count_b, rounds=8):
    """Remove a two-way fixed effect by alternating projections.

    (session, lap) takes out everything common to the field at that moment —
    fuel load, rubber, track temperature — and (session, driver) takes out the
    car. What is left varies within a lap between cars, where the tyre's age is
    the difference the model is about.
    """
    out = [list(column) for column in columns]
    for _ in range(rounds):
        for codes, count in ((codes_a, count_a), (codes_b, count_b)):
            for column in out:
                sums = [0.0] * count
                counts = [0] * count
                for code, value in zip(codes, column):
                    sums[code] += value
                    counts[code] += 1
                for index in range(len(column)):
                    column[index] -= sums[codes[index]] / counts[codes[index]]
    return out


def load_of(row):
    """Circuit abrasion times the model's track-temperature factor."""
    temp_factor = 1 + (row["trackTemp"] - 30) * TEMPERATURE
    temp_factor = max(0.75, min(1.25, temp_factor))
    return row["abrasion"] * temp_factor


def stint_terms(row, life):
    """The model's slope terms for one lap: wear before the cliff and past it.

    The first three entries are the pre-cliff slope, one per compound; the last
    three are the extra fall past the cliff, in the same per-compound units.
    """
    c = row["compound"]
    age = row["age"]
    load = row["load"]
    within = min(age, life[c])
    beyond = max(0, age - life[c])
    cliff = min(beyond, 10) + 0.25 * max(0, beyond - 10)
    terms = [0.0] * 6
    terms[COMPOUNDS.index(c)] = load * within
    terms[3 + COMPOUNDS.index(c)] = load * cliff
    return terms


def epoch(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()


def nearest_weather(samples, when):
    if not samples:
        return None
    return min(samples, key=lambda s: abs(s[0] - when))[1]


def collect(year, limit=None):
    sessions = get(f"/sessions?year={year}&session_name=Race")
    sessions = [s for s in sessions if not s.get("is_cancelled")]
    sessions.sort(key=lambda s: s["date_start"])
    if limit:
        sessions = sessions[-limit:]

    rows = []
    starts = []
    used = []
    for session in sessions:
        key = session["session_key"]
        circuit = CIRCUIT_KEY.get(session.get("circuit_short_name", ""))
        if circuit is None or circuit not in CIRCUIT:
            print(f"  skip {session['date_start'][:10]} {session.get('circuit_short_name')} (no profile)")
            continue
        if epoch(session["date_start"]) > time.time() - 2 * 3600:
            continue

        stints = get(f"/stints?session_key={key}")
        laps = get(f"/laps?session_key={key}")
        weather = get(f"/weather?session_key={key}")
        temps = [
            (epoch(row["date"]), row.get("track_temperature"))
            for row in weather
            if row.get("track_temperature") is not None
        ]
        if not stints or not laps or not temps:
            print(f"  skip {session['date_start'][:10]} {circuit} (no stints/laps/weather)")
            continue

        abrasion, base = CIRCUIT[circuit]
        lap_by_driver = {}
        for lap in laps:
            lap_by_driver.setdefault(lap["driver_number"], {})[lap["lap_number"]] = lap

        # A stalled car, a safety-car crawl and a pit lap all read as tyre wear
        # in a regression. Green laps are those within 6% of the session's median,
        # which puts the crawls and the in/out laps outside the window.
        durations = [
            lap["lap_duration"]
            for lap in laps
            if lap.get("lap_duration")
            and not lap.get("is_pit_out_lap")
            and not lap.get("is_pit_in_lap")
        ]
        if len(durations) < 50:
            continue
        durations.sort()
        median = durations[len(durations) // 2]
        low, high = median * 0.94, median * 1.06

        added = 0
        for stint in stints:
            compound = DRY.get(str(stint.get("compound", "")).upper())
            if compound is None:
                continue
            start = stint.get("lap_start")
            end = stint.get("lap_end")
            if not start or not end or end - start < 4:
                continue
            driver_laps = lap_by_driver.get(stint["driver_number"], {})
            worn_at_start = stint.get("tyre_age_at_start") or 0
            for lap_number in range(start, end + 1):
                lap = driver_laps.get(lap_number)
                if not lap or not lap.get("lap_duration"):
                    continue
                if lap.get("is_pit_out_lap") or lap.get("is_pit_in_lap"):
                    continue
                if lap_number <= 1:
                    continue
                if not (low <= lap["lap_duration"] <= high):
                    continue
                temp = nearest_weather(temps, epoch(lap["date_start"]))
                if temp is None:
                    continue
                row = {
                    "circuit": circuit,
                    "compound": compound,
                    "age": worn_at_start + lap_number - start + 1,
                    "lap": lap_number,
                    "time": lap["lap_duration"],
                    "trackTemp": temp,
                    "abrasion": abrasion,
                    "base": base,
                    "session": key,
                    "driver": stint["driver_number"],
                }
                row["load"] = load_of(row)
                rows.append(row)
                added += 1
        for stint in stints:
            if stint.get("lap_start") == 1:
                compound = DRY.get(str(stint.get("compound", "")).upper())
                if compound:
                    starts.append(compound)
        used.append({"key": key, "date": session["date_start"][:10], "circuit": circuit, "rows": added})
        print(f"  {session['date_start'][:10]} {circuit:<14} {added:5d} green laps")
    return rows, starts, used


def profile(rows, residual):
    """Mean leftover lap time by compound and abrasion-adjusted age."""
    buckets = {}
    for row, value in zip(rows, residual):
        u = int(round(row["age"] * row["abrasion"]))
        buckets.setdefault((row["compound"], u), []).append(value)
    return {
        key: (sum(values) / len(values), len(values))
        for key, values in buckets.items()
    }


def fit_life(points):
    """The breakpoint in one compound's age profile, and the slope either side.

    Below the breakpoint the lap falls away at one rate, above it at another; the
    breakpoint is where that second rate takes over. Fitted as two joined lines
    on the binned profile, which is far steadier than a per-lap breakpoint.
    """
    best = None
    for breakpoint in range(8, 46):
        xs, ys, weights = [], [], []
        for (compound, u), (value, count) in points.items():
            xs.append(min(u, breakpoint))
            ys.append(value)
            weights.append(count)
            xs.append(max(0, u - breakpoint))
            ys.append(value)
            weights.append(count)
        # Two columns, weighted: the pre-cliff slope and the post-cliff extra.
        n = len(points)
        pre = [xs[i * 2] for i in range(n)]
        post = [xs[i * 2 + 1] for i in range(n)]
        target = [ys[i * 2] for i in range(n)]
        w = weights[::2]
        sw = sum(w)
        mx = sum(a * b for a, b in zip(pre, w)) / sw
        mz = sum(a * b for a, b in zip(post, w)) / sw
        my = sum(a * b for a, b in zip(target, w)) / sw
        sxx = sum(wi * (a - mx) ** 2 for a, wi in zip(pre, w))
        szz = sum(wi * (b - mz) ** 2 for b, wi in zip(post, w))
        sxz = sum(wi * (a - mx) * (b - mz) for a, b, wi in zip(pre, post, w))
        sxy = sum(wi * (a - mx) * (c - my) for a, c, wi in zip(pre, target, w))
        szy = sum(wi * (b - mz) * (c - my) for b, c, wi in zip(post, target, w))
        det = sxx * szz - sxz * sxz
        if abs(det) < 1e-12:
            continue
        slope = (sxy * szz - szy * sxz) / det
        extra = (szy * sxx - sxy * sxz) / det
        sse = 0.0
        for a, b, c, wi in zip(pre, post, target, w):
            pred = my + slope * (a - mx) + extra * (b - mz)
            sse += wi * (c - pred) ** 2
        if best is None or sse < best[0]:
            best = (sse, breakpoint, slope, extra)
    return best


def isotonic(values, increasing=True):
    """Least-squares projection onto the ordered cone (pool adjacent violators).

    A tyre compound has a fixed place in the range, and a sample that puts the
    soft below the hard is telling us about selection, not rubber: soft stints
    are short and often start a race, hard stints are long and light on fuel.
    Projecting keeps the distances the data supports while refusing to invert an
    order that is known before the data arrives.
    """
    sign = 1.0 if increasing else -1.0
    blocks = [[sign * value, 1] for value in values]
    index = 0
    while index < len(blocks) - 1:
        if blocks[index][0] / blocks[index][1] <= blocks[index + 1][0] / blocks[index + 1][1]:
            index += 1
            continue
        blocks[index][0] += blocks[index + 1][0]
        blocks[index][1] += blocks[index + 1][1]
        del blocks[index + 1]
        index = max(0, index - 1)
    out = []
    for total, count in blocks:
        out.extend([sign * total / count] * count)
    return out


def offsets(rows, life, coef):
    """Compound offsets relative to the medium, in seconds.

    Only stints by the same car in the same race are compared, so the car, the
    circuit and the conditions cancel. Laps come from the first five of a stint,
    before the wear curves have had time to separate, and the fitted slopes are
    taken out first.
    """
    levels = {}
    for row in rows:
        if row["age"] > 5:
            continue
        terms = stint_terms(row, life)
        adjusted = (
            row["time"]
            + FUEL_BURN * (row["lap"] - 1)
            - sum(a * b for a, b in zip(coef, terms))
        )
        levels.setdefault((row["session"], row["driver"], row["compound"]), []).append(adjusted)
    by_stint = {key: sum(values) / len(values) for key, values in levels.items()}

    deltas = {"soft": [], "hard": []}
    for (session, driver, compound), level in by_stint.items():
        if compound == "medium":
            continue
        medium = by_stint.get((session, driver, "medium"))
        if medium is not None:
            deltas[compound].append(level - medium)

    return {
        "soft": sum(deltas["soft"]) / max(1, len(deltas["soft"])),
        "medium": 0.0,
        "hard": sum(deltas["hard"]) / max(1, len(deltas["hard"])),
        "pairs": {k: len(v) for k, v in deltas.items()},
    }


def qualifying_offsets(year):
    """Compound offsets from qualifying, where the stints are clean.

    A race stint's compound is chosen by the team that is running it: softs are
    fitted for short bursts and cars that make them last are the ones managing
    them well, so race data says the soft is slower than the medium. In
    qualifying the fuel is low, the tyres are new and the same car runs both
    compounds minutes apart, which is the comparison the offset is supposed to
    describe. Only stints of five laps or fewer are used, before wear matters.
    """
    sessions = get(f"/sessions?year={year}&session_name=Qualifying")
    sessions = [s for s in sessions if not s.get("is_cancelled")]
    deltas = {"soft": [], "hard": []}
    for session in sessions:
        key = session["session_key"]
        if epoch(session["date_start"]) > time.time():
            continue
        stints = get(f"/stints?session_key={key}")
        laps = get(f"/laps?session_key={key}")
        if not stints or not laps:
            continue
        best = {}
        lap_by_driver = {}
        for lap in laps:
            if lap.get("lap_duration"):
                lap_by_driver.setdefault(lap["driver_number"], {})[lap["lap_number"]] = lap
        for stint in stints:
            compound = DRY.get(str(stint.get("compound", "")).upper())
            if compound is None or (stint.get("tyre_age_at_start") or 0) > 0:
                continue
            start, end = stint.get("lap_start"), stint.get("lap_end")
            if not start or not end or end - start > 4:
                continue
            driver_laps = lap_by_driver.get(stint["driver_number"], {})
            times = [
                driver_laps[lap]["lap_duration"]
                for lap in range(start, end + 1)
                if lap in driver_laps
            ]
            if not times:
                continue
            entry = best.get((stint["driver_number"], compound))
            fastest = min(times)
            if entry is None or fastest < entry:
                best[(stint["driver_number"], compound)] = fastest
        for (driver, compound), time_value in best.items():
            if compound == "medium":
                continue
            medium = best.get((driver, "medium"))
            if medium is not None:
                deltas[compound].append(time_value - medium)
    return {
        "soft": sum(deltas["soft"]) / max(1, len(deltas["soft"])),
        "medium": 0.0,
        "hard": sum(deltas["hard"]) / max(1, len(deltas["hard"])),
        "pairs": {k: len(v) for k, v in deltas.items()},
    }


def median(values):
    if not values:
        return None
    values = sorted(values)
    mid = len(values) // 2
    return values[mid] if len(values) % 2 else (values[mid - 1] + values[mid]) / 2


def calibration(sessions):
    """The answer key for the replay: what the pit log says each race did.

    Same definition as lib/forecast-record.ts — the winner's stop count and the
    median of the top ten finishers — so the calibration measures the same thing
    the public record shows.
    """
    out = []
    for session in sessions:
        key = session["key"]
        pits = get(f"/pit?session_key={key}", attempts=8)
        results = get(f"/session_result?session_key={key}", attempts=8)
        laps = get(f"/laps?session_key={key}", attempts=8)
        if not pits or not results or not laps:
            continue
        total = max((lap["lap_number"] for lap in laps), default=None)
        if not total:
            continue
        stops = {}
        for stop in pits:
            stops.setdefault(stop["driver_number"], []).append(stop.get("lap_number"))
        top = [
            row
            for row in sorted(results, key=lambda row: row.get("position") or 99)
            if row.get("position") and row["position"] <= 10 and not row.get("dnf")
        ][:10]
        if not top:
            continue
        counts = [len(stops.get(row["driver_number"], [])) for row in top]
        firsts = [
            min([lap for lap in stops.get(row["driver_number"], []) if lap] or [None])
            for row in top
        ]
        firsts = [lap for lap in firsts if lap]
        winner = min(results, key=lambda row: row.get("position") or 99)
        out.append(
            {
                "circuit": session["circuit"],
                "date": session["date"],
                "laps": total,
                "winnerStops": len(stops.get(winner["driver_number"], [])),
                "fieldStops": median(counts),
                "firstPitLap": median(firsts),
                "finishers": len(top),
            }
        )
        print(
            f"  {session['date']} {session['circuit']:<14} {total:2d} laps  "
            f"field {median(counts):.0f} stops, first pit {median(firsts) if firsts else '-'}"
        )
    with open("/tmp/bp-strategy-caldb.json", "w") as fh:
        json.dump(out, fh, indent=2)
    return out


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--year", type=int, default=2026)
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument(
        "--calibration",
        action="store_true",
        help="also write the per-race pit-log answer key for the replay harness",
    )
    args = parser.parse_args()

    print(f"Reading OpenF1 race stints for {args.year}")
    rows, starts, sessions = collect(args.year, args.limit)
    if len(rows) < 500:
        sys.exit(f"Only {len(rows)} usable laps — refusing to fit on that.")
    print(f"{len(rows)} green laps from {len(sessions)} races\n")

    if args.calibration:
        print("Pit-log answer key")
        calibration(sessions)
        print()

    lap_codes, lap_count = group_codes([(row["session"], row["lap"]) for row in rows])
    car_codes, car_count = group_codes([(row["session"], row["driver"]) for row in rows])

    # Time once: the fixed effects do not depend on any model parameter.
    (residual,) = residualise(
        [[row["time"] for row in rows]], lap_codes, lap_count, car_codes, car_count
    )

    # The age profile of the leftover lap time: where it stops falling and
    # starts climbing is the tyre's cliff.
    points_by_compound = {}
    for compound in COMPOUNDS:
        selected = [row for row in rows if row["compound"] == compound]
        points_by_compound[compound] = profile(
            selected,
            [value for row, value in zip(rows, residual) if row["compound"] == compound],
        )

    life = {}
    cliff = {}
    for compound in COMPOUNDS:
        points = {
            (compound, u): value
            for (_, u), value in points_by_compound[compound].items()
        }
        best = fit_life(points)
        _, breakpoint, slope, extra = best
        life[compound] = breakpoint
        cliff[compound] = extra / slope if slope else 0.0

    # Final slopes with those lives in place.
    feature_columns = [[0.0] * len(rows) for _ in range(6)]
    for index, row in enumerate(rows):
        for j, value in enumerate(stint_terms(row, life)):
            feature_columns[j][index] = value
    residual_columns = residualise(
        feature_columns, lap_codes, lap_count, car_codes, car_count
    )
    coef = normal_equations(residual_columns, residual)
    rmse = math.sqrt(
        sum(
            (
                sum(a * b for a, b in zip(coef, column))
                - value
            )
            ** 2
            for column, value in zip(zip(*residual_columns), residual)
        )
        / max(1, len(rows))
    )

    raw_deg = [coef[i] for i in range(3)]
    # Soft wears fastest and hard slowest. Anything else is the sample talking.
    deg = dict(zip(COMPOUNDS, isotonic(raw_deg, increasing=False)))
    offset = offsets(rows, life, coef)
    # Race stints cannot price a compound: the team chooses the tyre and the
    # stint length together. Qualifying pairs can, so those are the offsets.
    quali = qualifying_offsets(args.year)
    raw_offset = [quali["soft"], 0.0, quali["hard"]]
    ordered_offset = dict(zip(COMPOUNDS, isotonic(raw_offset, increasing=True)))

    total = len(starts)
    prior = {
        compound: round(sum(1 for s in starts if s == compound) / max(1, total), 3)
        for compound in COMPOUNDS
    }

    result = {
        "year": args.year,
        "races": sessions,
        "laps": len(rows),
        "rmse": round(rmse, 4),
        "temperature": TEMPERATURE,
        "life": life,
        "offset": {k: round(ordered_offset[k], 3) for k in COMPOUNDS},
        "offsetRaw": {k: round(offset[k], 3) for k in COMPOUNDS},
        "offsetPairs": quali["pairs"],
        "offsetSource": "qualifying, same driver and session",
        "degRaw": {k: round(v, 4) for k, v in zip(COMPOUNDS, raw_deg)},
        "offsetPairs": offset["pairs"],
        "deg": {k: round(v, 4) for k, v in deg.items()},
        "cliffRatio": {k: round(v, 3) for k, v in cliff.items()},
        "fuel": -FUEL_BURN,
        "starts": total,
        "startPrior": prior,
        "handWritten": {
            "offset": {"soft": -0.55, "medium": 0, "hard": 0.35},
            "deg": {"soft": 0.075, "medium": 0.048, "hard": 0.031},
            "life": {"soft": 19, "medium": 27, "hard": 36},
            "temperature": 0.013,
            "cliff": 1.4,
            "startPrior": {"soft": 0.3, "medium": 0.5, "hard": 0.2},
        },
    }
    with open("/tmp/bp-strategy-fit.json", "w") as fh:
        json.dump(result, fh, indent=2)

    print(f"RMSE {rmse:.4f}s within a lap and car, over {len(rows)} laps in {len(sessions)} races")
    print(f"temperature coefficient held at {TEMPERATURE}")
    for compound in COMPOUNDS:
        print(
            f"{compound:<7} offset {ordered_offset[compound]:+.3f}s (raw {offset[compound]:+.3f}, "
            f"hand {result['handWritten']['offset'][compound]:+.2f})  "
            f"deg {deg[compound]:.4f}s/lap/abrasion (raw "
            f"{dict(zip(COMPOUNDS, raw_deg))[compound]:.4f}, "
            f"hand {result['handWritten']['deg'][compound]:.3f})  "
            f"life {life[compound]} laps (hand {result['handWritten']['life'][compound]})  "
            f"cliff {cliff[compound]:.2f}x"
        )
    print(
        f"offsets from {quali['pairs']['soft']} soft/medium and "
        f"{quali['pairs']['hard']} hard/medium qualifying pairs "
        f"(race pairs: {offset['pairs']['soft']}/{offset['pairs']['hard']}, "
        f"raw {offset['soft']:+.3f}/{offset['hard']:+.3f})"
    )
    print(
        "starting tyre prior "
        + ", ".join(f"{k} {v:.0%}" for k, v in prior.items())
        + f" over {total} cars (hand 50% medium, 30% soft, 20% hard)"
    )
    print("\nJSON: /tmp/bp-strategy-fit.json")


if __name__ == "__main__":
    main()
