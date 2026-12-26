#!/usr/bin/env bash
# End-to-end check against a running API. CI runs it against the docker
# compose stack; it also works against `npm run dev`.
#
# Usage: ./scripts/smoke-test.sh [base-url]     (default http://localhost:3000)
set -euo pipefail

BASE_URL="${1:-http://localhost:3000}"
fail() { echo "FAIL: $*" >&2; exit 1; }

echo "-> GET /health"
curl -fsS "$BASE_URL/health" | grep -q '"status":"ok"' || fail "health check"

echo "Smoke test passed"
