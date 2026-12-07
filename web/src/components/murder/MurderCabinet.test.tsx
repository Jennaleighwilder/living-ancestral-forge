import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  ConductorReceipt,
  MurderRecoveryReceipt,
  MurderRoomReceipt,
  MurderSession,
  MurderVerificationKey,
} from "../../lib/murder/contracts";
import { ROOM_TUMBLERS } from "../../lib/murder/contracts";
import {
  fetchMurderCabinetTransport,
  MurderCabinet,
  type MurderCabinetTransport,
} from "./MurderCabinet";

const RUN_ID = `sha256:${"1".repeat(64)}`;
const SESSION_ID = `sha256:${"2".repeat(64)}`;
const HEAD = "3".repeat(64);
const EVENT_ID = `sha256:${"4".repeat(64)}`;
const VERIFICATION_KEY: MurderVerificationKey = {
  key_id: "murder-test-v1",
  algorithm: "Ed25519",
  spki_base64: "MCowBQYDK2VwAyEA//////////////////////////////8=",
};

function session(input: Partial<MurderSession> = {}): MurderSession {
  return {
    schema: "murder.session/v1",
    session_id: SESSION_ID,
    run_id: RUN_ID,
    state: "ROOM_ACTIVE",
    active_room: 1,
    strikes: [0, 0, 0, 0, 0, 0, 0],
    chain_head: HEAD,
    admitted_receipt_ids: [],
    created_at: "2026-12-05T20:00:00.000Z",
    updated_at: "2026-12-05T20:00:00.000Z",
    ...input,
  };
}

function roomReceipt(input: Partial<MurderRoomReceipt> = {}): MurderRoomReceipt {
  return {
    schema: "murder.receipt/v1",
    receipt_id: `sha256:${"5".repeat(64)}`,
    session_id: SESSION_ID,
    run_id: RUN_ID,
    prior_chain_head: HEAD,
    chain_head: "6".repeat(64),
    kernel_sha256: "7".repeat(64),
    rules_sha256: "7160f11b70fddafee1e9b1d1841dae7ddbc436f4574cc10ec066bcc557e3b3f2",
    issued_at: "2026-12-05T20:00:01.000Z",
    key_id: "murder-test-v1",
    signature: "8".repeat(128),
    room: 1,
    attempt: 1,
    outcome: "ADMITTED",
    strikes: 0,
    tumbler_labels: [1, 2, 3, 4, 5],
    input_sha256: "f".repeat(64),
    output_sha256: "9".repeat(64),
    verified_event_ids: [EVENT_ID],
    forge_replay_checksum: "a".repeat(64),
    forge_event_chain_head: "b".repeat(64),
    next_room: 2,
    scramble_commitment_sha256: null,
    ...input,
  };
}

function transport(overrides: Partial<MurderCabinetTransport> = {}): MurderCabinetTransport {
  return {
    commission: vi.fn(async () => ({
      session: session(),
      verificationKey: VERIFICATION_KEY,
      receipts: [],
      sensoryReceipts: [],
    })),
    attempt: vi.fn(async () => ({ session: session(), receipt: roomReceipt() })),
    recover: vi.fn(async () => { throw new Error("not used"); }),
    conduct: vi.fn(async () => { throw new Error("not used"); }),
    render: vi.fn(async () => { throw new Error("not used"); }),
    artifact: vi.fn(async () => ({
      href: "blob:sealed-wren-gift",
      filename: "full-murder-fixture.wren-gift",
      archiveSha256: "a".repeat(64),
      giftRootSha256: "b".repeat(64),
      custodyObjectSha256: "a".repeat(64),
      custodyReceiptId: "c".repeat(64),
    })),
    ...overrides,
  };
}

const transform = vi.fn(async () => Array.from({ length: 33 }, (_, index) => `voice-${index + 1}`));

