import type {
  AggregatedNodeStatus,
  AgentIdentity,
  AvailabilityResult,
  PerformanceResult,
  RpcTestResult,
  ValidityResult,
} from "../src/common/types";
import { createAggregatorStore } from "../src/server/store";

interface CliOptions {
  dbPath?: string;
  statusPath?: string;
  since?: Date;
  format: "text" | "json";
  topErrors: number;
}

interface StatsSnapshot {
  average: number;
  min: number;
  max: number;
  p50: number;
  p90: number;
  p99: number;
}

interface FailureItem {
  reason: string;
  count: number;
}

interface AgentSummary {
  id: string;
  regions: string[];
  tags: Record<string, string[]>;
  resultCount: number;
}

interface TestSummaryBase {
  runs: number;
  ok: number;
  fail: number;
  successRate: number;
  failureReasons: FailureItem[];
}

interface AvailabilitySummary extends TestSummaryBase {
  latency?: StatsSnapshot;
  httpStatuses: Array<{ status: number; count: number }>;
}

interface ValiditySummary extends TestSummaryBase {
  observedChainIds: Array<{ chainId: string; count: number }>;
  mismatches: Array<{ expected: string; received: string; count: number }>;
}

interface PerformanceSummary extends TestSummaryBase {
  latency?: StatsSnapshot;
  sampleSizeAverage?: number;
  scenarioLabels: Array<{ label: string; count: number }>;
  requestMethods: Array<{ method: string; count: number }>;
}

interface NodeSummary {
  nodeId: string;
  url: string;
  network?: string;
  labels?: Record<string, string>;
  lastUpdated: string;
  observationWindow?: {
    first: string;
    last: string;
    durationHours: number;
  };
  totals: {
    results: number;
    ok: number;
    fail: number;
    successRate: number;
  };
  availability?: AvailabilitySummary;
  validity?: ValiditySummary;
  performance?: PerformanceSummary;
  agents: AgentSummary[];
}

function parseCliArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    format: "text",
    topErrors: 3,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;

    const takeValue = (flag: string) => {
      const value = argv[++i];
      if (!value) throw new Error(`${flag} requires a value`);
      return value;
    };

    const parseInline = (flag: string) => {
      const [, value] = arg.split("=", 2);
      if (!value) throw new Error(`${flag} requires a value`);
      return value;
    };

    switch (true) {
      case arg === "--help":
      case arg === "-h":
        printUsage();
        process.exit(0);
        break;
      case arg === "--db": {
        options.dbPath = takeValue("--db");
        break;
      }
      case arg.startsWith("--db="): {
        options.dbPath = parseInline("--db");
        break;
      }
      case arg === "--status": {
        options.statusPath = takeValue("--status");
        break;
      }
      case arg.startsWith("--status="): {
        options.statusPath = parseInline("--status");
        break;
      }
      case arg === "--since": {
        const value = takeValue("--since");
        options.since = parseDate(value, "--since");
        break;
      }
      case arg.startsWith("--since="): {
        const value = parseInline("--since");
        options.since = parseDate(value, "--since");
        break;
      }
      case arg === "--hours": {
        const value = takeValue("--hours");
        const hours = Number.parseFloat(value);
        if (Number.isNaN(hours) || hours <= 0) {
          throw new Error("--hours must be a positive number");
        }
        options.since = new Date(Date.now() - hours * 60 * 60 * 1000);
        break;
      }
      case arg.startsWith("--hours="): {
        const value = parseInline("--hours");
        const hours = Number.parseFloat(value);
        if (Number.isNaN(hours) || hours <= 0) {
          throw new Error("--hours must be a positive number");
        }
        options.since = new Date(Date.now() - hours * 60 * 60 * 1000);
        break;
      }
      case arg === "--json": {
        options.format = "json";
        break;
      }
      case arg === "--text": {
        options.format = "text";
        break;
      }
      case arg === "--top-errors": {
        const value = takeValue("--top-errors");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed) || parsed <= 0) {
          throw new Error("--top-errors must be a positive integer");
        }
        options.topErrors = parsed;
        break;
      }
      case arg.startsWith("--top-errors="): {
        const value = parseInline("--top-errors");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed) || parsed <= 0) {
          throw new Error("--top-errors must be a positive integer");
        }
        options.topErrors = parsed;
        break;
      }
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!options.dbPath && !options.statusPath) {
    throw new Error("Provide either --db <path> or --status <path> to load results");
  }

  return options;
}

