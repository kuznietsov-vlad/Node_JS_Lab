#!/usr/bin/env bash
# Бейзлайн продуктивності (Завдання 5). Для кожного прогону: свіжа копія бази з шаблону
# (записи попередніх прогонів не впливають), запуск сервера як у контейнері (dist/cli.js start,
# NODE_ENV=production), k6, і вбудовані виміри: CPU/RSS процесу Node і CPU PostgreSQL з /proc,
# час у базі й очікування I/O — з pg_stat_statements (track_io_timing; назви колонок PostgreSQL 16).
#   scripts/perf/bench.sh <template-db> <out-dir> [scenarios] [vus-list] [reps] [duration]
set -euo pipefail

TEMPLATE=$1
OUT=$2
SCENARIOS=${3:-"read_hot read_typical write mixed"}
VUS_LIST=${4:-"10 50"}
REPS=${5:-5}
DURATION=${6:-30s}
PGHOST=${PGHOST:-/tmp/pgsock}
PGPORT=${PGPORT:-55432}
PORT=${PORT:-3900}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
PSQL=(psql -h "$PGHOST" -p "$PGPORT" -U postgres -v ON_ERROR_STOP=1 -qAt)
TICKS=$(getconf CLK_TCK)

mkdir -p "$OUT"
node_pid=""; sampler=""
cleanup() {
  local rc=$?
  [[ -n $node_pid ]] && kill "$node_pid" 2>/dev/null || true
  [[ -n $sampler ]] && kill "$sampler" 2>/dev/null || true
  exit "$rc"
}
trap cleanup EXIT
FIXTURE="$OUT/fixture.json"
"${PSQL[@]}" -d "$TEMPLATE" -c "
  WITH m AS (
    SELECT g.id, g.name, json_agg(gm.user_id ORDER BY gm.user_id) AS members
    FROM groups g JOIN group_members gm ON gm.group_id = g.id AND gm.left_at IS NULL
    GROUP BY g.id, g.name)
  SELECT json_build_object(
    'hot', (SELECT json_build_object('id', id, 'members', members) FROM m WHERE name = 'Group 1'),
    'typical', (SELECT json_agg(json_build_object('id', id, 'members', members) ORDER BY name)
                FROM m WHERE name <> 'Group 1'))" >"$FIXTURE"

cpu_ticks() { # сума utime+stime для переданих PID
  local sum=0 pid
  for pid in "$@"; do
    [[ -r /proc/$pid/stat ]] || continue
    read -r -a f < <(sed 's/^.*) //' "/proc/$pid/stat")
    sum=$((sum + f[11] + f[12]))
  done
  echo "$sum"
}
pg_pids() { pgrep -u postgres -f "postgres" | tr '\n' ' '; }

for scenario in $SCENARIOS; do
  for vus in $VUS_LIST; do
    for rep in $(seq 1 "$REPS"); do
      run="$scenario-vus$vus-r$rep"
      db="bench_run"
      "${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $db" -c "CREATE DATABASE $db TEMPLATE $TEMPLATE"

      DATABASE_URL="postgres://postgres@localhost:$PGPORT/$db" NODE_ENV=production PORT=$PORT \
        GIT_SHA=$(git -C "$ROOT" rev-parse HEAD) LOG_LEVEL=info \
        node "$ROOT/dist/cli.js" start >/dev/null 2>"$OUT/$run.server.err" &
      node_pid=$!
      for _ in $(seq 1 100); do curl -sf "http://127.0.0.1:$PORT/ready" >/dev/null && break; sleep 0.1; done

      "${PSQL[@]}" -d "$db" -c "SELECT pg_stat_statements_reset()" >/dev/null
      pg_before=$(pg_pids)
      node_cpu0=$(cpu_ticks "$node_pid")
      pg_cpu0=$(cpu_ticks $pg_before)
      rss_peak=0
      ( while kill -0 "$node_pid" 2>/dev/null; do
          awk '/VmRSS/ {print $2}' "/proc/$node_pid/status" 2>/dev/null; sleep 1
        done ) >"$OUT/$run.rss" &
      sampler=$!

      start=$(date +%s.%N)
      k6 run --quiet --no-color --no-usage-report -e SCENARIO="$scenario" -e VUS="$vus" -e DURATION="$DURATION" \
        -e BASE="http://127.0.0.1:$PORT" -e FIXTURE="$FIXTURE" \
        --summary-export "$OUT/$run.k6.json" "$ROOT/scripts/perf/k6.ts" >"$OUT/$run.k6.log" 2>&1
      wall=$(awk -v a="$start" -v b="$(date +%s.%N)" 'BEGIN { printf "%.3f", b - a }')

      node_cpu1=$(cpu_ticks "$node_pid")
      pg_cpu1=$(cpu_ticks $(pg_pids))
      db_stats=$("${PSQL[@]}" -d "$db" -c "
        SELECT json_build_object(
          'exec_ms', coalesce(sum(total_exec_time), 0),
          'io_read_ms', coalesce(sum(blk_read_time + temp_blk_read_time), 0),
          'io_write_ms', coalesce(sum(blk_write_time + temp_blk_write_time), 0),
          'calls', coalesce(sum(calls), 0),
          'temp_blks_written', coalesce(sum(temp_blks_written), 0))
        FROM pg_stat_statements s JOIN pg_database d ON d.oid = s.dbid WHERE d.datname = '$db'")
      rows=$("${PSQL[@]}" -d "$db" -c "SELECT count(*) FROM expenses")

      kill -TERM "$node_pid"; wait "$node_pid" 2>/dev/null || true
      kill "$sampler" 2>/dev/null || true
      rss_peak=$(sort -n "$OUT/$run.rss" | tail -1)

      cat >"$OUT/$run.metrics.json" <<EOF
{"scenario":"$scenario","vus":$vus,"rep":$rep,"wall_s":$wall,
 "node_cpu_s":$(awk -v d=$((node_cpu1 - node_cpu0)) -v t="$TICKS" 'BEGIN { printf "%.3f", d / t }'),
 "pg_cpu_s":$(awk -v d=$((pg_cpu1 - pg_cpu0)) -v t="$TICKS" 'BEGIN { printf "%.3f", d / t }'),
 "node_rss_peak_kb":${rss_peak:-0},"expenses_after":$rows,"db":$db_stats}
EOF
      echo "$(date +%T) $run done"
    done
  done
done
"${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS bench_run"
