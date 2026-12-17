# Backend productivo para NestJS + Prisma 7 + sharp (PostgreSQL externo + Cloudflare R2)
FROM node:24-slim AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY prisma ./prisma
COPY prisma.config.ts tsconfig*.json nest-cli.json ./
COPY src ./src

# Prisma generate necesita una DATABASE_URL dummy en build si prisma.config.ts la lee
ARG DATABASE_URL="postgresql://dummy:dummy@localhost:5432/dummy?schema=public"
ENV DATABASE_URL=$DATABASE_URL

RUN npx prisma generate && npm run build

FROM node:24-slim AS runner

WORKDIR /app
ENV NODE_ENV=production

# sharp y Prisma requieren libc/openssl mínimos presentes en debian slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY prisma ./prisma
COPY prisma.config.ts ./
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/src/generated ./dist/generated

EXPOSE 3000

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main"]
