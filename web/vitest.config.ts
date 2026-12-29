import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Vitest does not read .env by itself. Real environment variables win over it.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    // Password hashing and the database can be slow on a busy computer. A test
    // that is stopped halfway leaves its records behind.
    testTimeout: 30_000,
  },
});
