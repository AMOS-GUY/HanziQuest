import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { closePilotAccounts, PilotCloseRefused } from "@/features/operations/pilot";

describe("pilot close guards (D-087, D-088)", () => {
  it.each([
    ["production", [{ environment: "production" }]],
    ["unmarked", []],
    ["unknown", [{ environment: "qa" }]],
  ])("refuses a %s database before reading any account", async (_, marker) => {
    let userQueries = 0;
    const fake = {
      $queryRaw: async () => marker,
      user: {
        findMany: async () => {
          userQueries += 1;
          return [];
        },
        count: async () => {
          userQueries += 1;
          return 0;
        },
      },
    } as unknown as PrismaClient;
    await expect(
      closePilotAccounts(fake, { endedOn: new Date("2026-01-01T00:00:00Z"), apply: true }),
    ).rejects.toBeInstanceOf(PilotCloseRefused);
    expect(userQueries).toBe(0);
  });

  it("refuses an invalid end date", async () => {
    await expect(
      closePilotAccounts({} as PrismaClient, { endedOn: new Date("nope"), apply: false }),
    ).rejects.toBeInstanceOf(PilotCloseRefused);
  });
});
