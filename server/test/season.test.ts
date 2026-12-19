import { describe, expect, it } from "vitest";
import { timeOfYear } from "../src/season";

const at = (iso: string) => new Date(iso);

describe("timeOfYear", () => {
  it("knows Black Friday week (the day after the fourth Thursday of November)", () => {
    expect(timeOfYear("US", at("2026-11-27T15:00:00Z")).season?.name).toBe("Black Friday and Cyber Monday");
    expect(timeOfYear("GB", at("2026-11-30T12:00:00Z")).season?.name).toBe("Black Friday and Cyber Monday");
    expect(timeOfYear("GB", at("2026-11-10T12:00:00Z")).season).toBeUndefined();
  });

  it("knows the run-up to Christmas, with British and American words", () => {
    const gb = timeOfYear("GB", at("2026-12-19T00:30:00Z"));
    expect(gb.today).toBe("Saturday 19 December");
    expect(gb.season?.name).toBe("the run-up to Christmas");
    expect(gb.season?.detail).toContain("parcels");
    const us = timeOfYear("US", at("2026-12-19T15:00:00Z"));
    expect(us.today).toBe("Saturday, December 19");
    expect(us.season?.detail).toContain("packages");
  });

  it("uses the caller's own time zone for the date", () => {
    // 03:00 UTC on 1 January is still 31 December in New York.
    expect(timeOfYear("US", at("2027-01-01T03:00:00Z")).season?.name).toBe("the after-Christmas sales");
    expect(timeOfYear("GB", at("2027-01-01T03:00:00Z")).season?.name).toBe("the January sales");
  });

  it("knows Boxing Day and Valentine's Day, and is quiet the rest of the year", () => {
    expect(timeOfYear("GB", at("2026-12-27T12:00:00Z")).season?.name).toBe("the Boxing Day sales");
    expect(timeOfYear("GB", at("2027-02-10T12:00:00Z")).season?.name).toBe("Valentine's Day");
    expect(timeOfYear("GB", at("2027-07-01T12:00:00Z"))).toEqual({ today: "Thursday 1 July" });
  });
});
