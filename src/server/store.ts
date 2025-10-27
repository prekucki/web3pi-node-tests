import type {
  AgentReport,
  AggregatedNodeStatus,
  AggregatorSnapshot,
  RpcTestResult,
} from "../common/types";
import { nowIso } from "../common/utils";

export interface StoreOptions {
  historyLimit?: number;
}

const DEFAULT_HISTORY_LIMIT = 50;

function getNodeKey(result: RpcTestResult): string {
  return result.context.node.id ?? result.context.node.url;
}

export class InMemoryAggregatorStore {
  private readonly historyLimit: number;

  private readonly nodeMap = new Map<string, AggregatedNodeStatus>();

  constructor(options: StoreOptions = {}) {
    this.historyLimit = options.historyLimit ?? DEFAULT_HISTORY_LIMIT;
  }

  ingest(report: AgentReport) {
    for (const result of report.results) {
      const key = getNodeKey(result);
      const existing = this.nodeMap.get(key);
      const baseNode = result.context.node;

      if (!existing) {
        this.nodeMap.set(key, {
          node: baseNode,
          lastUpdated: nowIso(),
          results: [result],
        });
        continue;
      }

      existing.node = baseNode;
      existing.results.unshift(result);
      if (existing.results.length > this.historyLimit) {
        existing.results.length = this.historyLimit;
      }
      existing.lastUpdated = nowIso();
    }
  }

  getSnapshot(): AggregatorSnapshot {
    return {
      nodes: Array.from(this.nodeMap.values()).map((node) => ({
        ...node,
        results: [...node.results],
      })),
    };
  }

  getNodeStatus(nodeId: string): AggregatedNodeStatus | undefined {
    const status = this.nodeMap.get(nodeId);
    if (!status) return undefined;
    return { ...status, results: [...status.results] };
  }
}
