# k6 Load Tests

This directory groups every k6-specific asset used by the project:

- `ethereum-basics.js` – canonical scenario that mirrors the Bun load orchestrator.
- `cluster-run.ts` – helper that fans the scenario out across all nodes in `examples/*.json`.
- `run-8h-*.sh` – opinionated presets for marathon (8h) test plans.
- `run-all.sh` – Grafana Cloud helper that launches the scenario against many nodes.
- `test-block-freshness.sh` – quick check that exercises the on-script stale block guard.

All scripts assume you launch them from the repository root via `./load/k6/<script>` so relative paths
(e.g. `data/heavy-eth-call.json` or `results/*.json`) are preserved. Use the `K6_SCRIPT` env var to swap
in a different k6 file if needed; each shell wrapper defaults to `ethereum-basics.js` that lives in this directory.

## Running the base scenario

```bash
# Local smoke
TARGET_URL=https://mainnet.node.example \
STAGES="1:30,5:45,10:60" \
k6 run load/k6/ethereum-basics.js

# Grafana Cloud (requires K6_CLOUD_TOKEN)
TARGET_URL=https://mainnet.node.example \
K6_RUNNER=cloud \
k6 cloud load/k6/ethereum-basics.js
```

Key environment variables:

| Variable | Purpose | Default |
| --- | --- | --- |
| `TARGET_URL` | JSON-RPC endpoint under load | **required** |
| `STAGES` | Comma-separated `vus:seconds` sweep | `1:30,5:45,10:60,15:60,20:60,25:60,30:60` |
| `REQUEST_TIMEOUT_MS` | Per-RPC timeout | `10000` |
| `PAUSE_BETWEEN_STEPS_MS` | Delay between steps | `0` |
| `LATENCY_THRESHOLD_MS` | Threshold for `rpc_step_latency` average | `750` |
| `NODE_ID` | Tag metrics/results with a node label | unset |
| `EXTRA_TAGS` | Extra comma-separated `key=value` tags | unset |

## Cluster orchestrator

Use Bun to sweep every node from a JSON config:

```bash
CONFIG_PATH=examples/geth.rpc.nodes.json \
K6_RUNNER=cloud \
K6_STAGES=1:30,5:60,10:60,15:60,20:60 \
bun run load/k6/cluster-run.ts
```

Flags:
- `CONFIG_PATH` – file that contains a `.nodes[]` array.
- `K6_SCRIPT` – override the scenario path (`load/k6/ethereum-basics.js` by default).
- `PARALLEL` – number of nodes to test concurrently (default 2).
- `K6_EXTRA_TAGS`, `K6_STAGES`, `K6_BIN`, `K6_RUNNER`, `DRY_RUN` – see `cluster-run.ts` for details.

## Marathon presets

For 8-hour burn-in tests run either a single node or the distributed helper:

```bash
./load/k6/run-8h-heavy-load.sh w3p-atlas
./load/k6/run-8h-distributed.sh group2
```

Common options and troubleshooting tips live in [`load/LOAD_TEST_GUIDE.md`](../LOAD_TEST_GUIDE.md).

## Quick freshness validation

```bash
./load/k6/test-block-freshness.sh https://mainnet.node.example
```

This script exits non-zero if the timestamp of `eth_getBlockByNumber` drifts more than 60 seconds.
