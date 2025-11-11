import http from "k6/http";
import { check, sleep, fail } from "k6";
import { Trend, Rate } from "k6/metrics";
import exec from "k6/execution";

const NODE_URL = __ENV.TARGET_URL;
if (!NODE_URL) {
  fail("Set TARGET_URL env var to the RPC endpoint under test");
}

const REQUEST_TIMEOUT_MS = Number.parseInt(__ENV.REQUEST_TIMEOUT_MS ?? "10000", 10);
const PAUSE_BETWEEN_STEPS_MS = Number.parseInt(__ENV.PAUSE_BETWEEN_STEPS_MS ?? "0", 10);

const STAGES = parseStages(__ENV.STAGES ?? "1:30,5:45,10:60,15:60,20:60,25:60,30:60");
const BASELINE_STAGE_TARGET = STAGES.length > 0 ? STAGES[0].target : 1;

const GLOBAL_TAGS = parseGlobalTags();

const heavyCallPayload = JSON.parse(open("../../data/heavy-eth-call.json"));

export const options = {
  scenarios: {
    load: {
      executor: "ramping-vus",
      startVUs: 0,
      gracefulRampDown: "15s",
      gracefulStop: "15s",
      stages: [
        { duration: "10s", target: 0 },
        ...STAGES.map(({ target, duration }) => ({
          duration: `${duration}s`,
          target,
        })),
      ],
      exec: "runScenario",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.05"],
    rpc_step_latency: [
      "p(95)<15000",
      `avg<${Number.parseInt(__ENV.LATENCY_THRESHOLD_MS ?? "750", 10)}`,
    ],
    rpc_step_error_rate: ["rate<0.05"],
  },
  discardResponseBodies: false,
  tags: GLOBAL_TAGS,
};

const latencyTrend = new Trend("rpc_step_latency", true);
const errorRate = new Rate("rpc_step_error_rate");
const baselineRatio = new Trend("rpc_latency_vs_baseline", true);

export function runScenario() {
  const iterationId = `vu${exec.vu.idInTest}-it${exec.vu.iterationInScenario}`;
  const stageLabel = stageTag();

  const latestBlockResult = runStep({
    name: "latest-block",
    payload: {
      jsonrpc: "2.0",
      id: `${iterationId}-latest-block`,
      method: "eth_getBlockByNumber",
      params: ["latest", false],
    },
    allowNull: false,
    tags: { stage: stageLabel },
    returnResponse: true,
  });

  // Check block timestamp freshness
  if (latestBlockResult?.response) {
    try {
      const json = latestBlockResult.response.json();
      if (json?.result?.timestamp) {
        const blockTimestamp = parseInt(json.result.timestamp, 16);
        const currentTimestamp = Math.floor(Date.now() / 1000);
        const blockLatency = currentTimestamp - blockTimestamp;

        if (blockLatency > 60) {
          errorRate.add(1, withStepTags("latest-block", {
            reason: "stale_block",
            block_latency: blockLatency,
            stage: stageLabel
          }));
          fail(`Block is stale: ${blockLatency}s behind (> 60s threshold)`);
        }
      }
    } catch (err) {
      // Timestamp check failed, but don't fail the test - already recorded as error
    }
  }

  const latestBlockLatency = latestBlockResult?.latency || null;

  maybePause();

  runStep({
    name: "block-number",
    payload: {
      jsonrpc: "2.0",
      id: `${iterationId}-block-number`,
      method: "eth_blockNumber",
      params: [],
    },
    allowNull: false,
    tags: { stage: stageLabel },
  });

  maybePause();

  runStep({
    name: "gas-price",
    payload: {
      jsonrpc: "2.0",
      id: `${iterationId}-gas-price`,
      method: "eth_gasPrice",
      params: [],
    },
    allowNull: false,
    tags: { stage: stageLabel },
  });

  maybePause();

  runStep({
    name: "eth-balance",
    payload: {
      jsonrpc: "2.0",
      id: `${iterationId}-eth-balance`,
      method: "eth_getBalance",
      params: ["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", "latest"],
    },
    allowNull: false,
    tags: { stage: stageLabel },
  });

  maybePause();

  runStep({
    name: "transaction-count",
    payload: {
      jsonrpc: "2.0",
      id: `${iterationId}-transaction-count`,
      method: "eth_getTransactionCount",
      params: ["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", "latest"],
    },
    allowNull: false,
    tags: { stage: stageLabel },
  });

  maybePause();

  runStep({
    name: "usdt-balance",
    payload: {
      jsonrpc: "2.0",
      id: `${iterationId}-usdt-balance`,
      method: "eth_call",
      params: [
        {
          to: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
          data: "0x70a08231000000000000000000000000feed000000000000000000000000000000000000",
        },
        "latest",
      ],
    },
    allowNull: false,
    tags: { stage: stageLabel },
  });

  maybePause();

  runStep({
    name: "contract-code",
    payload: {
      jsonrpc: "2.0",
      id: `${iterationId}-contract-code`,
      method: "eth_getCode",
      params: ["0xdAC17F958D2ee523a2206206994597C13D831ec7", "latest"],
    },
    allowNull: false,
    tags: { stage: stageLabel },
  });

  maybePause();

  runStep({
    name: "get-logs",
    payload: {
      jsonrpc: "2.0",
      id: `${iterationId}-get-logs`,
      method: "eth_getLogs",
      params: [
        {
          fromBlock: "0x1234567",
          toBlock: "0x1234577",
          address: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
        },
      ],
    },
    allowNull: true,
    tags: { stage: stageLabel },
  });

  maybePause();

  const heavyLatency = runStep({
    name: "heavy-eth-call",
    payload: {
      ...heavyCallPayload,
      id: `${iterationId}-heavy-eth-call`,
    },
    allowNull: false,
    tags: { stage: stageLabel },
  });

  if (heavyLatency !== null && latestBlockLatency !== null && stageLabel === "target:" + BASELINE_STAGE_TARGET) {
    baselineRatio.add(1, withGlobalTags({ stage: stageLabel }));
  } else if (heavyLatency !== null && latestBlockLatency !== null && BASELINE_STAGE_TARGET > 0) {
    // ratio approximated per iteration relative to baseline stage target (will be aggregated in trends)
    baselineRatio.add(heavyLatency / BASELINE_STAGE_TARGET, withGlobalTags({ stage: stageLabel }));
  }

  maybePause();
}

function runStep({ name, payload, allowNull, tags, returnResponse = false }) {
  const started = Date.now();
  const response = http.post(
    NODE_URL,
    JSON.stringify(payload),
    {
      headers: {
        "content-type": "application/json",
      },
      timeout: `${REQUEST_TIMEOUT_MS}ms`,
    },
  );

  const latencyMs = Date.now() - started;
  latencyTrend.add(latencyMs, withStepTags(name, tags));

  const ok = check(response, {
    [`${name} status 200`]: (res) => res.status === 200,
  });

  if (!ok) {
    errorRate.add(1, withStepTags(name, { reason: `HTTP_${response.status}`, ...tags }));
    return returnResponse ? { latency: null, response: null } : null;
  }

  let json;
  try {
    json = response.json();
  } catch (error) {
    errorRate.add(1, withStepTags(name, { reason: "parse_error", ...tags }));
    return returnResponse ? { latency: null, response: null } : null;
  }

  if (json?.error) {
    errorRate.add(1, withStepTags(name, { reason: `rpc_${json.error.code}`, ...tags }));
    return returnResponse ? { latency: null, response: null } : null;
  }

  if (!allowNull && (json?.result === null || json?.result === undefined)) {
    errorRate.add(1, withStepTags(name, { reason: "missing_result", ...tags }));
    return returnResponse ? { latency: null, response: null } : null;
  }

  errorRate.add(0, withStepTags(name, tags));
  return returnResponse ? { latency: latencyMs, response } : latencyMs;
}

function maybePause() {
  if (PAUSE_BETWEEN_STEPS_MS > 0) {
    sleep(PAUSE_BETWEEN_STEPS_MS / 1000);
  }
}

function parseStages(raw) {
  return raw
    .split(",")
    .map((segment) => segment.trim())
    .filter(Boolean)
    .map((segment) => {
      const [targetStr, durationStr] = segment.split(":");
      const target = Number.parseInt(targetStr, 10);
      const duration = Number.parseInt(durationStr ?? "60", 10);
      if (Number.isNaN(target) || Number.isNaN(duration) || target < 0 || duration <= 0) {
        fail(`Invalid STAGES segment '${segment}'. Expected format target:durationSeconds`);
      }
      return { target, duration };
    });
}

function stageTag() {
  const scenario = exec.scenario;
  if (scenario && typeof scenario.iterationInInstance === "number") {
    const currentStage = exec.instance.currentTestStage;
    if (currentStage && typeof currentStage.targetVUs === "number") {
      return `target:${currentStage.targetVUs}`;
    }
  }
  return "target:unknown";
}

export function handleSummary(data) {
  return {
    stdout: JSON.stringify(data, null, 2),
  };
}

function parseGlobalTags() {
  const tags = {};
  if (__ENV.NODE_ID) {
    tags.node = __ENV.NODE_ID;
  }
  if (__ENV.EXTRA_TAGS) {
    const pairs = __ENV.EXTRA_TAGS.split(",");
    for (const rawPair of pairs) {
      const pair = rawPair.trim();
      if (!pair) continue;
      const [key, value] = pair.split("=", 2);
      if (key && value) {
        tags[key.trim()] = value.trim();
      }
    }
  }
  return tags;
}

function withGlobalTags(tags) {
  return { ...GLOBAL_TAGS, ...tags };
}

function withStepTags(step, tags = {}) {
  return { ...GLOBAL_TAGS, ...tags, step };
}
