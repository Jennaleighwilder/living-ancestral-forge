import {
  createHash,
  KeyObject,
  createPrivateKey,
  createPublicKey,
  sign as ed25519Sign,
  verify as ed25519Verify,
} from "node:crypto";
import type { MurderVerificationKey } from "../../lib/murder/contracts";
import { canonicalReceiptBytes } from "../../lib/murder/canonical-json";

export interface MurderReceiptSigner {
  readonly keyId: string;
  readonly verificationKey: MurderVerificationKey;
  sign<T extends Record<string, unknown>>(
    payload: T,
  ): T & {
    readonly key_id: string;
    readonly receipt_id: string;
    readonly signature: string;
  };
}

export { canonicalReceiptBytes } from "../../lib/murder/canonical-json";

export function createEd25519Signer(input: {
  readonly keyId: string;
  readonly privateKey: KeyObject | string | Buffer;
}): MurderReceiptSigner {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(input.keyId)) {
    throw new TypeError("invalid Murder signing key ID");
  }
  const privateKey = input.privateKey instanceof KeyObject
    ? input.privateKey
    : createPrivateKey(input.privateKey);
  if (privateKey.type !== "private" || privateKey.asymmetricKeyType !== "ed25519") {
    throw new TypeError("Murder signing key must be an Ed25519 private key");
  }
  const verificationKey = Object.freeze({
    key_id: input.keyId,
    algorithm: "Ed25519" as const,
    spki_base64: createPublicKey(privateKey).export({ type: "spki", format: "der" }).toString("base64"),
  });

  return Object.freeze({
    keyId: input.keyId,
    verificationKey,
    sign<T extends Record<string, unknown>>(payload: T) {
      const keyed = { ...payload, key_id: input.keyId };
      const receiptId = `sha256:${createHash("sha256")
        .update(canonicalReceiptBytes(keyed))
        .digest("hex")}`;
      const signable = { ...keyed, receipt_id: receiptId };
      const signature = ed25519Sign(null, canonicalReceiptBytes(signable), privateKey).toString("hex");
      return Object.freeze({ ...signable, signature });
    },
  });
}

export function publicKeyForSigner(privateKey: KeyObject | string | Buffer): KeyObject {
  const key = privateKey instanceof KeyObject ? privateKey : createPrivateKey(privateKey);
  return createPublicKey(key);
}

export function verifySignedReceipt(
  receipt: Record<string, unknown>,
  publicKey: KeyObject | string | Buffer,
): boolean {
  try {
    const signature = receipt.signature;
    if (typeof signature !== "string" || !/^[0-9a-f]{128}$/.test(signature)) return false;
    const { signature: _discarded, ...signable } = receipt;
    const receiptId = signable.receipt_id;
    if (typeof receiptId !== "string" || !/^sha256:[0-9a-f]{64}$/.test(receiptId)) return false;
    const { receipt_id: _id, ...identityBody } = signable;
    const expectedId = `sha256:${createHash("sha256")
      .update(canonicalReceiptBytes(identityBody))
      .digest("hex")}`;
    if (expectedId !== receiptId) return false;
    return ed25519Verify(
      null,
      canonicalReceiptBytes(signable),
      publicKey,
      Buffer.from(signature, "hex"),
    );
  } catch {
    return false;
  }
}
