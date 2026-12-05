import { describe, expect, it } from "vitest";
import { assertDisposableTestDatabase } from "../integration/global-setup";

describe("integration test database guard", () => {
  it("accepts only a local database whose name contains test", () => {
    expect(
      assertDisposableTestDatabase("postgresql://u:p@localhost:5433/hanziquest_test").dbName,
    ).toBe("hanziquest_test");
    expect(() => assertDisposableTestDatabase(undefined)).toThrow(/not set/);
    expect(() => assertDisposableTestDatabase("postgresql://u:p@db.example.com/x_test")).toThrow(
      /local/,
    );
    expect(() => assertDisposableTestDatabase("postgresql://u:p@localhost/hanziquest")).toThrow(
      /test/,
    );
  });

  it("refuses names that are not plain identifiers, since it drops the database", () => {
    expect(() =>
      assertDisposableTestDatabase('postgresql://u:p@localhost/x_test"; DROP DATABASE y; --'),
    ).toThrow(/identifier|letters/);
  });
});
