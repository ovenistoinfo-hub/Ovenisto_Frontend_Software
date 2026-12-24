import { expect, it } from "vitest";
import { passwordProblem } from "./password";

it("wants 8 characters typed the same way twice", () => {
  expect(passwordProblem("1234567", "1234567")).toMatch(/8 characters/);
  expect(passwordProblem("12345678", "12345679")).toMatch(/match/);
  expect(passwordProblem("12345678", "12345678")).toBeNull();
});
