FROM rust:1-bookworm AS matching
WORKDIR /build
COPY engine/ ./
RUN cargo build --release --locked --bin market

FROM node:22-bookworm-slim AS build
WORKDIR /srv
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json pnpm-lock.yaml ./
COPY patches/ patches/
RUN npm install -g --ignore-scripts pnpm@10.34.0 && pnpm install --frozen-lockfile --ignore-scripts
COPY next.config.ts tsconfig.json instrumentation.ts ./
COPY src/ src/
COPY app/ app/
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_PRIVY_APP_ID
ARG NEXT_PUBLIC_REOWN_PROJECT_ID
RUN test -n "$NEXT_PUBLIC_APP_URL" && test -n "$NEXT_PUBLIC_PRIVY_APP_ID" && pnpm exec next build

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 BM_LOCAL_BACKUPS=0 PYTHONDONTWRITEBYTECODE=1
COPY --from=build /srv/node_modules ./node_modules
COPY --from=build /srv/package.json /srv/next.config.ts ./
COPY --from=build /srv/.next ./.next
COPY --from=build /srv/app ./app
COPY --from=matching /build/target/release/market ./engine/target/debug/market
COPY reputation/*.py ./reputation/
RUN mkdir -p out .next/cache && chown node:node out .next/cache
USER node
CMD ["sh","-c","exec node node_modules/next/dist/bin/next start --hostname 0.0.0.0 --port ${PORT:-3000}"]
