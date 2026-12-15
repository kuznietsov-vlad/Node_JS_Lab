#!/usr/bin/env bash
# Conventional Commits у CI (рішення студента): заголовок PR (при squash він стає комітом у main)
# і кожен коміт PR. Те саме правило, що й локальний хук .githooks/commit-msg — один джерело.
#   PR_TITLE="feat: …" BASE_SHA=… HEAD_SHA=… scripts/ci/check-commits.sh
set -euo pipefail

hook="$(dirname "$0")/../../.githooks/commit-msg"
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
failed=0

check() {
  printf '%s\n' "$2" >"$tmp"
  if "$hook" "$tmp" 2>/dev/null; then
    echo "ok   $1: $2"
  else
    echo "FAIL $1: $2"
    failed=1
  fi
}

if [[ -n "${PR_TITLE:-}" ]]; then
  check "PR title" "$PR_TITLE"
fi
if [[ -n "${BASE_SHA:-}" && -n "${HEAD_SHA:-}" ]]; then
  while read -r sha; do
    check "${sha:0:7}" "$(git log -1 --format=%s "$sha")"
  done < <(git rev-list --no-merges "$BASE_SHA..$HEAD_SHA")
fi

if ((failed)); then
  echo "Очікується: <type>(<scope>)?: <опис>, type ∈ feat|fix|docs|chore|refactor|test|build|ci|perf|style" >&2
  exit 1
fi
