#!/usr/bin/env bash
# Pull-агент стейджу/проду (рішення студента): раз на 30–60 с (systemd-таймер) перевіряє тег
# образу в GHCR. Новий digest → blue-green:
#   1. пустий колір стартує з новим образом: entrypoint накочує міграції структури й піднімає сервер;
#   2. чекаємо healthy (= /ready: БД + міграції); ні → колір зупиняється, трафік лишається на старому;
#   3. Caddy перемикається на новий колір (reload без розриву з'єднань), перевірка /version через проксі;
#   4. старий колір отримує SIGTERM і коректно завершується;
#   5. фази indexes і data — тим самим образом, уже без старої версії.
# GitHub Actions про цей сервер нічого не знає: ні IP, ні SSH, ні доступу до БД.
set -euo pipefail

DEPLOY_DIR=${DEPLOY_DIR:-$(cd "$(dirname "$0")" && pwd)}
IMAGE=${IMAGE:-ghcr.io/kuznietsov-vlad/node_js_lab:main}
HEALTH_TIMEOUT=${HEALTH_TIMEOUT:-120}
DRAIN_SECONDS=${DRAIN_SECONDS:-10}
STATE="$DEPLOY_DIR/state"

log() { printf '%s agent: %s\n' "$(date -u +%FT%TZ)" "$*"; }
compose() { docker compose --project-directory "$DEPLOY_DIR" --env-file "$DEPLOY_DIR/app.env" --env-file "$STATE/images.env" -f "$DEPLOY_DIR/compose.yml" "$@"; }

mkdir -p "$STATE"
# Один запуск за раз: таймер не накладає деплої один на одного.
exec 9>"$STATE/agent.lock"
flock -n 9 || { log "previous run still in progress"; exit 0; }

[[ -f "$STATE/images.env" ]] || printf 'APP_IMAGE_BLUE=%s\nAPP_IMAGE_GREEN=%s\n' "$IMAGE" "$IMAGE" >"$STATE/images.env"
[[ -f "$STATE/upstream.caddy" ]] || printf 'respond "no active version yet" 503\n' >"$STATE/upstream.caddy"

docker pull --quiet "$IMAGE" >/dev/null
NEW=$(docker image inspect --format '{{index .RepoDigests 0}}' "$IMAGE")
CURRENT=$(cat "$STATE/current_image" 2>/dev/null || true)
[[ "$NEW" == "$CURRENT" ]] && exit 0
if [[ "$NEW" == "$(cat "$STATE/failed_image" 2>/dev/null || true)" ]]; then
  log "skip $NEW: already failed health check (fix and push a new commit)"
  exit 0
fi

ACTIVE=$(cat "$STATE/active_color" 2>/dev/null || true)
if [[ "$ACTIVE" == "blue" ]]; then IDLE=green; else IDLE=blue; fi
SHA=$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$NEW")
log "new image $NEW (sha $SHA): deploying to $IDLE, active=${ACTIVE:-none}"

# 1. Новий колір з новим образом (запис у images.env — щоб рестарт хоста підняв ту саму версію)
sed -i "s#^APP_IMAGE_${IDLE^^}=.*#APP_IMAGE_${IDLE^^}=${NEW}#" "$STATE/images.env"
# БД піднімаємо явно: --no-deps (щоб не чіпати інший колір) не стартує й залежності, і на першому
# розгортанні app падав з `getaddrinfo ENOTFOUND db`. --wait — до healthcheck pg_isready.
compose up -d --wait db
compose up -d --no-deps --force-recreate "app_$IDLE"
CONTAINER=$(compose ps -q "app_$IDLE")

# 2. Готовність: HEALTHCHECK образу = /ready (БД + усі міграції структури)
deadline=$((SECONDS + HEALTH_TIMEOUT))
status=starting
while ((SECONDS < deadline)); do
  status=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$CONTAINER")
  [[ "$status" == healthy ]] && break
  [[ "$status" == unhealthy || "$status" == exited || "$status" == dead ]] && break
  sleep 2
done
if [[ "$status" != healthy ]]; then
  log "app_$IDLE is $status: traffic stays on ${ACTIVE:-none}; last logs:"
  docker logs --tail 20 "$CONTAINER" 2>&1 || true
  compose stop "app_$IDLE" || true
  printf '%s\n' "$NEW" >"$STATE/failed_image"
  exit 1
fi

# 3. Перемикання трафіку (graceful reload Caddy) і перевірка, що проксі віддає нову версію
printf 'reverse_proxy app_%s:3000 {\n\thealth_uri /ready\n\thealth_interval 5s\n}\n' "$IDLE" >"$STATE/upstream.caddy.next"
mv "$STATE/upstream.caddy.next" "$STATE/upstream.caddy"
compose up -d --no-recreate caddy
compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile
served=$(compose exec -T caddy wget -qO- "http://app_$IDLE:3000/version" || true)
[[ "$served" == *"$SHA"* ]] || log "warning: /version of app_$IDLE is '$served', expected $SHA"
printf '%s\n' "$IDLE" >"$STATE/active_color"
log "traffic switched to app_$IDLE"

# 4. Старий колір: дати завершитись поточним запитам, потім SIGTERM (сервер закривається коректно)
if [[ -n "$ACTIVE" ]]; then
  sleep "$DRAIN_SECONDS"
  compose stop "app_$ACTIVE"
fi

# 5. Фази без простою — тим самим образом, коли старої версії вже немає
compose run --rm --no-deps "app_$IDLE" indexes || log "indexes phase failed: will retry on next deploy"
compose run --rm --no-deps "app_$IDLE" data || log "data phase failed: will retry on next deploy"

printf '%s\n' "$NEW" >"$STATE/current_image"
rm -f "$STATE/failed_image"
log "deployed $SHA to app_$IDLE"
