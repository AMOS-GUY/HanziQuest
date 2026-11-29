import { describe, expect, it } from "vitest";
import { describeError, runExitCode } from "../../scripts/local-ci-outcome";

describe("local CI outcome", () => {
  it("never reports an empty error: pg's ECONNREFUSED AggregateError has no message", () => {
    const refused = Object.assign(
      new AggregateError(
        [
          new Error("connect ECONNREFUSED ::1:5433"),
          new Error("connect ECONNREFUSED 127.0.0.1:5433"),
        ],
        "",
      ),
      { code: "ECONNREFUSED" },
    );
    const text = describeError(refused);
    expect(text).toContain("ECONNREFUSED");
    expect(text).toContain("127.0.0.1:5433");
    expect(text).toContain("npm run db:local");
  });

  it("describes ordinary errors, odd values and nameless errors", () => {
    expect(describeError(new Error("--fresh needs a clean working tree"))).toBe(
      "--fresh needs a clean working tree",
    );
    expect(describeError("boom")).toBe("boom");
    expect(describeError("")).toBe("Unknown error");
    expect(describeError(new Error(""))).toBe("Error");
  });

  it("fails on any runner error, even one with an empty message", () => {
    expect(runExitCode([], "")).toBe(1);
    expect(runExitCode([{ status: "PASS" }], "Unknown error")).toBe(1);
  });

  it("fails when no step ran, or a required step failed; advisory failures don't count", () => {
    expect(runExitCode([], undefined)).toBe(1);
    expect(runExitCode([{ status: "PASS" }, { status: "FAIL" }], undefined)).toBe(1);
    expect(runExitCode([{ status: "PASS" }, { status: "FAIL", advisory: true }], undefined)).toBe(
      0,
    );
    expect(
      runExitCode([{ status: "PASS" }, { status: "BLOCKED" }, { status: "NOT RUN" }], undefined),
    ).toBe(0);
  });
});
