import { expect, test } from "vitest";

import { parseEnv } from "@/server/env";

test("accepts a PostgreSQL address", () => {
  const DATABASE_URL = "postgresql://user:pass@localhost:5432/db";

  expect(parseEnv({ DATABASE_URL })).toEqual({ DATABASE_URL });
});

test("names a missing setting", () => {
  expect(() => parseEnv({})).toThrow("DATABASE_URL must be a postgresql://");
});

test("does not repeat a wrong value in the error", () => {
  const parse = () =>
    parseEnv({ DATABASE_URL: "mysql://user:hunter2@host/db" });

  expect(parse).toThrow("DATABASE_URL");
  expect(parse).not.toThrow("hunter2");
});
