# 8-Hour Heavy Load Test Guide

## Overview

This guide covers running an 8-hour heavy load test against 12 Ethereum RPC nodes with up to 200 VUs per node. All helper scripts live inside `load/k6`, so invoke them via `./load/k6/<script>.sh` from the repository root.

## Test Configuration

- **Duration**: 8 hours (~28,800 seconds)
- **VUs per node**: 1→5→10→25→50→100→150→200 (ramps up over 13 min, sustains 200 VUs for 7h45m)
- **Total VUs**: 2,400 (12 nodes × 200 VUs)
- **Stages**: `1:30,5:60,10:60,25:120,50:180,100:180,150:180,200:27900`

## Execution Options

### Option 1: Single Machine (if you have sufficient resources)

**Requirements**: 2400 VUs capacity (likely 32+ GB RAM, 8+ cores)

```bash
./load/k6/run-8h-heavy-load.sh
```

### Option 2: Single Node Testing

Test one node at a time:

```bash
./load/k6/run-8h-heavy-load.sh w3p-atlas
./load/k6/run-8h-heavy-load.sh w3p-nova
# etc.
```

### Option 3: Distributed Across Multiple Machines (Recommended)

Split tests across 3-4 load generator machines (600-800 VUs each):

**Machine 1:**
```bash
./load/k6/run-8h-distributed.sh group1  # IP02-dev00, IP02-dev01, IP02-dev02
```

**Machine 2:**
```bash
./load/k6/run-8h-distributed.sh group2  # IP02-dev03, w3p-nova, w3p-orbit
```

**Machine 3:**
```bash
./load/k6/run-8h-distributed.sh group3  # w3p-comet, w3p-pulse, w3p-halo
```

**Machine 4:**
```bash
./load/k6/run-8h-distributed.sh group4  # w3p-vega, w3p-luna, w3p-atlas
```

## Monitoring

### Check running tests
```bash
watch 'ps aux | grep k6'
```

### Check results files
```bash
ls -lh results/
```

### View live output (if running in foreground)
```bash
tail -f results/8h-heavy-w3p-atlas.json
```

### Kill all running tests
```bash
pkill -f "k6 run"
```

## Node Groups

| Group | Nodes | Location |
|-------|-------|----------|
| group1 | IP02-dev00, IP02-dev01, IP02-dev02 | 217.67.221.74 |
| group2 | IP02-dev03, w3p-nova, w3p-orbit | Mixed |
| group3 | w3p-comet, w3p-pulse, w3p-halo | Mixed |
| group4 | w3p-vega, w3p-luna, w3p-atlas | 93.174.26.194 |

## Test Steps per Iteration

Each VU performs 9 RPC calls per iteration:

1. **latest-block**: `eth_getBlockByNumber("latest", false)` (lightweight)
   - Also validates block timestamp freshness (<60s behind)
   - Fails test if block is stale (>60s old)
2. **block-number**: `eth_blockNumber()` (very lightweight)
3. **gas-price**: `eth_gasPrice()` (lightweight)
4. **eth-balance**: `eth_getBalance(address, "latest")` (lightweight)
5. **transaction-count**: `eth_getTransactionCount(address, "latest")` (lightweight)
6. **usdt-balance**: `eth_call` to USDT contract balanceOf (medium)
7. **contract-code**: `eth_getCode(USDT, "latest")` (medium)
8. **get-logs**: `eth_getLogs` with block range filter (medium-heavy)
9. **heavy-eth-call**: Complex call from `data/heavy-eth-call.json` (heavy)

## Expected Results

Results are saved as JSON in `results/8h-heavy-*.json` for each node.

### Key Metrics

- **http_req_failed**: Should be <5%
- **rpc_step_latency**: p95 <15s, avg <750ms
- **rpc_step_error_rate**: Should be <5%

### Error Reasons

The test tracks various error types:
- `HTTP_XXX`: HTTP status code errors
- `parse_error`: Invalid JSON response
- `rpc_XXX`: RPC error codes
- `missing_result`: Null/undefined result
- `stale_block`: Block timestamp >60s behind current time

## Troubleshooting

### Out of Memory
- Use distributed execution across multiple machines
- Reduce max VUs in STAGES configuration
- Test fewer nodes simultaneously

### Connection Refused
- Verify target nodes are accessible
- Check firewall rules
- Test with `curl http://NODE_URL -d '{"jsonrpc":"2.0","method":"eth_blockNumber","params":[],"id":1}'`

### k6 not found
```bash
# Install k6
wget https://github.com/grafana/k6/releases/download/v0.48.0/k6-v0.48.0-linux-amd64.tar.gz
tar -xzf k6-v0.48.0-linux-amd64.tar.gz
sudo mv k6-v0.48.0-linux-amd64/k6 /usr/local/bin/
```

## Results Analysis

After tests complete, analyze results with:

```bash
# View summary for a specific node
cat results/8h-heavy-w3p-atlas.json | jq '.metrics'

# Compare error rates across all nodes
grep -r "rpc_step_error_rate" results/
```

## Notes

- K6 Cloud has limits (1h, 100 VUs) - not suitable for this test
- Each test outputs JSON to `results/` directory
- Tests run in background with `&` - use `wait` to wait for completion
- Total test time: ~8 hours + startup/shutdown time
