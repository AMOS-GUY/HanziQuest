import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { closePilotAccounts, PilotCloseRefused } from "@/features/operations/pilot";

describe("pilot close guards (D-087)", () => {
  it("refuses a production database before reading any account", async () => {
    let userQueries = 0;
    const fake = {
      $queryRaw: async () => [{ environment: "production" }],
      user: {
        findMany: async () => {
          userQueries += 1;
          return [];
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
