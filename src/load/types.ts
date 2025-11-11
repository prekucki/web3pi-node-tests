import type { RpcNode } from "../common/types";

export interface ScenarioStep {
  name: string;
  description?: string;
  method?: string;
  params?: unknown[];
  payloadFile?: string;
  jsonrpc?: string;
  id?: string | number;
  timeoutMs?: number;
  allowNullResult?: boolean;
}

export interface LoadPlanConfig {
  maxConcurrency?: number;
  minConcurrency?: number;
  concurrencyStep?: number;
  iterationsPerLevel?: number;
  rampDelayMs?: number;
}

export interface ScenarioDefinition {
  name: string;
  description?: string;
  steps: ScenarioStep[];
  load?: LoadPlanConfig;
}

export interface ResolvedScenarioStep {
  name: string;
  description?: string;
  requestBody: {
    jsonrpc: string;
    id: string | number;
    method: string;
    params: unknown[];
  };
  timeoutMs?: number;
  allowNullResult?: boolean;
  payloadBytes: number;
}

export interface ResolvedScenario {
  name: string;
  description?: string;
  steps: ResolvedScenarioStep[];
  load: Required<LoadPlanConfig>;
}

export interface ConcurrencyLevelResult {
  level: number;
  attempts: number;
  successes: number;
  failures: number;
  stepMetrics: StepMetrics[];
  runDurations: StatsSnapshot;
  durationSamples?: number[];
  latencyRatioVsBaseline?: number;
  errors: Array<{ message: string; count: number }>;
}

export interface StepMetrics {
  step: string;
  attempts: number;
  successes: number;
  failures: number;
  latency: StatsSnapshot | null;
  latencySamples?: number[];
}

export interface StatsSnapshot {
  average: number;
  min: number;
  max: number;
  p50: number;
  p90: number;
  p99: number;
}

export interface ScenarioRunResult {
  runId: string;
  node: RpcNode;
  scenario: {
    name: string;
  };
  concurrencyResults: ConcurrencyLevelResult[];
  computed: {
    baselineLatencyMs: number;
    maxAvailableConcurrency: number;
    maxScalingConcurrency: number;
  };
  startedAt: string;
  completedAt: string;
  agentIds: string[];
}

export type AgentInboundMessage =
  | {
      type: "assign-scenario";
      runId: string;
      node: RpcNode;
      scenario: ResolvedScenario;
    }
  | {
      type: "abort-run";
      runId: string;
      reason?: string;
    };

export type AgentOutboundMessage =
  | {
      type: "register";
      agentId: string;
      capabilities: {
        maxConcurrency: number;
      };
      tags?: Record<string, string>;
    }
  | {
      type: "heartbeat";
      agentId: string;
      status: "idle" | "busy";
    }
  | {
      type: "scenario-progress";
      agentId: string;
      runId: string;
      status: "running";
      level: number;
      iteration: number;
    }
  | {
      type: "scenario-result";
      agentId: string;
      runId: string;
      payload: ScenarioRunResult;
    }
  | {
      type: "scenario-error";
      agentId: string;
      runId: string;
      error: string;
    };

export interface OrchestratorStartRequest {
  scenarioPath: string;
  nodeId: string;
}

export interface OrchestratorStatus {
  agents: Record<
    string,
    {
      status: "idle" | "busy";
      lastSeen: string;
      maxConcurrency: number;
    }
  >;
  activeRuns: Array<{
    runId: string;
    nodeId: string;
    agentIds: string[];
    scenario: string;
    startedAt: string;
    currentLevel?: number;
  }>;
}