afterEach(() => {
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("signed Russian-doll Murder cabinet", () => {
  it("refuses a final gift response that is not bound to verified dual custody", async () => {
    const bytes = new TextEncoder().encode("sealed-final-gift");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(bytes, {
      status: 200,
      headers: {
        "content-type": "application/vnd.wrentech.wren-gift",
        "content-disposition": 'attachment; filename="full-murder-fixture.wren-gift"',
        "x-wren-gift-sha256": `sha256:${sha256}`,
        "x-wren-gift-root": `sha256:${"b".repeat(64)}`,
      },
    })));

    await expect(fetchMurderCabinetTransport.artifact(
      SESSION_ID,
      "browser-session-custody",
      { run_id: RUN_ID },
    )).rejects.toThrow(/dual custody/i);
  });

  it("accepts the final gift only when Wren bytes and Helix custody receipts agree", async () => {
    const bytes = new TextEncoder().encode("sealed-final-gift");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const custodyReceiptId = "c".repeat(64);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(bytes, {
      status: 200,
      headers: {
        "content-type": "application/vnd.wrentech.wren-gift",
        "content-disposition": 'attachment; filename="full-murder-fixture.wren-gift"',
        "x-wren-gift-sha256": `sha256:${sha256}`,
        "x-wren-gift-root": `sha256:${"b".repeat(64)}`,
        "x-helix-object-sha256": `sha256:${sha256}`,
        "x-helix-receipt-id": `sha256:${custodyReceiptId}`,
        "x-helix-custody": "dual",
      },
    })));
    const createObjectURL = vi.fn(() => "blob:dual-custody-gift");
    vi.stubGlobal("URL", { ...URL, createObjectURL });

    await expect(fetchMurderCabinetTransport.artifact(
      SESSION_ID,
      "browser-session-custody",
      { run_id: RUN_ID },
    )).resolves.toMatchObject({
      href: "blob:dual-custody-gift",
      archiveSha256: sha256,
      custodyObjectSha256: sha256,
      custodyReceiptId,
    });
  });

  it("conducts Room Seven only with the verified Mirror pre-seal and six resumed room receipts", async () => {
    let chain = HEAD;
    const admitted = Array.from({ length: 6 }, (_, index) => {
      const room = index + 1;
      const next = String(room + 3).repeat(64).slice(0, 64);
      const receipt = roomReceipt({
        receipt_id: `sha256:${String(room).repeat(64)}`,
        prior_chain_head: chain,
        chain_head: next,
        room,
        tumbler_labels: room < 6
          ? Array.from({ length: 5 }, (__, offset) => (room - 1) * 5 + offset + 1)
          : Array.from({ length: 7 }, (__, offset) => offset + 26),
        next_room: room + 1,
      });
      chain = next;
      return receipt;
    });
    const roomIds = admitted.map((receipt) => receipt.receipt_id);
    const atConductor = session({ active_room: 7, chain_head: chain, admitted_receipt_ids: roomIds });
    const conductor: ConductorReceipt = {
      schema: "murder.receipt/v1",
      receipt_id: `sha256:${"e".repeat(64)}`,
      session_id: SESSION_ID,
      run_id: RUN_ID,
      prior_chain_head: chain,
      chain_head: "f".repeat(64),
      kernel_sha256: "7".repeat(64),
      rules_sha256: "7160f11b70fddafee1e9b1d1841dae7ddbc436f4574cc10ec066bcc557e3b3f2",
      issued_at: "2026-12-05T20:00:07.000Z",
      key_id: "murder-test-v1",
      signature: "8".repeat(128),
      verdict: "HARMONY",
      room_receipt_ids: roomIds,
      tumbler_transcript_sha256: "1".repeat(64),
      forge_bundle_sha256: "2".repeat(64),
      mirror_dossier_sha256: "a".repeat(64),
      proof_layer_sha256: ["3", "4", "5", "6", "7"].map((value) => value.repeat(64)),
      gift_manifest_sha256: "b".repeat(64),
      forge_replay_checksum: "c".repeat(64),
      forge_event_chain_head: "d".repeat(64),
    };
    const sealed = session({
      state: "SEALED",
      active_room: null,
      chain_head: conductor.chain_head,
      admitted_receipt_ids: roomIds,
    });
    const cabinetTransport = transport({
      commission: vi.fn(async () => ({
        session: atConductor,
        verificationKey: VERIFICATION_KEY,
        receipts: admitted,
        sensoryReceipts: [],
      })),
      conduct: vi.fn(async () => ({ session: sealed, receipt: conductor })),
    });
    render(
      <MurderCabinet
        runId={RUN_ID}
        browserSession="browser-session-conductor"
        verifiedEventIdsByRoom={{}}
        mirrorPreseal={{
          request: {
            seed: 33,
            narrative_focus: "lineage",
            run_id: RUN_ID,
            observations: Array.from({ length: 7 }, () => ({})),
            reflection_batch: {} as never,
            human_subject_token: `sha256:${"9".repeat(64)}`,
            consent: {
              displayed_before_capture: true,
              verbatim_export_authorized: true,
              derived_export_authorized: true,
              ai_handoff_authorized: true,
            },
          },
          mirrorDossierSha256: "a".repeat(64),
          giftManifestSha256: "b".repeat(64),
          archiveSha256: "c".repeat(64),
        }}
        transport={cabinetTransport}
        transformSentence={transform}
        verifyReceipt={async () => true}
      />,
    );

    const button = await screen.findByRole("button", { name: "Conduct the sealed chain" });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(await screen.findByText("The signed Conductor receipt is ready for final artifact assembly.")).toBeVisible();
    expect(screen.getByText("HARMONY")).toBeVisible();
    const artifactButton = screen.getByRole("button", { name: "Assemble the final .wren-gift" });
    expect(artifactButton).toBeEnabled();
    fireEvent.click(artifactButton);
    const artifactHeart = await screen.findByRole("region", { name: "Sealed Murder artifact heart" });
    const download = within(artifactHeart).getByRole("link", { name: "Download full-murder-fixture.wren-gift" });
    expect(download).toHaveAttribute("href", "blob:sealed-wren-gift");
    expect(download).toHaveAttribute("download", "full-murder-fixture.wren-gift");
    expect(screen.getByText(`dual-custody:${"c".repeat(64)}`)).toBeVisible();
    expect(cabinetTransport.artifact).toHaveBeenCalledWith(
      SESSION_ID,
      "browser-session-conductor",
      expect.objectContaining({
        run_id: RUN_ID,
        mirror_preseal: expect.objectContaining({ run_id: RUN_ID }),
      }),
    );
    expect(cabinetTransport.conduct).toHaveBeenCalledWith(
      SESSION_ID,
      "browser-session-conductor",
      expect.objectContaining({
        room_receipt_ids: roomIds,
        mirror_dossier_sha256: "a".repeat(64),
        gift_manifest_sha256: "b".repeat(64),
      }),
    );
  });

  it("carries one exact sentence through all six nested rooms before conducting and assembling the final gift", async () => {
    let current = session();
    const admitted: MurderRoomReceipt[] = [];
    const cabinetTransport = transport({
      commission: vi.fn(async () => ({
        session: current,
        verificationKey: VERIFICATION_KEY,
        receipts: admitted,
        sensoryReceipts: [],
      })),
      attempt: vi.fn(async (_sessionId, _browserSession, _sentence, attempt) => {
        const room = attempt.room as 1 | 2 | 3 | 4 | 5 | 6;
        const nextChain = createHash("sha256").update(`full-chain-${room}`).digest("hex");
        const receipt = roomReceipt({
          receipt_id: `sha256:${createHash("sha256").update(`full-receipt-${room}`).digest("hex")}`,
          prior_chain_head: current.chain_head,
          chain_head: nextChain,
          room,
          tumbler_labels: [...ROOM_TUMBLERS[room]],
          verified_event_ids: [EVENT_ID],
          next_room: room === 6 ? 7 : room + 1,
        });
        admitted.push(receipt);
        current = session({
          state: "ROOM_ACTIVE",
          active_room: room === 6 ? 7 : room + 1,
          chain_head: nextChain,
          admitted_receipt_ids: admitted.map((item) => item.receipt_id),
        });
        return { session: current, receipt };
      }),
      conduct: vi.fn(async () => {
        const receipt: ConductorReceipt = {
          schema: "murder.receipt/v1",
          receipt_id: `sha256:${"e".repeat(64)}`,
          session_id: SESSION_ID,
          run_id: RUN_ID,
          prior_chain_head: current.chain_head,
          chain_head: "f".repeat(64),
          kernel_sha256: "7".repeat(64),
          rules_sha256: "7160f11b70fddafee1e9b1d1841dae7ddbc436f4574cc10ec066bcc557e3b3f2",
          issued_at: "2026-12-06T13:45:00.000Z",
          key_id: "murder-test-v1",
          signature: "8".repeat(128),
          verdict: "HARMONY",
          room_receipt_ids: admitted.map((item) => item.receipt_id),
          tumbler_transcript_sha256: "1".repeat(64),
          forge_bundle_sha256: "2".repeat(64),
          mirror_dossier_sha256: "a".repeat(64),
          proof_layer_sha256: ["3", "4", "5", "6", "7"].map((value) => value.repeat(64)),
          gift_manifest_sha256: "b".repeat(64),
          forge_replay_checksum: "c".repeat(64),
          forge_event_chain_head: "d".repeat(64),
        };
        current = session({
          state: "SEALED",
          active_room: null,
          chain_head: receipt.chain_head,
          admitted_receipt_ids: admitted.map((item) => item.receipt_id),
        });
        return { session: current, receipt };
      }),
    });
    render(
      <MurderCabinet
        runId={RUN_ID}
        browserSession="browser-session-full-puzzle"
        verifiedEventIdsByRoom={{
          1: [EVENT_ID], 2: [EVENT_ID], 3: [EVENT_ID],
          4: [EVENT_ID], 5: [EVENT_ID], 6: [EVENT_ID],
        }}
        mirrorPreseal={{
          request: {
            seed: 33,
            narrative_focus: "lineage",
            run_id: RUN_ID,
            observations: Array.from({ length: 7 }, () => ({})),
            reflection_batch: {} as never,
            human_subject_token: `sha256:${"9".repeat(64)}`,
            consent: {
              displayed_before_capture: true,
              verbatim_export_authorized: true,
              derived_export_authorized: true,
              ai_handoff_authorized: true,
            },
          },
          mirrorDossierSha256: "a".repeat(64),
          giftManifestSha256: "b".repeat(64),
          archiveSha256: "c".repeat(64),
        }}
        transport={cabinetTransport}
        transformSentence={transform}
        verifyReceipt={async () => true}
      />,
    );

    const roomNames = [
      "Commission", "Twin Nursery", "Public Corridor",
      "One-use Hidden Gate", "Restoration Chamber", "Admission Archive",
    ];
    const numerals = ["I", "II", "III", "IV", "V", "VI"];
    for (let index = 0; index < roomNames.length; index += 1) {
      const room = (index + 1) as 1 | 2 | 3 | 4 | 5 | 6;
      const region = await screen.findByRole("region", {
        name: `Murder room ${numerals[index]}: ${roomNames[index]}`,
      });
      fireEvent.click(within(region).getByRole("button", { name: "Wind the 33-voice cylinder" }));
      for (const label of ROOM_TUMBLERS[room]) {
        fireEvent.click(await within(region).findByRole("button", { name: `Turn tumbler ${label}` }));
      }
      fireEvent.click(within(region).getByRole("button", { name: `Submit Room ${numerals[index]} alignment` }));
    }

    expect(await screen.findByRole("region", { name: "Gate 33 Conductor" })).toBeVisible();
    expect(screen.getAllByRole("region", { name: /Admitted Murder room/u })).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "Conduct the sealed chain" }));
    expect(await screen.findByText("HARMONY")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Assemble the final .wren-gift" }));
    const artifactHeart = await screen.findByRole("region", { name: "Sealed Murder artifact heart" });
    expect(within(artifactHeart).getByRole("link", { name: "Download full-murder-fixture.wren-gift" })).toBeVisible();
    expect(cabinetTransport.attempt).toHaveBeenCalledTimes(6);
    expect(cabinetTransport.conduct).toHaveBeenCalledTimes(1);
    expect(cabinetTransport.artifact).toHaveBeenCalledTimes(1);
  });

  it("verifies and restores the signed receipt ledger before remounting an admitted room", async () => {
    const admitted = roomReceipt();
    const resumed = session({
      active_room: 2,
      chain_head: admitted.chain_head,
      admitted_receipt_ids: [admitted.receipt_id],
    });
    const verify = vi.fn(async () => true);
    render(
      <MurderCabinet
        runId={RUN_ID}
        browserSession="browser-session-resume"
        verifiedEventIdsByRoom={{ 1: [EVENT_ID], 2: [EVENT_ID] }}
        transport={transport({
          commission: vi.fn(async () => ({
            session: resumed,
            verificationKey: VERIFICATION_KEY,
            receipts: [admitted],
            sensoryReceipts: [],
          })),
        })}
        transformSentence={transform}
        verifyReceipt={verify}
      />,
    );

    expect(await screen.findByRole("region", { name: "Murder room II: Twin Nursery" })).toBeVisible();
    expect(screen.getByRole("region", { name: "Admitted Murder room I: Commission" })).toBeVisible();
    expect(verify).toHaveBeenCalledWith(admitted, VERIFICATION_KEY);
  });

  it("restores the exact Room One seed sentence after a browser refresh", async () => {
    const customSentence = "The copper bird remembers the first root exactly.";
    window.sessionStorage.setItem(`living-forge-murder-seed-v1:${RUN_ID}`, customSentence);
    const admitted = roomReceipt();
    render(
      <MurderCabinet
        runId={RUN_ID}
        browserSession="browser-session-seed-refresh"
        verifiedEventIdsByRoom={{ 2: [EVENT_ID] }}
        transport={transport({
          commission: vi.fn(async () => ({
            session: session({
              active_room: 2,
              chain_head: admitted.chain_head,
              admitted_receipt_ids: [admitted.receipt_id],
            }),
            verificationKey: VERIFICATION_KEY,
            receipts: [admitted],
            sensoryReceipts: [],
          })),
        })}
        transformSentence={transform}
        verifyReceipt={async () => true}
      />,
    );

    expect(await screen.findByRole("textbox", { name: "Sentence in the cylinder" })).toHaveValue(customSentence);
  });

  it("withholds a reconnected cabinet when its stored receipt signature does not verify", async () => {
    const admitted = roomReceipt();
    render(
      <MurderCabinet
        runId={RUN_ID}
        browserSession="browser-session-tampered-resume"
        verifiedEventIdsByRoom={{ 1: [EVENT_ID], 2: [EVENT_ID] }}
        transport={transport({
          commission: vi.fn(async () => ({
            session: session({
              active_room: 2,
              chain_head: admitted.chain_head,
              admitted_receipt_ids: [admitted.receipt_id],
            }),
            verificationKey: VERIFICATION_KEY,
            receipts: [admitted],
            sensoryReceipts: [],
          })),
        })}
        transformSentence={transform}
        verifyReceipt={async () => false}
      />,
    );

    expect(await screen.findByText("Murder reconnect ledger did not verify")).toBeVisible();
    expect(screen.queryByText("Twin Nursery")).not.toBeInTheDocument();
  });

  it("does not mount or address any future room", async () => {
    render(
      <MurderCabinet
        runId={RUN_ID}
        browserSession="browser-session-one"
        verifiedEventIdsByRoom={{ 1: [EVENT_ID] }}
        transport={transport()}
        transformSentence={transform}
        verifyReceipt={async () => true}
      />,
    );
    expect(await screen.findByRole("region", { name: "Murder room I: Commission" })).toBeVisible();
    expect(screen.queryByText("Twin Nursery")).not.toBeInTheDocument();
    expect(screen.queryByText("Public Corridor")).not.toBeInTheDocument();
  });

  it("opens exactly one smaller room only after an admitted signed receipt", async () => {
    const admitted = roomReceipt();
    const next = session({
      active_room: 2,
      chain_head: admitted.chain_head,
      admitted_receipt_ids: [admitted.receipt_id],
    });
    const cabinetTransport = transport({
      attempt: vi.fn(async () => ({ session: next, receipt: admitted })),
    });
    render(
      <MurderCabinet
        runId={RUN_ID}
        browserSession="browser-session-two"
        verifiedEventIdsByRoom={{ 1: [EVENT_ID], 2: [EVENT_ID] }}
        transport={cabinetTransport}
        transformSentence={transform}
        verifyReceipt={async () => true}
      />,
    );
    const roomOne = await screen.findByRole("region", { name: "Murder room I: Commission" });
    fireEvent.click(within(roomOne).getByRole("button", { name: "Wind the 33-voice cylinder" }));
    for (const label of [1, 2, 3, 4, 5]) {
      fireEvent.click(await within(roomOne).findByRole("button", { name: `Turn tumbler ${label}` }));
    }
    fireEvent.click(within(roomOne).getByRole("button", { name: "Submit Room I alignment" }));

    expect(await screen.findByRole("region", { name: "Murder room II: Twin Nursery" })).toBeVisible();
    expect(screen.getByRole("region", { name: "Admitted Murder room I: Commission" })).toBeVisible();
    expect(screen.queryByText("Public Corridor")).not.toBeInTheDocument();
    expect(cabinetTransport.attempt).toHaveBeenCalledTimes(1);
  });

  it("refuses to open the next room when the receipt signature is invalid", async () => {
    const admitted = roomReceipt();
    const next = session({
      active_room: 2,
      chain_head: admitted.chain_head,
      admitted_receipt_ids: [admitted.receipt_id],
    });
    const cabinetTransport = transport({
      attempt: vi.fn(async () => ({ session: next, receipt: admitted })),
    });
    render(
      <MurderCabinet
        runId={RUN_ID}
        browserSession="browser-session-bad-signature"
        verifiedEventIdsByRoom={{ 1: [EVENT_ID], 2: [EVENT_ID] }}
        transport={cabinetTransport}
        transformSentence={transform}
        verifyReceipt={async () => false}
      />,
    );
    const roomOne = await screen.findByRole("region", { name: "Murder room I: Commission" });
    fireEvent.click(within(roomOne).getByRole("button", { name: "Wind the 33-voice cylinder" }));
    for (const label of [1, 2, 3, 4, 5]) {
      fireEvent.click(await within(roomOne).findByRole("button", { name: `Turn tumbler ${label}` }));
    }
    fireEvent.click(within(roomOne).getByRole("button", { name: "Submit Room I alignment" }));

    expect(await within(roomOne).findByRole("alert")).toHaveTextContent("signature did not verify");
    expect(screen.queryByText("Twin Nursery")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Murder room I: Commission" })).toBeVisible();
  });

  it("records a SCAR without opening a future room", async () => {
    const scar = roomReceipt({
      outcome: "SCAR",
      next_room: null,
      strikes: 1,
      scramble_commitment_sha256: "c".repeat(64),
    });
    const cabinetTransport = transport({
      attempt: vi.fn(async () => ({
        session: session({ strikes: [1, 0, 0, 0, 0, 0, 0], chain_head: scar.chain_head }),
        receipt: scar,
      })),
    });
    render(
      <MurderCabinet
        runId={RUN_ID}
        browserSession="browser-session-scar"
        verifiedEventIdsByRoom={{ 1: [EVENT_ID] }}
        transport={cabinetTransport}
        transformSentence={transform}
        verifyReceipt={async () => true}
      />,
    );
    const room = await screen.findByRole("region", { name: "Murder room I: Commission" });
    fireEvent.click(within(room).getByRole("button", { name: "Wind the 33-voice cylinder" }));
    fireEvent.click(await within(room).findByRole("button", { name: "Turn tumbler 1" }));
    expect(within(room).getByRole("button", { name: "Turn tumbler 1" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(await within(room).findByRole("button", { name: "Submit Room I alignment" }));
    expect(await screen.findByRole("status", { name: "Murder room outcome" })).toHaveTextContent("SCAR");
    expect(within(room).getByRole("button", { name: "Turn tumbler 1" })).toHaveAttribute("aria-pressed", "false");
    expect(within(room).getByRole("button", { name: "Turn tumbler 1" }).closest("article"))
      .not.toHaveAttribute("data-scramble-offset", "0");
    expect(screen.queryByText("Twin Nursery")).not.toBeInTheDocument();
  });

  it("requires the tactile C-E-G recovery sequence and preserves the strike count", async () => {
    const locked = session({
      state: "LOCKJAW",
      strikes: [3, 0, 0, 0, 0, 0, 0],
    });
    const recoveredSession = session({
      state: "ROOM_ACTIVE",
      strikes: [3, 0, 0, 0, 0, 0, 0],
      chain_head: "d".repeat(64),
    });
    const recoveryReceipt: MurderRecoveryReceipt = {
      schema: "murder.receipt/v1",
      receipt_id: `sha256:${"d".repeat(64)}`,
      session_id: SESSION_ID,
      run_id: RUN_ID,
      prior_chain_head: HEAD,
      chain_head: recoveredSession.chain_head,
      kernel_sha256: "7".repeat(64),
      rules_sha256: "7160f11b70fddafee1e9b1d1841dae7ddbc436f4574cc10ec066bcc557e3b3f2",
      issued_at: "2026-12-05T20:00:02.000Z",
      key_id: "murder-test-v1",
      signature: "8".repeat(128),
      room: 1,
      recovery_pattern: ["C", "E", "G"],
      strikes_preserved: 3,
      outcome: "ROOM_ACTIVE",
    };
    const cabinetTransport = transport({
      commission: vi.fn(async () => ({
        session: locked,
        verificationKey: VERIFICATION_KEY,
        receipts: [],
        sensoryReceipts: [],
      })),
      recover: vi.fn(async () => ({ session: recoveredSession, receipt: recoveryReceipt })),
    });
    render(
      <MurderCabinet
        runId={RUN_ID}
        browserSession="browser-session-lockjaw"
        verifiedEventIdsByRoom={{ 1: [EVENT_ID] }}
        transport={cabinetTransport}
        transformSentence={transform}
        verifyReceipt={async () => true}
      />,
    );
    const recovery = await screen.findByRole("region", { name: "LOCKJAW recovery" });
    expect(within(recovery).getByRole("button", { name: "Release LOCKJAW" })).toBeDisabled();
    for (const note of ["C", "E", "G"]) {
      fireEvent.click(within(recovery).getByRole("button", { name: `Strike ${note}` }));
    }
    fireEvent.click(within(recovery).getByRole("button", { name: "Release LOCKJAW" }));
    await waitFor(() => expect(cabinetTransport.recover).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Three strikes remain in the ledger.")).toBeVisible();
    expect(screen.queryByText("Twin Nursery")).not.toBeInTheDocument();
  });
});
