import { randomUUID } from "node:crypto";
import { resolve as resolvePath, isAbsolute, join } from "node:path";

import type { ServerWebSocket } from "bun";
import type { RpcNode } from "../common/types";
import { loadAgentConfig } from "../common/config";
import { nowIso } from "../common/utils";

import type {
  AgentInboundMessage,
  AgentOutboundMessage,
  ConcurrencyLevelResult,
  OrchestratorStartRequest,
  OrchestratorStatus,
  ResolvedScenario,
  ScenarioRunResult,
} from "./types";
import {
  calculateMaxAvailableConcurrency,
  calculateMaxScalingConcurrency,
  computeStats,
  resolveScenario,
} from "./scenario";

interface LoadServerOptions {
  port?: number;
  hostname?: string;
  scenarioRoot?: string;
  configPath: string;
}

interface ActiveRun {
  runId: string;
  node: RpcNode;
  nodeId: string;
  scenarioName: string;
  startedAt: string;
  agentIds: string[];
  pending: Set<string>;
  partialResults: ScenarioRunResult[];
  currentLevel?: number;
}

interface AgentConnection {
  id: string;
  socket: ServerWebSocket<unknown>;
  status: "idle" | "busy";
  capabilities: {
    maxConcurrency: number;
  };
  lastSeen: string;
  tags?: Record<string, string>;
  currentRunId?: string;
}

export interface LoadServerHandle {
  stop(): void;
  getStatus(): OrchestratorStatus;
  getResults(): ScenarioRunResult[];
}

