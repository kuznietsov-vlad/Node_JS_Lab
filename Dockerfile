# syntax=docker/dockerfile:1
# Один образ для стейджу й проду (рішення студента, adr/0011): різниця — лише змінні оточення.
# Збирається тільки в CI з main: docker build --build-arg GIT_SHA=<commit> .

# Закріпити digest після першої збірки (див. adr/0011): ARG NODE_IMAGE=node:22-bookworm-slim@sha256:…
ARG NODE_IMAGE=node:22-bookworm-slim

# --- збірка TypeScript → dist/ -------------------------------------------------
FROM ${NODE_IMAGE} AS build
WORKDIR /app
# package.json бібліотек-workspace потрібні npm ci ще до копіювання коду (Завдання 5)
COPY package.json package-lock.json .npmrc ./
COPY packages/balances/package.json ./packages/balances/
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY packages/balances/tsconfig.build.json ./packages/balances/
COPY packages/balances/src ./packages/balances/src
COPY src ./src
RUN npm run build

# --- лише runtime-залежності (postgres + workspace-бібліотеки) — без Stryker, Biome, TypeScript
FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages/balances/package.json ./packages/balances/
RUN npm ci --omit=dev

# --- runtime ------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# @dilymo/balances: node_modules/@dilymo/balances — симлінк на ../../packages/balances
COPY --from=build /app/packages/balances/package.json ./packages/balances/
COPY --from=build /app/packages/balances/dist ./packages/balances/dist
COPY db ./db
COPY package.json ./

# SHA коміту для /version; без нього production не стартує (src/app/version.ts)
ARG GIT_SHA
ENV GIT_SHA=${GIT_SHA}
LABEL org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.source="https://github.com/kuznietsov-vlad/Node_JS_Lab"

USER node
EXPOSE 3000

# Готовність, а не лише «процес живий»: агент стейджу перемикає трафік лише на healthy-контейнер.
HEALTHCHECK --interval=5s --timeout=3s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/ready').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

# start = міграції структури → сервер. Інші фази тим самим образом: indexes | data | seed | migrate
ENTRYPOINT ["node", "dist/cli.js"]
CMD ["start"]
