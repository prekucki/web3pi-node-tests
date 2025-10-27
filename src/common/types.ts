export interface RpcNode {
  id: string;
  url: string;
  network?: string;
  labels?: Record<string, string>;
}

export interface AgentIdentity {
  id: string;
  region?: string;
  tags?: Record<string, string>;
}

export interface TestContext {
  node: RpcNode;
  agent: AgentIdentity;
  requestedAt: string; // ISO timestamp
}

export type RpcTestKind = "availability" | "validity" | "performance";

export interface BaseTestResult {
  kind: RpcTestKind;
  context: TestContext;
  success: boolean;
  startedAt: string;
  completedAt: string;
  metadata?: Record<string, unknown>;
  error?: string;
}

export interface AvailabilityResult extends BaseTestResult {
  kind: "availability";
  httpStatus?: number;
}

export interface ValidityResult extends BaseTestResult {
  kind: "validity";
  validationChecks: Array<{
    check: string;
    expected: unknown;
    received: unknown;
    passed: boolean;
  }>;
}

export interface PerformanceResult extends BaseTestResult {
  kind: "performance";
  latencyMs: number;
  sampleSize: number;
  percentileLatencies?: Record<string, number>;
}

export type RpcTestResult =
  | AvailabilityResult
  | ValidityResult
  | PerformanceResult;

export interface AggregatedNodeStatus {
  node: RpcNode;
  lastUpdated: string;
  results: RpcTestResult[];
}

export interface AgentReport {
  agent: AgentIdentity;
  generatedAt: string;
  results: RpcTestResult[];
}

export interface AggregatorSnapshot {
  nodes: AggregatedNodeStatus[];
}
