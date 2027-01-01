import { defineConfig, devices } from "@playwright/test";

const isCI = Boolean(process.env.CI);

// Not the usual 3000 and 8080, so your own servers can keep running.
const webUrl = "http://localhost:3100";
const engineUrl = "http://localhost:8180";

// Tests the web app and the engine together. It starts both, with their own
// ports and folders. Only the database is shared with your own servers.
export default defineConfig({
  testDir: "e2e",
  forbidOnly: isCI,
  // The development server builds each page on its first visit, which can take
  // much longer than the usual 5 seconds. A passing test never waits for this.
  timeout: 90_000,
  expect: { timeout: 30_000 },
  use: { baseURL: webUrl, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: devices["Desktop Chrome"] },
    { name: "phone", use: devices["Pixel 7"] },
  ],
  webServer: [
    {
      command: "cargo run --locked",
      cwd: "../engine",
      url: `${engineUrl}/health`,
      env: {
        PORT: new URL(engineUrl).port,
        WEB_ORIGIN: webUrl,
        // Never the bucket that engine/.env may name.
        STORAGE_BACKEND: "local",
        // e2e/database.ts removes files from here.
        STORAGE_LOCAL_PATH: "data/e2e",
      },
      // The first build takes minutes.
      timeout: 10 * 60_000,
    },
    {
      command: `npm run ${isCI ? "start" : "dev"} -- --port ${new URL(webUrl).port}`,
      url: webUrl,
      env: {
        BETTER_AUTH_URL: webUrl,
        ENGINE_URL: engineUrl,
        // Next.js allows one development server for each build folder.
        ...(!isCI && { NEXT_DIST_DIR: ".next/e2e" }),
      },
      timeout: 3 * 60_000,
    },
  ],
});
