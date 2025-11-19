# web3pi-node-tests

Distributed probes for monitoring the health of Web3 JSON-RPC endpoints. Each agent executes availability, validity, and freshness checks by default and can trigger performance benchmarking on demand. Agents report their findings to a lightweight aggregation server for fleet-wide visibility.

## Prerequisites

- [Bun](https://bun.com) v1.3 or newer

Install dependencies once:

```bash
bun install
```

## Commands

All tooling is exposed through the single entry point:

```bash
bun run index.ts <command> [options]
```

Available commands:

- `agent` – run a probe that executes tests against one or more RPC nodes
- `server` – run the aggregation service that collects agent reports
- `help` – show CLI usage

## Workspace layout

The repository uses a Bun workspace so each concern can evolve independently:

- `packages/protocol` – shared Zod schema, TypeScript types, and helper utilities
- `packages/agent` – CLI + binary entrypoint that executes tests and reports to the aggregator or Arkiv
- `packages/server` – REST aggregation service backed by Bun's SQLite engine and optional Arkiv backend
- `packages/dashboard` – static assets, service worker, and Arkiv dashboard build scripts served by the aggregator (`bun run dashboard:dev` / `bun run dashboard:watch`)
- `packages/discover` – Arkiv discovery CLI that lists reporting agents (`bun run index.ts discover ...`)

## Aggregator

Start the aggregator (defaults to `0.0.0.0:8080`):

```bash
bun run index.ts server --port 8080 --log
```

HTTP endpoints:

- `GET /health` – service heartbeat
- `POST /reports` / `POST /api/reports` – ingest an `AgentReport` payload (used by agents)
- `GET /api/nodes` – aggregated JSON snapshot of all tracked nodes (supports `?limit=<n>|full`)
- `GET /api/nodes/:id` – JSON history for a single node (same query params as above)
- `GET /api/summary` – fleet-wide summary (node counts, failure ratios, network breakdown)
- `GET /` – web dashboard entry point (auto-refreshing, installs PWA assets)
- `GET /status` – interactive dashboard (HTML shell; auto-refreshes via REST calls)
- `GET /status.json` – legacy JSON snapshot (still served for backward compatibility)
- `GET /nodes/:id` – legacy per-node JSON endpoint
- `GET /push/vapid-key` – expose the Web Push public key when notifications are enabled
- `POST /push/subscribe` – register a browser push subscription (called by the dashboard)
- `POST /push/unsubscribe` – remove an existing subscription

Results are persisted to `./data/aggregator.sqlite` by default (Bun's `bun:sqlite` backend). Override with `--db <path>` / `AGGREGATOR_DB_PATH`, or set `BACKEND_TYPE=memory` for an in-memory ring buffer (history length controlled via `--history-limit`, default 5000 results per node).

### Web Push notifications

The status dashboard can deliver offline alerts (node down/up, missing activity) via the Web Push API. Configure the aggregator with VAPID credentials and restart:

```bash
# Generate once (requires npm install -g web-push or bunx web-push)
bunx web-push generate-vapid-keys

# Provide the values when launching the server
VAPID_PUBLIC_KEY="BOp..." \
VAPID_PRIVATE_KEY="Fz..." \
VAPID_CONTACT_EMAIL="mailto:alerts@example.com" \
bun run index.ts server --db ./data/aggregator.sqlite
```

The dashboard will register a service worker (`/sw.js`) and, after the user opts in, subscribe the browser with the supplied VAPID key. Subscriptions are persisted in the aggregator database (`push_subscriptions` table). If VAPID keys are absent the toggle falls back to in-tab notifications only.

Events currently emitted:
- Availability down/up after more than five consecutive opposite results
- Freshness stale/fresh once block latency crosses back over the configured threshold
- No reports in the past 15 minutes

## Load Testing Orchestrator

The load-testing stack introduces a command-and-control server that coordinates dedicated agents. Agents connect over WebSockets, wait for instructions, and execute YAML-defined scenarios at increasing concurrency levels to discover a node’s breaking point.

### Scenario definition

Scenarios are expressed in YAML. Each step represents a JSON-RPC request and can either inline the method/params or reference an external payload file. The `load` section controls the concurrency sweep (defaults shown).

```yaml
# scenarios/ethereum-basics.yaml
name: ethereum-basics
description: >-
  Mixed JSON-RPC load scenario that fetches the latest block header, queries a USDT balance,
  and replays the heavy eth_call payload.
load:
  minConcurrency: 1
  maxConcurrency: 10
  concurrencyStep: 1
  iterationsPerLevel: 5
  rampDelayMs: 200
steps:
  - name: latest-block
    method: eth_getBlockByNumber
    params: [latest, false]
    timeoutMs: 5000
  - name: usdt-balance
    method: eth_call
    params:
      - to: "0xdAC17F958D2ee523a2206206994597C13D831ec7"
        data: "0x70a08231000000000000000000000000feed000000000000000000000000000000000000"
      - latest
    timeoutMs: 7000
  - name: heavy-eth-call
    payloadFile: ../data/heavy-eth-call.json
    timeoutMs: 10000
```

### Running the orchestrator

1. **Start the load server** (needs a config with target nodes – reuse the agent JSON schema):

   ```bash
   bun run index.ts load-server --config ./examples/geth.rpc.nodes.json --port 9090
   ```

2. **Run one or more load agents** (they dial the server and advertise their max concurrency). The orchestrator fans out every run to all idle agents, so effective concurrency per level equals `per-agent concurrency × number of connected agents`:

   ```bash
   bun run index.ts load-agent --server ws://localhost:9090 --id agent-1 --max-concurrency 10 --tag region=us-east-1
   ```

3. **Trigger a load test** against a single node with a chosen scenario:**

   ```bash
   bun run index.ts load-run --server http://localhost:9090 --scenario scenarios/ethereum-basics.yaml --node w3p-nova --wait --timeout 600
   ```

   Without `--wait`, the command just returns the run id; results are available via `GET /load/results/<runId>`.

4. **Inspect live coordinator state** at `GET /load/status`.

### Result semantics

Per run the agent reports, for each concurrency level:

- Attempts, successes, failures, and latency stats (avg/min/max/p50/p90/p99) for the entire scenario and each step.
- Top error messages encountered.
- A baseline-normalised latency ratio (`latencyRatioVsBaseline`).

Two heuristics are computed automatically:

- `maxAvailableConcurrency`: Highest concurrency with zero recorded failures.
- `maxScalingConcurrency`: Highest concurrency where success rate ≥ 95 % and average latency ≤ 2× the level-1 baseline.

Adjust these thresholds in code or downstream analytics as needed.

For long-running burn-in procedures and operational tips, check [`load/LOAD_TEST_GUIDE.md`](load/LOAD_TEST_GUIDE.md). A deeper dive into the shared block freshness logic that powers both the agents and the k6 scenario lives in [`load/AGENT_FRESHNESS_CHECK.md`](load/AGENT_FRESHNESS_CHECK.md).

### Grafana Cloud k6 adaptation

The `load/k6/ethereum-basics.js` script mirrors the Bun load scenario for use with Grafana Cloud k6 (or local k6 runs). It sweeps concurrency from `MIN_CONCURRENCY` to `MAX_CONCURRENCY`, executing five-step iterations at each level and exporting latency/error metrics compatible with Grafana dashboards. Refer to [`load/k6/README.md`](load/k6/README.md) for a directory-level overview and helper scripts.

```bash
# Local run
TARGET_URL=http://217.67.221.74:18545 \
MIN_CONCURRENCY=1 \
MAX_CONCURRENCY=10 \
ITERATIONS_PER_LEVEL=5 \
STAGE_SPACING_SECONDS=25 \
k6 run load/k6/ethereum-basics.js

# Grafana Cloud k6 (requires K6_CLOUD_TOKEN)
TARGET_URL=http://217.67.221.74:18545 \
MAX_CONCURRENCY=30 \
k6 cloud load/k6/ethereum-basics.js
```

Tunables (environment variables):

- `TARGET_URL` (required) – JSON-RPC endpoint under test.
- `STAGES` – comma-separated `vus:seconds` sweep (default `1:30,5:45,10:60,15:60,20:60,25:60,30:60`).
- `REQUEST_TIMEOUT_MS` – RPC timeout per request (default 10000).
- `PAUSE_BETWEEN_STEPS_MS` – optional pause between scenario steps (default 0).
- `LATENCY_THRESHOLD_MS` – soft average latency threshold for `rpc_step_latency` (default 750).
- `NODE_ID` – tag all metrics/results with the node identifier (shows up in Grafana dashboards).
- `EXTRA_TAGS` – comma-separated `key=value` pairs appended as additional k6 metric tags.
- `K6_BIN` – optional absolute path to the k6 binary (defaults to the result of `which k6`).

Emitted metrics:

- `rpc_step_latency` (trend) – per-step latency distribution.
- `rpc_step_error_rate` (rate) – fraction of failed checks per step label.
- Built-in threshold `http_req_failed<5%`.

To sweep every node in `examples/geth.rpc.nodes.json`, use the helper orchestrator:

```bash
# Dry-run to inspect commands
CONFIG_PATH=examples/geth.rpc.nodes.json \
K6_RUNNER=cloud \
DRY_RUN=1 \
bun run load/k6/cluster-run.ts

# Execute sequentially (PARALLEL=1 for serialized runs)
CONFIG_PATH=examples/geth.rpc.nodes.json \
K6_RUNNER=cloud \
K6_STAGES=1:30,5:60,10:60,15:60,20:60 \
K6_EXTRA_TAGS=env=prod \
K6_BIN=$(which k6) \
PARALLEL=2 \
bun run load/k6/cluster-run.ts
```

Environment tweaks:

- `K6_RUNNER=cloud` uses `k6 cloud run`; omit or set to another value for local `k6 run`.
- `K6_STAGES` overrides the stage sweep for all nodes (format `vus:seconds`, e.g. `1:30,5:60`).
- `PARALLEL` controls how many nodes are tested concurrently (default 2).
- `DRY_RUN=1` prints planned commands without running them.
- `K6_BIN` points to a custom k6 executable if it is not already on `PATH`.

Provide a SQLite file with `--db ./data/aggregator.sqlite` to persist reports across restarts.

### Database migrations

Whenever you introduce a new schema version (or before first boot), run the migration helper:

```bash
bun run scripts/migrate.ts --db ./data/aggregator.sqlite
```

The aggregator also applies migrations automatically at startup, but running the script ahead of time is useful for provisioning or CI pipelines.

## Agent

Create a config file (see [`examples/agent.config.json`](examples/agent.config.json)) and run:

```bash
bun run index.ts agent \
  --config ./examples/agent.config.json \
  --performance-iterations 5 \
  --tag region=us-east-1
```

Key flags:

- `--performance` – enable latency benchmarking (otherwise on-demand only)
- `--performance-iterations <n>` – sample size for the performance test (enables the test)
- `--performance-payload <path>` – load a JSON-RPC payload from disk (e.g. a heavy `eth_call` scenario)
- `--performance-method <name>` – override the RPC method used for the performance request
- `--performance-label <label>` – describe the active performance scenario in reports/UI
- `--interval <seconds>` – continuously probe at the desired cadence
- `--dry-run` – execute tests without posting to the aggregator
- `--tag key=value` – enrich the agent metadata reported upstream

### Config schema

```jsonc
{
  "agent": { "id": "string", "region": "optional", "tags": { "key": "value" } },
  "aggregatorUrl": "http://optional-collector:8080",
  "nodes": [
    { "id": "ethereum-mainnet", "url": "https://...", "network": "0x1", "labels": { "chain": "eth" } }
  ],
  "availabilityTimeoutMs": 5000,
  "validityTimeoutMs": 5000,
  "freshnessTimeoutMs": 5000,
  "freshnessMaxBlockLatencySeconds": 60,
  "performance": {
    "iterations": 5,
    "pauseBetweenMs": 500,
    "request": {
      "label": "heavy-eth-call",
      "payloadPath": "./data/heavy-eth-call.json"
    }
  }
}
```

- **Availability** – checks whether `eth_blockNumber` responds within the timeout
- **Validity** – verifies `eth_chainId` matches the declared `network`
- **Freshness** – validates that the latest block timestamp is within `freshnessMaxBlockLatencySeconds` (default: 60s) of current time, detecting out-of-sync or stale nodes
- **Performance** – by default repeats `eth_blockNumber`; supply `performance.request` to benchmark other methods or load a heavy payload. Metadata records the scenario label and payload size for the dashboard.

### Heavy JSON-RPC scenarios

Drop large JSON-RPC payloads (such as the curated [`data/heavy-eth-call.json`](data/heavy-eth-call.json)) into the `performance.request.payloadPath` setting. Paths are resolved from the working directory where you launch the agent. The loader validates the payload and reuses it for every probe iteration. Combine with the CLI overrides (`--performance-payload`, `--performance-label`, `--performance-method`) to switch scenarios without editing config files.

### Portable builds

Use Bun's native compiler to produce distributable binaries:

```bash
bun build index.ts --compile --outfile web3pi-cli
```

For the server to work with the web UI, you have two options:

**Option 1: Keep `public/` directory alongside the binary**
```bash
# After compiling, copy public directory
cp -r public /path/to/deployment/
./web3pi-cli server
```

**Option 2: Use relative paths in development**
```bash
# Run from the project root
./web3pi-cli server
```

You can then execute `./web3pi-cli agent ...` or `./web3pi-cli server ...` on hosts without Bun.

## Development

Run the agent against a single node without reporting:

```bash
bun run index.ts agent --config ./examples/agent.config.json --dry-run --performance
```

Tail aggregator logs while agents publish:

```bash
bun run index.ts server --log
```

Contributions welcome! 
