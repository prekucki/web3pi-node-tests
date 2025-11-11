#! /bin/bash

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
K6_SCRIPT="${K6_SCRIPT:-$SCRIPT_DIR/ethereum-basics.js}"

#k6 cloud run \
#    --env TARGET_URL=http://217.67.221.74:18545 \
#    --env STAGES=1:30,5:60,10:60,15:60,2h:200 \
#    --env NODE_ID=IP02-dev00 \
#    --env EXTRA_TAGS=group=geth-rpc-http-addr \
#    "$K6_SCRIPT"

  k6 cloud run \
    --env TARGET_URL=http://217.67.221.74:28545 \
    --env STAGES=1:30,5:60,10:60,15:60,2h:200 \
    --env NODE_ID=IP02-dev01 \
    --env EXTRA_TAGS=group=geth-rpc-http-addr \
    --tag node=IP02-dev01 \
    "$K6_SCRIPT"

  k6 cloud run \
    --env TARGET_URL=http://217.67.221.74:38545 \
    --env STAGES=1:30,5:60,10:60,15:60,2h:200 \
    --env NODE_ID=IP02-dev02 \
    --env EXTRA_TAGS=group=geth-rpc-http-addr \
    "$K6_SCRIPT"

  k6 cloud run \
    --env TARGET_URL=http://217.67.221.74:48545 \
    --env STAGES=1:30,5:60,10:60,15:60,2h:200 \
    --env NODE_ID=IP02-dev03 \
    --env EXTRA_TAGS=group=geth-rpc-http-addr \
    "$K6_SCRIPT"

  k6 cloud run \
    --env TARGET_URL=http://185.78.134.149:18545 \
    --env STAGES=1:30,5:60,10:60,15:60,2h:200 \
    --env NODE_ID=w3p-nova \
    --env EXTRA_TAGS=group=w3p,series=nova \
    "$K6_SCRIPT"

  k6 cloud run \
    --env TARGET_URL=http://185.78.134.149:18555 \
    --env STAGES=1:30,5:60,10:60,15:60,2h:200 \
    --env NODE_ID=w3p-orbit \
    --env EXTRA_TAGS=group=w3p,series=orbit \
    "$K6_SCRIPT"

  k6 cloud run \
    --env TARGET_URL=http://185.78.134.149:18565 \
    --env STAGES=1:30,5:60,10:60,15:60,2h:200 \
    --env NODE_ID=w3p-comet \
    --env EXTRA_TAGS=group=w3p,series=comet \
    "$K6_SCRIPT"

  k6 cloud run \
    --env TARGET_URL=http://185.78.134.149:18575 \
    --env STAGES=1:30,5:60,10:60,15:60,2h:200 \
    --env NODE_ID=w3p-pulse \
    --env EXTRA_TAGS=group=w3p,series=pulse \
    "$K6_SCRIPT"

  k6 cloud run \
    --env TARGET_URL=http://93.174.26.194:18545 \
    --env STAGES=1:30,5:60,10:60,15:60,2h:200 \
    --env NODE_ID=w3p-halo \
    --env EXTRA_TAGS=group=w3p,series=halo \
    "$K6_SCRIPT"

  k6 cloud run \
    --env TARGET_URL=http://93.174.26.194:18555 \
    --env STAGES=1:30,5:60,10:60,15:60,2h:200 \
    --env NODE_ID=w3p-vega \
    --env EXTRA_TAGS=group=w3p,series=vega \
    "$K6_SCRIPT"

  k6 cloud run \
    --env TARGET_URL=http://93.174.26.194:18565 \
    --env STAGES=1:30,5:60,10:60,15:60,2h:200 \
    --env NODE_ID=w3p-luna \
    --env EXTRA_TAGS=group=w3p,series=luna \
    "$K6_SCRIPT"

  k6 cloud run \
    --env TARGET_URL=http://93.174.26.194:18575 \
    --env STAGES=1:30,5:60,10:60,15:60,2h:200 \
    --env NODE_ID=w3p-atlas \
    --env EXTRA_TAGS=group=w3p,series=atlas \
    "$K6_SCRIPT"
