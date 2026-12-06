import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";

import { MURDER_ROOMS as ROOMS } from "./murder-journey";

async function installMirrorPresealEngine(page: Page): Promise<void> {
  await page.route("**/api/mirror/reflections", async (route) => {
    const request = route.request().postDataJSON() as {
      runId: string;
      eventChainHead: string;
    };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      json: {
        schema: "chimera_foundry.mirror_reflection_batch/v1",
        runId: request.runId,
        eventChainHead: request.eventChainHead,
        batchDigest: `sha256:${"a".repeat(64)}`,
        reflections: Array.from({ length: 7 }, (_, index) => ({
          room: index + 1,
          openingQuote: `Room ${index + 1} exact observation`,
          surfaceTruth: "The observation remains bound to the human statement.",
          sensoryMetaphor: "A separate mirror beside the verified ledger.",
          hiddenCost: "Conflating reflection with proof would corrupt both.",
          riskIfUnchanged: "The handoff would lose its declared evidence boundary.",
        })),
      },
    });
  });
  const bytes = Buffer.from("sealed mirror preseal fixture", "utf8");
  const digest = createHash("sha256").update(bytes).digest("hex");
  await page.route("**/api/mirror_runtime", async (route) => {
    await route.fulfill({
      status: 200,
      body: bytes,
      headers: {
        "content-type": "application/vnd.wrentech.wren-gift-part",
        "content-disposition": "attachment; filename=\"mirror-e2e.wren-gift\"",
        "x-wren-gift-part-index": "0",
        "x-wren-gift-part-count": "1",
        "x-wren-gift-total-bytes": String(bytes.byteLength),
        "x-wren-gift-part-sha256": `sha256:${digest}`,
        "x-wren-gift-sha256": `sha256:${digest}`,
        "x-wren-gift-root": `sha256:${"b".repeat(64)}`,
        "x-mirror-dossier-sha256": `sha256:${"c".repeat(64)}`,
      },
    });
  });
}

async function bindMirrorAnswer(page: Page, numeral: string, room: number): Promise<void> {
  const transition = page.getByRole("region", { name: "Room unlock transition" });
  await expect(transition).toBeVisible();
  const authorize = transition.getByRole("button", { name: "Authorize Mirror observation capture" });
  if (await authorize.count()) await authorize.click();
  await transition.getByLabel(`Room ${numeral} Mirror answer`).fill(
    `Room ${room} records a deliberate human observation that stays separate from the verified Forge verdict and its signed evidence chain.`,
  );
  await transition.getByRole("button", { name: `Bind this answer to Room ${numeral}` }).click();
  await expect(transition.getByText("BOUND IN THIS SESSION", { exact: true })).toBeVisible();
  const skip = transition.getByRole("button", { name: "Skip authored cue" });
  if (await skip.isVisible()) await skip.click();
  const enter = transition.getByRole("button", { name: "Enter verified room" });
  await expect(enter).toBeVisible();
  await enter.click();
  await page.getByRole("tab", { name: "Room" }).click();
}

