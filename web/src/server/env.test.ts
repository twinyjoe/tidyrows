import { expect, test } from "vitest";

import { parseEnv } from "@/server/env";

const valid = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:3000",
  ENGINE_URL: "http://localhost:8080",
};

test("accepts valid settings", () => {
  expect(parseEnv(valid)).toEqual(valid);
});

test("names every missing setting", () => {
  for (const name of Object.keys(valid)) {
    expect(() => parseEnv({ ...valid, [name]: undefined })).toThrow(name);
  }
});

test("does not repeat wrong values in the error", () => {
  const parse = () =>
    parseEnv({
      ...valid,
      DATABASE_URL: "mysql://user:hunter2@host/db",
      BETTER_AUTH_SECRET: "short-secret",
    });

  expect(parse).toThrow(/DATABASE_URL.*BETTER_AUTH_SECRET/);
  expect(parse).not.toThrow(/hunter2|short-secret/);
});
