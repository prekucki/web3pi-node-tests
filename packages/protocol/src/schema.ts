import { z } from "zod";
import {
  agentReportSchema,
  agentIdentitySchema,
  availabilityResultSchema,
  availabilityNodeResultSchema,
  baseTestResultSchema,
  expandAgentReport,
  freshnessResultSchema,
  freshnessNodeResultSchema,
  isoDateString,
  labelsSchema,
  nodeTestResultSchema,
  parseAgentReport,
  performanceResultSchema,
  performanceNodeResultSchema,
  rpcNodeSchema,
  rpcTestResultSchema,
  safeParseAgentReport,
  testContextSchema,
  validityResultSchema,
  validityNodeResultSchema,
} from "./agent-report";

export {
  agentReportSchema,
  agentIdentitySchema,
  availabilityResultSchema,
  availabilityNodeResultSchema,
  baseTestResultSchema,
  expandAgentReport,
  freshnessResultSchema,
  freshnessNodeResultSchema,
  isoDateString,
  labelsSchema,
  nodeTestResultSchema,
  parseAgentReport,
  performanceResultSchema,
  performanceNodeResultSchema,
  rpcNodeSchema,
  rpcTestResultSchema,
  safeParseAgentReport,
  testContextSchema,
  validityResultSchema,
  validityNodeResultSchema,
} from "./agent-report";
export type {
  AgentIdentity,
  AgentReport,
  AvailabilityResult,
  BaseTestResult,
  FreshnessResult,
  PerformanceResult,
  NodeTestResult,
  RpcTestKind,
  RpcTestResult,
  RpcNode,
  TestContext,
  ValidityResult,
} from "./agent-report";

export const aggregatedNodeStatusSchema = z.object({
  node: rpcNodeSchema,
  lastUpdated: isoDateString,
  results: z.array(rpcTestResultSchema),
});
export type AggregatedNodeStatus = z.infer<typeof aggregatedNodeStatusSchema>;

export const aggregatorSnapshotSchema = z.object({
  nodes: z.array(aggregatedNodeStatusSchema),
});
export type AggregatorSnapshot = z.infer<typeof aggregatorSnapshotSchema>;
