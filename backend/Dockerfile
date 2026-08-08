# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# Stage 1: deps
# Install ALL dependencies (including dev) once, cached separately from
# source code so `docker build` doesn't reinstall packages on every code
# change — only when package*.json actually changes.
# ---------------------------------------------------------------------------
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---------------------------------------------------------------------------
# Stage 2: build
# Generate the Prisma client and compile TypeScript to dist/.
# ---------------------------------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npx prisma generate
COPY . .
RUN npm run build

# ---------------------------------------------------------------------------
# Stage 3: production dependencies only
# A separate install with --omit=dev so the final image doesn't carry
# devDependencies (typescript, eslint, jest, ...) it doesn't need at runtime.
# ---------------------------------------------------------------------------
FROM node:22-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# ---------------------------------------------------------------------------
# Stage 4: runtime
# Minimal final image: compiled JS + generated Prisma client + prod deps
# only. Runs as a non-root user.
# ---------------------------------------------------------------------------
FROM node:22-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production

# Non-root user for defense-in-depth — a compromised process shouldn't
# have write access to the rest of the container filesystem.
RUN addgroup -S nodejs && adduser -S nestjs -G nodejs

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/prisma ./prisma
COPY package.json ./

USER nestjs

EXPOSE 3000

# Container-level health check, complements the /health endpoint and lets
# `docker ps` / orchestrators see container health without extra tooling.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3000/health', (r) => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"

CMD ["node", "dist/main.js"]