export async function startLoadServer(options: LoadServerOptions): Promise<LoadServerHandle> {
  const port = options.port ?? Number.parseInt(process.env.PORT ?? "9090", 10);
  const hostname = options.hostname ?? "0.0.0.0";
  const scenarioRoot = options.scenarioRoot ?? "./scenarios";

  const agentConfig = await loadAgentConfig(options.configPath);
  const nodesById = new Map<string, RpcNode>();
  for (const node of agentConfig.nodes) {
    nodesById.set(node.id ?? node.url, node);
  }

  const agents = new Map<string, AgentConnection>();
  const activeRuns = new Map<string, ActiveRun>();
  const results: ScenarioRunResult[] = [];

  const server = Bun.serve<unknown>({
    port,
    hostname,
    websocket: {
      open: (ws) => {
        ws.data = {};
      },
      message: (ws, data) => {
        try {
          const parsed = JSON.parse(typeof data === "string" ? data : data.toString()) as AgentOutboundMessage;
          handleAgentMessage(parsed, ws as ServerWebSocket<unknown>);
        } catch (error) {
          console.error("Failed to parse agent message", error);
        }
      },
      close: (ws) => {
        const connection = [...agents.values()].find((a) => a.socket === ws);
        if (connection) {
          agents.delete(connection.id);
          console.info(`Agent ${connection.id} disconnected`);
        }
      },
    },
    fetch: async (request, serverInstance) => {
      const url = new URL(request.url);

      const upgradeHeader = request.headers.get("upgrade");
      if (upgradeHeader && upgradeHeader.toLowerCase() === "websocket") {
        if (url.pathname === "/") {
          const upgraded = serverInstance.upgrade(request);
          if (upgraded) {
            return new Response(null, { status: 101 });
          }
        }
        return jsonResponse({ error: "WebSocket endpoint not found" }, 404);
      }

      if (request.method === "GET" && url.pathname === "/load/status") {
        return jsonResponse(buildStatus());
      }

      if (request.method === "GET" && url.pathname === "/load/results") {
        return jsonResponse({ results });
      }

      if (request.method === "GET" && url.pathname.startsWith("/load/results/")) {
        const runId = decodeURIComponent(url.pathname.replace("/load/results/", ""));
        const result = results.find((item) => item.runId === runId);
        if (!result) {
          return jsonResponse({ error: `Run ${runId} not found` }, 404);
        }
        return jsonResponse(result);
      }

      if (request.method === "POST" && url.pathname === "/load/tests") {
        const body = (await request.json()) as OrchestratorStartRequest;
        if (!body.scenarioPath || typeof body.scenarioPath !== "string") {
          return jsonResponse({ error: "scenarioPath is required" }, 400);
        }
        if (!body.nodeId || typeof body.nodeId !== "string") {
          return jsonResponse({ error: "nodeId is required" }, 400);
        }

        const node = nodesById.get(body.nodeId);
        if (!node) {
          return jsonResponse({ error: `Unknown nodeId ${body.nodeId}` }, 404);
        }

        const idleAgents = getIdleAgents();
        if (idleAgents.length === 0) {
          return jsonResponse({ error: "No idle agents available" }, 503);
        }

        const runId = randomUUID();
        const scenarioPath = resolveScenarioPath(body.scenarioPath, scenarioRoot);
        const scenario = await resolveScenario(scenarioPath);

        const capableAgents = idleAgents.filter(
          (candidate) => candidate.capabilities.maxConcurrency >= scenario.load.maxConcurrency,
        );
        const assignedAgents = (capableAgents.length > 0 ? capableAgents : idleAgents).map((agent) => agent);

        const run: ActiveRun = {
          runId,
          node,
          nodeId: node.id ?? node.url,
          scenarioName: scenario.name,
          startedAt: nowIso(),
          agentIds: assignedAgents.map((agent) => agent.id),
          pending: new Set(assignedAgents.map((agent) => agent.id)),
          partialResults: [],
        };
        activeRuns.set(runId, run);

        try {
          for (const agent of assignedAgents) {
            agent.status = "busy";
            agent.currentRunId = runId;
            const scenarioForAgent = adjustScenarioForAgent(scenario, agent.capabilities.maxConcurrency);
            const message: AgentInboundMessage = {
              type: "assign-scenario",
              runId,
              node,
              scenario: scenarioForAgent,
            };
            agent.socket.send(JSON.stringify(message));
          }
        } catch (error) {
          for (const agent of assignedAgents) {
            agent.status = "idle";
            agent.currentRunId = undefined;
          }
          activeRuns.delete(runId);
          const message = error instanceof Error ? error.message : String(error);
          console.error("Failed to dispatch load run", message);
          return jsonResponse({ error: message }, 500);
        }

        console.info(
          `Dispatched scenario '${scenario.name}' for node ${node.id ?? node.url} to agents ${run.agentIds.join(
            ", ",
          )} (run ${runId})`,
        );

        return jsonResponse({ runId });
      }

      return jsonResponse({ error: "Not found" }, 404);
    },
  });

  console.info(`Load server listening on http://${hostname}:${port}`);

  function handleAgentMessage(message: AgentOutboundMessage, ws: ServerWebSocket<unknown>) {
    switch (message.type) {
      case "register": {
        const existing = agents.get(message.agentId);
        if (existing) {
          existing.socket.close();
        }
        agents.set(message.agentId, {
          id: message.agentId,
          socket: ws,
          status: "idle",
          capabilities: message.capabilities,
          lastSeen: nowIso(),
          tags: message.tags,
          currentRunId: undefined,
        });
        console.info(`Agent ${message.agentId} registered (maxConcurrency=${message.capabilities.maxConcurrency})`);
        break;
      }
      case "heartbeat": {
        const agent = agents.get(message.agentId);
        if (agent) {
          agent.lastSeen = nowIso();
          agent.status = message.status;
        }
        break;
      }
      case "scenario-progress": {
        const agent = agents.get(message.agentId);
        if (agent) {
          agent.lastSeen = nowIso();
          agent.status = "busy";
        }
        const run = activeRuns.get(message.runId);
        if (run) {
          const aggregatedLevel = message.level * run.agentIds.length;
          run.currentLevel = Math.max(run.currentLevel ?? 0, aggregatedLevel);
        }
        break;
      }
      case "scenario-error": {
        const agent = agents.get(message.agentId);
        if (agent) {
          agent.status = "idle";
          agent.currentRunId = undefined;
          agent.lastSeen = nowIso();
        }
        const run = activeRuns.get(message.runId);
        if (run) {
          console.error(`Agent ${message.agentId} error in run ${message.runId}: ${message.error}`);
          run.pending.delete(message.agentId);
          for (const agentId of run.pending) {
            const other = agents.get(agentId);
            if (!other) continue;
            const abortMessage: AgentInboundMessage = {
              type: "abort-run",
              runId: run.runId,
              reason: message.error ? `peer ${message.agentId} failed: ${message.error}` : "peer failure",
            };
            other.socket.send(JSON.stringify(abortMessage));
            other.status = "idle";
            other.currentRunId = undefined;
          }
          run.pending.clear();
          const errorResult: ScenarioRunResult = {
            runId: run.runId,
            node: run.node,
            scenario: { name: run.scenarioName },
            concurrencyResults: [],
            computed: {
              baselineLatencyMs: 0,
              maxAvailableConcurrency: 0,
              maxScalingConcurrency: 0,
            },
            startedAt: run.startedAt,
            completedAt: nowIso(),
            agentIds: [...run.agentIds],
          };
          results.push(errorResult);
          activeRuns.delete(run.runId);
        }
        break;
      }
      case "scenario-result": {
        const agent = agents.get(message.agentId);
        if (agent) {
          agent.status = "idle";
          agent.lastSeen = nowIso();
          agent.currentRunId = undefined;
        }
        const run = activeRuns.get(message.runId);
        if (!run) {
          results.push(message.payload);
          console.info(
            `Received scenario result for unknown run ${message.runId}, storing raw result (node=${message.payload.node.id ?? message.payload.node.url})`,
          );
          break;
        }

        run.partialResults.push(message.payload);
        run.pending.delete(message.agentId);

        if (run.pending.size === 0) {
          const merged = mergeScenarioResults(run, run.partialResults);
          results.push(merged);
          activeRuns.delete(run.runId);
          console.info(
            `Aggregated scenario result for run ${run.runId} across agents ${merged.agentIds.join(", ")} (node=${run.nodeId})`,
          );
        }
        break;
      }
      default:
        console.warn("Received unknown agent message", message);
    }
  }

  function getIdleAgents(): AgentConnection[] {
    return [...agents.values()].filter((agent) => agent.status === "idle");
  }

  function buildStatus(): OrchestratorStatus {
    const agentsStatus: OrchestratorStatus["agents"] = {};
    for (const agent of agents.values()) {
      agentsStatus[agent.id] = {
        status: agent.status,
        lastSeen: agent.lastSeen,
        maxConcurrency: agent.capabilities.maxConcurrency,
      };
    }

    const runs = [...activeRuns.values()].map((run) => ({
      runId: run.runId,
      nodeId: run.nodeId,
      agentIds: [...run.agentIds],
      scenario: run.scenarioName,
      startedAt: run.startedAt,
      currentLevel: run.currentLevel,
    }));

    return {
      agents: agentsStatus,
      activeRuns: runs,
    };
  }

  return {
    stop() {
      server.stop();
    },
    getStatus: buildStatus,
    getResults() {
      return [...results];
    },
  };
}

