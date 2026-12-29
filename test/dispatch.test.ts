import { describe, expect, it } from "vitest";
import { nextDispatchDate } from "../src/lib/dispatch";

const XMAS = [
  "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28",
  "2026-12-31", "2027-01-01", "2027-01-02",
];

describe("nextDispatchDate (Part 2)", () => {
  it("same day when approved on a weekday morning (winter, GMT)", () => {
    expect(nextDispatchDate(new Date("2027-01-11T09:00:00Z"))).toBe("2027-01-11");
  });
  it("next day when approved in the afternoon", () => {
    expect(nextDispatchDate(new Date("2027-01-11T12:30:00Z"))).toBe("2027-01-12");
  });
  it("Friday afternoon goes out on Monday", () => {
    expect(nextDispatchDate(new Date("2027-01-15T13:00:00Z"))).toBe("2027-01-18");
  });
  it("weekend approvals go out on Monday", () => {
    expect(nextDispatchDate(new Date("2027-01-16T09:00:00Z"))).toBe("2027-01-18");
  });
  it("skips closure dates", () => {
    expect(nextDispatchDate(new Date("2026-12-22T13:00:00Z"), XMAS)).toBe("2026-12-29");
  });
  it("treats exactly noon GMT as next dispatch day", () => {
    expect(nextDispatchDate(new Date("2027-01-11T11:59:59.999Z"))).toBe("2027-01-11");
    expect(nextDispatchDate(new Date("2027-01-11T12:00:00Z"))).toBe("2027-01-12");
  });

  it("applies the BST cutoff at 11:00 UTC", () => {
    expect(nextDispatchDate(new Date("2027-07-12T10:59:59.999Z"))).toBe("2027-07-12");
    expect(nextDispatchDate(new Date("2027-07-12T11:00:00Z"))).toBe("2027-07-13");
  });

  it("uses the London date when UTC is still on the previous day", () => {
    expect(nextDispatchDate(new Date("2027-07-11T23:30:00Z"))).toBe("2027-07-12");
    expect(nextDispatchDate(new Date("2027-07-11T23:30:00Z"), ["2027-07-12"])).toBe("2027-07-13");
  });

  it("skips a closure even when approval is before noon", () => {
    expect(nextDispatchDate(new Date("2027-01-15T09:00:00Z"), ["2027-01-15", "2027-01-18"])).toBe("2027-01-19");
  });

  it("handles the spring daylight-saving weekend", () => {
    expect(nextDispatchDate(new Date("2027-03-26T12:00:00Z"))).toBe("2027-03-29");
    expect(nextDispatchDate(new Date("2027-03-29T11:00:00Z"))).toBe("2027-03-30");
  });

  it("handles the autumn daylight-saving weekend", () => {
    expect(nextDispatchDate(new Date("2027-10-29T11:00:00Z"))).toBe("2027-11-01");
    expect(nextDispatchDate(new Date("2027-11-01T11:00:00Z"))).toBe("2027-11-01");
  });

  it("skips closures spanning the new year", () => {
    expect(nextDispatchDate(new Date("2026-12-30T13:00:00Z"), XMAS)).toBe("2027-01-04");
  });
});
