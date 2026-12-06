import { expect, test } from "@playwright/test";

import {
  pythonProducedBundle,
  pythonProducedEvidenceEnvelope,
  pythonProducedEvents,
} from "../src/lib/schemas/fixtures";

const runId = pythonProducedEvents[0].run_id;
test("reconnect resumes from the exact verified cursor and seals the same chain", async ({ page }) => {
  let eventCalls = 0;
  let cursorObserved = false;
  await page.route("**/api/runs", async (route) => {
    await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ run_id: runId, request_digest: runId.slice(7), status: "COMPUTING" }) });
  });
  await page.route(`**/api/runs/${runId}/events*`, async (route) => {
    eventCalls += 1;
    const url = new URL(route.request().url());
    if (eventCalls === 1) {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          events: pythonProducedEvents.slice(0, 3),
          status: "COMPUTING",
          cursor: { seq: 2, head: pythonProducedEvents[2].event_hash },
        }),
      });
      return;
    }
    if (eventCalls === 2) {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "temporary transport interruption" }),
      });
      return;
    }
    cursorObserved = url.searchParams.get("seq") === "2"
      && url.searchParams.get("head") === pythonProducedEvents[2].event_hash;
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        events: pythonProducedEvents.slice(3),
        status: "SEALED",
        cursor: { seq: pythonProducedEvents.length - 1, head: pythonProducedEvents.at(-1)!.event_hash },
      }),
    });
  });
  await page.route(`**/api/runs/${runId}/bundle*`, async (route) => {
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(pythonProducedBundle) });
  });
  await page.route(`**/api/runs/${runId}/evidence`, async (route) => {
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(pythonProducedEvidenceEnvelope) });
  });

  await page.goto("/");
  await page.getByRole("textbox", { name: "Seed key" }).fill("33");
  await page.getByRole("button", { name: "Feed the room" }).click();
  await expect(page.getByRole("status", { name: "Execution mode" })).toHaveText(/COMPUTED LIVE/, { timeout: 15_000 });
  expect(cursorObserved).toBe(true);
  expect(eventCalls).toBeGreaterThanOrEqual(3);
  await expect(page.getByText("132 chain-verified events")).toBeVisible();
});

test("a conflicting returned cursor freezes and rejects the verified prefix", async ({ page }) => {
  await page.route("**/api/runs", async (route) => {
    await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ run_id: runId, request_digest: runId.slice(7), status: "COMPUTING" }) });
  });
  await page.route(`**/api/runs/${runId}/events*`, async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        events: pythonProducedEvents.slice(0, 3),
        status: "COMPUTING",
        cursor: { seq: 2, head: "f".repeat(64) },
      }),
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Feed the room" }).click();
  await expect(page.getByRole("status", { name: "Run evidence state" })).toHaveText(/REJECTED/);
  await expect(page.locator(".rejection-notice")).toContainText("returned cursor");
  await expect(page.getByText("3 chain-verified events")).toBeVisible();
});

test("an unknown worker event preserves its verified prefix and accessible raw record", async ({ page }) => {
  const unknown = { ...pythonProducedEvents[1], event_type: "future.unknown_event" };
  await page.route("**/api/runs", async (route) => {
    await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ run_id: runId, request_digest: runId.slice(7), status: "COMPUTING" }) });
  });
  await page.route(`**/api/runs/${runId}/events*`, async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        events: [pythonProducedEvents[0]],
        rejectedRaw: unknown,
        status: "FAILED",
        error: "event failed the Phase A schema",
        cursor: { seq: 0, head: pythonProducedEvents[0].event_hash },
      }),
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Feed the room" }).click();
  await expect(page.getByRole("alert", { name: "Rejected raw event" })).toContainText("future.unknown_event");
  await expect(page.getByText("1 chain-verified events")).toBeVisible();
});

test("a corrupted event rejects the live projection and preserves the rejected raw record", async ({ page }) => {
  const corrupt = { ...pythonProducedEvents[0], event_hash: "0".repeat(64) };
  await page.route("**/api/runs", async (route) => {
    await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ run_id: runId, request_digest: runId.slice(7), status: "COMPUTING" }) });
  });
  await page.route(`**/api/runs/${runId}/events*`, async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ events: [corrupt], status: "SEALED", cursor: { seq: 0, head: corrupt.event_hash } }),
    });
  });

  await page.goto("/");
  await page.getByRole("textbox", { name: "Seed key" }).fill("33");
  await page.getByRole("button", { name: "Feed the room" }).click();
  await expect(page.getByRole("status", { name: "Run evidence state" })).toHaveText(/REJECTED/);
  await expect(page.locator(".rejection-notice")).toContainText("hash does not match");
  await expect(page.getByText("Raw rejected event")).toBeVisible();
  await expect(page.getByText(/\"event_hash\": \"000000/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Request a research walkthrough" })).toHaveCount(0);
});
