# Tsunagu: one image for the web app, the job worker and the one-shot database migration.
# Build from the repository root:  docker build -f deploy/Dockerfile -t tsunagu .

# The oracle that signs fill decisions for holds (ADR-5), built from this repository's Rust.
FROM rust:1.89-slim-bookworm AS oracle
RUN apt-get update && apt-get install -y --no-install-recommends git pkg-config ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY packages/pocket/rust ./rust
RUN cd rust && cargo build --release --locked -p tsunagu-holds --bin tsunagu-oracle

# TypeScript packages, the worker and the Next.js app.
FROM node:24-bookworm-slim AS build
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm -r --filter "./packages/**" --filter @tsunagu/worker run build \
 && node apps/web/scripts/pocket-integrity.mjs --check \
 && pnpm --filter @tsunagu/web run build

# Runtime: production dependencies only, the built output, and the oracle binary.
FROM node:24-bookworm-slim AS runtime
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends tini ca-certificates && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --create-home --home-dir /home/tsunagu tsunagu
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/package.json /app/pnpm-lock.yaml /app/pnpm-workspace.yaml ./
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/worker/package.json /app/apps/worker/package.json
COPY --from=build /app/apps/worker/dist /app/apps/worker/dist
COPY --from=build /app/apps/web/package.json /app/apps/web/next.config.ts /app/apps/web/
COPY --from=build /app/apps/web/.next /app/apps/web/.next
COPY --from=build /app/apps/web/public /app/apps/web/public
RUN pnpm install --frozen-lockfile --prod --ignore-scripts \
 && rm -rf apps/web/.next/cache packages/pocket/rust \
 && mkdir -p /data/media /data/oracle /data/run && chown -R tsunagu /data
COPY --from=oracle /src/rust/target/release/tsunagu-oracle /usr/local/bin/tsunagu-oracle
ENV ORACLE_BIN=/usr/local/bin/tsunagu-oracle ORACLE_STATE=/data/oracle/state MEDIA_DIR=/data/media
USER tsunagu
EXPOSE 3000
ENTRYPOINT ["tini", "--"]
CMD ["node", "apps/web/node_modules/next/dist/bin/next", "start", "apps/web", "-p", "3000"]
