import { readdirSync } from "node:fs";
import { join } from "node:path";

type LoadRunResult = {
  runId: string;
  node: {
    id: string;
    url: string;
  };
  concurrencyResults: Array<{
    level: number;
    attempts: number;
    successes: number;
    failures: number;
    stepMetrics: Array<{
      step: string;
      latency?: {
        average: number;
        p50: number;
        p90: number;
        p99: number;
      };
    }>;
    errors: Array<{ message: string; count: number }>;
    runDurations: {
      average: number;
      p90: number;
      p99: number;
      p50: number;
    };
  }>;
  computed: {
    baselineLatencyMs: number;
    maxAvailableConcurrency: number;
    maxScalingConcurrency: number;
  };
  startedAt: string;
  completedAt: string;
  agentIds: string[];
  scenario: { name: string };
};

type AggregatorStats = {
  availability?: {
    runs: number;
    successRate: string;
    avg: number;
    p90: number;
    p99: number;
    range: string;
  };
  performance?: {
    runs: number;
    successRate: string;
    avg: number;
    p50: number;
    p90: number;
    p99: number;
    range: string;
    avgSampleSize?: string;
    scenarios?: string;
    methods?: string;
    topFailures?: string;
  };
};

const CONFIG_PATH = "examples/geth.rpc.nodes.json";
const RESULTS_DIR = "results";
const AGGREGATOR_REPORT = "results/report.txt";

async function main() {
  const config = JSON.parse(await Bun.file(CONFIG_PATH).text()) as {
    nodes: Array<{ id: string; url: string; labels?: Record<string, string> }>;
  };

  const nodeMeta = new Map<string, { url: string; group?: string; series?: string }>();
  for (const node of config.nodes) {
    nodeMeta.set(node.id, {
      url: node.url,
      group: node.labels?.group,
      series: node.labels?.series,
    });
  }

const loadResults = await loadLoadRunResults();
  const aggregatorStats = parseAggregatorReport(await Bun.file(AGGREGATOR_REPORT).text());

  const allNodes = config.nodes.map((node) => node.id);
  const windowStart = minDate(loadResults.map((r) => r.startedAt));
  const windowEnd = maxDate(loadResults.map((r) => r.completedAt));
  const uniqueAgents = uniqueStrings(loadResults.flatMap((r) => r.agentIds));
  const scenariosUsed = uniqueStrings(loadResults.map((r) => r.scenario?.name).filter(Boolean));

  const summaryTable = buildSummaryTable(allNodes, loadResults, nodeMeta, aggregatorStats);
  const stepOverview = buildStepOverviewTable(allNodes, loadResults);

  const sections = allNodes.map((nodeId) =>
    buildNodeSection(
      nodeId,
      loadResults.find((result) => result.node.id === nodeId),
      nodeMeta.get(nodeId),
      aggregatorStats.get(nodeId),
    ),
  );

  const dateLabel = new Date().toISOString().slice(0, 10);
  const content = [
    `# Web3 RPC Load Test Report — ${dateLabel}`,
    "",
    `- Window (UTC): ${windowStart ?? "n/a"} → ${windowEnd ?? "n/a"}`,
    `- Runs: ${loadResults.length} | Agents: ${uniqueAgents.join(", ") || "n/a"}`,
    `- Scenarios: ${scenariosUsed.join(", ") || "n/a"}`,
    "",
    "## Summary by Node",
    summaryTable,
    "",
    "## Step Latency Overview (baseline level)",
    stepOverview,
    "",
    ...sections.flatMap((section) => [section, ""]),
  ]
    .join("\n")
    .trim();

  const outputPath = join(RESULTS_DIR, `report-${dateLabel}.md`);
  await Bun.write(outputPath, content + "\n");
  console.log(`Wrote ${outputPath}`);
}

async function loadLoadRunResults(): Promise<LoadRunResult[]> {
  const files = readdirSync(RESULTS_DIR).filter((file) => file.endsWith(".json"));
  const results: LoadRunResult[] = [];
  for (const file of files) {
    try {
      const json = JSON.parse(await Bun.file(join(RESULTS_DIR, file)).text()) as LoadRunResult;
      if (json?.node?.id) {
        results.push(json);
      }
    } catch {
      // ignore invalid JSON files
    }
  }
  return results;
}

