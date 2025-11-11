import { TextEncoder } from "node:util";
import type {
  AgentIdentity,
  AvailabilityResult,
  PerformanceResult,
  RpcNode,
  RpcTestResult,
  TestContext,
  ValidityResult,
  FreshnessResult,
} from "../common/types";
import type { PerformanceRequestConfig } from "../common/config";
import { loadJsonRpcPayload } from "./payloads";
import { nowIso } from "../common/utils";

interface JsonRpcResponse<T = unknown> {
  jsonrpc: string;
  id: number | string;
  result?: T;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

interface JsonRpcOptions {
  timeoutMs?: number;
}

interface AvailabilityOptions extends JsonRpcOptions {}

interface ValidityOptions extends JsonRpcOptions {
  expectedChainId?: string;
}

interface FreshnessOptions extends JsonRpcOptions {
  maxBlockLatencySeconds?: number;
}

interface PerformanceOptions extends JsonRpcOptions {
  iterations?: number;
  pauseBetweenMs?: number;
  request?: PerformanceRequestConfig;
}

const encoder = new TextEncoder();

interface ResolvedPerformanceRequest {
  method: string;
  params: unknown[];
  label: string;
  jsonrpc?: string;
  id?: number | string;
  payloadBytes: number;
  payloadPath?: string;
}

function calculatePayloadBytes(definition: {
  method: string;
  params: unknown[];
  jsonrpc?: string;
  id?: number | string;
}): number {
  const body = JSON.stringify({
    jsonrpc: definition.jsonrpc ?? "2.0",
    id: definition.id ?? "payload-size",
    method: definition.method,
    params: definition.params,
  });
  return encoder.encode(body).length;
}

async function resolvePerformanceRequest(
  request?: PerformanceRequestConfig,
): Promise<ResolvedPerformanceRequest> {
  if (!request) {
    const method = "eth_blockNumber";
    const params: unknown[] = [];
    return {
      method,
      params,
      label: method,
      payloadBytes: calculatePayloadBytes({ method, params }),
    };
  }

  let method = request.method;
  let params = request.params;
  let jsonrpc: string | undefined;
  let id: number | string | undefined;

  if (request.payloadPath) {
    const payload = await loadJsonRpcPayload(request.payloadPath);
    method = method ?? payload.method;
    params = params ?? payload.params;
    jsonrpc = payload.jsonrpc ?? jsonrpc;
    id = payload.id ?? id;
  }

  const resolvedMethod = method ?? "eth_blockNumber";
  const resolvedParams = params ?? [];

  return {
    method: resolvedMethod,
    params: resolvedParams,
    label: request.label ?? resolvedMethod,
    jsonrpc,
    id,
    payloadBytes: calculatePayloadBytes({
      method: resolvedMethod,
      params: resolvedParams,
      jsonrpc,
      id,
    }),
    payloadPath: request.payloadPath,
  };
}

function buildContext(node: RpcNode, agent: AgentIdentity): TestContext {
  return {
    node,
    agent,
    requestedAt: nowIso(),
  };
}

async function jsonRpcRequest<T>(
  url: string,
  method: string,
  params: unknown[],
  options: JsonRpcOptions = {},
): Promise<{
  status: number;
  latencyMs: number;
  response: JsonRpcResponse<T> | null;
}> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 5_000);
  const started = performance.now();

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Math.random().toString(16).slice(2),
        method,
        params,
      }),
      signal: controller.signal,
    });

    const latencyMs = performance.now() - started;
    const status = res.status;

    if (!res.ok) {
      return { status, latencyMs, response: null };
    }

    const json = (await res.json()) as JsonRpcResponse<T>;
    return { status, latencyMs, response: json };
  } finally {
    clearTimeout(timeout);
  }
}

