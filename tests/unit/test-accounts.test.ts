import { afterEach, describe, expect, it } from "vitest";
import {
  assertLocalDatabase,
  E2E_RUN_ID_PATTERN,
  isE2eTestEmail,
} from "@/features/operations/test-accounts";
import { uniqueEmail } from "../e2e/helpers";

const saved = process.env.E2E_RUN_ID;
afterEach(() => {
  if (saved === undefined) delete process.env.E2E_RUN_ID;
  else process.env.E2E_RUN_ID = saved;
});

describe("e2e test account addresses (D-103)", () => {
  it("every address the e2e helper makes is recognised, with or without a run id", () => {
    process.env.E2E_RUN_ID = "r0a1b2c3d";
    for (const label of ["desktop", "webkit-iphone", "a11y-admin-dark", "Odd Label!"])
      expect(isE2eTestEmail(uniqueEmail(label)), label).toBe(true);
    expect(uniqueEmail("desktop")).toMatch(/^e2e-r0a1b2c3d-desktop-/);
    delete process.env.E2E_RUN_ID;
    expect(isE2eTestEmail(uniqueEmail("mobile"))).toBe(true);
  });

  it("recognises addresses from before run ids", () => {
    expect(isE2eTestEmail("e2e-desktop-1764000000000-123456@hanziquest.test")).toBe(true);
  });

  it("never matches real or hand-made accounts", () => {
    for (const email of [
      "admin@hanziquest.test",
      "mei.learner@hanziquest.test",
      "anesu.devtest@example.test",
      "audit-learner-1795693511@hanziquest.test",
      "e2e-desktop-1764000000000-1@example.test",
      "e2e-desktop-1764000000000-1@hanziquest.test.evil.com",
      "E2E-desktop-1764000000000-1@hanziquest.test",
      "e2e-desktop-176400000000-1@hanziquest.test",
      "someone+e2e-desktop-1764000000000-1@hanziquest.test",
      "staging-check-r1-admin@example.test",
    ])
      expect(isE2eTestEmail(email), email).toBe(false);
  });

  it("run ids are r plus 8 hex digits", () => {
    expect(E2E_RUN_ID_PATTERN.test("r0a1b2c3d")).toBe(true);
    expect(E2E_RUN_ID_PATTERN.test("r0a1b2c3%")).toBe(false);
    expect(E2E_RUN_ID_PATTERN.test("")).toBe(false);
  });

  it("refuses anything but a local database URL", () => {
    expect(() => assertLocalDatabase("postgresql://u:p@localhost:5433/hq")).not.toThrow();
    expect(() => assertLocalDatabase("postgresql://u:p@ep-x.neon.tech/hq")).toThrow(/local/);
    expect(() => assertLocalDatabase(undefined)).toThrow(/local/);
  });
});
