import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script without type declarations
import { addedLines, forbiddenFileName, scanLine } from "../../scripts/check-secrets.mjs";

// Fake secrets are assembled at run time so this file never contains one literally.
const join = (...parts: string[]) => parts.join("");
const chars = (n: number, c = "a1") => c.repeat(Math.ceil(n / c.length)).slice(0, n);

const rules = (line: string) => (scanLine(line) as { rule: string }[]).map((f) => f.rule);

describe("secret guard", () => {
  it("finds DashScope keys", () => {
    expect(rules(join("const k = '", "sk", "-", chars(32), "'"))).toContain("dashscope-key");
    expect(rules(join("sk", "-sp-", chars(40)))).toContain("dashscope-key");
  });

  it("finds any value assigned to a DASHSCOPE_ variable, including a URL", () => {
    expect(rules(join("DASHSCOPE", "_API_KEY=", chars(20)))).toContain("dashscope-assignment");
    expect(rules(join("DASHSCOPE", "_BASE_URL: https://", "host.test/v1"))).toContain(
      "dashscope-assignment",
    );
  });

  it("allows placeholders and empty values", () => {
    expect(rules(join("DASHSCOPE", "_API_KEY=REPLACE_ME"))).toEqual([]);
    expect(rules(join("DASHSCOPE", "_API_KEY="))).toEqual([]);
    expect(rules(join("DASHSCOPE", '_API_KEY=""'))).toEqual([]);
    expect(rules(join("DASHSCOPE", "_API_KEY=${", "DASHSCOPE_API_KEY}"))).toEqual([]);
    expect(rules(join("AUTH", "_SECRET=REPLACE_ME_with_a_long_random_value"))).toEqual([]);
  });

  it("finds Model Studio workspace endpoints", () => {
    const host = join("https://ws-", chars(16), ".cn-beijing.", "maas.aliyuncs.com/api/v1");
    expect(rules(host)).toContain("model-studio-workspace");
  });

  it("finds other credential formats", () => {
    expect(rules(join("LT", "AI", chars(20, "Ab3")))).toContain("alibaba-access-key");
    expect(rules(join("gh", "p_", chars(36, "Ab3")))).toContain("github-token");
    expect(rules(join("AK", "IA", chars(16, "AB3")))).toContain("aws-key");
    expect(rules(join("np", "g_", chars(16, "Ab3")))).toContain("neon-password");
    expect(rules(join("-----BEGIN ", "PRIVATE KEY-----"))).toContain("private-key");
    expect(rules(join("AUTH", "_SECRET=", chars(44, "Zx9+")))).toContain("auth-secret");
  });

  it("finds a password in a hosted database URL but not a local one", () => {
    const remote = join("postgresql://user:", chars(12), "@", "ep-x.eu-central-1.aws.neon.tech/db");
    expect(rules(remote)).toContain("remote-database-url");
    expect(rules("postgresql://hanziquest:hanziquest@localhost:5432/hanziquest")).toEqual([]);
    expect(rules("postgresql://hanziquest:hanziquest@db:5432/hanziquest")).toEqual([]);
  });

  it("ignores ordinary code", () => {
    expect(rules("const task = 'sk-short';")).toEqual([]);
    expect(rules("process.env.DASHSCOPE_API_KEY")).toEqual([]);
  });

  it("refuses secret file names but allows the example env files", () => {
    for (const name of [
      ".env",
      ".env.local",
      ".env.staging.local",
      "secrets.env",
      "a/b/key.pem",
      "id_rsa",
      ".local/dev-test-accounts.md",
    ])
      expect(forbiddenFileName(name), name).toBe(true);
    for (const name of [".env.example", ".env.staging.example", "src/env.ts", "docs/SECURITY.md"])
      expect(forbiddenFileName(name), name).toBe(false);
  });

  it("reads added lines and their numbers from a patch", () => {
    const patch = [
      "commit 0123456789abcdef",
      "diff --git a/x.txt b/x.txt",
      "--- a/x.txt",
      "+++ b/x.txt",
      "@@ -3,0 +4,2 @@",
      "+first",
      "+second",
      "diff --git a/gone.txt b/gone.txt",
      "--- a/gone.txt",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-removed",
    ].join("\n");
    expect(addedLines(patch)).toEqual([
      { file: "x.txt", line: 4, text: "first", commit: "0123456789ab" },
      { file: "x.txt", line: 5, text: "second", commit: "0123456789ab" },
    ]);
  });
});