test("a clean browser carries six signed rooms to the Gate 33 Conductor", async ({ page }) => {
  await installMirrorPresealEngine(page);
  await page.goto("/");

  await expect(page.getByRole("status", { name: "Execution mode" }))
    .toHaveText(/VERIFIED SEED-33 REPLAY/u);
  await expect(page.getByRole("region", { name: "Murder room I: Commission" }))
    .toBeVisible();
  await expect(page.getByText("Murder commission failed", { exact: false })).toHaveCount(0);

  for (const [index, room] of ROOMS.entries()) {
    const region = page.getByRole("region", { name: `Murder room ${room.numeral}: ${room.name}` });
    await expect(region).toBeVisible();
    await region.getByRole("button", { name: "Wind the 33-voice cylinder" }).click();
    for (const label of room.labels) {
      await region.getByRole("button", { name: `Turn tumbler ${label}` }).click();
    }
    const [response] = await Promise.all([
      page.waitForResponse((candidate) => candidate.url().endsWith("/attempts") && candidate.request().method() === "POST"),
      region.getByRole("button", { name: `Submit Room ${room.numeral} alignment` }).click(),
    ]);
    expect(response.status()).toBe(200);
    const body = await response.json() as {
      receipt: { room: number; outcome: string; receipt_id: string; signature: string };
    };
    expect(body.receipt).toMatchObject({ room: index + 1, outcome: "ADMITTED" });
    expect(body.receipt.receipt_id).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(body.receipt.signature).toMatch(/^[0-9a-f]{128}$/u);
    await expect(page.getByRole("region", { name: `Admitted Murder room ${room.numeral}: ${room.name}` }))
      .toBeVisible();
    await page.getByRole("region", { name: `Admitted Murder room ${room.numeral}: ${room.name}` })
      .getByRole("button", { name: "Inspect receipt bench" }).click();
    await bindMirrorAnswer(page, room.numeral, index + 1);
  }

  await expect(page.getByRole("region", { name: "Gate 33 Conductor" })).toBeVisible();
  await expect(page.locator(".murder-cabinet")).toHaveAttribute("data-receipt-count", "6");
  await expect(page.getByRole("button", { name: "Conduct the sealed chain" })).toBeDisabled();
  await page.getByRole("button", { name: "Open Room VII Mirror aperture" }).click();
  await bindMirrorAnswer(page, "VII", 7);
  await expect(page.getByRole("heading", { name: "The Mirror dossier belongs to this run." })).toBeVisible();
  await page.getByLabel("Include my seven verbatim answers").check();
  await page.getByLabel("Include the seven derived Mirror reflections").check();
  await page.getByRole("button", { name: "Generate seven Mirror reflections" }).click();
  await expect(page.getByRole("heading", { name: "Seven-room Mirror read" })).toBeVisible();
  await page.getByLabel("Authorize this dossier for AI-to-AI handoff").check();
  await page.getByRole("button", { name: "Seal descendant-only .wren-gift" }).click();
  await expect(page.getByRole("link", { name: "Download .wren-gift" })).toBeVisible();

  await page.getByRole("tab", { name: "Room" }).click();
  const conduct = page.getByRole("button", { name: "Conduct the sealed chain" });
  await expect(conduct).toBeEnabled();
  const [conducted] = await Promise.all([
    page.waitForResponse((candidate) => candidate.url().endsWith("/conduct") && candidate.request().method() === "POST"),
    conduct.click(),
  ]);
  expect(conducted.status()).toBe(200);
  const conductedBody = await conducted.json() as {
    receipt: { verdict: string; signature: string; room_receipt_ids: string[] };
    session: { state: string };
  };
  expect(conductedBody.receipt.verdict).toBe("HARMONY");
  expect(conductedBody.receipt.signature).toMatch(/^[0-9a-f]{128}$/u);
  expect(conductedBody.receipt.room_receipt_ids).toHaveLength(6);
  expect(conductedBody.session.state).toBe("SEALED");
  await expect(page.getByRole("status").filter({ hasText: "HARMONY" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Assemble the final .wren-gift" })).toBeVisible();
});

test("three signed SCARs enter LOCKJAW and C–E–G recovers without erasing strikes", async ({ page }) => {
  await page.goto("/");
  const room = page.getByRole("region", { name: "Murder room I: Commission" });
  await expect(room).toBeVisible();
  await room.getByRole("button", { name: "Wind the 33-voice cylinder" }).click();

  for (const [index, expected] of ["SCAR", "SCAR", "LOCKJAW"].entries()) {
    const [response] = await Promise.all([
      page.waitForResponse((candidate) => candidate.url().endsWith("/attempts") && candidate.request().method() === "POST"),
      room.getByRole("button", { name: "Submit Room I alignment" }).click(),
    ]);
    expect(response.status()).toBe(200);
    const body = await response.json() as {
      receipt: { outcome: string; strikes: number; scramble_commitment_sha256: string | null };
    };
    expect(body.receipt.outcome).toBe(expected);
    expect(body.receipt.strikes).toBe(index + 1);
    if (expected !== "LOCKJAW") {
      expect(body.receipt.scramble_commitment_sha256).toMatch(/^[0-9a-f]{64}$/u);
    }
  }

  const recovery = page.getByRole("region", { name: "LOCKJAW recovery" });
  await expect(recovery).toBeVisible();
  for (const note of ["C", "E", "G"]) {
    await recovery.getByRole("button", { name: `Strike ${note}` }).click();
  }
  const [recovered] = await Promise.all([
    page.waitForResponse((candidate) => candidate.url().endsWith("/recover") && candidate.request().method() === "POST"),
    recovery.getByRole("button", { name: "Release LOCKJAW" }).click(),
  ]);
  expect(recovered.status()).toBe(200);
  const recoveryBody = await recovered.json() as {
    receipt: { strikes_preserved: number };
    session: { state: string; active_room: number; strikes: number[] };
  };
  expect(recoveryBody.receipt.strikes_preserved).toBe(3);
  expect(recoveryBody.session).toMatchObject({ state: "ROOM_ACTIVE", active_room: 1 });
  expect(recoveryBody.session.strikes[0]).toBe(3);
  await expect(page.getByRole("status", { name: "Murder room outcome" })).toHaveCount(0);
  await expect(page.getByText("Three strikes remain in the ledger.", { exact: true })).toBeVisible();

  const restoredRoom = page.getByRole("region", { name: "Murder room I: Commission" });
  for (const label of [1, 2, 3, 4, 5]) {
    await restoredRoom.getByRole("button", { name: `Turn tumbler ${label}` }).click();
  }
  const [admitted] = await Promise.all([
    page.waitForResponse((candidate) => candidate.url().endsWith("/attempts") && candidate.request().method() === "POST"),
    restoredRoom.getByRole("button", { name: "Submit Room I alignment" }).click(),
  ]);
  expect(admitted.status()).toBe(200);
  const admittedBody = await admitted.json() as { receipt: { attempt: number; outcome: string; strikes: number } };
  expect(admittedBody.receipt).toMatchObject({ attempt: 4, outcome: "ADMITTED", strikes: 3 });
  await expect(page.getByRole("region", { name: "Murder room II: Twin Nursery" })).toBeVisible();
});

test("a refresh restores the signed ledger and a tampered reconnect freezes it", async ({ page }) => {
  await page.goto("/");
  const room = page.getByRole("region", { name: "Murder room I: Commission" });
  await expect(room).toBeVisible();
  await room.getByRole("button", { name: "Wind the 33-voice cylinder" }).click();
  for (const label of [1, 2, 3, 4, 5]) {
    await room.getByRole("button", { name: `Turn tumbler ${label}` }).click();
  }
  const [admitted] = await Promise.all([
    page.waitForResponse((candidate) => candidate.url().endsWith("/attempts") && candidate.request().method() === "POST"),
    room.getByRole("button", { name: "Submit Room I alignment" }).click(),
  ]);
  expect(admitted.status()).toBe(200);
  const replayBody = admitted.request().postDataJSON();
  const replay = await page.evaluate(async (body) => {
    const session = sessionStorage.getItem("living-forge-browser-session-v1");
    const response = await fetch(location.origin + new URL(body.url).pathname, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forge-session": session ?? "" },
      body: JSON.stringify(body.payload),
    });
    return { status: response.status, body: await response.json() };
  }, { url: admitted.url(), payload: replayBody });
  expect(replay.status).toBe(409);

  await page.reload();
  await expect(page.getByRole("region", { name: "Admitted Murder room I: Commission" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Murder room II: Twin Nursery" })).toBeVisible();

  await page.route("**/api/murder/sessions", async (route) => {
    const response = await route.fetch();
    const body = await response.json() as { receipts?: Array<{ signature?: string }> };
    if (body.receipts?.[0]) body.receipts[0].signature = "0".repeat(128);
    await route.fulfill({ response, json: body });
  });
  await page.reload();
  await expect(page.getByText("Murder reconnect ledger did not verify", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Murder room II: Twin Nursery" })).toHaveCount(0);
});

test("two stale tabs cannot fork one signed Murder chain", async ({ page, context }) => {
  const browserSession = "murder-e2e-stale-tabs";
  const seedSession = (value: string) => sessionStorage.setItem("living-forge-browser-session-v1", value);
  await page.addInitScript(seedSession, browserSession);
  const stale = await context.newPage();
  await stale.addInitScript(seedSession, browserSession);
  await Promise.all([page.goto("/"), stale.goto("/")]);

  const firstRoom = page.getByRole("region", { name: "Murder room I: Commission" });
  const staleRoom = stale.getByRole("region", { name: "Murder room I: Commission" });
  await expect(firstRoom).toBeVisible();
  await expect(staleRoom).toBeVisible();
  for (const candidate of [firstRoom, staleRoom]) {
    await candidate.getByRole("button", { name: "Wind the 33-voice cylinder" }).click();
    for (const label of [1, 2, 3, 4, 5]) {
      await candidate.getByRole("button", { name: `Turn tumbler ${label}` }).click();
    }
  }

  const firstResponse = page.waitForResponse((candidate) => candidate.url().endsWith("/attempts"));
  const staleResponse = stale.waitForResponse((candidate) => candidate.url().endsWith("/attempts"));
  await Promise.all([
    firstRoom.getByRole("button", { name: "Submit Room I alignment" }).click(),
    staleRoom.getByRole("button", { name: "Submit Room I alignment" }).click(),
  ]);
  const statuses = [(await firstResponse).status(), (await staleResponse).status()].sort();
  expect(statuses).toEqual([200, 409]);
  const mountedRoomTwo = await Promise.all([
    page.getByRole("region", { name: "Murder room II: Twin Nursery" }).count(),
    stale.getByRole("region", { name: "Murder room II: Twin Nursery" }).count(),
  ]);
  expect(mountedRoomTwo).toEqual(expect.arrayContaining([0, 1]));
  await stale.close();
});

test("an unsealed chain cannot request a final artifact", async ({ page }) => {
  const commissioned = page.waitForResponse((candidate) => (
    candidate.url().endsWith("/api/murder/sessions") && candidate.request().method() === "POST"
  ));
  await page.goto("/");
  const response = await commissioned;
  expect(response.status()).toBe(201);
  const body = await response.json() as { session: { session_id: string; run_id: string } };
  const result = await page.evaluate(async ({ sessionId, runId }) => {
    const browserSession = sessionStorage.getItem("living-forge-browser-session-v1");
    const artifact = await fetch(`/api/murder/sessions/${sessionId}/artifact`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forge-session": browserSession ?? "" },
      body: JSON.stringify({
        run_id: runId,
        sentence: "The Mirror Protocol binds origin and reflection into coherent signal.",
        mirror_preseal: {
          seed: 33,
          narrative_focus: "lineage",
          run_id: runId,
          observations: Array.from({ length: 7 }, () => ({})),
          reflection_batch: {},
          human_subject_token: `sha256:${"9".repeat(64)}`,
          consent: {
            displayed_before_capture: true,
            verbatim_export_authorized: true,
            derived_export_authorized: true,
            ai_handoff_authorized: true,
          },
        },
      }),
    });
    return { status: artifact.status, body: await artifact.json() };
  }, { sessionId: body.session.session_id, runId: body.session.run_id });
  expect(result.status).toBe(409);
  expect(result.body).toMatchObject({ error: expect.stringMatching(/sealed Conductor/u) });
  await expect(page.getByRole("button", { name: "Assemble the final .wren-gift" })).toHaveCount(0);
});

test.describe("reduced-motion Murder path", () => {
  test.use({ reducedMotion: "reduce" });

  test("keeps the signed room operable without animation authority", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Murder room I: Commission" })).toBeVisible();
    expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
    await expect(page.locator(".murder-cabinet")).toHaveAttribute("data-state", "ROOM_ACTIVE");
  });
});
