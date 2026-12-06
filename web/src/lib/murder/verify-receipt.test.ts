// @vitest-environment node

import { generateKeyPairSync } from "node:crypto";

import { describe, expect, it } from "vitest";

import { createEd25519Signer } from "../../server/murder/signing";
import { verifyMurderReceipt } from "./verify-receipt";

describe("browser Murder receipt verification", () => {
  it("recomputes the receipt identity and verifies the Ed25519 signature", async () => {
    const { privateKey } = generateKeyPairSync("ed25519");
    const signer = createEd25519Signer({ keyId: "murder-browser-test-v1", privateKey });
    const receipt = signer.sign({
      schema: "murder.receipt/v1",
      session_id: `sha256:${"1".repeat(64)}`,
      room: 1,
      outcome: "ADMITTED",
      nested: { z: 2, a: [true, "bound"] },
    });

    await expect(verifyMurderReceipt(receipt, signer.verificationKey)).resolves.toBe(true);
    await expect(verifyMurderReceipt({ ...receipt, room: 2 }, signer.verificationKey)).resolves.toBe(false);
    await expect(verifyMurderReceipt(receipt, {
      ...signer.verificationKey,
      key_id: "murder-other-key-v1",
    })).resolves.toBe(false);
  });
});
