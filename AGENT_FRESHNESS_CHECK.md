# Agent Block Freshness Check

The agent now includes a **freshness check** that validates whether the latest block is recent enough.

## What It Does

The freshness test:
1. Calls `eth_getBlockByNumber("latest", false)` to get the latest block
2. Extracts the block's timestamp (hex format)
3. Compares it with the current system time
4. Fails if the block is older than the configured threshold (default: 60 seconds)

## Configuration

Add these optional fields to your agent config JSON:

```json
{
  "agent": { ... },
  "nodes": [ ... ],
  "freshnessTimeoutMs": 5000,
  "freshnessMaxBlockLatencySeconds": 60
}
```

### Configuration Options

- **`freshnessTimeoutMs`** (optional): HTTP timeout for the RPC request (default: 5000ms)
- **`freshnessMaxBlockLatencySeconds`** (optional): Maximum allowed age of the latest block in seconds (default: 60s)

## Example Output

When running the agent, you'll see freshness results:

```bash
bun run index.ts agent --config examples/agent.config.json --once
```

**Success:**
```
[OK] ethereum-mainnet availability status=200
[OK] ethereum-mainnet validity chainId=0x1
[OK] ethereum-mainnet freshness blockLatency=12s
[OK] ethereum-mainnet performance avgLatency=234.56ms
```

**Failure (stale block):**
```
[OK] ethereum-mainnet availability status=200
[OK] ethereum-mainnet validity chainId=0x1
[FAIL] ethereum-mainnet freshness blockLatency=95s
  error: Block is stale: 95s behind (max 60s)
[OK] ethereum-mainnet performance avgLatency=234.56ms
```

## Test Sequence

The agent runs tests in this order:
1. **Availability** - Checks if the node responds
2. **Validity** - Verifies chain ID matches expected network
3. **Freshness** - Checks block timestamp is recent
4. **Performance** - Measures latency (if enabled)

## Result Data

The freshness result includes:

```typescript
{
  kind: "freshness",
  success: true,
  blockNumber: "0x123abc",
  blockTimestamp: 1703980800,      // Unix timestamp
  currentTimestamp: 1703980812,    // Unix timestamp
  blockLatencySeconds: 12,         // Difference
  metadata: {
    blockNumber: "0x123abc",
    blockTimestamp: 1703980800,
    currentTimestamp: 1703980812,
    blockLatencySeconds: 12,
    maxBlockLatencySeconds: 60,
    latencyMs: 45.23              // RPC call latency
  }
}
```

## Use Cases

The freshness check is useful for:
- Detecting nodes that are out of sync
- Monitoring syncing status
- Ensuring nodes are producing/receiving blocks in real-time
- Alerting on stale data before it affects applications

## Integration with Load Tests

The k6 load test script (`scripts/k6/ethereum-basics.js`) also includes a similar freshness check that fails individual test iterations when blocks are stale.

## Disabling Freshness Check

To disable the freshness check, add to your test options:

```typescript
// In code
runAllTests(node, agent, {
  availability: {},
  validity: {},
  freshness: false,  // Disable freshness check
  performance: false
})
```

Or run with only specific tests by customizing your agent implementation.
