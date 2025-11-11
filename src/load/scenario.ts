import { parse } from "yaml";
import { randomUUID } from "node:crypto";
import { dirname, isAbsolute, join } from "node:path";

import type {
  ConcurrencyLevelResult,
  LoadPlanConfig,
  ResolvedScenario,
  ResolvedScenarioStep,
  ScenarioDefinition,
  ScenarioStep,
  StatsSnapshot,
} from "./types";

const DEFAULT_LOAD_CONFIG: Required<LoadPlanConfig> = {
  minConcurrency: 1,
  maxConcurrency: 10,
  concurrencyStep: 1,
  iterationsPerLevel: 5,
  rampDelayMs: 0,
};

export async function loadScenarioFromFile(path: string): Promise<ScenarioDefinition> {
  const file = Bun.file(path);
  if (!(await file.exists())) {
    throw new Error(`Scenario file not found at ${path}`);
  }

  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = parse(text);
  } catch (error) {
    throw new Error(`Failed to parse scenario YAML at ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error(`Scenario YAML at ${path} must define an object`);
  }

  const scenario = parsed as ScenarioDefinition;
  validateScenarioDefinition(scenario, path);
  return scenario;
}

function validateScenarioDefinition(scenario: ScenarioDefinition, path: string) {
  if (!scenario.name || typeof scenario.name !== "string") {
    throw new Error(`Scenario ${path} must define a string 'name'`);
  }

  if (!Array.isArray(scenario.steps) || scenario.steps.length === 0) {
    throw new Error(`Scenario ${path} must include at least one step`);
  }

  for (const [index, step] of scenario.steps.entries()) {
    if (!step || typeof step !== "object") {
      throw new Error(`Scenario ${path} step #${index + 1} must be an object`);
    }
    if (!step.name || typeof step.name !== "string") {
      throw new Error(`Scenario ${path} step #${index + 1} is missing a 'name'`);
    }
    if (!step.method && !step.payloadFile) {
      throw new Error(
        `Scenario ${path} step '${step.name}' must specify either 'method' or 'payloadFile'`,
      );
    }
    if (step.params && !Array.isArray(step.params)) {
      throw new Error(`Scenario ${path} step '${step.name}' has invalid 'params' (must be an array)`);
    }
    if (step.timeoutMs !== undefined && typeof step.timeoutMs !== "number") {
      throw new Error(`Scenario ${path} step '${step.name}' has invalid 'timeoutMs' (must be a number)`);
    }
  }
}

export async function resolveScenario(path: string): Promise<ResolvedScenario> {
  const def = await loadScenarioFromFile(path);
  const steps: ResolvedScenarioStep[] = [];

  for (const step of def.steps) {
    const resolved = await resolveScenarioStep(step, path);
    steps.push(resolved);
  }

  const loadConfig = resolveLoadConfig(def.load);

  return {
    name: def.name,
    description: def.description,
    steps,
    load: loadConfig,
  };
}

async function resolveScenarioStep(step: ScenarioStep, scenarioPath: string): Promise<ResolvedScenarioStep> {
  let method = step.method;
  let params = step.params ?? [];
  let jsonrpc = step.jsonrpc ?? "2.0";
  let id: string | number = step.id ?? step.name ?? randomUUID();

  if (step.payloadFile) {
    const resolvedPath = isAbsolute(step.payloadFile)
      ? step.payloadFile
      : join(dirname(scenarioPath), step.payloadFile);
    const payloadFile = Bun.file(resolvedPath);
    if (!(await payloadFile.exists())) {
      throw new Error(
        `Scenario step '${step.name}' references missing payload file ${resolvedPath}`,
      );
    }

    const raw = await payloadFile.text();
    let payloadJson: unknown;
    try {
      payloadJson = JSON.parse(raw);
    } catch (error) {
      throw new Error(
        `Scenario step '${step.name}' could not parse payload file ${step.payloadFile}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    if (!payloadJson || typeof payloadJson !== "object") {
      throw new Error(
        `Scenario step '${step.name}' payload file ${step.payloadFile} must contain a JSON object`,
      );
    }

    const payload = payloadJson as {
      method?: string;
      params?: unknown[];
      jsonrpc?: string;
      id?: string | number;
    };

    method = payload.method ?? method;
    if (!method) {
      throw new Error(
        `Scenario step '${step.name}' payload file ${step.payloadFile} does not specify a method`,
      );
    }
    params = payload.params ?? params ?? [];
    if (!Array.isArray(params)) {
      throw new Error(
        `Scenario step '${step.name}' payload file ${step.payloadFile} has invalid params (must be an array)`,
      );
    }
    jsonrpc = payload.jsonrpc ?? jsonrpc ?? "2.0";
    id = payload.id ?? id;
  }

  if (!method) {
    throw new Error(`Scenario step '${step.name}' must resolve a JSON-RPC method`);
  }

  const requestBody = {
    jsonrpc,
    id,
    method,
    params,
  };

  const payloadBytes = byteSize(requestBody);

  return {
    name: step.name,
    description: step.description,
    requestBody,
    timeoutMs: step.timeoutMs,
    allowNullResult: step.allowNullResult ?? false,
    payloadBytes,
  };
}

function resolveLoadConfig(config?: LoadPlanConfig): Required<LoadPlanConfig> {
  const merged: Required<LoadPlanConfig> = {
    ...DEFAULT_LOAD_CONFIG,
    ...(config ?? {}),
  };

  if (merged.maxConcurrency < 1) {
    throw new Error("load.maxConcurrency must be >= 1");
  }
  if (merged.minConcurrency < 1) {
    throw new Error("load.minConcurrency must be >= 1");
  }
  if (merged.concurrencyStep < 1) {
    throw new Error("load.concurrencyStep must be >= 1");
  }
  if (merged.iterationsPerLevel < 1) {
    throw new Error("load.iterationsPerLevel must be >= 1");
  }
  if (merged.minConcurrency > merged.maxConcurrency) {
    throw new Error("load.minConcurrency cannot exceed load.maxConcurrency");
  }

  return merged;
}

function byteSize(body: unknown): number {
  return new TextEncoder().encode(JSON.stringify(body)).length;
}

export function computeStats(values: number[]): StatsSnapshot {
  if (values.length === 0) {
    return {
      average: 0,
      min: 0,
      max: 0,
      p50: 0,
      p90: 0,
      p99: 0,
    };
  }

  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((acc, curr) => acc + curr, 0);

  const pick = (percentile: number) => {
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

export function calculateMaxAvailableConcurrency(results: ConcurrencyLevelResult[]): number {
  let max = 0;
  for (const result of results) {
    if (result.failures === 0) {
      max = Math.max(max, result.level);
    } else {
      break;
    }
  }
  return max;
}

export function calculateMaxScalingConcurrency(results: ConcurrencyLevelResult[]): number {
  if (results.length === 0) return 0;
  const baseline = results[0].runDurations.average;
  if (baseline <= 0) return 0;
  let max = results[0].level;
  for (const result of results) {
    const successRate = result.attempts === 0 ? 0 : result.successes / result.attempts;
    const ratio = baseline > 0 ? result.runDurations.average / baseline : Infinity;
    if (successRate >= 0.95 && ratio <= 2) {
      max = Math.max(max, result.level);
    } else {
      break;
    }
  }
  return max;
}
