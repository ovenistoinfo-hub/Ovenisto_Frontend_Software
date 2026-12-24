import { describe, expect, it } from "vitest";
import { formatMinutes } from "./formatMinutes";

describe("formatMinutes", () => {
  it("uses minutes, then hours, then days", () => {
    expect([0, 59, 60, 190, 1439, 1440, 60934].map(formatMinutes)).toEqual(["0m", "59m", "1h 0m", "3h 10m", "23h 59m", "1d", "42d"]);
  });
});
