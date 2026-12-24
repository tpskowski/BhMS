FROM node:24-trixie-slim AS web
WORKDIR /build
COPY package*.json ./
RUN npm ci --no-fund --no-audit
COPY tsconfig*.json index.html vite.config.ts ./
COPY src src
COPY public public
COPY shared shared
RUN npm run build

FROM rust:1.100-trixie AS server
WORKDIR /build
COPY Cargo.toml Cargo.lock build.rs ./
COPY migrations migrations
COPY backend backend
RUN cargo build --release --locked -j 2

FROM debian:trixie-slim AS runtime
WORKDIR /app
ENV HOST=0.0.0.0 PORT=3003 DATA_DIR=/app/data BACKUP_DIR=/app/backups QM_ENV=production
RUN install -d -m 0700 -o 1000 -g 1000 /app/data /app/backups
COPY --from=web /build/dist ./dist
COPY --from=server /build/target/release/bhms /usr/local/bin/bhms
USER 1000:1000
EXPOSE 3003
HEALTHCHECK --interval=30s --timeout=6s --start-period=60s --retries=3 CMD ["bhms","health"]
ENTRYPOINT ["bhms"]
