#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
ROOT_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
SOURCE_DATE_EPOCH_VALUE=${SOURCE_DATE_EPOCH:-1764950400}
CONTAINER_IMAGE='rust@sha256:a45bf1f5d9af0a23b26703b3500d70af1abff7f984a7abef5a104b42c02a292b'
RULES_SHA256='7160f11b70fddafee1e9b1d1841dae7ddbc436f4574cc10ec066bcc557e3b3f2'
BUILD_ROOT=$(mktemp -d)

cleanup() {
  rm -rf "$BUILD_ROOT"
}
trap cleanup EXIT INT TERM

build_once() {
  destination=$1
  mkdir -p "$destination"
  docker build \
    --no-cache \
    --provenance=false \
    --build-arg "SOURCE_DATE_EPOCH=$SOURCE_DATE_EPOCH_VALUE" \
    --output "type=local,dest=$destination" \
    -f "$ROOT_DIR/kernel/Dockerfile" \
    "$ROOT_DIR/kernel"
}

build_once "$BUILD_ROOT/one"
build_once "$BUILD_ROOT/two"

cmp "$BUILD_ROOT/one/murder_kernel.wasm" "$BUILD_ROOT/two/murder_kernel.wasm"
cmp "$BUILD_ROOT/one/native-golden-vector.json" "$BUILD_ROOT/two/native-golden-vector.json"

mkdir -p "$ROOT_DIR/kernel/dist" "$ROOT_DIR/web/public/murder"
cp "$BUILD_ROOT/one/murder_kernel.wasm" "$ROOT_DIR/kernel/dist/murder_kernel.wasm"
cp "$BUILD_ROOT/one/murder_kernel.wasm" "$ROOT_DIR/web/public/murder/murder_kernel.wasm"
cp "$BUILD_ROOT/one/native-golden-vector.json" "$ROOT_DIR/kernel/dist/native-golden-vector.json"

WASM_SHA256=$(shasum -a 256 "$BUILD_ROOT/one/murder_kernel.wasm" | awk '{print $1}')
VECTOR_SHA256=$(shasum -a 256 "$BUILD_ROOT/one/native-golden-vector.json" | awk '{print $1}')
SOURCE_SHA256=$(
  cd "$ROOT_DIR"
  find kernel \
    -type f \
    ! -path 'kernel/target/*' \
    ! -path 'kernel/dist/*' \
    -print \
    | LC_ALL=C sort \
    | while IFS= read -r path; do shasum -a 256 "$path"; done \
    | shasum -a 256 \
    | awk '{print $1}'
)

node - "$ROOT_DIR/kernel/dist/build-manifest.json" <<EOF
const { writeFileSync } = require("node:fs");
const destination = process.argv[2];
const manifest = {
  schema: "murder.kernel-build/v1",
  source_date_epoch: Number("$SOURCE_DATE_EPOCH_VALUE"),
  source_sha256: "$SOURCE_SHA256",
  rules_sha256: "$RULES_SHA256",
  container_image: "$CONTAINER_IMAGE",
  rustc: "rustc 1.83.0 (90b35a623 2024-11-26)",
  cargo: "cargo 1.83.0 (5ffbef321 2024-10-29)",
  target: "wasm32-unknown-unknown",
  wasm_sha256: "$WASM_SHA256",
  native_vector_sha256: "$VECTOR_SHA256",
  reproducible_builds: 2,
};
writeFileSync(destination, JSON.stringify(manifest, null, 2) + "\n");
EOF

printf 'murder_kernel.wasm sha256=%s\n' "$WASM_SHA256"
printf 'native-golden-vector.json sha256=%s\n' "$VECTOR_SHA256"
