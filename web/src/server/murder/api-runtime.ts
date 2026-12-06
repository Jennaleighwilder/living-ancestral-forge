import { getRunTransport } from "../run-transport/singleton";
import { createProductionAuthority, type MurderAuthority } from "./authority";
import { ForgeBinding } from "./forge-binding";
import { MirrorEvidenceVerifier } from "./mirror-evidence-verifier";
import type { MurderRateLimitRequest, MurderRateLimitResult } from "./store";

export interface MurderRateLimiter {
  consumeRateLimit(request: MurderRateLimitRequest): Promise<MurderRateLimitResult>;
}

export interface MurderConductorEvidenceRequest {
  readonly runId: string;
  readonly roomReceiptIds: readonly string[];
  readonly mirrorDossierSha256: string;
  readonly giftManifestSha256: string;
  readonly mirrorPreseal: unknown;
}

export interface MurderConductorEvidenceDecision {
  readonly mirrorDossierValid: boolean;
  readonly giftManifestValid: boolean;
}

export interface MurderConductorEvidenceVerifier {
  verify(
    request: MurderConductorEvidenceRequest,
  ): Promise<MurderConductorEvidenceDecision>;
}

const missingMirrorEngineVerifier: MurderConductorEvidenceVerifier = {
  async verify() {
    throw new Error("FORGE_ENGINE_ORIGIN is required to verify the Mirror pre-seal");
  },
};

function productionConductorVerifier(): MurderConductorEvidenceVerifier {
  const origin = process.env.FORGE_ENGINE_ORIGIN;
  return origin ? new MirrorEvidenceVerifier({ origin }) : missingMirrorEngineVerifier;
}

export interface MurderApiRuntime {
  readonly authority: MurderAuthority;
  readonly forge: ForgeBinding;
  readonly rateLimiter: MurderRateLimiter;
  readonly conductorVerifier: MurderConductorEvidenceVerifier;
}

let configured: MurderApiRuntime | null = null;
let production: Promise<MurderApiRuntime> | null = null;

export function configureMurderApiRuntime(runtime: MurderApiRuntime): void {
  configured = runtime;
}

export async function getMurderApiRuntime(): Promise<MurderApiRuntime> {
  if (configured) return configured;
  production ??= createProductionAuthority().then((authority) => ({
    authority,
    forge: new ForgeBinding(getRunTransport()),
    rateLimiter: authority,
    conductorVerifier: productionConductorVerifier(),
  }));
  return production;
}
