import { describe, expect, it } from "vitest";
import {
  conditionsNote,
  mode,
  priorFrom,
  safetyCarPeriods,
  summariseConditions,
  type ControlRow,
  type PitRow,
  type StintRow,
} from "@/lib/race-conditions";

const stints: StintRow[] = [
  // Two stops, first on lap 20.
  { driverNumber: 1, stint: 1, compound: "medium", lapStart: 1, lapEnd: 20 },
  { driverNumber: 1, stint: 2, compound: "hard", lapStart: 21, lapEnd: 57 },
  // Three stops, first on lap 15.
  { driverNumber: 2, stint: 1, compound: "soft", lapStart: 1, lapEnd: 15 },
  { driverNumber: 2, stint: 2, compound: "medium", lapStart: 16, lapEnd: 35 },
  { driverNumber: 2, stint: 3, compound: "soft", lapStart: 36, lapEnd: 57 },
  // No stop at all.
  { driverNumber: 3, stint: 1, compound: "hard", lapStart: 1, lapEnd: 57 },
  // Two stops, first on lap 25.
  { driverNumber: 4, stint: 1, compound: "medium", lapStart: 1, lapEnd: 25 },
  { driverNumber: 4, stint: 2, compound: "soft", lapStart: 26, lapEnd: 57 },
];

const pits: PitRow[] = [
  { driverNumber: 1, lap: 20, laneDuration: 21.5, stopDuration: 2.6 },
  { driverNumber: 2, lap: 15, laneDuration: 22, stopDuration: 3.1 },
  { driverNumber: 4, lap: 25, laneDuration: 21, stopDuration: 2.9 },
];

const control: ControlRow[] = [
  { date: "2026-03-01T14:30:00Z", category: "SafetyCar", message: "SAFETY CAR DEPLOYED", flag: "SC", lap: 30 },
  { date: "2026-03-01T14:36:00Z", category: "SafetyCar", message: "TRACK CLEAR", flag: "CLEAR", lap: 34 },
  {
    date: "2026-03-01T14:50:00Z",
    category: "SafetyCar",
    message: "VIRTUAL SAFETY CAR DEPLOYED",
    flag: "VSC",
    lap: 50,
  },
  {
    date: "2026-03-01T14:52:00Z",
    category: "SafetyCar",
    message: "VIRTUAL SAFETY CAR ENDING",
    flag: null,
    lap: 52,
  },
];

describe("summariseConditions", () => {
  const summary = summariseConditions({ stints, pits, control, totalLaps: 57 });

  it("counts stops from stints, not from the pit log", () => {
    expect(summary.drivers).toBe(4);
    // Two stints is one stop, three is two, one stint is none.
    expect(summary.stops.sort((a, b) => a - b)).toEqual([0, 1, 1, 2]);
  });

  it("reads the first stop off the end of the first stint", () => {
    expect(summary.firstStops.sort((a, b) => a - b)).toEqual([15, 20, 25]);
  });

  it("takes the median pit-lane loss", () => {
    expect(summary.pitLoss).toBe(21.5);
  });

  it("keeps one safety car and one virtual safety car period", () => {
    expect(summary.periods).toEqual([
      { kind: "sc", fromLap: 30, toLap: 34 },
      { kind: "vsc", fromLap: 50, toLap: 52 },
    ]);
    expect(summary.safetyCarShare).toBeCloseTo(8 / 57, 5);
  });
});

