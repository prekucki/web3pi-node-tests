#!/bin/bash
#
# Quick test to verify block timestamp freshness check
# Usage: ./test-block-freshness.sh http://NODE_URL

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
K6_SCRIPT="${K6_SCRIPT:-$SCRIPT_DIR/ethereum-basics.js}"

TARGET_URL="${1:-http://93.174.26.194:18575}"

echo "Testing block freshness check against: $TARGET_URL"
echo ""

k6 run \
  --env TARGET_URL="$TARGET_URL" \
  --env STAGES="1:10" \
  --env NODE_ID=test \
  --iterations 5 \
  "$K6_SCRIPT"

echo ""
echo "Test complete. Check output for 'stale_block' errors."
