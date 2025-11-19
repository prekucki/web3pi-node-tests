import { dirname, isAbsolute, resolve } from "node:path";
import type { AgentIdentity, RpcNode } from "./types";

export interface PerformanceRequestConfig {
  label?: string;
  method?: string;
  params?: unknown[];
  payloadPath?: string;
}

export interface PerformanceTestConfig {
  iterations?: number;
  pauseBetweenMs?: number;
  timeoutMs?: number;
  request?: PerformanceRequestConfig;
}

export interface AgentConfig {
  agent: AgentIdentity;
  aggregatorUrl?: string;
  nodes: RpcNode[];
  availabilityTimeoutMs?: number;
  validityTimeoutMs?: number;
  freshnessTimeoutMs?: number;
  freshnessMaxBlockLatencySeconds?: number;
  performance?: PerformanceTestConfig;
  maxConcurrency?: number;
}

export async function loadAgentConfig(path: string): Promise<AgentConfig> {
  const absolutePath = resolve(path);
  const configDir = dirname(absolutePath);

  const file = Bun.file(absolutePath);
  if (!(await file.exists())) {
    throw new Error(`Config file not found at ${path}`);
  }

  const json = await file.json();
  const config = json as AgentConfig;

  if (!config.agent?.id) {
    throw new Error("Agent config must include agent.id");
  }

  if (!Array.isArray(config.nodes) || config.nodes.length === 0) {
    throw new Error("Agent config must include at least one node");
  }

  if (config.performance?.request) {
    const request = config.performance.request;
    if (request.payloadPath && typeof request.payloadPath !== "string") {
      throw new Error(
        "performance.request.payloadPath must be a string when provided",
      );
    }

    if (request.params && !Array.isArray(request.params)) {
      throw new Error(
        "performance.request.params must be an array when provided",
      );
    }

    if (!request.payloadPath && typeof request.method !== "string") {
      throw new Error(
        "performance.request.method must be specified when payloadPath is omitted",
      );
    }

    if (typeof request.payloadPath === "string") {
      request.payloadPath = isAbsolute(request.payloadPath)
        ? request.payloadPath
        : resolve(configDir, request.payloadPath);
    }
  }

  return config;
}
