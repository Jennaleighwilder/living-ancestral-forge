import type { MurderVerificationKey } from "./contracts";
import { canonicalReceiptBytes } from "./canonical-json";

function bytesFromHex(value: string): Uint8Array {
  if (value.length % 2 !== 0 || !/^[0-9a-f]+$/.test(value)) throw new TypeError("invalid hex");
  return Uint8Array.from(value.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
}

function bytesFromBase64(value: string): Uint8Array {
  const decoded = atob(value);
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
}

function arrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function verifyMurderReceipt(
  receipt: Record<string, unknown>,
  verificationKey: MurderVerificationKey,
): Promise<boolean> {
  try {
    if (receipt.key_id !== verificationKey.key_id) return false;
    const signature = receipt.signature;
    if (typeof signature !== "string" || !/^[0-9a-f]{128}$/.test(signature)) return false;
    const { signature: _signature, ...signable } = receipt;
    const receiptId = signable.receipt_id;
    if (typeof receiptId !== "string" || !/^sha256:[0-9a-f]{64}$/.test(receiptId)) return false;
    const { receipt_id: _receiptId, ...identityBody } = signable;
    const identityDigest = hex(await crypto.subtle.digest(
      "SHA-256",
      arrayBuffer(canonicalReceiptBytes(identityBody)),
    ));
    if (receiptId !== `sha256:${identityDigest}`) return false;
    const publicKey = await crypto.subtle.importKey(
      "spki",
      arrayBuffer(bytesFromBase64(verificationKey.spki_base64)),
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    return crypto.subtle.verify(
      { name: "Ed25519" },
      publicKey,
      arrayBuffer(bytesFromHex(signature)),
      arrayBuffer(canonicalReceiptBytes(signable)),
    );
  } catch {
    return false;
  }
}
