import { defineConfig, devices } from "@playwright/test";

const isCI = Boolean(process.env.CI);

// Tests the web app and the engine together. Locally it uses the two servers
// that are already running, or starts them.
export default defineConfig({
  testDir: "e2e",
  forbidOnly: isCI,
  // The development server builds each page on its first visit, which can take
  // much longer than the usual 5 seconds. A passing test never waits for this.
  timeout: 90_000,
  expect: { timeout: 30_000 },
  use: { baseURL: "http://localhost:3000", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: devices["Desktop Chrome"] },
    { name: "phone", use: devices["Pixel 7"] },
  ],
  webServer: [
    {
      command: "cargo run --locked",
      cwd: "../engine",
      url: "http://localhost:8080/health",
      reuseExistingServer: !isCI,
      // The first build takes minutes.
      timeout: 10 * 60_000,
    },
    {
      command: isCI ? "npm run start" : "npm run dev",
      url: "http://localhost:3000",
      reuseExistingServer: !isCI,
      timeout: 3 * 60_000,
    },
  ],
});
