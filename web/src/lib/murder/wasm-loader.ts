export type MurderKernelResponse<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

interface MurderWasmExports extends WebAssembly.Exports {
  readonly memory: WebAssembly.Memory;
  readonly murder_alloc: (length: number) => number;
  readonly murder_free: (pointer: number, length: number) => void;
  readonly murder_call: (
    operationPointer: number,
    operationLength: number,
    inputPointer: number,
    inputLength: number,
  ) => bigint;
}

export interface MurderKernel {
  call<T>(operation: string, input: unknown): MurderKernelResponse<T>;
}

function assertExports(exports: WebAssembly.Exports): asserts exports is MurderWasmExports {
  if (!(exports.memory instanceof WebAssembly.Memory)
    || typeof exports.murder_alloc !== "function"
    || typeof exports.murder_free !== "function"
    || typeof exports.murder_call !== "function") {
    throw new TypeError("Murder kernel WASM exports do not match the v1 ABI");
  }
}

function stableArrayBuffer(bytes: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (bytes instanceof ArrayBuffer) return bytes;
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export async function instantiateMurderKernel(
  bytes: ArrayBuffer | Uint8Array,
): Promise<MurderKernel> {
  const result = await WebAssembly.instantiate(stableArrayBuffer(bytes), {});
  const exports = result.instance.exports;
  assertExports(exports);
  const {
    memory,
    murder_alloc: murderAlloc,
    murder_free: murderFree,
    murder_call: murderCall,
  } = exports;

  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", { fatal: true });

  function allocate(value: string) {
    const encoded = encoder.encode(value);
    const pointer = murderAlloc(encoded.byteLength);
    new Uint8Array(memory.buffer, pointer, encoded.byteLength).set(encoded);
    return { pointer, length: encoded.byteLength };
  }

  return {
    call<T>(operation: string, input: unknown): MurderKernelResponse<T> {
      const operationBuffer = allocate(operation);
      const inputBuffer = allocate(JSON.stringify(input));
      let outputPointer = 0;
      let outputLength = 0;
      try {
        const packed = murderCall(
          operationBuffer.pointer,
          operationBuffer.length,
          inputBuffer.pointer,
          inputBuffer.length,
        );
        outputPointer = Number(packed >> 32n);
        outputLength = Number(packed & 0xffff_ffffn);
        const output = new Uint8Array(memory.buffer, outputPointer, outputLength).slice();
        return JSON.parse(decoder.decode(output)) as MurderKernelResponse<T>;
      } finally {
        murderFree(operationBuffer.pointer, operationBuffer.length);
        murderFree(inputBuffer.pointer, inputBuffer.length);
        if (outputLength > 0) murderFree(outputPointer, outputLength);
      }
    },
  };
}

let browserKernel: Promise<MurderKernel> | undefined;

export function loadBrowserMurderKernel(
  path = "/murder/murder_kernel.wasm",
): Promise<MurderKernel> {
  browserKernel ??= fetch(path)
    .then((response) => {
      if (!response.ok) throw new Error(`Murder kernel fetch failed with ${response.status}`);
      return response.arrayBuffer();
    })
    .then(instantiateMurderKernel);
  return browserKernel;
}
