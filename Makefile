# Одна команда на кожну дію (рішення студента, Завдання 3).
#   make test      — БД у Docker → залежності → збірка → unit + інтеграційні + E2E
#   make mutation  — Stryker на src/modules/expenses/split.ts → reports/mutation/
#   make coverage  — покриття рядків і гілок
#   make perf-data / make bench / make perf-report — бейзлайн продуктивності (Завдання 5, k6)
# Інша БД (без Docker): make test DB_UP=true TEST_DATABASE_URL=postgres://…/postgres

TEST_DATABASE_URL ?= postgres://postgres:postgres@localhost:55432/postgres
DB_UP ?= docker compose up -d --wait db

export TEST_DATABASE_URL
export LOG_LEVEL ?= silent

.PHONY: test unit integration e2e mutation mutation-baseline coverage db-up db-down check perf-data bench perf-report

node_modules: package-lock.json
	npm ci
	@touch node_modules

db-up:
	$(DB_UP)

test: node_modules db-up
	npm run --silent build
	node --test "tests/**/*.test.ts" "packages/*/test/**/*.test.ts"

unit: node_modules
	node --test "tests/unit/**/*.test.ts" "packages/*/test/**/*.test.ts"

integration: node_modules db-up
	node --test "tests/integration/**/*.test.ts"

e2e: node_modules db-up
	node --test "tests/e2e/**/*.test.ts"

mutation: node_modules
	npx stryker run
	node scripts/mutation-summary.ts reports/mutation/mutation.json

mutation-baseline: node_modules
	npx stryker run stryker.baseline.config.json
	node scripts/mutation-summary.ts reports/mutation/baseline.json

coverage: node_modules db-up
	node --test --experimental-test-coverage --test-coverage-include='src/**' "tests/**/*.test.ts"

check: node_modules
	npm run --silent check

db-down:
	docker compose down -v

# --- Продуктивність (Завдання 5) -------------------------------------------------------------
# Потрібні: PostgreSQL з pg_stat_statements і track_io_timing, k6, psql. Шаблонні бази —
# perf_100k і perf_1000k (30% витрат у «гарячій» групі). Кожен прогін — на свіжій копії.
PERF_PG ?= -h /tmp/pgsock -p 55432 -U postgres
PERF_OUT ?= reports/perf

perf-data: node_modules
	npm run build
	for n in 100000 1000000; do \
	  db=perf_$$((n / 1000))k; \
	  psql $(PERF_PG) -qc "DROP DATABASE IF EXISTS $$db" -c "CREATE DATABASE $$db"; \
	  psql $(PERF_PG) -d $$db -qc "CREATE EXTENSION IF NOT EXISTS pg_stat_statements"; \
	  DATABASE_URL=postgres://postgres@localhost:55432/$$db node dist/cli.js migrate; \
	  DATABASE_URL=postgres://postgres@localhost:55432/$$db node dist/cli.js indexes; \
	  psql $(PERF_PG) -d $$db -q -v expenses=$$n -f scripts/perf/gen.sql >/dev/null; \
	done

bench: node_modules
	npm run build
	scripts/perf/bench.sh perf_100k $(PERF_OUT)/100k
	scripts/perf/bench.sh perf_1000k $(PERF_OUT)/1m

perf-report:
	node scripts/perf/report.ts $(PERF_OUT)/100k
	node scripts/perf/report.ts $(PERF_OUT)/1m