function parseAggregatorReport(text: string): Map<string, AggregatorStats> {
  const stats = new Map<string, AggregatorStats>();
  let currentNode: string | null = null;

  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("===")) {
      currentNode = line.replace(/===/g, "").trim();
      if (!stats.has(currentNode)) stats.set(currentNode, {});
      continue;
    }
    if (!currentNode) continue;
    const entry = stats.get(currentNode)!;

    if (line.startsWith("Availability:")) {
      entry.availability = parseAvailability(line);
    } else if (line.startsWith("Performance:")) {
      entry.performance = parsePerformance(line);
    } else if (line.trim().startsWith("Avg sample size:")) {
      entry.performance = entry.performance ?? {};
      entry.performance.avgSampleSize = line.trim().replace("Avg sample size: ", "");
    } else if (line.trim().startsWith("Scenarios:")) {
      entry.performance = entry.performance ?? {};
      entry.performance.scenarios = line.trim().replace("Scenarios: ", "");
    } else if (line.trim().startsWith("Methods:")) {
      entry.performance = entry.performance ?? {};
      entry.performance.methods = line.trim().replace("Methods: ", "");
    } else if (line.trim().startsWith("Top failures:")) {
      entry.performance = entry.performance ?? {};
      entry.performance.topFailures = line.trim().replace("Top failures: ", "");
    }
  }

  return stats;
}

function parseAvailability(line: string) {
  const regex =
    /Availability:\s+(\d+)\s+runs\s+\|\s+Success\s+([^|]+)\|\s+avg\s+([0-9.]+)ms\s+\|\s+p50\s+([0-9.]+)ms\s+\|\s+p90\s+([0-9.]+)ms\s+\|\s+p99\s+([0-9.]+)ms\s+\(range\s+([^)]+)\)/;
  const match = line.match(regex);
  if (!match) return undefined;
  return {
    runs: Number.parseInt(match[1], 10),
    successRate: match[2].trim(),
    avg: Number.parseFloat(match[3]),
    p90: Number.parseFloat(match[5]),
    p99: Number.parseFloat(match[6]),
    range: match[7],
  };
}

function parsePerformance(line: string) {
  const regex =
    /Performance:\s+(\d+)\s+runs\s+\|\s+Success\s+([^|]+)\|\s+avg\s+([0-9.]+)ms\s+\|\s+p50\s+([0-9.]+)ms\s+\|\s+p90\s+([0-9.]+)ms\s+\|\s+p99\s+([0-9.]+)ms\s+\(range\s+([^)]+)\)/;
  const match = line.match(regex);
  if (!match) return undefined;
  return {
    runs: Number.parseInt(match[1], 10),
    successRate: match[2].trim(),
    avg: Number.parseFloat(match[3]),
    p50: Number.parseFloat(match[4]),
    p90: Number.parseFloat(match[5]),
    p99: Number.parseFloat(match[6]),
    range: match[7],
  };
}

function buildSummaryTable(
  nodes: string[],
  loadResults: LoadRunResult[],
  nodeMeta: Map<string, { url: string; group?: string }>,
  aggregatorStats: Map<string, AggregatorStats>,
): string {
  const rows = [
    "| Node | URL | Group | Max Available | Max Scaling | Success | Baseline avg (ms) | Avail p99 (ms) | Perf p99 (ms) |",
    "|---|---|---|---:|---:|---:|---:|---:|---:|",
  ];

  for (const nodeId of nodes) {
    const result = loadResults.find((r) => r.node.id === nodeId);
    const meta = nodeMeta.get(nodeId);
    const aggregator = aggregatorStats.get(nodeId);

    const attempts = result ? result.concurrencyResults.reduce((acc, curr) => acc + curr.attempts, 0) : 0;
    const successes = result ? result.concurrencyResults.reduce((acc, curr) => acc + curr.successes, 0) : 0;
    const successRate = attempts > 0 ? `${((successes / attempts) * 100).toFixed(1)}%` : "n/a";
    const baselineAvg = result?.concurrencyResults[0]?.runDurations?.average ?? NaN;

    const availP99 = aggregator?.availability?.p99 ?? NaN;
    const perfP99 = aggregator?.performance?.p99 ?? NaN;

    rows.push(
      [
        nodeId,
        meta?.url ?? "n/a",
        meta?.group ?? "-",
        formatNumber(result?.computed.maxAvailableConcurrency),
        formatNumber(result?.computed.maxScalingConcurrency),
        successRate,
        formatFloat(baselineAvg),
        formatFloat(availP99),
        formatFloat(perfP99),
      ].join(" | "),
    );
  }

  return rows.join("\n");
}

function buildStepOverviewTable(nodes: string[], loadResults: LoadRunResult[]): string {
  const rows = ["| Node | Step | Avg (ms) | p90 (ms) | p99 (ms) |", "|---|---|---:|---:|---:|"];

  for (const nodeId of nodes) {
    const result = loadResults.find((r) => r.node.id === nodeId);
    if (!result) continue;
    const base = result.concurrencyResults[0];
    if (!base) continue;

    for (const step of base.stepMetrics) {
      rows.push(
        [
          nodeId,
          step.step,
          formatFloat(step.latency?.average),
          formatFloat(step.latency?.p90),
          formatFloat(step.latency?.p99),
        ].join(" | "),
      );
    }
  }

  return rows.join("\n");
}