describe("safetyCarPeriods", () => {
  it("pairs a deployment with the clear message that follows it", () => {
    expect(safetyCarPeriods(control)).toHaveLength(2);
  });

  it("ignores sector clears and pit-lane clears while a safety car is out", () => {
    // Baku 2026: the safety car came out on lap 31 and the first "clear" was a
    // sector reopening, not the track going green at lap 35.
    const periods = safetyCarPeriods([
      { date: "2026-09-26T11:58:05Z", category: "SafetyCar", message: "SAFETY CAR DEPLOYED", flag: null, lap: 31 },
      { date: "2026-09-26T12:04:22Z", category: "Flag", message: "CLEAR IN TRACK SECTOR 11", flag: "CLEAR", lap: 33 },
      { date: "2026-09-26T12:06:24Z", category: "Other", message: "LAPPED CARS MAY NOW OVERTAKE THE SAFETY CAR: 77", flag: null, lap: 34 },
      { date: "2026-09-26T12:09:15Z", category: "SafetyCar", message: "SAFETY CAR IN THIS LAP", flag: null, lap: 35 },
      { date: "2026-09-26T12:11:14Z", category: "Flag", message: "TRACK CLEAR", flag: "CLEAR", lap: 35 },
    ]);
    expect(periods).toEqual([{ kind: "sc", fromLap: 31, toLap: 35 }]);
  });

  it("does not reopen a period on its ending message", () => {
    const periods = safetyCarPeriods([
      { date: "2026-03-01T14:30:00Z", category: "SafetyCar", message: "SC DEPLOYED", flag: null, lap: 5 },
      { date: "2026-03-01T14:33:00Z", category: "SafetyCar", message: "SC ENDING", flag: null, lap: 8 },
      { date: "2026-03-01T14:34:00Z", category: "SafetyCar", message: "TRACK CLEAR", flag: null, lap: 9 },
    ]);
    expect(periods).toEqual([{ kind: "sc", fromLap: 5, toLap: 8 }]);
  });

  it("keeps a deployment that never reports a clear", () => {
    const periods = safetyCarPeriods([
      { date: "2026-03-01T14:30:00Z", category: "SafetyCar", message: "SAFETY CAR DEPLOYED", flag: "SC", lap: 12 },
    ]);
    expect(periods).toEqual([{ kind: "sc", fromLap: 12, toLap: null }]);
  });

  it("reads OpenF1's real wording, which carries no flag", () => {
    // Captured from Lusail 2026: the deployment and the end both arrive with
    // `flag: null`, so only the message text identifies them.
    const periods = safetyCarPeriods([
      {
        date: "2026-11-29T16:19:29Z",
        category: "SafetyCar",
        message: "VSC DEPLOYED",
        flag: null,
        lap: 11,
      },
      {
        date: "2026-11-29T16:20:03Z",
        category: "SafetyCar",
        message: "VSC ENDING",
        flag: null,
        lap: 12,
      },
    ]);
    expect(periods).toEqual([{ kind: "vsc", fromLap: 11, toLap: 12 }]);
  });

  it("ignores flags that are not safety cars", () => {
    const periods = safetyCarPeriods([
      { date: "2026-03-01T14:00:00Z", category: "Flag", message: "YELLOW IN SECTOR 2", flag: "YELLOW", lap: 4 },
      { date: "2026-03-01T14:01:00Z", category: "Flag", message: "GREEN", flag: "GREEN", lap: 5 },
    ]);
    expect(periods).toEqual([]);
  });
});

describe("priorFrom", () => {
  const summary = summariseConditions({ stints, pits, control, totalLaps: 57 });

  it("returns null with no history", () => {
    expect(priorFrom([])).toBeNull();
  });

  it("folds earlier runnings into measured odds", () => {
    const quiet = summariseConditions({
      stints: stints.slice(0, 2),
      pits: [],
      control: [],
      totalLaps: 57,
    });
    const prior = priorFrom([summary, quiet]);
    expect(prior).not.toBeNull();
    expect(prior?.races).toBe(2);
    // One of the two runnings had a safety car.
    expect(prior?.safetyCarRate).toBe(0.5);
    expect(prior?.pitLoss).toBe(21.5);
  });
});

describe("mode and note", () => {
  it("picks the most common stop count", () => {
    expect(mode([2, 3, 2, 1])).toBe(2);
    expect(mode([])).toBeNull();
  });

  it("writes the measured race in one line", () => {
    const note = conditionsNote(summariseConditions({ stints, pits, control, totalLaps: 57 }), "Test Park");
    expect(note).toContain("the field stopped 1 time");
    expect(note).toContain("first stops around lap 20");
    expect(note).toContain("pit lane 21.5s");
    expect(note).toContain("2 safety-car periods");
  });
});
