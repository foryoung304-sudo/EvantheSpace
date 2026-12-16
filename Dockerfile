FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci

FROM node:24-bookworm-slim AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOME=/tmp
RUN addgroup --system --gid 1001 evanthe && adduser --system --uid 1001 --ingroup evanthe evanthe
COPY --from=builder --chown=evanthe:evanthe /app/package.json /app/package-lock.json /app/next.config.mjs /app/tsconfig.json ./
COPY --from=builder --chown=evanthe:evanthe /app/node_modules ./node_modules
COPY --from=builder --chown=evanthe:evanthe /app/.next ./.next
COPY --from=builder --chown=evanthe:evanthe /app/public ./public
COPY --from=builder --chown=evanthe:evanthe /app/drizzle ./drizzle
COPY --from=builder --chown=evanthe:evanthe /app/scripts ./scripts
COPY --from=builder --chown=evanthe:evanthe /app/src/server ./src/server
USER evanthe
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