export async function runAvailabilityTest(
  node: RpcNode,
  agent: AgentIdentity,
  options: AvailabilityOptions = {},
): Promise<AvailabilityResult> {
  const context = buildContext(node, agent);
  const startedAt = nowIso();

  try {
    const result = await jsonRpcRequest(node.url, "eth_blockNumber", [], options);
    const completedAt = nowIso();

    return {
      kind: "availability",
      context,
      startedAt,
      completedAt,
      success: result.status === 200 && Boolean(result.response?.result),
      httpStatus: result.status,
      metadata: {
        latencyMs: Number(result.latencyMs.toFixed(2)),
      },
      error:
        result.status === 200
          ? undefined
          : `Unexpected HTTP status ${result.status} for eth_blockNumber`,
    };
  } catch (error) {
    const completedAt = nowIso();
    return {
      kind: "availability",
      context,
      startedAt,
      completedAt,
      success: false,
      httpStatus: 0,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function runValidityTest(
  node: RpcNode,
  agent: AgentIdentity,
  options: ValidityOptions = {},
): Promise<ValidityResult> {
  const context = buildContext(node, agent);
  const startedAt = nowIso();
  const checks: ValidityResult["validationChecks"] = [];

  try {
    const response = await jsonRpcRequest<string>(node.url, "eth_chainId", [], options);
    const completedAt = nowIso();

    if (!response.response) {
      return {
        kind: "validity",
        context,
        startedAt,
        completedAt,
        success: false,
        validationChecks: checks,
        error: response.status === 200
          ? "Missing JSON-RPC response payload"
          : `Unexpected HTTP status ${response.status} for eth_chainId`,
      };
    }

    const chainId = response.response.result;
    const expected = options.expectedChainId ?? node.network;

    if (expected) {
      const passed = chainId?.toLowerCase() === expected.toLowerCase();
      checks.push({
        check: "chainId",
        expected,
        received: chainId,
        passed,
      });
    }

    const success = checks.every((c) => c.passed !== false);

    return {
      kind: "validity",
      context,
      startedAt,
      completedAt,
      success,
      validationChecks: checks,
      metadata: {
        chainId,
        latencyMs: Number(response.latencyMs.toFixed(2)),
      },
      error: success ? undefined : "Validation checks failed",
    };
  } catch (error) {
    const completedAt = nowIso();
    return {
      kind: "validity",
      context,
      startedAt,
      completedAt,
      success: false,
      validationChecks: checks,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function computePercentiles(latencies: number[]): Record<string, number> {
  const sorted = [...latencies].sort((a, b) => a - b);
  const pick = (percentile: number) => {
    if (sorted.length === 0) {
      return 0;
    }
    const rank = percentile / 100;
    const index = Math.min(sorted.length - 1, Math.max(0, Math.floor(rank * (sorted.length - 1))));
    const value = sorted[index];
    if (value === undefined) {
      return 0;
    }
    return Number(value.toFixed(2));
  };

  return {
    p50: pick(50),
    p90: pick(90),
    p99: pick(99),
  };
}

export async function runPerformanceTest(
  node: RpcNode,
  agent: AgentIdentity,
  options: PerformanceOptions = {},
): Promise<PerformanceResult> {
  const resolvedRequest = await resolvePerformanceRequest(options.request);
  const context = buildContext(node, agent);
  const startedAt = nowIso();
  const iterations = options.iterations ?? 5;
  const latencies: number[] = [];
  const errors: string[] = [];

  for (let i = 0; i < iterations; i += 1) {
    try {
      const response = await jsonRpcRequest<string>(
        node.url,
        resolvedRequest.method,
        resolvedRequest.params,
        options,
      );
      if (response.status !== 200 || !response.response?.result) {
        errors.push(
          response.status === 200
            ? `Iteration ${i + 1}: missing result for ${resolvedRequest.method}`
            : `Iteration ${i + 1}: HTTP ${response.status}`,
        );
        continue;
      }
      latencies.push(Number(response.latencyMs.toFixed(2)));
    } catch (error) {
      errors.push(`Iteration ${i + 1}: ${error instanceof Error ? error.message : String(error)}`);
    }

    if (options.pauseBetweenMs && i < iterations - 1) {
      await new Promise((resolve) => setTimeout(resolve, options.pauseBetweenMs));
    }
  }

  const completedAt = nowIso();
  const success = errors.length === 0;
  const averageLatency = latencies.length
    ? Number((latencies.reduce((acc, curr) => acc + curr, 0) / latencies.length).toFixed(2))
    : 0;

  return {
    kind: "performance",
    context,
    startedAt,
    completedAt,
    success,
    latencyMs: averageLatency,
    sampleSize: iterations,
    percentileLatencies: latencies.length ? computePercentiles(latencies) : undefined,
    metadata: {
      latencies,
      errors,
      requestMethod: resolvedRequest.method,
      requestLabel: resolvedRequest.label,
      requestPayloadBytes: resolvedRequest.payloadBytes,
      requestPayloadPath: resolvedRequest.payloadPath,
      timeoutMs: options.timeoutMs,
      pauseBetweenMs: options.pauseBetweenMs,
    },
    error: success ? undefined : errors.join("; "),
  };
}

export async function runFreshnessTest(
  node: RpcNode,
  agent: AgentIdentity,
  options: FreshnessOptions = {},
): Promise<FreshnessResult> {
  const context = buildContext(node, agent);
  const startedAt = nowIso();
  const maxBlockLatencySeconds = options.maxBlockLatencySeconds ?? 60;

  try {
    const response = await jsonRpcRequest<{ number: string; timestamp: string }>(
      node.url,
      "eth_getBlockByNumber",
      ["latest", false],
      options,
    );
    const completedAt = nowIso();

    if (!response.response) {
      return {
        kind: "freshness",
        context,
        startedAt,
        completedAt,
        success: false,
        error: response.status === 200
          ? "Missing JSON-RPC response payload"
          : `Unexpected HTTP status ${response.status} for eth_getBlockByNumber`,
      };
    }

    const block = response.response.result;
    if (!block || !block.timestamp) {
      return {
        kind: "freshness",
        context,
        startedAt,
        completedAt,
        success: false,
        error: "Block timestamp not found in response",
      };
    }

    const blockTimestamp = parseInt(block.timestamp, 16);
    const currentTimestamp = Math.floor(Date.now() / 1000);
    const blockLatencySeconds = currentTimestamp - blockTimestamp;
    const blockNumber = block.number;

    const success = blockLatencySeconds <= maxBlockLatencySeconds;

    return {
      kind: "freshness",
      context,
      startedAt,
      completedAt,
      success,
      blockNumber,
      blockTimestamp,
      currentTimestamp,
      blockLatencySeconds,
      metadata: {
        blockNumber,
        blockTimestamp,
        currentTimestamp,
        blockLatencySeconds,
        maxBlockLatencySeconds,
        latencyMs: Number(response.latencyMs.toFixed(2)),
      },
      error: success
        ? undefined
        : `Block is stale: ${blockLatencySeconds}s behind (max ${maxBlockLatencySeconds}s)`,
    };
  } catch (error) {
    const completedAt = nowIso();
    return {
      kind: "freshness",
      context,
      startedAt,
      completedAt,
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function runAllTests(
  node: RpcNode,
  agent: AgentIdentity,
  options: {
    availability?: AvailabilityOptions | false;
    validity?: ValidityOptions | false;
    performance?: PerformanceOptions | false;
    freshness?: FreshnessOptions | false;
  } = {},
): Promise<RpcTestResult[]> {
  const results: RpcTestResult[] = [];

  if (options.availability !== false) {
    const availabilityOptions =
      options.availability && typeof options.availability === "object"
        ? options.availability
        : {};
    results.push(await runAvailabilityTest(node, agent, availabilityOptions));
  }

  if (options.validity !== false) {
    const validityOptions =
      options.validity && typeof options.validity === "object"
        ? options.validity
        : {};
    results.push(await runValidityTest(node, agent, validityOptions));
  }

  if (options.freshness !== false) {
    const freshnessOptions =
      options.freshness && typeof options.freshness === "object"
        ? options.freshness
        : {};
    results.push(await runFreshnessTest(node, agent, freshnessOptions));
  }

  if (options.performance !== false && options.performance !== undefined) {
    const perfOptions = typeof options.performance === "object" ? options.performance : {};
    results.push(await runPerformanceTest(node, agent, perfOptions));
  }

  return results;
}
