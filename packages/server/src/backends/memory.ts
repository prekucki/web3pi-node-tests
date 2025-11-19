import type {
  AgentReport,
  AggregatedNodeStatus,
  AggregatorSnapshot,
  RpcTestResult,
} from "@web3pi/protocol";
import { nowIso, expandAgentReport } from "@web3pi/protocol";
import { BasePersistenceBackend, type PersistenceBackendOptions } from "./base";

function getNodeKey(result: RpcTestResult): string {
  return result.context.node.id ?? result.context.node.url;
}

export class MemoryPersistenceBackend extends BasePersistenceBackend {
  private readonly nodeMap = new Map<string, AggregatedNodeStatus>();

  constructor(options: PersistenceBackendOptions = {}) {
    super(options);
  }

  ingest(report: AgentReport): void {
    for (const result of expandAgentReport(report)) {
      const key = getNodeKey(result);
      const existing = this.nodeMap.get(key);
      const baseNode = result.context.node;
      const timestamp = nowIso();

      if (!existing) {
        this.nodeMap.set(key, {
          node: baseNode,
          lastUpdated: timestamp,
          results: [result],
        });
        continue;
      }

      existing.node = baseNode;
      existing.results.unshift(result);
      if (existing.results.length > this.historyLimit) {
        existing.results.length = this.historyLimit;
      }
      existing.lastUpdated = timestamp;
    }
  }

  getSnapshot(options: { limitPerNode?: number } = {}): AggregatorSnapshot {
    const limit = this.resolveLimit(options.limitPerNode);
    return {
      nodes: Array.from(this.nodeMap.values()).map((node) => ({
        ...node,
        results: node.results.slice(0, limit),
      })),
    };
  }

  getNodeStatus(nodeId: string, options: { limitPerNode?: number } = {}): AggregatedNodeStatus | undefined {
    const status = this.nodeMap.get(nodeId);
    if (!status) return undefined;
    const limit = this.resolveLimit(options.limitPerNode);
    return { ...status, results: status.results.slice(0, limit) };
  }

  close(): void {
    this.nodeMap.clear();
  }
}
