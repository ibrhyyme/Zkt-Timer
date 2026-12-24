# --- Stage 1: Builder ---
# Same image as the runtime stage. bookworm is pinned on purpose: the Prisma CLI
# picks its schema engine by the system OpenSSL (bookworm = 3.0.x), and the plain `24-slim`
# tag would silently move to a newer Debian when Docker changes its default. This
# node_modules never reaches the runtime image below: only build/*, dist/, and
# public/ are copied out, and the runtime stage installs its own node_modules.
FROM node:24-bookworm-slim AS builder

WORKDIR /app

# Sistem bağımlılıkları (Python, make, g++ gerekebilir node-gyp için)
RUN apt-get update && \
    apt-get install -y --no-install-recommends openssl python3 make g++ && \
    apt-get clean && \
    rm -rf /var/lib/apt/lists/*

# Bağımlılıkları yükle (vendor/: package.json'daki file: bağımlılıkları, örn. cubejs)
COPY package.json yarn.lock ./
COPY vendor ./vendor
RUN yarn install --frozen-lockfile --network-timeout 600000 --network-concurrency 4

# Kaynak kodları kopyala
COPY . .

# Production ortamı değişkenleri
ENV NODE_ENV=production
ENV DEPLOYING=true
ENV PRO_ENABLED=true

# Deploy versiyonu (cache-busting icin) -- docker-compose args'tan gelir
ARG RELEASE_NAME=dev
ENV RELEASE_NAME=$RELEASE_NAME

# Insan-okunabilir urun surumu (CalVer "26.8.1") -- duyurularda kullanilir, admin
# dashboard'da gosterilir. RELEASE_NAME ile ayni yerde durmasi kasitli: ikisi de
# `yarn install`dan SONRA geldigi icin her deploy'da degismeleri bagimlilik
# layer cache'ini bozmuyor.
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION

# Derleme işlemi (Typescript -> Javascript)
# 1. build klasörünü oluştur
# 2. Prisma ve GraphQL kodlarını üret
# 3. yarn deploy (build, compile-server, compile-shared çalıştırır)
RUN rm -rf build && \
    mkdir -p build client/@types/generated && \
    npx prisma generate && \
    yarn deploy

# Gereksiz typescript kaynaklarını temizle ve build edilenleri yerine taşı
# DİKKAT: 'dist' klasörünü silmiyoruz, Nginx için gerekli!
RUN cp -r ./server/resources/email_templates ./build/server/resources/email_templates && \
    cp ./server/resources/not_found.html ./build/server/resources/not_found.html

# --- Stage 2: Runtime (Final Image) ---
FROM node:24-bookworm-slim

ENV NODE_ENV=production

WORKDIR /app

# Runtime için gerekli sistem kütüphaneleri (Prisma için openssl şart)
RUN apt-get update && \
    apt-get install -y --no-install-recommends openssl && \
    apt-get clean && \
    rm -rf /var/lib/apt/lists/*

# Non-root user — container escape sonrasinda root erisim engeli
# node:*-slim image'inda 'node' user'i (UID 1000) hazir gelir, onu kullaniyoruz.
# Every file gets its owner while it is written: the install runs as node and each COPY
# below carries --chown. Never a `chown -R /app` at the end: it copies all of node_modules
# into a second layer (2-3.5 min per deploy, plus over a minute of image export).
# /app must stay writable: the server writes sitemaps and uploads under it.
RUN chown node:node /app
USER node

# Sadece production bağımlılıklarını yüklemek için package.json
COPY --chown=node:node package.json yarn.lock ./
COPY --chown=node:node vendor ./vendor
# --ignore-engines: Yarn 1.x'in engine uyumluluk taraması, --production filtrelemesinden
# ÖNCE (Fetching packages aşamasında) yarn.lock'taki TÜM girdileri (devDependencies dahil)
# kontrol ediyor. Runtime'da hiç kurulmayacak bir dev paketinin engines aralığı
# (Node 20 döneminde @capacitor/cli >=22 istiyordu) bu kurulumu durdurmasın diye duruyor.
# Prisma CLI bu kurulumda VAR: @prisma/client onu optional peer olarak istiyor ve Yarn 1
# devDependencies'teki peer'i --production'da da kuruyor. Entrypoint'teki db push buna bağlı.
RUN yarn install --production --frozen-lockfile --ignore-engines --network-timeout 600000 --network-concurrency 4 && yarn cache clean

# Builder aşamasından derlenmiş dosyaları al
# 1. Server kodu (Compiled JS)
COPY --chown=node:node --from=builder /app/build/server ./server
# 2. Shared kodu (Compiled JS)
COPY --chown=node:node --from=builder /app/build/shared ./shared
# 2b. Shared data (JSON dosyalari Babel tarafindan derlenmiyor — runtime'da require ile yukleniyor)
COPY --chown=node:node --from=builder /app/shared/data ./shared/data
# 3. Client build dosyaları (Nginx için gerekli statik dosyalar)
COPY --chown=node:node --from=builder /app/dist ./dist
# 3b. Ana paketin source map'i (esbuild.js yazar). dist/ disinda: public degil, yalniz
# hata raporlarini cozmek icin sunucu okur (server/util/client_crash/source_map.ts).
COPY --chown=node:node --from=builder /app/sourcemaps ./sourcemaps
# 4. Public klasörü (Resimler vs. için)
COPY --chown=node:node --from=builder /app/public ./public
# 5. Prisma şeması ve client (Runtime'da gerekebilir)
COPY --chown=node:node --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --chown=node:node --from=builder /app/schema.prisma ./schema.prisma
COPY --chown=node:node --from=builder /app/prisma.config.ts ./prisma.config.ts

# KRITIK: Server kodu, runtime'da 'client/util/algorithms' klasörüne ihtiyaç duyuyor.
# Bu yüzden derlenmiş client kodunu (build/client) değil, orijinal client kaynak kodunun bir kısmını da kopyalamalıyız.
# Ancak build edilen server dosyasının içinde require yolu '../../../client/...' şeklindedir.
# Bu yapıya uymak için 'client' klasörünü oluşturup içine gerekli dosyaları koymalıyız.
# Not: 'build/client' zaten derlenmiş JS dosyalarıdır, server bunları kullanabilir.
COPY --chown=node:node --from=builder /app/build/client ./client
# i18n çeviri JSON dosyaları (Babel bunları derlemiyor, runtime'da require ile yükleniyor)
COPY --chown=node:node --from=builder /app/client/i18n/locales ./client/i18n/locales

# Entrypoint script - container başlarken prisma db push çalıştırır
COPY --chown=node:node docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x ./docker-entrypoint.sh

# /app/public/uploads klasoru kullanici tarafindan yazilabilir olmali (volume mount)
RUN mkdir -p /app/public/uploads

EXPOSE 3000

# Only sets the status in `docker ps`: nothing restarts or waits on it, deploy.yml runs its own
# check. The start period covers the db push before the server listens. The slim image has no curl.
HEALTHCHECK --interval=60s --timeout=10s --start-period=300s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/version').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

# Entrypoint kullan - önce DB sync, sonra sunucu başlatma
ENTRYPOINT ["./docker-entrypoint.sh"]