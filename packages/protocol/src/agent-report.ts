import { z } from "zod";

export const isoDateString = z
  .string()
  .min(1, "Timestamp is required")
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "Invalid ISO timestamp",
  });

export const labelsSchema = z.record(z.string());

export const rpcNodeSchema = z.object({
  id: z.string().min(1),
  url: z.string().min(1),
  network: z.string().min(1).optional(),
  labels: labelsSchema.optional(),
});
export type RpcNode = z.infer<typeof rpcNodeSchema>;

export const agentIdentitySchema = z.object({
  id: z.string().min(1),
  region: z.string().min(1).optional(),
  tags: z.record(z.string()).optional(),
});
export type AgentIdentity = z.infer<typeof agentIdentitySchema>;

export const testContextSchema = z.object({
  node: rpcNodeSchema,
  agent: agentIdentitySchema,
  requestedAt: isoDateString,
});
export type TestContext = z.infer<typeof testContextSchema>;

export const baseTestResultSchema = z.object({
  context: testContextSchema,
  success: z.boolean(),
  startedAt: isoDateString,
  completedAt: isoDateString,
  metadata: z.record(z.string(), z.unknown()).optional(),
  error: z.string().optional(),
});
export type BaseTestResult = z.infer<typeof baseTestResultSchema>;

export const availabilityResultSchema = baseTestResultSchema.extend({
  kind: z.literal("availability"),
  httpStatus: z.number().int().optional(),
});
export type AvailabilityResult = z.infer<typeof availabilityResultSchema>;

export const validityResultSchema = baseTestResultSchema.extend({
  kind: z.literal("validity"),
  validationChecks: z.array(
    z.object({
      check: z.string(),
      expected: z.unknown(),
      received: z.unknown(),
      passed: z.boolean(),
    }),
  ),
});
export type ValidityResult = z.infer<typeof validityResultSchema>;

export const performanceResultSchema = baseTestResultSchema.extend({
  kind: z.literal("performance"),
  latencyMs: z.number(),
  sampleSize: z.number().int(),
  percentileLatencies: z.record(z.number()).optional(),
});
export type PerformanceResult = z.infer<typeof performanceResultSchema>;

export const freshnessResultSchema = baseTestResultSchema.extend({
  kind: z.literal("freshness"),
  blockNumber: z.string().optional(),
  blockTimestamp: z.number().optional(),
  currentTimestamp: z.number().optional(),
  blockLatencySeconds: z.number().optional(),
});
export type FreshnessResult = z.infer<typeof freshnessResultSchema>;

export const rpcTestResultSchema = z.discriminatedUnion("kind", [
  availabilityResultSchema,
  validityResultSchema,
  performanceResultSchema,
  freshnessResultSchema,
]);
export type RpcTestResult = z.infer<typeof rpcTestResultSchema>;
export type RpcTestKind = RpcTestResult["kind"];

// Compact, node-scoped test results (omit node + agent metadata)
const baseNodeTestResultSchema = z.object({
  requestedAt: isoDateString,
  success: z.boolean(),
  startedAt: isoDateString,
  completedAt: isoDateString,
  metadata: z.record(z.string(), z.unknown()).optional(),
  error: z.string().optional(),
});

export const availabilityNodeResultSchema = baseNodeTestResultSchema.extend({
  kind: z.literal("availability"),
  httpStatus: z.number().int().optional(),
});

export const validityNodeResultSchema = baseNodeTestResultSchema.extend({
  kind: z.literal("validity"),
  validationChecks: z.array(
    z.object({
      check: z.string(),
      expected: z.unknown(),
      received: z.unknown(),
      passed: z.boolean(),
    }),
  ),
});

export const performanceNodeResultSchema = baseNodeTestResultSchema.extend({
  kind: z.literal("performance"),
  latencyMs: z.number(),
  sampleSize: z.number().int(),
  percentileLatencies: z.record(z.number()).optional(),
});

export const freshnessNodeResultSchema = baseNodeTestResultSchema.extend({
  kind: z.literal("freshness"),
  blockNumber: z.string().optional(),
  blockTimestamp: z.number().optional(),
  currentTimestamp: z.number().optional(),
  blockLatencySeconds: z.number().optional(),
});

export const nodeTestResultSchema = z.discriminatedUnion("kind", [
  availabilityNodeResultSchema,
  validityNodeResultSchema,
  performanceNodeResultSchema,
  freshnessNodeResultSchema,
]);
export type NodeTestResult = z.infer<typeof nodeTestResultSchema>;

export const aggregatedNodeStatusSchema = z.object({
  node: rpcNodeSchema,
  lastUpdated: isoDateString,
  results: z.array(rpcTestResultSchema),
});
export type AggregatedNodeStatus = z.infer<typeof aggregatedNodeStatusSchema>;

export const agentReportSchema = z.object({
  schemaVersion: z.number().int().nonnegative(),
  agent: agentIdentitySchema,
  generatedAt: isoDateString,
  nodes: z.array(
    z.object({
      node: rpcNodeSchema,
      results: z.array(nodeTestResultSchema),
    }),
  ),
});
export type AgentReport = z.infer<typeof agentReportSchema>;

export const aggregatorSnapshotSchema = z.object({
  nodes: z.array(aggregatedNodeStatusSchema),
});
export type AggregatorSnapshot = z.infer<typeof aggregatorSnapshotSchema>;

export function parseAgentReport(payload: unknown): AgentReport {
  return agentReportSchema.parse(payload);
}

export function safeParseAgentReport(payload: unknown) {
  return agentReportSchema.safeParse(payload);
}

export function isAgentReport(payload: unknown): payload is AgentReport {
  return safeParseAgentReport(payload).success;
}

export function expandAgentReport(report: AgentReport): RpcTestResult[] {
  return report.nodes.flatMap(({ node, results }) =>
    results.map((result) => ({
      ...result,
      context: {
        node,
        agent: report.agent,
        requestedAt: result.requestedAt,
      },
    })),
  );
}
