import { createHash } from "node:crypto";

import { z } from "zod";

import { ConductorReceiptSchema, MurderRoomReceiptSchema } from "../../../../../../lib/murder/contracts";
import { canonicalJson } from "../../../../../../lib/run-store/verify-event";
import { getMurderApiRuntime } from "../../../../../../server/murder/api-runtime";
import { FinalGiftCompiler } from "../../../../../../server/murder/final-gift-compiler";
import {
  enforceMurderRateLimit,
  MurderHttpError,
  murderErrorResponse,
  readBoundedJson,
  requireBrowserSession,
} from "../../../../../../server/murder/http";

export const runtime = "nodejs";

const Sha256IdSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const ArtifactRequestSchema = z.strictObject({
  run_id: Sha256IdSchema,
  sentence: z.string().min(1).max(4_096),
  mirror_preseal: z.strictObject({
    seed: z.number().int().min(0).max(4_294_967_295),
    narrative_focus: z.enum(["fixed", "random", "lineage"]),
    run_id: Sha256IdSchema,
    observations: z.array(z.unknown()).length(7),
    reflection_batch: z.record(z.string(), z.unknown()),
    human_subject_token: Sha256IdSchema,
    consent: z.strictObject({
      displayed_before_capture: z.boolean(),
      verbatim_export_authorized: z.boolean(),
      derived_export_authorized: z.boolean(),
      ai_handoff_authorized: z.boolean(),
    }),
  }),
});

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly sessionId: string }> },
): Promise<Response> {
  try {
    const browserSession = requireBrowserSession(request);
    const runtimeState = await getMurderApiRuntime();
    await enforceMurderRateLimit({ runtime: runtimeState, request, browserSession });
    const { sessionId } = await context.params;
    const input = ArtifactRequestSchema.parse(await readBoundedJson(request, 1_500_000));
    if (sessionId !== runtimeState.forge.sessionId(browserSession, input.run_id)) {
      throw new MurderHttpError(409, "Final Murder gift is not bound to this Forge browser run");
    }
    const snapshot = await runtimeState.authority.snapshot({ sessionId, runId: input.run_id });
    if (snapshot.session.state !== "SEALED" || input.mirror_preseal.run_id !== input.run_id) {
      throw new MurderHttpError(409, "Final Murder gift requires the sealed Conductor and its exact Mirror preseal");
    }
    const conductor = ConductorReceiptSchema.parse(snapshot.receipts.at(-1));
    const roomReceipts = snapshot.receipts
      .filter((receipt) => "attempt" in receipt && receipt.outcome === "ADMITTED")
      .map((receipt) => MurderRoomReceiptSchema.parse(receipt));
    if (roomReceipts.length !== 6
      || conductor.room_receipt_ids.join("\n") !== roomReceipts.map((receipt) => receipt.receipt_id).join("\n")) {
      throw new MurderHttpError(409, "Final Murder gift requires the exact six admitted room receipts");
    }
    const outputs = runtimeState.authority.transformAll(input.sentence);
    if (outputs.length !== 33) {
      throw new MurderHttpError(409, "Final Murder gift requires all 33 server transformations");
    }
    const inputSha256 = sha256(input.sentence);
    if (roomReceipts.some((receipt) => receipt.input_sha256 !== inputSha256)) {
      throw new MurderHttpError(409, "Final Murder gift sentence does not match the immutable Room One seed");
    }
    const transcript = outputs.map((output, index) => ({
      label: index + 1,
      input_sha256: inputSha256,
      output_sha256: sha256(output),
    }));
    const transcriptBytes = transcript.map((row) => canonicalJson(row)).join("\n") + "\n";
    if (sha256(transcriptBytes) !== conductor.tumbler_transcript_sha256) {
      throw new MurderHttpError(409, "Final Murder gift transcript does not match the signed Conductor");
    }
    const origin = process.env.FORGE_ENGINE_ORIGIN;
    if (!origin) throw new Error("FORGE_ENGINE_ORIGIN is required to compile the final Murder gift");
    const artifact = await new FinalGiftCompiler({ origin }).compile({
      mirror_preseal: input.mirror_preseal,
      murder: {
        transcript,
        room_receipts: roomReceipts,
        conductor_receipt: conductor,
        render_receipts: snapshot.sensoryReceipts,
        verification_key: runtimeState.authority.verificationKey(),
      },
    });
    const objectSha256 = `sha256:${artifact.archiveSha256}` as const;
    const custody = await runtimeState.artifactVault.deposit({
      bytes: artifact.bytes,
      metadata: {
        object_sha256: objectSha256,
        byte_count: artifact.bytes.byteLength,
        media_type: "application/vnd.wrentech.wren-gift",
        semantic_role: "wren-gift",
        run_id: input.run_id,
        generation: 1,
        parent_object_sha256: `sha256:${artifact.parentArchiveSha256}`,
      },
    });
    if (custody.identity.object_sha256 !== objectSha256
      || custody.identity.state !== "MATERIALIZED_VERIFIED"
      || custody.transition.object_sha256 !== objectSha256
      || custody.transition.to_state !== "MATERIALIZED_VERIFIED") {
      throw new Error("Final Murder gift custody did not reach dual verified state");
    }
    return new Response(new Uint8Array(artifact.bytes).buffer, {
      status: 200,
      headers: {
        "cache-control": "no-store",
        "content-disposition": `attachment; filename="${artifact.filename}"`,
        "content-type": "application/vnd.wrentech.wren-gift",
        "x-wren-gift-sha256": `sha256:${artifact.archiveSha256}`,
        "x-wren-gift-root": `sha256:${artifact.giftRootSha256}`,
        "x-parent-wren-gift-sha256": `sha256:${artifact.parentArchiveSha256}`,
        "x-parent-wren-gift-root": `sha256:${artifact.parentGiftRootSha256}`,
        "x-murder-capsule-sha256": `sha256:${artifact.murderCapsuleSha256}`,
        "x-helix-object-sha256": custody.identity.object_sha256,
        "x-helix-receipt-id": custody.transition.receipt_id,
        "x-helix-custody": "dual",
      },
    });
  } catch (error) {
    return murderErrorResponse(error);
  }
}