function buildNodeSection(
  nodeId: string,
  result: LoadRunResult | undefined,
  meta: { url: string; group?: string; series?: string } | undefined,
  aggregator: AggregatorStats | undefined,
): string {
  const lines: string[] = [];
  lines.push(`## Node: ${nodeId}`);
  if (meta) {
    const labels = [
      meta.group ? `group=${meta.group}` : null,
      meta.series ? `series=${meta.series}` : null,
    ]
      .filter(Boolean)
      .join(", ");
    lines.push(`- URL: ${meta.url}${labels ? ` | Labels: ${labels}` : ""}`);
  }

  if (result) {
    const attempts = result.concurrencyResults.reduce((acc, curr) => acc + curr.attempts, 0);
    const successes = result.concurrencyResults.reduce((acc, curr) => acc + curr.successes, 0);
    const successRate = attempts > 0 ? `${((successes / attempts) * 100).toFixed(2)}%` : "n/a";
    lines.push(
      `- Load run: max available ${result.computed.maxAvailableConcurrency} | max scaling ${result.computed.maxScalingConcurrency} | attempts ${attempts} | success ${successes} (${successRate})`,
    );
  }

  if (aggregator?.availability) {
    const { runs, successRate, avg, p90, p99, range } = aggregator.availability;
    lines.push(
      `- Availability (aggregator): runs ${runs} | success ${successRate} | avg ${formatFloat(avg)} ms | p90 ${formatFloat(p90)} ms | p99 ${formatFloat(p99)} ms (range ${range})`,
    );
  }

  if (aggregator?.performance) {
    const { runs, successRate, avg, p50, p90, p99, range, avgSampleSize, scenarios, methods, topFailures } =
      aggregator.performance;
    lines.push(
      `- Performance (aggregator): runs ${runs} | success ${successRate} | avg ${formatFloat(avg)} ms | p50 ${formatFloat(p50)} ms | p90 ${formatFloat(p90)} ms | p99 ${formatFloat(p99)} ms (range ${range})`,
    );
    if (avgSampleSize) lines.push(`  - Avg sample size: ${avgSampleSize}`);
    if (scenarios) lines.push(`  - Scenarios: ${scenarios}`);
    if (methods) lines.push(`  - Methods: ${methods}`);
    if (topFailures) lines.push(`  - Top failures: ${topFailures}`);
  }

  if (result?.concurrencyResults[0]?.stepMetrics?.length) {
    lines.push("");
    lines.push("### Baseline step latencies");
    lines.push("| Step | Avg (ms) | p50 (ms) | p90 (ms) | p99 (ms) |");
    lines.push("|---|---:|---:|---:|---:|");
    for (const step of result.concurrencyResults[0].stepMetrics) {
      lines.push(
        [
          step.step,
          formatFloat(step.latency?.average),
          formatFloat(step.latency?.p50),
          formatFloat(step.latency?.p90),
          formatFloat(step.latency?.p99),
        ].join(" | "),
      );
    }
  }

  const loadErrors = collectLoadErrors(result);
  if (loadErrors.length > 0) {
    lines.push("");
    lines.push("- Load-run errors:");
    for (const { message, count } of loadErrors) {
      lines.push(`  - ${message} ×${count}`);
    }
  }

  return lines.join("\n");
}

function collectLoadErrors(result?: LoadRunResult) {
  if (!result) return [];
  const errorMap = new Map<string, number>();
  for (const level of result.concurrencyResults) {
    for (const error of level.errors ?? []) {
      errorMap.set(error.message, (errorMap.get(error.message) ?? 0) + error.count);
    }
  }
  return Array.from(errorMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([message, count]) => ({ message, count }));
}

function formatNumber(value: number | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value.toString() : "n/a";
}

function formatFloat(value: number | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(2) : "n/a";
}

function minDate(values: string[]) {
  const timestamps = values.map((value) => Date.parse(value)).filter((value) => Number.isFinite(value));
  if (timestamps.length === 0) return null;
  return new Date(Math.min(...timestamps)).toISOString();
}

function maxDate(values: string[]) {
  const timestamps = values.map((value) => Date.parse(value)).filter((value) => Number.isFinite(value));
  if (timestamps.length === 0) return null;
  return new Date(Math.max(...timestamps)).toISOString();
}

function uniqueStrings(values: string[]) {
  return Array.from(new Set(values));
}

await main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
