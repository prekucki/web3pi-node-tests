#!/bin/bash
#
# Quick test to verify block timestamp freshness check
# Usage: ./test-block-freshness.sh http://NODE_URL

TARGET_URL="${1:-http://93.174.26.194:18575}"

echo "Testing block freshness check against: $TARGET_URL"
echo ""

k6 run \
  --env TARGET_URL="$TARGET_URL" \
  --env STAGES="1:10" \
  --env NODE_ID=test \
  --iterations 5 \
  scripts/k6/ethereum-basics.js

echo ""
echo "Test complete. Check output for 'stale_block' errors."
