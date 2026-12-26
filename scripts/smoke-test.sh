#!/usr/bin/env bash
# End-to-end check against a running API with the seed data loaded. CI runs it against the docker
# compose stack; it also works against `npm run dev`.
#
# Usage: ./scripts/smoke-test.sh [base-url]     (default http://localhost:3000)
set -euo pipefail

BASE_URL="${1:-http://localhost:3000}"
fail() { echo "FAIL: $*" >&2; exit 1; }

echo "-> GET /health"
curl -fsS "$BASE_URL/health" | grep -q '"status":"ok"' || fail "health check"

echo "-> GET /api/worklist"
curl -fsS "$BASE_URL/api/worklist" | grep -q '"offices":\[{' || fail "worklist is empty"

echo "-> GET /api/referrals?search=avery"
curl -fsS "$BASE_URL/api/referrals?search=avery" | grep -q '"patientName":"Avery Testerly"' || fail "search"

echo "Smoke test passed"
