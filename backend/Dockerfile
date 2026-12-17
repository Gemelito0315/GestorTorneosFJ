# Backend productivo para NestJS + Prisma 7 + sharp (PostgreSQL externo + Cloudflare R2)
FROM node:24-slim AS builder

WORKDIR /app

COPY package*.json ./
COPY prisma ./prisma
COPY prisma.config.ts tsconfig*.json nest-cli.json ./

# Prisma 7 lee DATABASE_URL durante postinstall (prisma generate)
ARG DATABASE_URL="postgresql://dummy:dummy@localhost:5432/dummy?schema=public"
ENV DATABASE_URL=$DATABASE_URL

RUN npm ci

COPY src ./src
RUN npm run build

FROM node:24-slim AS runner

WORKDIR /app
ENV NODE_ENV=production

# sharp y Prisma requieren libc/openssl mínimos presentes en debian slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./

# --omit=dev omite devDependencies (donde vive prisma CLI); instalamos el mismo paquete prisma
# sin tocar package.json para poder ejecutar "prisma migrate deploy" al iniciar el contenedor.
RUN npm ci --omit=dev --ignore-scripts \
  && npm install --no-save --ignore-scripts prisma@7.10.1 \
  && npm cache clean --force

COPY --from=builder /app/dist ./dist

EXPOSE 3000

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main"]
