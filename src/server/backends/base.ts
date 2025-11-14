import type {
  AgentReport,
  AggregatedNodeStatus,
  AggregatorSnapshot,
} from "../../common/types";

export interface PersistenceBackendOptions {
  historyLimit?: number;
}

export interface PersistenceBackend {
  ingest(report: AgentReport): Promise<void> | void;
  getSnapshot(options?: { limitPerNode?: number }): Promise<AggregatorSnapshot> | AggregatorSnapshot;
  getNodeStatus(nodeId: string, options?: { limitPerNode?: number }): Promise<AggregatedNodeStatus | undefined> | AggregatedNodeStatus | undefined;
  close(): Promise<void> | void;
}

export abstract class BasePersistenceBackend implements PersistenceBackend {
  protected readonly historyLimit: number;

  constructor(options: PersistenceBackendOptions = {}) {
    this.historyLimit = options.historyLimit ?? 5000;
  }

  abstract ingest(report: AgentReport): Promise<void> | void;
  abstract getSnapshot(options?: { limitPerNode?: number }): Promise<AggregatorSnapshot> | AggregatorSnapshot;
  abstract getNodeStatus(nodeId: string, options?: { limitPerNode?: number }): Promise<AggregatedNodeStatus | undefined> | AggregatedNodeStatus | undefined;
  abstract close(): Promise<void> | void;

  protected resolveLimit(limit?: number): number {
    if (limit === undefined) return this.historyLimit;
    if (!Number.isFinite(limit) || limit <= 0) return this.historyLimit;
    return Math.min(this.historyLimit, Math.floor(limit));
  }
}

export type BackendType = 'memory' | 'sqlite' | 'arkiv';

export interface BackendFactoryOptions extends PersistenceBackendOptions {
  type?: BackendType;
  databasePath?: string;
  // Arkiv-specific options
  arkivPrivateKey?: string;
  arkivRpcUrl?: string;
  arkivWsUrl?: string;
  arkivEntityExpiration?: number;
  // For reading from multiple agents in Arkiv mode
  trackedAgentIds?: string[];
}