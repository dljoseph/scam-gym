import { describe, expect, it } from "vitest";
import { isDiallable } from "../src/dial";

describe("which numbers Call me may ring", () => {
  it("rings US and Canadian numbers", () => {
    for (const n of ["+12125550123", "+14155550123", "+16475550123", "+16045550123", "+12025550199"]) expect(isDiallable(n)).toBe(true);
  });

  it("refuses +1 numbers in the Caribbean, the Atlantic and US territories (the toll-fraud route)", () => {
    for (const n of ["+18765550123", "+18095550123", "+12425550123", "+14415550123", "+16495550123", "+17875550123", "+16715550123"]) {
      expect(isDiallable(n)).toBe(false);
    }
  });

  it("refuses +1 toll-free, premium-rate and service numbers, and malformed ones", () => {
    for (const n of ["+18005550123", "+19005550123", "+15005550123", "+14115550123", "+12121550123", "+1212555012", "+121255501234"]) {
      expect(isDiallable(n)).toBe(false);
    }
  });

  it("rings UK mobiles and landlines only", () => {
    for (const n of ["+447700900123", "+447911123456", "+442079460000", "+441632960000", "+443001234567"]) expect(isDiallable(n)).toBe(true);
    for (const n of ["+449098790000", "+448712345678", "+447012345678", "+447612345678", "+44770090012"]) expect(isDiallable(n)).toBe(false);
  });
});