function parseDate(input: string, flag: string): Date {
  const parsed = new Date(input);
  if (Number.isNaN(parsed.valueOf())) {
    throw new Error(`${flag} must be an ISO-8601 timestamp (e.g. 2025-10-26T12:00:00Z)`);
  }
  return parsed;
}

async function loadSnapshot(options: CliOptions) {
  if (options.dbPath) {
    const store = createAggregatorStore({ databasePath: options.dbPath });
    try {
      return store.getSnapshot();
    } finally {
      store.close();
    }
  }

  if (options.statusPath) {
    const file = Bun.file(options.statusPath);
    if (!(await file.exists())) {
      throw new Error(`Status file not found: ${options.statusPath}`);
    }
    const json = await file.json();
    return json as { nodes: AggregatedNodeStatus[] };
  }

  throw new Error("No data source provided");
}

function computeStats(values: number[]): StatsSnapshot | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((acc, curr) => acc + curr, 0);

  const pick = (percentile: number) => {
    if (sorted.length === 0) return 0;
    const rank = percentile / 100;
    const index = Math.min(sorted.length - 1, Math.max(0, Math.floor(rank * (sorted.length - 1))));
    return round(sorted[index]);
  };

  return {
    average: round(sum / values.length),
    min: round(sorted[0]),
    max: round(sorted[sorted.length - 1]),
    p50: pick(50),
    p90: pick(90),
    p99: pick(99),
  };
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function toPercentage(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return round((numerator / denominator) * 100, 2);
}

function filterResults(results: RpcTestResult[], since?: Date): RpcTestResult[] {
  if (!since) return results;
  const threshold = since.valueOf();
  return results.filter((result) => {
    const candidates = [
      Date.parse(result.completedAt),
      Date.parse(result.startedAt),
      Date.parse(result.context.requestedAt),
    ].filter((value) => !Number.isNaN(value));
    if (candidates.length === 0) return true;
    return Math.max(...candidates) >= threshold;
  });
}

function summarizeAvailability(
  results: AvailabilityResult[],
  topErrors: number,
): AvailabilitySummary {
  const httpStatusCounts = new Map<number, number>();
  const latencies: number[] = [];
  const failureReasons = new Map<string, number>();
  let ok = 0;

  for (const result of results) {
    const statusCode = result.httpStatus ?? 0;
    if (statusCode !== 0) {
      httpStatusCounts.set(statusCode, (httpStatusCounts.get(statusCode) ?? 0) + 1);
    }
    const latency = result.metadata?.latencyMs;
    if (typeof latency === "number" && Number.isFinite(latency)) {
      latencies.push(latency);
    }
    if (result.success) {
      ok += 1;
    } else {
      const reason = result.error ?? "Unknown error";
      failureReasons.set(reason, (failureReasons.get(reason) ?? 0) + 1);
    }
  }

  return {
    runs: results.length,
    ok,
    fail: results.length - ok,
    successRate: toPercentage(ok, results.length),
    latency: computeStats(latencies),
    httpStatuses: [...httpStatusCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([status, count]) => ({ status, count })),
    failureReasons: formatFailures(failureReasons, topErrors),
  };
}