function mergeScenarioResults(run: ActiveRun, partials: ScenarioRunResult[]): ScenarioRunResult {
  if (partials.length === 0) {
    return {
      runId: run.runId,
      node: run.node,
      scenario: { name: run.scenarioName },
      concurrencyResults: [],
      computed: {
        baselineLatencyMs: 0,
        maxAvailableConcurrency: 0,
        maxScalingConcurrency: 0,
      },
      startedAt: run.startedAt,
      completedAt: nowIso(),
      agentIds: [...run.agentIds],
    };
  }

  const agentIds = Array.from(new Set(partials.flatMap((partial) => partial.agentIds)));
  const levelCount = Math.max(...partials.map((partial) => partial.concurrencyResults.length));
  const mergedLevels: ConcurrencyLevelResult[] = [];

  for (let index = 0; index < levelCount; index += 1) {
    let aggregatedLevel = 0;
    let attempts = 0;
    let successes = 0;
    let failures = 0;
    const durationSamples: number[] = [];
    const stepMap = new Map<string, { attempts: number; successes: number; failures: number; latencies: number[] }>();
    const errorMap = new Map<string, number>();

    for (const partial of partials) {
      const level = partial.concurrencyResults[index];
      if (!level) {
        continue;
      }
      aggregatedLevel += level.level;
      attempts += level.attempts;
      successes += level.successes;
      failures += level.failures;
      if (Array.isArray(level.durationSamples)) {
        durationSamples.push(...level.durationSamples);
      }

      for (const error of level.errors) {
        errorMap.set(error.message, (errorMap.get(error.message) ?? 0) + error.count);
      }

      for (const step of level.stepMetrics) {
        let entry = stepMap.get(step.step);
        if (!entry) {
          entry = { attempts: 0, successes: 0, failures: 0, latencies: [] };
          stepMap.set(step.step, entry);
        }
        entry.attempts += step.attempts;
        entry.successes += step.successes;
        entry.failures += step.failures;
        if (Array.isArray(step.latencySamples)) {
          entry.latencies.push(...step.latencySamples);
        }
      }
    }

    if (durationSamples.length === 0) {
      for (const partial of partials) {
        const level = partial.concurrencyResults[index];
        if (!level) continue;
        const sampleCount = level.durationSamples?.length ?? level.attempts ?? 0;
        const fallbackCount = Math.max(sampleCount, 1);
        const avg = level.runDurations.average;
        if (avg > 0) {
          for (let i = 0; i < fallbackCount; i += 1) {
            durationSamples.push(avg);
          }
        }
      }
    }

    if (attempts === 0 && durationSamples.length === 0) {
      continue;
    }

    const stepMetrics = [...stepMap.entries()]
      .map(([name, metrics]) => {
        if (metrics.latencies.length === 0) {
          const fallbackAvg = partials
            .map((partial) => {
              const level = partial.concurrencyResults[index];
              const step = level?.stepMetrics.find((metric) => metric.step === name);
              return step?.latency?.average ?? 0;
            })
            .find((value) => value > 0);
          if (fallbackAvg && fallbackAvg > 0) {
            const fallbackCount = Math.max(metrics.attempts, 1);
            for (let i = 0; i < fallbackCount; i += 1) {
              metrics.latencies.push(fallbackAvg);
            }
          }
        }

        return {
          step: name,
          attempts: metrics.attempts,
          successes: metrics.successes,
          failures: metrics.failures,
          latency: metrics.latencies.length > 0 ? computeStats(metrics.latencies) : null,
          latencySamples: metrics.latencies,
        };
      })
      .sort((a, b) => a.step.localeCompare(b.step));

    const errors = [...errorMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([message, count]) => ({ message, count }));

    mergedLevels.push({
      level: aggregatedLevel,
      attempts,
      successes,
      failures,
      stepMetrics,
      runDurations: computeStats(durationSamples),
      durationSamples,
      errors,
    });
  }

  const baseline = mergedLevels[0]?.runDurations.average ?? 0;
  for (const level of mergedLevels) {
    if (baseline > 0) {
      level.latencyRatioVsBaseline = Number((level.runDurations.average / baseline).toFixed(2));
    } else {
      level.latencyRatioVsBaseline = undefined;
    }
  }

  const startedAt = partials.reduce((earliest, current) =>
    current.startedAt < earliest ? current.startedAt : earliest,
  run.startedAt);
  const completedAt = partials.reduce((latest, current) =>
    current.completedAt > latest ? current.completedAt : latest,
  partials[0]?.completedAt ?? run.startedAt);

  return {
    runId: run.runId,
    node: run.node,
    scenario: { name: run.scenarioName },
    concurrencyResults: mergedLevels,
    computed: {
      baselineLatencyMs: baseline,
      maxAvailableConcurrency: calculateMaxAvailableConcurrency(mergedLevels),
      maxScalingConcurrency: calculateMaxScalingConcurrency(mergedLevels),
    },
    startedAt,
    completedAt,
    agentIds,
  };
}

function resolveScenarioPath(inputPath: string, root: string): string {
  if (isAbsolute(inputPath)) {
    return inputPath;
  }
  const base = isAbsolute(root) ? root : resolvePath(root);
  return join(base, inputPath);
}

function adjustScenarioForAgent(scenario: ResolvedScenario, maxConcurrency: number): ResolvedScenario {
  const adjustedMax = Math.min(scenario.load.maxConcurrency, maxConcurrency);
  const adjustedMin = Math.min(scenario.load.minConcurrency, adjustedMax);

  return {
    ...scenario,
    load: {
      ...scenario.load,
      maxConcurrency: adjustedMax,
      minConcurrency: adjustedMin,
    },
  };
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: {
      "content-type": "application/json",
    },
  });
}
