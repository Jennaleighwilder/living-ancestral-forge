import { defineConfig } from "@playwright/test";

// The desktop harness sets both flags; Node warns before every child unless the
// lower-priority flag is removed from the test process and its web server.
delete process.env.NO_COLOR;

export default defineConfig({
  testDir: "./e2e",
  use: {
    baseURL: "http://127.0.0.1:3100",
  },
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 3100",
    port: 3100,
    reuseExistingServer: !process.env.CI,
  },
});