function summarizeValidity(
  results: ValidityResult[],
  topErrors: number,
): ValiditySummary {
  const chainCounts = new Map<string, number>();
  const mismatchCounts = new Map<string, number>();
  const failureReasons = new Map<string, number>();
  let ok = 0;

  for (const result of results) {
    const chainId = typeof result.metadata?.chainId === "string" ? result.metadata.chainId : undefined;
    if (chainId) {
      chainCounts.set(chainId, (chainCounts.get(chainId) ?? 0) + 1);
    }

    if (result.success) {
      ok += 1;
    } else {
      const reason = result.error ?? "Validation failed";
      failureReasons.set(reason, (failureReasons.get(reason) ?? 0) + 1);
      for (const check of result.validationChecks) {
        if (check.passed) continue;
        const key = `${String(check.expected)} -> ${String(check.received)}`;
        mismatchCounts.set(key, (mismatchCounts.get(key) ?? 0) + 1);
      }
    }
  }

  const mismatches = [...mismatchCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([pair, count]) => {
      const [expected, received] = pair.split(" -> ");
      return { expected, received, count };
    });

  return {
    runs: results.length,
    ok,
    fail: results.length - ok,
    successRate: toPercentage(ok, results.length),
    failureReasons: formatFailures(failureReasons, topErrors),
    observedChainIds: [...chainCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([chainId, count]) => ({ chainId, count })),
    mismatches,
  };
}

function summarizePerformance(
  results: PerformanceResult[],
  topErrors: number,
): PerformanceSummary {
  const latencies: number[] = [];
  const labels = new Map<string, number>();
  const methods = new Map<string, number>();
  const failureReasons = new Map<string, number>();
  let ok = 0;
  let totalSampleSize = 0;

  for (const result of results) {
    if (result.success) {
      ok += 1;
    } else {
      const reason = result.error ?? "Performance test failed";
      failureReasons.set(reason, (failureReasons.get(reason) ?? 0) + 1);
    }

    if (
      result.success &&
      typeof result.latencyMs === "number" &&
      Number.isFinite(result.latencyMs) &&
      result.latencyMs > 0
    ) {
      latencies.push(result.latencyMs);
    }

    totalSampleSize += result.sampleSize;

    const label = typeof result.metadata?.requestLabel === "string" ? result.metadata.requestLabel : undefined;
    if (label) {
      labels.set(label, (labels.get(label) ?? 0) + 1);
    }

    const method = typeof result.metadata?.requestMethod === "string" ? result.metadata.requestMethod : undefined;
    if (method) {
      methods.set(method, (methods.get(method) ?? 0) + 1);
    }
  }

  return {
    runs: results.length,
    ok,
    fail: results.length - ok,
    successRate: toPercentage(ok, results.length),
    latency: computeStats(latencies),
    sampleSizeAverage: results.length > 0 ? round(totalSampleSize / results.length, 2) : undefined,
    scenarioLabels: [...labels.entries()].sort((a, b) => b[1] - a[1]).map(([label, count]) => ({ label, count })),
    requestMethods: [...methods.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([method, count]) => ({ method, count })),
    failureReasons: formatFailures(failureReasons, topErrors),
  };
}

function formatFailures(failureMap: Map<string, number>, limit: number): FailureItem[] {
  return [...failureMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([reason, count]) => ({ reason, count }));
}

function summarizeAgents(results: RpcTestResult[]): AgentSummary[] {
  const agentMap = new Map<string, AgentSummary>();

  for (const result of results) {
    const agent = result.context.agent as AgentIdentity;
    const id = agent.id ?? "unknown-agent";
    let summary = agentMap.get(id);
    if (!summary) {
      summary = {
        id,
        regions: [],
        tags: {},
        resultCount: 0,
      };
      agentMap.set(id, summary);
    }

    summary.resultCount += 1;

    if (agent.region && !summary.regions.includes(agent.region)) {
      summary.regions.push(agent.region);
    }

    if (agent.tags) {
      for (const [key, value] of Object.entries(agent.tags)) {
        if (!summary.tags[key]) {
          summary.tags[key] = [];
        }
        if (!summary.tags[key].includes(value)) {
          summary.tags[key].push(value);
        }
      }
    }
  }

  return [...agentMap.values()].map((agent) => ({
    ...agent,
    regions: agent.regions.sort(),
    tags: Object.fromEntries(
      Object.entries(agent.tags).map(([key, values]) => [key, values.sort()]),
    ),
  }));
}

