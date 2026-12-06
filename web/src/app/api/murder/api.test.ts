// @vitest-environment node

import { createHash, generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { beforeAll, describe, expect, it, vi } from "vitest";

import type { MurderSession } from "../../../lib/murder/contracts";
import { ROOM_TUMBLERS } from "../../../lib/murder/contracts";
import { instantiateMurderKernel, type MurderKernel } from "../../../lib/murder/wasm-loader";
import { DomainEventV1Schema, RunBundleV1Schema } from "../../../lib/schemas/forge";
import { pythonProducedBundle, pythonProducedEvents } from "../../../lib/schemas/fixtures";
import type { RunTransport } from "../../../server/run-transport/types";
import { MurderAuthority } from "../../../server/murder/authority";
import { expectedRoomEventIds, ForgeBinding } from "../../../server/murder/forge-binding";
import { MemoryMurderStore } from "../../../server/murder/memory-store";
import { configureMurderApiRuntime } from "../../../server/murder/api-runtime";
import { createEd25519Signer } from "../../../server/murder/signing";
import { POST as createSession } from "./sessions/route";
import { POST as submitAttempt } from "./sessions/[sessionId]/attempts/route";
import { POST as conductSession } from "./sessions/[sessionId]/conduct/route";
import { POST as downloadArtifact } from "./sessions/[sessionId]/artifact/route";
import { POST as renderSensoryState } from "./sessions/[sessionId]/render/route";

const BROWSER_SESSION = "murder-api-browser-session";
const SENTENCE = "Four silver rivers cross four old valleys before sunrise.";
const FIXTURE_EVENTS = DomainEventV1Schema.array().parse(pythonProducedEvents);
const FIXTURE_BUNDLE = RunBundleV1Schema.parse(pythonProducedBundle);
const depositArtifact = vi.fn();

function digest(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function fixtureTransport(): RunTransport {
  return {
    async start() { throw new Error("not used"); },
    async events(runId) {
      if (runId !== FIXTURE_BUNDLE.run_id) throw new Error("run not found");
      return {
        events: FIXTURE_EVENTS,
        status: "SEALED",
        error: null,
        cursor: {
          seq: FIXTURE_EVENTS.at(-1)!.seq,
          headHash: FIXTURE_EVENTS.at(-1)!.event_hash,
        },
        rejectedRaw: null,
      };
    },
    async bundle(runId) {
      if (runId !== FIXTURE_BUNDLE.run_id) throw new Error("run not found");
      return FIXTURE_BUNDLE;
    },
    async evidence() { throw new Error("not used"); },
    async archive() { throw new Error("not used"); },
    async status() { return { runId: FIXTURE_BUNDLE.run_id, state: "SEALED", error: null }; },
    async deleteExpired() { return []; },
  };
}

function request(path: string, body: unknown, session = BROWSER_SESSION): Request {
  return new Request(`http://local${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forge-session": session,
    },
    body: JSON.stringify(body),
  });
}

describe("Forge-bound Murder API", () => {
  let kernel: MurderKernel;
  let session: MurderSession;
  let roomOneEventIds: string[];

  beforeAll(async () => {
    const wasm = await readFile(resolve(process.cwd(), "public/murder/murder_kernel.wasm"));
    kernel = await instantiateMurderKernel(wasm);
    const store = new MemoryMurderStore();
    const { privateKey } = generateKeyPairSync("ed25519");
    const authority = new MurderAuthority({
      store,
      kernel,
      signer: createEd25519Signer({ keyId: "murder-api-test-v1", privateKey }),
      scrambleSecretHex: "6b".repeat(32),
      kernelSha256: "3d1aa89a83e782a66bd03f838636d952de079386b22de198d270075c0839d36f",
      now: () => new Date("2026-12-05T21:00:00.000Z"),
    });
    const forge = new ForgeBinding(fixtureTransport());
    configureMurderApiRuntime({
      authority,
      forge,
      rateLimiter: store,
      conductorVerifier: {
        async verify() {
          return {
            mirrorDossierValid: true,
            giftManifestValid: true,
            forgeBundleSha256: "4".repeat(64),
          };
        },
      },
      artifactVault: { deposit: depositArtifact },
    });
    roomOneEventIds = expectedRoomEventIds(FIXTURE_EVENTS, 1);
  });

  function roomOneAttempt(overrides: Record<string, unknown> = {}) {
    const transformed = kernel.call<string[]>("transform_all", { sentence: SENTENCE });
    if (!transformed.ok) throw new Error(transformed.error);
    const labels = ROOM_TUMBLERS[1];
    return {
      schema: "murder.attempt/v1",
      session_id: session.session_id,
      run_id: session.run_id,
      room: 1,
      attempt: 1,
      nonce: "api-room-one-0001",
      prior_chain_head: session.chain_head,
      input_sha256: digest(SENTENCE),
      claimed_outputs_sha256: labels.map((label) => digest(transformed.value[label - 1])),
      verified_event_ids: roomOneEventIds,
      ...overrides,
    };
  }

  function admittedAttempt(current: MurderSession, room: 2 | 3 | 4 | 5 | 6) {
    const transformed = kernel.call<string[]>("transform_all", { sentence: SENTENCE });
    if (!transformed.ok) throw new Error(transformed.error);
    const labels = ROOM_TUMBLERS[room];
    return {
      schema: "murder.attempt/v1",
      session_id: current.session_id,
      run_id: current.run_id,
      room,
      attempt: 1,
      nonce: `api-room-${room}-0001`,
      prior_chain_head: current.chain_head,
      input_sha256: digest(SENTENCE),
      claimed_outputs_sha256: labels.map((label) => digest(transformed.value[label - 1])),
      verified_event_ids: expectedRoomEventIds(FIXTURE_EVENTS, room),
    };
  }

  it("rejects unauthorized and malformed session requests", async () => {
    const unauthorized = await createSession(new Request("http://local/api/murder/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ run_id: FIXTURE_BUNDLE.run_id }),
    }));
    expect(unauthorized.status).toBe(401);

    const malformed = await createSession(new Request("http://local/api/murder/sessions", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forge-session": BROWSER_SESSION },
      body: "{broken",
    }));
    expect(malformed.status).toBe(400);
  });

  it("commissions a session from a sealed Forge run without disclosing hidden fixtures", async () => {
    const response = await createSession(request("/api/murder/sessions", {
      run_id: FIXTURE_BUNDLE.run_id,
    }));
    expect(response.status).toBe(201);
    const body = await response.json();
    session = body.session;
    expect(session.run_id).toBe(FIXTURE_BUNDLE.run_id);
    expect(session.active_room).toBe(1);
    expect(body.verification_key).toMatchObject({
      key_id: "murder-api-test-v1",
      algorithm: "Ed25519",
    });
    expect(body.verification_key.spki_base64).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(JSON.stringify(body)).not.toMatch(/fixture_pack_id|heldout_commitment|hidden\.suite/);
  });

  it("returns the existing bound session on refresh instead of forking it", async () => {
    const response = await createSession(request("/api/murder/sessions", {
      run_id: FIXTURE_BUNDLE.run_id,
    }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.session).toEqual(session);
  });

  it("rejects cross-run session reuse without changing the chain", async () => {
    const response = await submitAttempt(
      request(`/api/murder/sessions/${session.session_id}/attempts`, {
        sentence: SENTENCE,
        attempt: roomOneAttempt({ run_id: `sha256:${"9".repeat(64)}` }),
      }),
      { params: Promise.resolve({ sessionId: session.session_id }) },
    );
    expect(response.status).toBe(409);
  });

  it("rejects a skipped verified event without creating a SCAR", async () => {
    const response = await submitAttempt(
      request(`/api/murder/sessions/${session.session_id}/attempts`, {
        sentence: SENTENCE,
        attempt: roomOneAttempt({ verified_event_ids: roomOneEventIds.slice(1) }),
      }),
      { params: Promise.resolve({ sessionId: session.session_id }) },
    );
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/verified event/i);
  });

  it("admits the exact room slice and binds the Forge replay checksum", async () => {
    const response = await submitAttempt(
      request(`/api/murder/sessions/${session.session_id}/attempts`, {
        sentence: SENTENCE,
        attempt: roomOneAttempt(),
      }),
      { params: Promise.resolve({ sessionId: session.session_id }) },
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.receipt.outcome).toBe("ADMITTED");
    expect(body.receipt.verified_event_ids).toEqual(roomOneEventIds);
    expect(body.receipt.forge_replay_checksum).toBe(FIXTURE_BUNDLE.replay_checksum);
    expect(body.receipt.forge_event_chain_head).toBe(FIXTURE_BUNDLE.event_chain_head);
    expect(body.receipt.signature).toMatch(/^[0-9a-f]{128}$/);
    expect(body.receipt.key_id).toBe("murder-api-test-v1");
    expect(JSON.stringify(body)).not.toMatch(/fixture_pack_id|heldout_commitment|hidden\.suite/);
    expect(JSON.stringify(body)).not.toMatch(/scrambleSecret|scramble_secret|privateKey|accepted/);
    session = body.session;
  });

  it("returns the signed receipt ledger when the admitted session reconnects", async () => {
    const response = await createSession(request("/api/murder/sessions", {
      run_id: FIXTURE_BUNDLE.run_id,
    }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.session).toEqual(session);
    expect(body.receipts).toHaveLength(1);
    expect(body.receipts[0]).toMatchObject({
      receipt_id: session.admitted_receipt_ids[0],
      outcome: "ADMITTED",
      room: 1,
    });
    expect(body.sensory_receipts).toEqual([]);
  });

  it("emits one idempotent signed render receipt for exact Room One assets", async () => {
    const admittedReceiptId = session.admitted_receipt_ids[0];
    const opened = FIXTURE_EVENTS.find((event) => event.event_type === "run.opened")!;
    const body = {
      run_id: session.run_id,
      authority_receipt_id: admittedReceiptId,
      source_event: { event_id: opened.event_id, event_type: opened.event_type },
      cue_state: "ADMITTED",
      cue_id: "cabinet-wakes",
      audio_assets: [
        { asset_id: "hold-the-light-master", sha256: "f07c6abf5862b6fa81626d26880790dc53bf41b7577b5dece7df5840c0b49a6a" },
        { asset_id: "cabinet-wake-click", sha256: "78dd7ba7d5244427811b30585d134dda94b4955fd5cee11f4ae77dd518304d40" },
      ],
      video_assets: [{ asset_id: "cabinet-wakes-hero-film", sha256: "267b0df95e4a76ae7763c350d29dbc89a244411cdae224c0892fb77304733d64" }],
    };
    const response = await renderSensoryState(
      request(`/api/murder/sessions/${session.session_id}/render`, body),
      { params: Promise.resolve({ sessionId: session.session_id }) },
    );
    expect(response.status).toBe(200);
    const first = await response.json();
    expect(first.plan.availability).toBe("READY");
    expect(first.receipt.authority_receipt_id).toBe(admittedReceiptId);
    expect(first.receipt.presentation_only).toBe(true);
    expect(first.receipt.unlock_authority).toBe(false);
    expect(first.receipt.signature).toMatch(/^[0-9a-f]{128}$/);

    const repeated = await renderSensoryState(
      request(`/api/murder/sessions/${session.session_id}/render`, body),
      { params: Promise.resolve({ sessionId: session.session_id }) },
    );
    expect(repeated.status).toBe(200);
    expect((await repeated.json()).receipt.receipt_id).toBe(first.receipt.receipt_id);
  });

  it("rejects a stale receipt head after admission", async () => {
    const response = await submitAttempt(
      request(`/api/murder/sessions/${session.session_id}/attempts`, {
        sentence: SENTENCE,
        attempt: roomOneAttempt({
          nonce: "api-stale-receipt",
          prior_chain_head: "a".repeat(64),
        }),
      }),
      { params: Promise.resolve({ sessionId: session.session_id }) },
    );
    expect(response.status).toBe(409);
  });

  it("rejects a different seed sentence after Room One has admitted it", async () => {
    const changedSentence = "Five silver rivers cross five old valleys before sunrise.";
    const transformed = kernel.call<string[]>("transform_all", { sentence: changedSentence });
    if (!transformed.ok) throw new Error(transformed.error);
    const changed = admittedAttempt(session, 2);
    const response = await submitAttempt(
      request(`/api/murder/sessions/${session.session_id}/attempts`, {
        sentence: changedSentence,
        attempt: {
          ...changed,
          input_sha256: digest(changedSentence),
          claimed_outputs_sha256: ROOM_TUMBLERS[2].map((label) => digest(transformed.value[label - 1])),
        },
      }),
      { params: Promise.resolve({ sessionId: session.session_id }) },
    );
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/seed sentence/i);
  });

  it("lets the Conductor seal only the six signed prior rooms and server-verified evidence", async () => {
    for (const room of [2, 3, 4, 5, 6] as const) {
      const response = await submitAttempt(
        request(`/api/murder/sessions/${session.session_id}/attempts`, {
          sentence: SENTENCE,
          attempt: admittedAttempt(session, room),
        }),
        { params: Promise.resolve({ sessionId: session.session_id }) },
      );
      expect(response.status).toBe(200);
      session = (await response.json()).session;
    }
    expect(session.active_room).toBe(7);
    expect(session.admitted_receipt_ids).toHaveLength(6);

    const proofBody = {
      run_id: session.run_id,
      sentence: SENTENCE,
      prior_chain_head: session.chain_head,
      room_receipt_ids: session.admitted_receipt_ids,
      mirror_dossier_sha256: "2".repeat(64),
      gift_manifest_sha256: "8".repeat(64),
      mirror_preseal: {
        seed: 33,
        narrative_focus: "lineage",
        run_id: session.run_id,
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
    };
    const clientClaim = await conductSession(
      request(`/api/murder/sessions/${session.session_id}/conduct`, {
        ...proofBody,
        proof_layers_valid: true,
      }),
      { params: Promise.resolve({ sessionId: session.session_id }) },
    );
    expect(clientClaim.status).toBe(400);

    const clientProofClaim = await conductSession(
      request(`/api/murder/sessions/${session.session_id}/conduct`, {
        ...proofBody,
        proof_layer_sha256: Array.from({ length: 5 }, () => "9".repeat(64)),
      }),
      { params: Promise.resolve({ sessionId: session.session_id }) },
    );
    expect(clientProofClaim.status).toBe(400);

    const response = await conductSession(
      request(`/api/murder/sessions/${session.session_id}/conduct`, proofBody),
      { params: Promise.resolve({ sessionId: session.session_id }) },
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.receipt.verdict).toBe("HARMONY");
    expect(body.receipt.room_receipt_ids).toEqual(session.admitted_receipt_ids);
    expect(body.receipt.forge_replay_checksum).toBe(FIXTURE_BUNDLE.replay_checksum);
    expect(body.session.state).toBe("SEALED");
    expect(JSON.stringify(body)).not.toMatch(/proofLayersValid|mirrorDossierValid|giftManifestValid/);
    session = body.session;
  });

  it("withholds a compiled gift until dual custody commits, then retries with identical bytes", async () => {
    const artifactBytes = new TextEncoder().encode("sealed-generation-one-wren-gift");
    const artifactSha = digest("sealed-generation-one-wren-gift");
    const engine = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      return new Response(artifactBytes, {
        status: 200,
        headers: {
          "content-type": "application/vnd.wrentech.wren-gift-part",
          "content-disposition": "attachment; filename=\"full-murder-api-fixture.wren-gift\"",
          "x-wren-gift-part-index": "0",
          "x-wren-gift-part-count": "1",
          "x-wren-gift-total-bytes": String(artifactBytes.byteLength),
          "x-wren-gift-part-sha256": `sha256:${artifactSha}`,
          "x-wren-gift-sha256": `sha256:${artifactSha}`,
          "x-wren-gift-root": `sha256:${"1".repeat(64)}`,
          "x-wren-gift-generation": "1",
          "x-mirror-dossier-sha256": `sha256:${"2".repeat(64)}`,
          "x-parent-wren-gift-sha256": `sha256:${"3".repeat(64)}`,
          "x-parent-wren-gift-root": `sha256:${"8".repeat(64)}`,
          "x-murder-capsule-sha256": `sha256:${"5".repeat(64)}`,
        },
      });
    });
    vi.stubGlobal("fetch", engine);
    depositArtifact.mockReset();
    depositArtifact
      .mockRejectedValueOnce(new Error("private Blob custody unavailable"))
      .mockRejectedValueOnce(new Error("independent cold custody unavailable"))
      .mockRejectedValueOnce(new Error("authority custody commit unavailable"))
      .mockResolvedValueOnce({
        identity: {
          object_sha256: `sha256:${artifactSha}`,
          state: "MATERIALIZED_VERIFIED",
        },
        transition: {
          receipt_id: `sha256:${"6".repeat(64)}`,
          object_sha256: `sha256:${artifactSha}`,
          to_state: "MATERIALIZED_VERIFIED",
        },
      });
    const previousOrigin = process.env.FORGE_ENGINE_ORIGIN;
    process.env.FORGE_ENGINE_ORIGIN = "https://forge.example";
    try {
      const artifactRequest = () => request(`/api/murder/sessions/${session.session_id}/artifact`, {
        run_id: session.run_id,
        sentence: SENTENCE,
        mirror_preseal: {
          seed: 33,
          narrative_focus: "lineage",
          run_id: session.run_id,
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
      });
      for (const expectedFailure of ["private Blob", "independent cold", "authority"]) {
        const withheld = await downloadArtifact(
          artifactRequest(),
          { params: Promise.resolve({ sessionId: session.session_id }) },
        );
        expect(withheld.status, expectedFailure).toBe(503);
        expect(await withheld.json()).toMatchObject({ error: expect.stringMatching(/custody|unavailable/i) });
      }

      const response = await downloadArtifact(
        request(`/api/murder/sessions/${session.session_id}/artifact`, {
          run_id: session.run_id,
          sentence: SENTENCE,
          mirror_preseal: {
            seed: 33,
            narrative_focus: "lineage",
            run_id: session.run_id,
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
        { params: Promise.resolve({ sessionId: session.session_id }) },
      );
      expect(response.status).toBe(200);
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(artifactBytes);
      expect(response.headers.get("content-disposition")).toContain("full-murder-api-fixture.wren-gift");
      expect(response.headers.get("x-helix-object-sha256")).toBe(`sha256:${artifactSha}`);
      expect(response.headers.get("x-helix-receipt-id")).toBe(`sha256:${"6".repeat(64)}`);
      expect(response.headers.get("x-helix-custody")).toBe("dual");
      expect([...response.headers.entries()].join("\n")).not.toMatch(/blob|s3|bucket|store_helix_hot/i);
      expect(engine).toHaveBeenCalledTimes(4);
      expect(depositArtifact).toHaveBeenCalledTimes(4);
      for (const [deposit] of depositArtifact.mock.calls) {
        expect(deposit.bytes).toEqual(artifactBytes);
        expect(deposit.metadata).toEqual({
          object_sha256: `sha256:${artifactSha}`,
          byte_count: artifactBytes.byteLength,
          media_type: "application/vnd.wrentech.wren-gift",
          semantic_role: "wren-gift",
          run_id: session.run_id,
          generation: 1,
          parent_object_sha256: `sha256:${"3".repeat(64)}`,
        });
      }
      const engineRequest = JSON.parse(String(engine.mock.calls[0]?.[1]?.body));
      expect(engineRequest.murder.room_receipts).toHaveLength(6);
      expect(engineRequest.murder.conductor_receipt.verdict).toBe("HARMONY");
      expect(engineRequest.murder.transcript).toHaveLength(33);
      expect(engineRequest.murder.verification_key.key_id).toBe("murder-api-test-v1");
      expect(engineRequest).not.toHaveProperty("client_receipts");
    } finally {
      if (previousOrigin === undefined) delete process.env.FORGE_ENGINE_ORIGIN;
      else process.env.FORGE_ENGINE_ORIGIN = previousOrigin;
      vi.unstubAllGlobals();
    }
  });

  it("rejects an oversized body before parsing it", async () => {
    const response = await createSession(new Request("http://local/api/murder/sessions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": String((32 * 1_024) + 1),
        "x-forge-session": "oversize-browser-session",
      },
      body: "{}",
    }));
    expect(response.status).toBe(413);
  });

  it("rate limits repeated authority requests per browser, IP, and route", async () => {
    const responses: Response[] = [];
    for (let count = 0; count < 31; count += 1) {
      responses.push(await createSession(request("/api/murder/sessions", {
        run_id: FIXTURE_BUNDLE.run_id,
      }, "rate-limit-browser-session")));
    }
    expect(responses.slice(0, 30).every((response) => response.status !== 429)).toBe(true);
    expect(responses[30].status).toBe(429);
  });
});
