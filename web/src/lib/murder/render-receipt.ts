import { SensoryRenderReceiptSchema, type SensoryRenderReceipt } from "./contracts";
import type { MurderCuePlan } from "./cue-resolver";

interface ReceiptSigner {
  sign<T extends Record<string, unknown>>(payload: T): T & {
    readonly key_id: string;
    readonly receipt_id: string;
    readonly signature: string;
  };
}

interface AuthorityReceipt {
  readonly receipt_id: string;
  readonly session_id: string;
  readonly run_id: string;
  readonly prior_chain_head: string;
  readonly chain_head: string;
  readonly kernel_sha256: string;
  readonly rules_sha256: string;
}

export function createSensoryRenderReceipt(input: Readonly<{
  authorityReceipt: AuthorityReceipt;
  plan: MurderCuePlan;
  signer: ReceiptSigner;
  renderedAt: string;
}>): SensoryRenderReceipt {
  if (input.plan.authority_receipt_id !== input.authorityReceipt.receipt_id
    || input.plan.session_id !== input.authorityReceipt.session_id
    || input.plan.run_id !== input.authorityReceipt.run_id
    || input.plan.presentation_only !== true
    || input.plan.evidence_authority !== false
    || input.plan.unlock_authority !== false) {
    throw new TypeError("sensory plan is not bound to the authority receipt");
  }
  return SensoryRenderReceiptSchema.parse(input.signer.sign({
    schema: "murder.receipt/v1",
    session_id: input.authorityReceipt.session_id,
    run_id: input.authorityReceipt.run_id,
    prior_chain_head: input.authorityReceipt.prior_chain_head,
    chain_head: input.authorityReceipt.chain_head,
    kernel_sha256: input.authorityReceipt.kernel_sha256,
    rules_sha256: input.authorityReceipt.rules_sha256,
    issued_at: input.renderedAt,
    authority_receipt_id: input.authorityReceipt.receipt_id,
    event_id: input.plan.event_id,
    cue_id: input.plan.cue_id,
    cue_state: input.plan.cue_state,
    audio_asset_sha256: input.plan.audio_assets.map((asset) => asset.sha256),
    video_asset_sha256: input.plan.video_assets.map((asset) => asset.sha256),
    asset_manifest_sha256: input.plan.asset_manifest_sha256,
    presentation_only: true,
    evidence_authority: false,
    unlock_authority: false,
    rendered_at: input.renderedAt,
  }));
}
