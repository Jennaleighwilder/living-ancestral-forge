import { getRunTransport } from "../run-transport/singleton";
import type { HelixDepositRequest, HelixDepositResult } from "../helix/contracts";
import { getProductionHelixVault } from "../helix/runtime";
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
  readonly forgeBundleSha256: string | null;
}

export interface MurderConductorEvidenceVerifier {
  verify(
    request: MurderConductorEvidenceRequest,
  ): Promise<MurderConductorEvidenceDecision>;
}

export interface MurderArtifactVault {
  deposit(request: HelixDepositRequest): Promise<HelixDepositResult>;
}

// Exact deterministic Forge archive for the only run admitted by the isolated
// development runtime. Production obtains this digest from the verified preseal.
const ISOLATED_REFERENCE_ARCHIVE_SHA256 = "ce841263bf6f6b4c3c476f0e12e87a96db008842bc3d627aa444d56a3f4817d6";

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
  readonly artifactVault: MurderArtifactVault;
}

let configured: MurderApiRuntime | null = null;
let production: Promise<MurderApiRuntime> | null = null;
let isolatedE2e: Promise<MurderApiRuntime> | null = null;

export function useIsolatedMurderE2eRuntime(
  env: Readonly<Record<string, string | undefined>>,
): boolean {
  return env.NODE_ENV === "development" && env.MURDER_E2E_MODE === "1";
}

async function createIsolatedMurderE2eRuntime(): Promise<MurderApiRuntime> {
  const [crypto, fs, path, kernelModule, storeModule, signingModule] = await Promise.all([
    import("node:crypto"),
    import("node:fs/promises"),
    import("node:path"),
    import("../../lib/murder/wasm-loader"),
    import("./memory-store"),
    import("./signing"),
  ]);
  const wasm = await fs.readFile(path.resolve(process.cwd(), "public/murder/murder_kernel.wasm"));
  const kernel = await kernelModule.instantiateMurderKernel(wasm);
  const store = new storeModule.MemoryMurderStore();
  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  const authority = new (await import("./authority")).MurderAuthority({
    store,
    kernel,
    signer: signingModule.createEd25519Signer({ keyId: "murder-e2e-v1", privateKey }),
    scrambleSecretHex: "6b".repeat(32),
    kernelSha256: "3d1aa89a83e782a66bd03f838636d952de079386b22de198d270075c0839d36f",
  });
  return {
    authority,
    forge: new ForgeBinding(getRunTransport()),
    rateLimiter: store,
    conductorVerifier: {
      async verify(request) {
        const preseal = request.mirrorPreseal as {
          readonly run_id?: unknown;
          readonly observations?: unknown;
          readonly consent?: Readonly<Record<string, unknown>>;
        } | null;
        const consent = preseal?.consent;
        const valid = preseal?.run_id === request.runId
          && Array.isArray(preseal?.observations)
          && preseal.observations.length === 7
          && consent?.displayed_before_capture === true
          && consent.verbatim_export_authorized === true
          && consent.derived_export_authorized === true
          && consent.ai_handoff_authorized === true
          && /^[0-9a-f]{64}$/u.test(request.mirrorDossierSha256)
          && /^[0-9a-f]{64}$/u.test(request.giftManifestSha256);
        return {
          mirrorDossierValid: valid,
          giftManifestValid: valid,
          forgeBundleSha256: valid ? ISOLATED_REFERENCE_ARCHIVE_SHA256 : null,
        };
      },
    },
    artifactVault: {
      async deposit() {
        throw new Error("The isolated browser authority cannot release production artifacts");
      },
    },
  };
}

const lazyProductionArtifactVault: MurderArtifactVault = {
  async deposit(request) {
    return (await getProductionHelixVault()).deposit(request);
  },
};

export function configureMurderApiRuntime(runtime: MurderApiRuntime): void {
  configured = runtime;
}

export async function getMurderApiRuntime(): Promise<MurderApiRuntime> {
  if (configured) return configured;
  if (useIsolatedMurderE2eRuntime(process.env)) {
    isolatedE2e ??= createIsolatedMurderE2eRuntime();
    return isolatedE2e;
  }
  production ??= createProductionAuthority().then((authority) => ({
    authority,
    forge: new ForgeBinding(getRunTransport()),
    rateLimiter: authority,
    conductorVerifier: productionConductorVerifier(),
    artifactVault: lazyProductionArtifactVault,
  }));
  return production;
}
