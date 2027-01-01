import { generateKeyPairSync } from "node:crypto";
import { expect, test } from "vitest";

import { parseEnv } from "@/server/env";

function base64Key(type: "ed25519" | "x25519") {
  // The two calls are the same, but the types want a fixed name in each.
  const { privateKey } =
    type === "ed25519"
      ? generateKeyPairSync("ed25519")
      : generateKeyPairSync("x25519");
  return privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
}

const valid = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:3000",
  ENGINE_URL: "http://localhost:8080",
  ENGINE_TOKEN_PRIVATE_KEY: base64Key("ed25519"),
};

test("accepts valid settings", () => {
  const { ENGINE_TOKEN_PRIVATE_KEY, ...others } = parseEnv(valid);
  expect(others).toEqual({
    ...valid,
    EMAIL_LOGIN: "on",
    ENGINE_TOKEN_PRIVATE_KEY: undefined,
  });
  expect(ENGINE_TOKEN_PRIVATE_KEY.asymmetricKeyType).toBe("ed25519");
});

test("names every missing setting", () => {
  for (const name of Object.keys(valid)) {
    expect(() => parseEnv({ ...valid, [name]: undefined })).toThrow(name);
  }
});

test("accepts only an Ed25519 private key", () => {
  for (const key of ["", "replace-me", base64Key("x25519")]) {
    const parse = () => parseEnv({ ...valid, ENGINE_TOKEN_PRIVATE_KEY: key });
    expect(parse).toThrow("ENGINE_TOKEN_PRIVATE_KEY must be an Ed25519");
  }
});

test("does not repeat wrong values in the error", () => {
  const parse = () =>
    parseEnv({
      ...valid,
      DATABASE_URL: "mysql://user:hunter2@host/db",
      BETTER_AUTH_SECRET: "short-secret",
      ENGINE_TOKEN_PRIVATE_KEY: "broken-key",
    });

  expect(parse).toThrow(/DATABASE_URL.*BETTER_AUTH_SECRET/);
  expect(parse).not.toThrow(/hunter2|short-secret|broken-key/);
});

test("the secret of the daily cleanup is optional, but never short", () => {
  expect(parseEnv(valid).CRON_SECRET).toBeUndefined();
  for (const CRON_SECRET of ["", "easy-to-guess"]) {
    expect(() => parseEnv({ ...valid, CRON_SECRET })).toThrow(
      "CRON_SECRET is too short",
    );
  }
});

test("needs both keys of a login provider, or neither", () => {
  const onlyId = { ...valid, GITHUB_CLIENT_ID: "some-id" };
  expect(() => parseEnv(onlyId)).toThrow("GITHUB_CLIENT_SECRET is missing");

  const onlySecret = { ...valid, GOOGLE_CLIENT_SECRET: "some-secret" };
  expect(() => parseEnv(onlySecret)).toThrow("GOOGLE_CLIENT_ID is missing");
  expect(() => parseEnv(onlySecret)).not.toThrow("some-secret");

  const both = { ...onlyId, GITHUB_CLIENT_SECRET: "some-secret" };
  expect(parseEnv(both).GITHUB_CLIENT_ID).toBe("some-id");
});

test("the email login can be off only when there is another way in", () => {
  const off = { ...valid, EMAIL_LOGIN: "off" };
  expect(() => parseEnv(off)).toThrow("EMAIL_LOGIN can be off only with");
  const keys = { GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "some-secret" };
  expect(parseEnv({ ...off, ...keys }).EMAIL_LOGIN).toBe("off");
  // A typing mistake must not leave it on by accident.
  expect(() => parseEnv({ ...valid, EMAIL_LOGIN: "Off" })).toThrow(
    "EMAIL_LOGIN must be on or off",
  );
});
