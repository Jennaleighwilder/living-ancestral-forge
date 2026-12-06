// @vitest-environment node

import { generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import type { MurderAttempt, MurderSession } from "../../lib/murder/contracts";
import { instantiateMurderKernel } from "../../lib/murder/wasm-loader";
import { MurderAuthority, assertDurableMurderStore, createProductionAuthority } from "./authority";
import { MURDER_SCHEMA_STATEMENTS, NeonMurderStore } from "./durable-store";
import { MemoryMurderStore } from "./memory-store";
import { createEd25519Signer, verifySignedReceipt } from "./signing";

const SESSION_ID = `sha256:${"1".repeat(64)}`;
const RUN_ID = `sha256:${"2".repeat(64)}`;
const INITIAL_CHAIN_HEAD = "a".repeat(64);
const KERNEL_SHA256 = "3d1aa89a83e782a66bd03f838636d952de079386b22de198d270075c0839d36f";

async function createHarness() {
  const wasm = await readFile(resolve(process.cwd(), "public/murder/murder_kernel.wasm"));
  const kernel = await instantiateMurderKernel(wasm);
  const store = new MemoryMurderStore();
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const authority = new MurderAuthority({
    store,
    kernel,
    signer: createEd25519Signer({
      keyId: "murder-ed25519-test-v1",
      privateKey,
    }),
    scrambleSecretHex: "5a".repeat(32),
    kernelSha256: KERNEL_SHA256,
    now: () => new Date("2026-12-05T20:00:00.000Z"),
  });
  const session = await authority.commission({
    sessionId: SESSION_ID,
    runId: RUN_ID,
    initialChainHead: INITIAL_CHAIN_HEAD,
  });
  return { authority, publicKey, session, store };
}

function attempt(
  session: MurderSession,
  overrides: Partial<MurderAttempt> = {},
): MurderAttempt {
  return {
    schema: "murder.attempt/v1",
    session_id: session.session_id,
    run_id: session.run_id,
    room: session.active_room ?? 1,
    attempt: 1,
    nonce: "attempt-0001",
    prior_chain_head: session.chain_head,
    input_sha256: "b".repeat(64),
    claimed_outputs_sha256: ["c".repeat(64)],
    verified_event_ids: [`sha256:${"d".repeat(64)}`],
    ...overrides,
  };
}

function decision(accepted: boolean) {
  return {
    accepted,
    forgeReplayChecksum: "6".repeat(64),
    forgeEventChainHead: "7".repeat(64),
  };
}

describe("Murder authority ledger", () => {
  it("returns the complete signed public ledger needed to resume a browser session", async () => {
    const { authority, session } = await createHarness();
    const admitted = await authority.attempt(attempt(session), decision(true));

    const snapshot = await authority.snapshot({ sessionId: SESSION_ID, runId: RUN_ID });

    expect(snapshot.session).toEqual(admitted.session);
    expect(snapshot.receipts).toEqual([admitted.receipt]);
    expect(snapshot.sensoryReceipts).toEqual([]);
  });

  it("rejects a duplicate attempt number even when the nonce changes", async () => {
    const { authority, session } = await createHarness();
    const first = await authority.attempt(attempt(session), decision(false));

    await expect(authority.attempt(attempt(first.session, {
      attempt: 1,
      nonce: "attempt-duplicate-number",
    }), decision(false))).rejects.toMatchObject({ code: "DUPLICATE_ATTEMPT" });
  });

  it("rejects a stale chain head without appending a receipt", async () => {
    const { authority, session, store } = await createHarness();
    const first = await authority.attempt(attempt(session), decision(false));

    await expect(authority.attempt(attempt(first.session, {
      attempt: 2,
      nonce: "attempt-stale-head",
      prior_chain_head: session.chain_head,
    }), decision(false))).rejects.toMatchObject({ code: "STALE_CHAIN_HEAD" });

    expect((await store.read(session.session_id))?.receipts).toHaveLength(1);
  });

  it("allows exactly one branch to win a compare-and-swap fork", async () => {
    const { authority, session, store } = await createHarness();
    const results = await Promise.allSettled([
      authority.attempt(attempt(session, { nonce: "fork-left" }), decision(false)),
      authority.attempt(attempt(session, { nonce: "fork-right" }), decision(false)),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejection = results.find((result) => result.status === "rejected");
    expect(rejection).toMatchObject({ reason: { code: "STALE_CHAIN_HEAD" } });
    expect((await store.read(session.session_id))?.receipts).toHaveLength(1);
  });

  it("rejects a skipped room", async () => {
    const { authority, session } = await createHarness();

    await expect(authority.attempt(attempt(session, {
      room: 2,
      nonce: "skip-room-one",
    }), decision(true))).rejects.toMatchObject({ code: "SKIPPED_ROOM" });
  });

  it("freezes the admitted Room One sentence digest for every later room", async () => {
    const { authority, session } = await createHarness();
    const roomOne = await authority.attempt(attempt(session), decision(true));

    await expect(authority.attempt(attempt(roomOne.session, {
      room: 2,
      nonce: "changed-seed-sentence",
      input_sha256: "e".repeat(64),
    }), decision(true))).rejects.toMatchObject({ code: "INVALID_STATE" });
  });

  it("rejects a nonce replay at the atomic store boundary", async () => {
    const { authority, session, store } = await createHarness();
    const first = await authority.attempt(
      attempt(session, { nonce: "replay-me" }),
      decision(false),
    );

    await expect(authority.attempt(attempt(first.session, {
      attempt: 2,
      nonce: "replay-me",
    }), decision(false))).rejects.toMatchObject({ code: "REPLAYED_NONCE" });
    expect((await store.read(session.session_id))?.receipts).toHaveLength(1);
  });

  it("signs receipts with Ed25519 and rejects any mutation", async () => {
    const { authority, publicKey, session } = await createHarness();
    const { receipt } = await authority.attempt(attempt(session), decision(false));

    expect(verifySignedReceipt(receipt, publicKey)).toBe(true);
    expect(verifySignedReceipt({
      ...receipt,
      output_sha256: "f".repeat(64),
    }, publicKey)).toBe(false);
  });

  it("records LOCKJAW recovery without erasing the three strikes", async () => {
    const { authority, session } = await createHarness();
    let current = session;
    for (let number = 1; number <= 3; number += 1) {
      const result = await authority.attempt(attempt(current, {
        attempt: number,
        nonce: `lockjaw-${number}`,
      }), decision(false));
      current = result.session;
    }
    expect(current.state).toBe("LOCKJAW");

    const recovered = await authority.recover({
      sessionId: current.session_id,
      runId: current.run_id,
      priorChainHead: current.chain_head,
      pattern: ["C", "E", "G"],
    });

    expect(recovered.session.state).toBe("ROOM_ACTIVE");
    expect(recovered.session.strikes[0]).toBe(3);
    expect(recovered.receipt.strikes_preserved).toBe(3);
  });

  it("fails production closed when durable storage and signing configuration are absent", async () => {
    await expect(createProductionAuthority({
      env: { NODE_ENV: "production" },
    })).rejects.toThrow(/DATABASE_URL/);

    await expect(createProductionAuthority({
      env: { NODE_ENV: "production", DATABASE_URL: "postgresql://authority.invalid/murder" },
    })).rejects.toThrow(/MURDER_SIGNING_PRIVATE_KEY_PEM_BASE64/);

    expect(() => assertDurableMurderStore({ durability: "memory" }))
      .toThrow(/refuses non-durable storage/);
  });

  it("executes durable CAS as one row-locked Postgres function call", async () => {
    const { authority, session, store } = await createHarness();
    const transitioned = await authority.attempt(attempt(session), decision(false));
    const next = await store.read(session.session_id);
    if (!next) throw new Error("test session disappeared");
    const calls: Array<{ statement: string; parameters: readonly unknown[] }> = [];
    const durable = new NeonMurderStore(async (statement, parameters = []) => {
      calls.push({ statement, parameters });
      return [{ result: "COMMITTED" }];
    });

    await expect(durable.compareAndSwap({
      sessionId: session.session_id,
      expectedChainHead: session.chain_head,
      nonceDigest: "e".repeat(64),
      next,
      receipt: transitioned.receipt,
    })).resolves.toBe("COMMITTED");

    expect(calls).toHaveLength(1);
    expect(calls[0].statement).toContain("murder_v1_compare_and_append");
    const schema = MURDER_SCHEMA_STATEMENTS.join("\n");
    expect(schema).toContain("FOR UPDATE");
    expect(schema).toContain("murder_v1_receipts is append-only");
  });

  it("refuses a malformed durable append before any database call", async () => {
    const { authority, session, store } = await createHarness();
    const transitioned = await authority.attempt(attempt(session), decision(false));
    const next = await store.read(session.session_id);
    if (!next) throw new Error("test session disappeared");
    let calls = 0;
    const durable = new NeonMurderStore(async () => {
      calls += 1;
      return [{ result: "COMMITTED" }];
    });

    await expect(durable.compareAndSwap({
      sessionId: session.session_id,
      expectedChainHead: "f".repeat(64),
      nonceDigest: "e".repeat(64),
      next,
      receipt: transitioned.receipt,
    })).rejects.toThrow(/append invariants/);
    expect(calls).toBe(0);
  });
});
