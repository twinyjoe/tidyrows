# The engine for the live site. Local development does not use this.

# The same version as in rust-toolchain.toml.
FROM rust:1.101.0-slim-trixie AS build
WORKDIR /engine

# Builds all packages with an empty program first. They take long, and a change in
# our own code can then reuse them.
COPY Cargo.toml Cargo.lock ./
RUN mkdir src \
    && echo 'fn main() {}' > src/main.rs \
    && touch src/lib.rs \
    && cargo build --release --locked

COPY src src
COPY sample sample
# Cargo compares times, and our files may be older than the empty program.
RUN touch src/main.rs src/lib.rs && cargo build --release --locked

FROM debian:trixie-slim
# The certificates are for the encrypted connection to the bucket.
RUN apt-get update \
    && apt-get install --yes --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build /engine/target/release/tidyrows-engine /usr/local/bin/

# Other computers may connect. The host sets PORT.
ENV HOST=0.0.0.0
# A forgotten setting stops the start. Files on the disk of a container would be
# lost with it, and nobody would notice.
ENV STORAGE_BACKEND=s3
# Gives memory back after each job. Without these, glibc keeps it, and a second
# large file can need more than the 512 MB of the free host.
ENV MALLOC_MMAP_THRESHOLD_=131072 MALLOC_ARENA_MAX=2

USER nobody
CMD ["tidyrows-engine"]