function summarizeNode(status: AggregatedNodeStatus, options: CliOptions): NodeSummary | null {
  const filteredResults = filterResults(status.results, options.since);
  if (filteredResults.length === 0) {
    return null;
  }

  const availabilityResults = filteredResults.filter(
    (result): result is AvailabilityResult => result.kind === "availability",
  );
  const validityResults = filteredResults.filter(
    (result): result is ValidityResult => result.kind === "validity",
  );
  const performanceResults = filteredResults.filter(
    (result): result is PerformanceResult => result.kind === "performance",
  );

  const okCount = filteredResults.filter((r) => r.success).length;
  const failCount = filteredResults.length - okCount;

  const timestamps = filteredResults
    .flatMap((result) => [result.startedAt, result.completedAt, result.context.requestedAt])
    .map((value) => Date.parse(value))
    .filter((value) => !Number.isNaN(value));

  let observationWindow: NodeSummary["observationWindow"] | undefined;
  if (timestamps.length > 0) {
    const first = new Date(Math.min(...timestamps)).toISOString();
    const last = new Date(Math.max(...timestamps)).toISOString();
    const durationHours = round((Date.parse(last) - Date.parse(first)) / (1000 * 60 * 60), 2);
    observationWindow = { first, last, durationHours };
  }

  return {
    nodeId: status.node.id ?? status.node.url,
    url: status.node.url,
    network: status.node.network,
    labels: status.node.labels,
    lastUpdated: status.lastUpdated,
    observationWindow,
    totals: {
      results: filteredResults.length,
      ok: okCount,
      fail: failCount,
      successRate: toPercentage(okCount, filteredResults.length),
    },
    availability: availabilityResults.length
      ? summarizeAvailability(availabilityResults, options.topErrors)
      : undefined,
    validity: validityResults.length ? summarizeValidity(validityResults, options.topErrors) : undefined,
    performance: performanceResults.length
      ? summarizePerformance(performanceResults, options.topErrors)
      : undefined,
    agents: summarizeAgents(filteredResults),
  };
}

function formatStats(stats?: StatsSnapshot): string {
  if (!stats) return "n/a";
  return `avg ${stats.average}ms | p50 ${stats.p50}ms | p90 ${stats.p90}ms | p99 ${stats.p99}ms (range ${stats.min}-${stats.max}ms)`;
}

function formatFailureList(items: FailureItem[]): string {
  if (items.length === 0) return "none";
  return items.map((item) => `${item.reason} ×${item.count}`).join("; ");
}

function formatAgents(agents: AgentSummary[]): string {
  if (agents.length === 0) return "none";
  return agents
    .map((agent) => {
      const regionText = agent.regions.length ? `region=${agent.regions.join(",")}` : "region=n/a";
      const tags = Object.entries(agent.tags)
        .map(([key, values]) => `${key}=${values.join("|")}`)
        .join(", ");
      const tagText = tags ? `tags=${tags}` : "tags=n/a";
      return `${agent.id} (${regionText}; ${tagText}; results=${agent.resultCount})`;
    })
    .join("\n  ");
}

