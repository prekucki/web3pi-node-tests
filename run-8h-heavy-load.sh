#!/bin/bash
#
# 8-hour heavy load test for 12 RPC nodes (LOCAL EXECUTION)
# Ramps up to 200 VUs and sustains for ~7h45m
#
# Stage breakdown:
#   - Warm-up ramp: 1→5→10→25→50→100→150→200 VUs over ~13 minutes
#   - Sustained load: 200 VUs for 7h 45m (27900 seconds)
#   - Total duration: ~8 hours
#
# Resource requirements: 12 parallel k6 processes, 200 VUs each = 2400 total VUs
#
# Usage:
#   ./run-8h-heavy-load.sh              # Run all 12 nodes
#   ./run-8h-heavy-load.sh w3p-atlas    # Run single node

STAGES="1:30,5:60,10:60,25:120,50:180,100:180,150:180,200:27900"

# If a specific node is requested, run only that one
if [ ! -z "$1" ]; then
  NODE_FILTER="$1"
  echo "Running test for single node: $NODE_FILTER"
else
  NODE_FILTER=""
  echo "Running test for ALL 12 nodes in parallel"
fi

echo "Starting 8-hour heavy load test across 12 nodes..."
echo "Stage configuration: $STAGES"
echo "Max VUs: 200"
echo "Duration: ~8 hours"
echo ""

# Node 1: IP02-dev00
if [ -z "$NODE_FILTER" ] || [ "$NODE_FILTER" == "IP02-dev00" ]; then
  k6 run \
    --env TARGET_URL=http://217.67.221.74:18545 \
    --env STAGES="$STAGES" \
    --env NODE_ID=IP02-dev00 \
    --env EXTRA_TAGS=group=geth-rpc-http-addr \
    --tag node=IP02-dev00 \
    --out json=results/8h-heavy-IP02-dev00.json \
    scripts/k6/ethereum-basics.js &
fi

# Node 2: IP02-dev01
if [ -z "$NODE_FILTER" ] || [ "$NODE_FILTER" == "IP02-dev01" ]; then
  k6 run \
    --env TARGET_URL=http://217.67.221.74:28545 \
    --env STAGES="$STAGES" \
    --env NODE_ID=IP02-dev01 \
    --env EXTRA_TAGS=group=geth-rpc-http-addr \
    --tag node=IP02-dev01 \
    --out json=results/8h-heavy-IP02-dev01.json \
    scripts/k6/ethereum-basics.js &
fi

# Node 3: IP02-dev02
if [ -z "$NODE_FILTER" ] || [ "$NODE_FILTER" == "IP02-dev02" ]; then
  k6 run \
    --env TARGET_URL=http://217.67.221.74:38545 \
    --env STAGES="$STAGES" \
    --env NODE_ID=IP02-dev02 \
    --env EXTRA_TAGS=group=geth-rpc-http-addr \
    --tag node=IP02-dev02 \
    --out json=results/8h-heavy-IP02-dev02.json \
    scripts/k6/ethereum-basics.js &
fi

# Node 4: IP02-dev03
if [ -z "$NODE_FILTER" ] || [ "$NODE_FILTER" == "IP02-dev03" ]; then
  k6 run \
    --env TARGET_URL=http://217.67.221.74:48545 \
    --env STAGES="$STAGES" \
    --env NODE_ID=IP02-dev03 \
    --env EXTRA_TAGS=group=geth-rpc-http-addr \
    --tag node=IP02-dev03 \
    --out json=results/8h-heavy-IP02-dev03.json \
    scripts/k6/ethereum-basics.js &
fi

# Node 5: w3p-nova
if [ -z "$NODE_FILTER" ] || [ "$NODE_FILTER" == "w3p-nova" ]; then
  k6 run \
    --env TARGET_URL=http://185.78.134.149:18545 \
    --env STAGES="$STAGES" \
    --env NODE_ID=w3p-nova \
    --env EXTRA_TAGS=group=w3p,series=nova \
    --tag node=w3p-nova \
    --out json=results/8h-heavy-w3p-nova.json \
    scripts/k6/ethereum-basics.js &
fi

