#!/bin/bash
#
# Distributed 8-hour load test across multiple load generator machines
#
# This script helps you distribute the 12 node tests across multiple machines
# to avoid resource constraints (200 VUs per node = 2400 total VUs)
#
# Recommended: Use 3-4 load generator machines, running 3-4 tests each
#
# Usage:
#   ./load/k6/run-8h-distributed.sh group1   # Runs tests for nodes 1-3
#   ./load/k6/run-8h-distributed.sh group2   # Runs tests for nodes 4-6
#   ./load/k6/run-8h-distributed.sh group3   # Runs tests for nodes 7-9
#   ./load/k6/run-8h-distributed.sh group4   # Runs tests for nodes 10-12

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"

STAGES="1:30,5:60,10:60,25:120,50:180,100:180,150:180,200:27900"
GROUP="${1:-group1}"

case "$GROUP" in
  group1)
    echo "Running tests for Group 1: IP02-dev00, IP02-dev01, IP02-dev02"
    NODES=("IP02-dev00" "IP02-dev01" "IP02-dev02")
    ;;
  group2)
    echo "Running tests for Group 2: IP02-dev03, w3p-nova, w3p-orbit"
    NODES=("IP02-dev03" "w3p-nova" "w3p-orbit")
    ;;
  group3)
    echo "Running tests for Group 3: w3p-comet, w3p-pulse, w3p-halo"
    NODES=("w3p-comet" "w3p-pulse" "w3p-halo")
    ;;
  group4)
    echo "Running tests for Group 4: w3p-vega, w3p-luna, w3p-atlas"
    NODES=("w3p-vega" "w3p-luna" "w3p-atlas")
    ;;
  *)
    echo "Usage: $0 {group1|group2|group3|group4}"
    exit 1
    ;;
esac

echo "Stage configuration: $STAGES"
echo "Max VUs per node: 200 (600 total for this group)"
echo "Duration: ~8 hours"
echo ""

# Run each node in the group
for node in "${NODES[@]}"; do
  "$SCRIPT_DIR/run-8h-heavy-load.sh" "$node" &
  sleep 2  # Stagger startup slightly
done

echo ""
echo "All tests for $GROUP started in background..."
echo "Results will be saved to results/8h-heavy-*.json"
echo ""
echo "Monitor progress with:"
echo "  watch 'ps aux | grep k6'"
echo "  ls -lh results/"
echo ""
echo "Wait for completion (8 hours)..."
wait
echo ""
echo "Tests for $GROUP completed!"
