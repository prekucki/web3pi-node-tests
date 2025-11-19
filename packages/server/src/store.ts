import { createPersistenceBackend, type PersistenceBackend, type BackendFactoryOptions, type BackendType } from './backends';
import type {
  AgentReport,
  AggregatedNodeStatus,
  AggregatorSnapshot,
} from "@web3pi/protocol";

// Legacy interface for backward compatibility
export interface AggregatorStore {
  ingest(report: AgentReport): Promise<void> | void;
  getSnapshot(options?: { limitPerNode?: number }): Promise<AggregatorSnapshot> | AggregatorSnapshot;
  getNodeStatus(nodeId: string, options?: { limitPerNode?: number }): Promise<AggregatedNodeStatus | undefined> | AggregatedNodeStatus | undefined;
  close(): Promise<void> | void;
}

// Legacy options interface - now extends BackendFactoryOptions
export interface StoreFactoryOptions extends BackendFactoryOptions {
  // Legacy property mapping
  databasePath?: string;
}

// Adapter to maintain backward compatibility
class AggregatorStoreAdapter implements AggregatorStore {
  constructor(private backend: PersistenceBackend) {}

  ingest(report: AgentReport): Promise<void> | void {
    return this.backend.ingest(report);
  }

  getSnapshot(options?: { limitPerNode?: number }): Promise<AggregatorSnapshot> | AggregatorSnapshot {
    return this.backend.getSnapshot(options);
  }

  getNodeStatus(nodeId: string, options?: { limitPerNode?: number }): Promise<AggregatedNodeStatus | undefined> | AggregatedNodeStatus | undefined {
    return this.backend.getNodeStatus(nodeId, options);
  }

  close(): Promise<void> | void {
    return this.backend.close();
  }
}

// Legacy classes kept for backward compatibility but deprecated
// Use the new backend system instead

/**
 * @deprecated Use MemoryPersistenceBackend from './backends/memory' instead
 */
export const InMemoryAggregatorStore = class {
  constructor() {
    console.warn('InMemoryAggregatorStore is deprecated. Use createAggregatorStore() with type: "memory" instead.');
    throw new Error('InMemoryAggregatorStore is deprecated. Use createAggregatorStore() instead.');
  }
};

/**
 * @deprecated Use SqlitePersistenceBackend from './backends/sqlite' instead
 */
export const SqliteAggregatorStore = class {
  constructor() {
    console.warn('SqliteAggregatorStore is deprecated. Use createAggregatorStore() with type: "sqlite" instead.');
    throw new Error('SqliteAggregatorStore is deprecated. Use createAggregatorStore() instead.');
  }
};

export function createAggregatorStore(options: StoreFactoryOptions = {}): AggregatorStore {
  // Map legacy options to new backend format
  const backendOptions: BackendFactoryOptions = {
    ...options,
    // Map legacy databasePath to type selection, with support for BACKEND_TYPE env var
    type: options.type || process.env.BACKEND_TYPE as BackendType || (options.databasePath ? 'sqlite' : 'memory'),
    // Map Arkiv environment variables if not explicitly provided
    arkivPrivateKey: options.arkivPrivateKey || process.env.ARKIV_PRIVATE_KEY,
    arkivRpcUrl: options.arkivRpcUrl || process.env.ARKIV_RPC_URL,
    arkivWsUrl: options.arkivWsUrl || process.env.ARKIV_WS_URL,
    arkivEntityExpiration: options.arkivEntityExpiration || (process.env.ARKIV_ENTITY_EXPIRATION ? parseInt(process.env.ARKIV_ENTITY_EXPIRATION) : undefined),
    // Support tracking specific agents from environment
    trackedAgentIds: options.trackedAgentIds || (process.env.ARKIV_TRACKED_AGENTS ? process.env.ARKIV_TRACKED_AGENTS.split(',').map(s => s.trim()) : undefined),
  };

  const backend = createPersistenceBackend(backendOptions);
  return new AggregatorStoreAdapter(backend);
}
