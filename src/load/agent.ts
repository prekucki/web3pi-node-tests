import { setInterval } from "node:timers";

import { nowIso, sleep } from "../common/utils";
import type { RpcNode } from "../common/types";

import {
  type AgentInboundMessage,
  type AgentOutboundMessage,
  type ConcurrencyLevelResult,
  type ResolvedScenario,
  type ResolvedScenarioStep,
  type ScenarioRunResult,
} from "./types";
import { computeStats, calculateMaxAvailableConcurrency, calculateMaxScalingConcurrency } from "./scenario";

interface LoadAgentOptions {
  agentId: string;
  serverUrl: string;
  maxConcurrency: number;
  tags?: Record<string, string>;
}

interface ScenarioExecutionContext {
  runId: string;
  node: RpcNode;
  scenario: ResolvedScenario;
}

interface ScenarioRunObservation {
  success: boolean;
  totalDurationMs: number;
  steps: StepObservation[];
  error?: string;
}

interface StepObservation {
  step: string;
  success: boolean;
  latencyMs: number;
  error?: string;
}

interface StepMetricAccumulator {
  attempts: number;
  successes: number;
  failures: number;
  latencies: number[];
}

const HEARTBEAT_INTERVAL_MS = 5_000;

export async function runLoadAgent(options: LoadAgentOptions) {
  const ws = new WebSocket(options.serverUrl);
  const state: {
    status: "connecting" | "idle" | "busy";
    currentRun?: ScenarioExecutionContext;
    cancelRequested?: boolean;
  } = {
    status: "connecting",
  };

  const send = (message: AgentOutboundMessage) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  };

  ws.addEventListener("open", () => {
    state.status = "idle";
    send({
      type: "register",
      agentId: options.agentId,
      capabilities: { maxConcurrency: options.maxConcurrency },
      tags: options.tags,
    });
  });

  ws.addEventListener("message", async (event) => {
    try {
      const data = typeof event.data === "string" ? event.data : event.data.toString();
      const message = JSON.parse(data) as AgentInboundMessage;
      switch (message.type) {
        case "assign-scenario": {
          await handleScenarioAssignment(message.runId, message.node, message.scenario);
          break;
        }
        case "abort-run": {
          if (state.currentRun && state.currentRun.runId === message.runId) {
            state.cancelRequested = true;
          }
          break;
        }
        default:
          console.warn("Received unknown command", message);
      }
    } catch (error) {
      console.error("Failed to process server message", error);
    }
  });

  ws.addEventListener("close", () => {
    console.warn("Connection to load server closed, exiting");
    process.exit(1);
  });

  setInterval(() => {
    if (state.status !== "connecting") {
      send({
        type: "heartbeat",
        agentId: options.agentId,
        status: state.status === "busy" ? "busy" : "idle",
      });
    }
  }, HEARTBEAT_INTERVAL_MS);

  async function handleScenarioAssignment(runId: string, node: RpcNode, scenario: ResolvedScenario) {
    if (state.status === "busy") {
      console.warn(`Agent ${options.agentId} received assignment while busy, ignoring`);
      return;
    }

    state.status = "busy";
    state.currentRun = { runId, node, scenario };
    state.cancelRequested = false;

    try {
      const result = await executeScenario(runId, node, scenario);
      send({
        type: "scenario-result",
        agentId: options.agentId,
        runId,
        payload: result,
      });
    } catch (error) {
      send({
        type: "scenario-error",
        agentId: options.agentId,
        runId,
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      state.status = "idle";
      state.currentRun = undefined;
      state.cancelRequested = false;
    }
  }

  async function executeScenario(runId: string, node: RpcNode, scenario: ResolvedScenario): Promise<ScenarioRunResult> {
    const startTime = nowIso();
    const concurrencyResults: ConcurrencyLevelResult[] = [];
    const errors = new Map<string, number>();

    const levels: number[] = [];
    for (let level = scenario.load.minConcurrency; level <= scenario.load.maxConcurrency; level += scenario.load.concurrencyStep) {
      levels.push(level);
    }

    for (const level of levels) {
      if (state.cancelRequested) {
        throw new Error("Run aborted by server");
      }

      const stepMetrics = new Map<string, StepMetricAccumulator>();
      for (const step of scenario.steps) {
        stepMetrics.set(step.name, { attempts: 0, successes: 0, failures: 0, latencies: [] });
      }

      const runDurations: number[] = [];
      let successes = 0;

      for (let iteration = 0; iteration < scenario.load.iterationsPerLevel; iteration += 1) {
        if (state.cancelRequested) {
          throw new Error("Run aborted by server");
        }

        send({
          type: "scenario-progress",
          agentId: options.agentId,
          runId,
          status: "running",
          level,
          iteration: iteration + 1,
        });

        const observations = await Promise.all(
          Array.from({ length: level }).map(() => executeScenarioOnce(node, scenario.steps)),
        );

        for (const observation of observations) {
          runDurations.push(observation.totalDurationMs);
          if (observation.success) {
            successes += 1;
          } else if (observation.error) {
            errors.set(observation.error, (errors.get(observation.error) ?? 0) + 1);
          }

          for (const step of observation.steps) {
            const accumulator = stepMetrics.get(step.step);
            if (!accumulator) {
              continue;
            }
            accumulator.attempts += 1;
            if (step.success) {
              accumulator.successes += 1;
            } else {
              accumulator.failures += 1;
              if (step.error) {
                errors.set(step.error, (errors.get(step.error) ?? 0) + 1);
              }
            }
            accumulator.latencies.push(step.latencyMs);
          }
        }

        if (scenario.load.rampDelayMs > 0 && iteration < scenario.load.iterationsPerLevel - 1) {
          await sleep(scenario.load.rampDelayMs);
        }
      }

      const attempts = level * scenario.load.iterationsPerLevel;
      const aggregation: ConcurrencyLevelResult = {
        level,
        attempts,
        successes,
        failures: attempts - successes,
        stepMetrics: [...stepMetrics.entries()].map(([name, metrics]) => ({
          step: name,
          attempts: metrics.attempts,
          successes: metrics.successes,
          failures: metrics.failures,
          latency: metrics.latencies.length > 0 ? computeStats(metrics.latencies) : null,
          latencySamples: [...metrics.latencies],
        })),
        runDurations: computeStats(runDurations),
        durationSamples: [...runDurations],
        errors: [...errors.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([message, count]) => ({ message, count })),
      };

      concurrencyResults.push(aggregation);
      errors.clear();
    }

    const baseline = concurrencyResults[0]?.runDurations.average ?? 0;
    for (const result of concurrencyResults) {
      if (baseline > 0) {
        result.latencyRatioVsBaseline = Number((result.runDurations.average / baseline).toFixed(2));
      } else {
        result.latencyRatioVsBaseline = undefined;
      }
    }

    const maxAvailable = calculateMaxAvailableConcurrency(concurrencyResults);
    const maxScaling = calculateMaxScalingConcurrency(concurrencyResults);

    return {
      runId,
      node,
      scenario: { name: scenario.name },
      concurrencyResults,
      computed: {
        baselineLatencyMs: baseline,
        maxAvailableConcurrency: maxAvailable,
        maxScalingConcurrency: maxScaling,
      },
      startedAt: startTime,
      completedAt: nowIso(),
      agentIds: [options.agentId],
    };
  }

  async function executeScenarioOnce(
    node: RpcNode,
    steps: ResolvedScenarioStep[],
  ): Promise<ScenarioRunObservation> {
    const runStarted = performance.now();
    const stepResults: StepObservation[] = [];

    for (const step of steps) {
      const result = await executeStep(node, step);
      stepResults.push(result);
      if (!result.success) {
        return {
          success: false,
          steps: stepResults,
          totalDurationMs: Number((performance.now() - runStarted).toFixed(2)),
          error: result.error,
        };
      }
    }

    return {
      success: true,
      steps: stepResults,
      totalDurationMs: Number((performance.now() - runStarted).toFixed(2)),
    };
  }

  async function executeStep(node: RpcNode, step: ResolvedScenarioStep): Promise<StepObservation> {
    const controller = new AbortController();
    const timeout = step.timeoutMs ?? 10_000;
    const timeoutHandle = setTimeout(() => controller.abort(), timeout);
    const started = performance.now();

    try {
      const response = await fetch(node.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify(step.requestBody),
        signal: controller.signal,
      });

      const latency = performance.now() - started;

      if (!response.ok) {
        return {
          step: step.name,
          success: false,
          latencyMs: Number(latency.toFixed(2)),
          error: `HTTP ${response.status} for ${step.requestBody.method}`,
        };
      }

      const json = (await response.json()) as {
        jsonrpc?: string;
        id?: string | number;
        result?: unknown;
        error?: {
          code: number;
          message: string;
          data?: unknown;
        };
      };

      if (json.error) {
        return {
          step: step.name,
          success: false,
          latencyMs: Number(latency.toFixed(2)),
          error: `RPC error ${json.error.code}: ${json.error.message}`,
        };
      }

      if (json.result === undefined || json.result === null) {
        if (!step.allowNullResult) {
          return {
            step: step.name,
            success: false,
            latencyMs: Number(latency.toFixed(2)),
            error: `Missing result for ${step.requestBody.method}`,
          };
        }
      }

      return {
        step: step.name,
        success: true,
        latencyMs: Number(latency.toFixed(2)),
      };
    } catch (error) {
      const latency = performance.now() - started;
      const message =
        error instanceof Error && error.name === "AbortError"
          ? `Timeout after ${timeout}ms on ${step.requestBody.method}`
          : error instanceof Error
          ? error.message
          : String(error);
      return {
        step: step.name,
        success: false,
        latencyMs: Number(latency.toFixed(2)),
        error: message,
      };
    } finally {
      clearTimeout(timeoutHandle);
    }
  }

  await new Promise(() => {});
}
