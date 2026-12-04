import { describe, expect, it } from "vitest";
import { mergeStartingGrid } from "./predict";

/**
 * Synthetic grid rows only: the merge is the rule that keeps a data gap from
 * becoming a back-row handicap, so it is provable without a network.
 */

const idByCode = new Map([
  ["CAM", "cameron"],
  ["HUL", "hulkenberg"],
  ["SAI", "sainz"],
]);

const qualiRow = (driverId: string, position: number) => ({
  Driver: { driverId },
  position: String(position),
});

describe("starting grid merge", () => {
  it("fills a driver the official grid is missing from qualifying order", () => {
    const grid = mergeStartingGrid(
      [
        { code: "HUL", position: 16 },
        { code: "SAI", position: 17 },
      ],
      [qualiRow("cameron", 15), qualiRow("hulkenberg", 16), qualiRow("sainz", 17)],
      idByCode,
    );

    expect(grid.get("cameron")).toBe(15);
    expect(grid.get("hulkenberg")).toBe(16);
    expect(grid.get("sainz")).toBe(17);
  });

  it("keeps the official post-penalty slot for every driver it does carry", () => {
    const grid = mergeStartingGrid(
      [{ code: "CAM", position: 18 }],
      [qualiRow("cameron", 15)],
      idByCode,
    );

    expect(grid.get("cameron")).toBe(18);
  });

  it("leaves a driver absent from both sources unscored rather than guessing", () => {
    const grid = mergeStartingGrid([{ code: "CAM", position: 10 }], [], idByCode);

    expect(grid.has("hulkenberg")).toBe(false);
    expect(grid.get("cameron")).toBe(10);
  });
});
