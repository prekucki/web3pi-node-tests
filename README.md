# web3pi-node-tests

Distributed probes for monitoring the health of Web3 JSON-RPC endpoints. Each agent executes availability and validity checks by default and can trigger performance benchmarking on demand. Agents report their findings to a lightweight aggregation server for fleet-wide visibility.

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

## Aggregator

Start the aggregator (defaults to `0.0.0.0:8080`):

```bash
bun run index.ts server --port 8080 --log
```

HTTP endpoints:

- `GET /health` – service heartbeat
- `POST /reports` – ingest an `AgentReport` payload (used by agents)
- `GET /status` – interactive dashboard (auto-refreshing)
- `GET /status.json` – raw JSON snapshot of known nodes
- `GET /nodes/:id` – fetch the most recent history for a single node

By default results are held in-memory and the last 5000 entries per node are retained (tweak via `--history-limit`).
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
- **Performance** – by default repeats `eth_blockNumber`; supply `performance.request` to benchmark other methods or load a heavy payload. Metadata records the scenario label and payload size for the dashboard.

### Heavy JSON-RPC scenarios

Drop large JSON-RPC payloads (such as the curated [`data/heavy-eth-call.json`](data/heavy-eth-call.json)) into the `performance.request.payloadPath` setting. Paths are resolved from the working directory where you launch the agent. The loader validates the payload and reuses it for every probe iteration. Combine with the CLI overrides (`--performance-payload`, `--performance-label`, `--performance-method`) to switch scenarios without editing config files.

### Portable builds

Use Bun's native compiler to produce distributable binaries:

```bash
bun build index.ts --compile --outfile web3pi-cli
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
