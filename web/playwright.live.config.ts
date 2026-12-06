import { defineConfig } from "@playwright/test";

delete process.env.NO_COLOR;

const baseURL = process.env.DEPLOYED_BASE_URL;
const oidcToken = process.env.VERCEL_OIDC_TOKEN;

if (!baseURL) throw new TypeError("DEPLOYED_BASE_URL is required for the live Murder verification");
if (!oidcToken) throw new TypeError("VERCEL_OIDC_TOKEN is required for the protected live deployment");

export default defineConfig({
  testDir: "./live-e2e",
  workers: 1,
  timeout: 12 * 60_000,
  expect: { timeout: 60_000 },
  reporter: "line",
  use: {
    baseURL,
    acceptDownloads: true,
    extraHTTPHeaders: {
      "x-vercel-trusted-oidc-idp-token": oidcToken,
    },
    // Protected-deployment credentials must never be persisted in browser traces.
    trace: "off",
  },
});