function renderTextSummary(summaries: NodeSummary[]) {
  if (summaries.length === 0) {
    console.log("No node results found for the requested window.");
    return;
  }

  for (const summary of summaries) {
    console.log(`\n=== ${summary.nodeId} ===`);
    console.log(`URL: ${summary.url}`);
    if (summary.network) {
      console.log(`Network: ${summary.network}`);
    }
    if (summary.labels && Object.keys(summary.labels).length > 0) {
      const labelText = Object.entries(summary.labels)
        .map(([key, value]) => `${key}=${value}`)
        .join(", ");
      console.log(`Labels: ${labelText}`);
    }
    console.log(`Last updated: ${summary.lastUpdated}`);
    if (summary.observationWindow) {
      console.log(
        `Observed window: ${summary.observationWindow.first} → ${summary.observationWindow.last} (${summary.observationWindow.durationHours}h span)`,
      );
    }
    console.log(
      `Results: ${summary.totals.results} | OK ${summary.totals.ok} | Fail ${summary.totals.fail} | Success ${summary.totals.successRate}%`,
    );

    if (summary.availability) {
      console.log(
        `Availability: ${summary.availability.runs} runs | Success ${summary.availability.successRate}% | ${formatStats(summary.availability.latency)}`,
      );
      if (summary.availability.httpStatuses.length > 0) {
        const httpStatusText = summary.availability.httpStatuses
          .map(({ status, count }) => `${status}×${count}`)
          .join(", ");
        console.log(`  HTTP statuses: ${httpStatusText}`);
      }
      console.log(`  Top failures: ${formatFailureList(summary.availability.failureReasons)}`);
    }

    if (summary.validity) {
      console.log(
        `Validity: ${summary.validity.runs} runs | Success ${summary.validity.successRate}% | Chain IDs: ${
          summary.validity.observedChainIds.length
            ? summary.validity.observedChainIds.map((c) => `${c.chainId}×${c.count}`).join(", ")
            : "n/a"
        }`,
      );
      if (summary.validity.mismatches.length > 0) {
        const mismatchText = summary.validity.mismatches
          .map((item) => `${item.expected}≠${item.received}×${item.count}`)
          .join(", ");
        console.log(`  Mismatches: ${mismatchText}`);
      }
      console.log(`  Top failures: ${formatFailureList(summary.validity.failureReasons)}`);
    }

    if (summary.performance) {
      console.log(
        `Performance: ${summary.performance.runs} runs | Success ${summary.performance.successRate}% | ${formatStats(summary.performance.latency)}`,
      );
      if (summary.performance.sampleSizeAverage) {
        console.log(`  Avg sample size: ${summary.performance.sampleSizeAverage}`);
      }
      if (summary.performance.scenarioLabels.length > 0) {
        const labelText = summary.performance.scenarioLabels
          .map((item) => `${item.label}×${item.count}`)
          .join(", ");
        console.log(`  Scenarios: ${labelText}`);
      }
      if (summary.performance.requestMethods.length > 0) {
        const methodText = summary.performance.requestMethods
          .map((item) => `${item.method}×${item.count}`)
          .join(", ");
        console.log(`  Methods: ${methodText}`);
      }
      console.log(`  Top failures: ${formatFailureList(summary.performance.failureReasons)}`);
    }

    console.log("Agents:");
    console.log(`  ${formatAgents(summary.agents)}`);
  }
}

function printUsage() {
  console.log(`Usage: bun run scripts/summarize.ts (--db <path> | --status <path>) [options]

Options:
  --db <path>           Read results from aggregator SQLite database
  --status <path>       Read results from aggregator snapshot JSON (GET /status.json)
  --since <iso time>    Restrict to results completed after the timestamp
  --hours <n>           Restrict to the last N hours of results
  --json                Output structured JSON instead of text
  --text                Force text mode (default)
  --top-errors <n>      Number of failure reasons to display per test (default 3)
  --help                Show this message
`);
}

async function main() {
  try {
    const options = parseCliArgs(Bun.argv.slice(2));
    const snapshot = await loadSnapshot(options);
    const summaries = snapshot.nodes
      .map((node) => summarizeNode(node, options))
      .filter((summary): summary is NodeSummary => summary !== null);

    if (options.format === "json") {
      console.log(JSON.stringify({ generatedAt: new Date().toISOString(), summaries }, null, 2));
      return;
    }

    renderTextSummary(summaries);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

await main();