# Node 6: w3p-orbit
if [ -z "$NODE_FILTER" ] || [ "$NODE_FILTER" == "w3p-orbit" ]; then
  k6 run \
    --env TARGET_URL=http://185.78.134.149:18555 \
    --env STAGES="$STAGES" \
    --env NODE_ID=w3p-orbit \
    --env EXTRA_TAGS=group=w3p,series=orbit \
    --tag node=w3p-orbit \
    --out json=results/8h-heavy-w3p-orbit.json \
    scripts/k6/ethereum-basics.js &
fi

# Node 7: w3p-comet
if [ -z "$NODE_FILTER" ] || [ "$NODE_FILTER" == "w3p-comet" ]; then
  k6 run \
    --env TARGET_URL=http://185.78.134.149:18565 \
    --env STAGES="$STAGES" \
    --env NODE_ID=w3p-comet \
    --env EXTRA_TAGS=group=w3p,series=comet \
    --tag node=w3p-comet \
    --out json=results/8h-heavy-w3p-comet.json \
    scripts/k6/ethereum-basics.js &
fi

# Node 8: w3p-pulse
if [ -z "$NODE_FILTER" ] || [ "$NODE_FILTER" == "w3p-pulse" ]; then
  k6 run \
    --env TARGET_URL=http://185.78.134.149:18575 \
    --env STAGES="$STAGES" \
    --env NODE_ID=w3p-pulse \
    --env EXTRA_TAGS=group=w3p,series=pulse \
    --tag node=w3p-pulse \
    --out json=results/8h-heavy-w3p-pulse.json \
    scripts/k6/ethereum-basics.js &
fi

# Node 9: w3p-halo
if [ -z "$NODE_FILTER" ] || [ "$NODE_FILTER" == "w3p-halo" ]; then
  k6 run \
    --env TARGET_URL=http://93.174.26.194:18545 \
    --env STAGES="$STAGES" \
    --env NODE_ID=w3p-halo \
    --env EXTRA_TAGS=group=w3p,series=halo \
    --tag node=w3p-halo \
    --out json=results/8h-heavy-w3p-halo.json \
    scripts/k6/ethereum-basics.js &
fi

# Node 10: w3p-vega
if [ -z "$NODE_FILTER" ] || [ "$NODE_FILTER" == "w3p-vega" ]; then
  k6 run \
    --env TARGET_URL=http://93.174.26.194:18555 \
    --env STAGES="$STAGES" \
    --env NODE_ID=w3p-vega \
    --env EXTRA_TAGS=group=w3p,series=vega \
    --tag node=w3p-vega \
    --out json=results/8h-heavy-w3p-vega.json \
    scripts/k6/ethereum-basics.js &
fi

# Node 11: w3p-luna
if [ -z "$NODE_FILTER" ] || [ "$NODE_FILTER" == "w3p-luna" ]; then
  k6 run \
    --env TARGET_URL=http://93.174.26.194:18565 \
    --env STAGES="$STAGES" \
    --env NODE_ID=w3p-luna \
    --env EXTRA_TAGS=group=w3p,series=luna \
    --tag node=w3p-luna \
    --out json=results/8h-heavy-w3p-luna.json \
    scripts/k6/ethereum-basics.js &
fi

# Node 12: w3p-atlas
if [ -z "$NODE_FILTER" ] || [ "$NODE_FILTER" == "w3p-atlas" ]; then
  k6 run \
    --env TARGET_URL=http://93.174.26.194:18575 \
    --env STAGES="$STAGES" \
    --env NODE_ID=w3p-atlas \
    --env EXTRA_TAGS=group=w3p,series=atlas \
    --tag node=w3p-atlas \
    --out json=results/8h-heavy-w3p-atlas.json \
    scripts/k6/ethereum-basics.js &
fi

echo ""
if [ -z "$NODE_FILTER" ]; then
  echo "All 12 load tests started in background..."
else
  echo "Load test for $NODE_FILTER started..."
fi
echo "Results will be saved to results/8h-heavy-*.json"
echo ""
echo "Monitor progress with:"
echo "  watch 'ps aux | grep k6'"
echo "  ls -lh results/"
echo ""
echo "Wait for completion (8 hours)..."
wait
echo ""
echo "Tests completed!"
