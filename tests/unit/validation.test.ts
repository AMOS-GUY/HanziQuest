import { describe, expect, it } from "vitest";
import { loginSchema, registerSchema, registrationConfirmationErrors } from "@/lib/validation/auth";
import { MINIMUM_AGE } from "@/features/legal/age";
import { safeRedirectPath } from "@/lib/utilities/safe-redirect";
import { parsePage, pageCount } from "@/lib/utilities/pagination";

describe("registerSchema", () => {
  it("normalises email to lowercase and trims the name", () => {
    const parsed = registerSchema.parse({
      displayName: "  Mei  ",
      email: "  Mei@Example.COM ",
      password: "a-long-password",
    });
    expect(parsed.email).toBe("mei@example.com");
    expect(parsed.displayName).toBe("Mei");
  });

  it("rejects short passwords, bad emails and empty names", () => {
    const result = registerSchema.safeParse({ displayName: " ", email: "nope", password: "short" });
    expect(result.success).toBe(false);
    const fields = result.error!.issues.map((i) => i.path[0]);
    expect(fields).toEqual(expect.arrayContaining(["displayName", "email", "password"]));
  });

  it("rejects passwords longer than 128 characters", () => {
    expect(
      registerSchema.safeParse({ displayName: "A", email: "a@b.co", password: "x".repeat(129) })
        .success,
    ).toBe(false);
  });
});

describe("loginSchema", () => {
  it("does not reveal password policy on sign-in", () => {
    expect(loginSchema.safeParse({ email: "a@b.co", password: "x" }).success).toBe(true);
  });
});

describe("safeRedirectPath", () => {
  it.each([
    ["/admin", "/admin"],
    ["/learn?x=1", "/learn?x=1"],
    ["https://evil.example", "/home"],
    ["//evil.example", "/home"],
    ["/\\evil.example", "/home"],
    ["javascript:alert(1)", "/home"],
    ["/ok\r\nSet-Cookie: x", "/home"],
    [undefined, "/home"],
  ])("%s → %s", (input, expected) => {
    expect(safeRedirectPath(input)).toBe(expected);
  });
});

describe("pagination", () => {
  it("parses and clamps page numbers", () => {
    expect(parsePage(undefined)).toBe(1);
    expect(parsePage("3")).toBe(3);
    expect(parsePage("-2")).toBe(1);
    expect(parsePage("abc")).toBe(1);
    expect(parsePage("999999999")).toBe(10_000);
    expect(parsePage(["2", "5"])).toBe(2);
  });

  it("computes page counts", () => {
    expect(pageCount(0)).toBe(1);
    expect(pageCount(25)).toBe(1);
    expect(pageCount(26)).toBe(2);
  });
});

describe("registration confirmations (O-4 minimum age, beta terms)", () => {
  const base = { displayName: "Mei", email: "mei@example.test", password: "a-long-password" };

  it("sets the minimum age at 16", () => {
    expect(MINIMUM_AGE).toBe(16);
  });

  it("accepts an eligible registration that confirms the age and the terms", () => {
    expect(
      registrationConfirmationErrors({ ...base, confirmAge: true, acceptTerms: true }),
    ).toBeNull();
  });

  it("refuses a registration that doesn't confirm the minimum age", () => {
    for (const confirmAge of [false, undefined, "true", 1, null]) {
      const errors = registrationConfirmationErrors({ ...base, confirmAge, acceptTerms: true });
      expect(errors?.confirmAge).toEqual(["You must be at least 16 to join HanziQuest"]);
      expect(errors?.acceptTerms).toBeUndefined();
    }
  });

  it("refuses a registration that doesn't accept the terms, even with the age confirmed", () => {
    const errors = registrationConfirmationErrors({ ...base, confirmAge: true });
    expect(errors?.acceptTerms).toEqual(["Please accept the beta terms and privacy notice"]);
    expect(errors?.confirmAge).toBeUndefined();
  });

  it("reports both when neither is confirmed", () => {
    expect(Object.keys(registrationConfirmationErrors(base) ?? {}).sort()).toEqual([
      "acceptTerms",
      "confirmAge",
    ]);
  });
});
