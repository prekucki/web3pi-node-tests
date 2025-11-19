import {
  loadAgentConfig,
  type AgentConfig,
  type NodeTestResult,
  type PerformanceRequestConfig,
  nowIso,
  sleep,
  Semaphore,
  PROTOCOL_VERSION,
  expandAgentReport,
} from "@web3pi/protocol";
import type { AgentIdentity, AgentReport, RpcTestResult, RpcNode } from "@web3pi/protocol";
import { runAllTests } from "./tests/rpc";
import { createArkivReporter, type ArkivReporter } from "./arkiv-reporter";

export interface AgentRunOptions {
  configPath: string;
  aggregatorUrl?: string;
  intervalSeconds?: number;
  once?: boolean;
  includePerformance?: boolean;
  performanceIterations?: number;
  performanceRequest?: PerformanceRequestConfig;
  dryRun?: boolean;
  mergeTags?: Record<string, string>;
  maxConcurrency?: number;
  // Arkiv-specific options
  useArkiv?: boolean;
  arkivPrivateKey?: string;
  arkivRpcUrl?: string;
  arkivEntityExpiration?: number;
}

interface PreparedConfig extends AgentConfig {
  aggregatorUrl?: string;
}

function mergeAgentIdentity(base: AgentIdentity, overrideTags?: Record<string, string>): AgentIdentity {
  return {
    ...base,
    tags: { ...(base.tags ?? {}), ...(overrideTags ?? {}) },
  };
}

async function submitReport(report: AgentReport, aggregatorUrl: string) {
  const res = await fetch(new URL("/reports", aggregatorUrl).toString(), {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify(report),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to submit report: HTTP ${res.status} ${text}`);
  }
}

async function runTestsForNode(
  node: RpcNode,
  agent: AgentIdentity,
  config: PreparedConfig,
  options: AgentRunOptions,
): Promise<RpcTestResult[]> {
  const hasPerformanceConfig = Boolean(
    config.performance || options.performanceIterations || options.performanceRequest,
  );
  const shouldRunPerformance = options.includePerformance ?? hasPerformanceConfig;

  const performanceOptions = shouldRunPerformance
    ? {
        ...(config.performance ?? {}),
        iterations: options.performanceIterations ?? config.performance?.iterations,
        request:
          config.performance?.request || options.performanceRequest
            ? {
                ...(config.performance?.request ?? {}),
                ...(options.performanceRequest ?? {}),
              }
            : undefined,
      }
    : false;

  const availabilityOptions = config.availabilityTimeoutMs
    ? { timeoutMs: config.availabilityTimeoutMs }
    : {};

  const validityOptions = config.validityTimeoutMs
    ? { timeoutMs: config.validityTimeoutMs }
    : {};

  const freshnessOptions = {
    ...(config.freshnessTimeoutMs ? { timeoutMs: config.freshnessTimeoutMs } : {}),
    ...(config.freshnessMaxBlockLatencySeconds
      ? { maxBlockLatencySeconds: config.freshnessMaxBlockLatencySeconds }
      : {}),
  };

  return runAllTests(node, agent, {
    availability: availabilityOptions,
    validity: validityOptions,
    freshness: freshnessOptions,
    performance: performanceOptions,
  });
}
function compactResult(result: RpcTestResult): NodeTestResult {
  const { context, ...rest } = result;
  return {
    ...rest,
    requestedAt: context.requestedAt,
  };
}

async function executeCycle(
  config: PreparedConfig,
  options: AgentRunOptions,
): Promise<AgentReport> {
  const aggregatorUrl = options.aggregatorUrl ?? config.aggregatorUrl;
  const agent = mergeAgentIdentity(config.agent, options.mergeTags);

  const maxConcurrency = options.maxConcurrency ?? config.maxConcurrency ?? 3;
  const semaphore = new Semaphore(maxConcurrency);

  const allNodeResults = await Promise.all(
    config.nodes.map((node) =>
      semaphore.run(() => runTestsForNode(node, agent, config, options))
    )
  );
  const report: AgentReport = {
    schemaVersion: PROTOCOL_VERSION,
    agent,
    generatedAt: nowIso(),
    nodes: config.nodes.map((node, index) => {
      const nodeResults = allNodeResults[index] ?? [];
      return {
        node,
        results: nodeResults.map(compactResult),
      };
    }),
  };

  const expandedResults = expandAgentReport(report);

  for (const result of expandedResults) {
    const status = result.success ? "OK" : "FAIL";
    const nodeId = result.context.node.id ?? result.context.node.url;
    const metadata = result.metadata as Record<string, unknown> | undefined;
    const detail = (() => {
      switch (result.kind) {
        case "availability":
          return `status=${result.httpStatus ?? "n/a"}`;
        case "validity":
          return typeof metadata?.chainId === "string"
            ? `chainId=${metadata.chainId}`
            : "";
        case "performance":
          return `avgLatency=${Number(result.latencyMs).toFixed(2)}ms`;
        case "freshness":
          return typeof metadata?.blockLatencySeconds === "number"
            ? `blockLatency=${metadata.blockLatencySeconds}s`
            : "";
        default:
          return "";
      }
    })();
    console.info(`[${status}] ${nodeId} ${result.kind} ${detail}`.trim());
    if (!result.success && result.error) {
      console.error(`  error: ${result.error}`);
    }
  }

  if (!options.dryRun) {
    // Submit to Arkiv if configured (takes priority)
    if (options.useArkiv) {
      const arkivReporter = createArkivReporter({
        privateKey: options.arkivPrivateKey,
        rpcUrl: options.arkivRpcUrl,
        entityExpiration: options.arkivEntityExpiration,
      });

      if (arkivReporter) {
        try {
          const entityKey = await arkivReporter.submitReportWithRetry(report);
          console.info(`Report submitted to Arkiv: ${entityKey}`);
        } catch (error) {
          console.error(`Failed to submit report to Arkiv:`, error);
        }
      } else {
        console.warn('Arkiv reporting requested but not properly configured');
      }
    }
    // Submit to traditional HTTP aggregator (only if not using Arkiv)
    else if (aggregatorUrl) {
      try {
        await submitReport(report, aggregatorUrl);
        console.info(`Report submitted to HTTP aggregator: ${aggregatorUrl}`);
      } catch (error) {
        console.error(`Failed to submit report to HTTP aggregator:`, error);
      }
    }
    // No reporting destination configured
    else {
      console.warn('No reporting destination configured. Use --aggregator <url> for HTTP or --arkiv for Arkiv network');
    }
  }

  return report;
}

export async function runAgent(options: AgentRunOptions) {
  if (!options.configPath) {
    throw new Error("Agent requires --config <path>");
  }

  const config = (await loadAgentConfig(options.configPath)) as PreparedConfig;
  if (options.aggregatorUrl) {
    config.aggregatorUrl = options.aggregatorUrl;
  }

  const runOnce = options.once ?? !(options.intervalSeconds && options.intervalSeconds > 0);
  const interval = options.intervalSeconds ?? 0;

  do {
    const report = await executeCycle(config, options);
    console.info(`Generated report for ${expandAgentReport(report).length} test results at ${report.generatedAt}`);

    if (runOnce) {
      break;
    }

    if (interval > 0) {
      await sleep(interval * 1000);
    }
  } while (true);
}

export async function runAgentOnce(options: AgentRunOptions) {
  await runAgent({ ...options, once: true });
}
