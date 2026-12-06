FROM rust@sha256:a45bf1f5d9af0a23b26703b3500d70af1abff7f984a7abef5a104b42c02a292b AS build

ARG SOURCE_DATE_EPOCH=1764950400
ENV SOURCE_DATE_EPOCH=${SOURCE_DATE_EPOCH} \
    CARGO_INCREMENTAL=0 \
    CARGO_NET_GIT_FETCH_WITH_CLI=true

RUN set -eux; \
    curl -fsSLo /tmp/rust-std-wasm.tar.xz https://static.rust-lang.org/dist/2024-11-28/rust-std-1.83.0-wasm32-unknown-unknown.tar.xz; \
    echo "7d49f11014fba4bb350fb89a23c7676e2cf88c6f640792c2a9d2af8da2947807  /tmp/rust-std-wasm.tar.xz" | sha256sum -c -; \
    tar -xJf /tmp/rust-std-wasm.tar.xz -C /tmp; \
    /tmp/rust-std-1.83.0-wasm32-unknown-unknown/install.sh \
      --prefix="$(rustc --print sysroot)" \
      --disable-ldconfig; \
    rm -rf /tmp/rust-std-wasm.tar.xz /tmp/rust-std-1.83.0-wasm32-unknown-unknown

WORKDIR /work
COPY Cargo.toml Cargo.lock ./
COPY rules ./rules
COPY src ./src
COPY tests ./tests
COPY examples ./examples

RUN cargo test --locked
RUN mkdir -p /out \
    && cargo run --locked --release --example emit_vector > /out/native-golden-vector.json \
    && cargo build --locked --release --target wasm32-unknown-unknown \
    && cp target/wasm32-unknown-unknown/release/murder_kernel.wasm /out/murder_kernel.wasm

FROM scratch AS release
COPY --from=build /out/ /
