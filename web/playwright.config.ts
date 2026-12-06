import { defineConfig } from "@playwright/test";

// The desktop harness sets both flags; Node warns before every child unless the
// lower-priority flag is removed from the test process and its web server.
delete process.env.NO_COLOR;

export default defineConfig({
  testDir: "./e2e",
  // The development authority is intentionally process-local. Serial browser
  // execution keeps one signed ledger deterministic instead of racing it from
  // independent workers; production uses the durable Helix store.
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:3100",
  },
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 3100",
    env: {
      ...process.env,
      MURDER_E2E_MODE: "1",
    },
    port: 3100,
    reuseExistingServer: !process.env.CI,
  },
});
