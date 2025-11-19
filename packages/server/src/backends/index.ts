import { MemoryPersistenceBackend } from './memory';
import { SqlitePersistenceBackend } from './sqlite';
import { ArkivPersistenceBackend } from './arkiv';
import type { PersistenceBackend, BackendFactoryOptions, BackendType } from './base';

export { MemoryPersistenceBackend, SqlitePersistenceBackend, ArkivPersistenceBackend };
export type { PersistenceBackend, BackendFactoryOptions, BackendType };

export function createPersistenceBackend(options: BackendFactoryOptions = {}): PersistenceBackend {
  const backendType: BackendType = options.type ?? (options.databasePath ? 'sqlite' : 'memory');

  switch (backendType) {
    case 'sqlite':
      if (!options.databasePath) {
        throw new Error('Database path is required for SQLite backend');
      }
      return new SqlitePersistenceBackend({
        databasePath: options.databasePath,
        historyLimit: options.historyLimit,
      });

    case 'arkiv':
      return new ArkivPersistenceBackend({
        privateKey: options.arkivPrivateKey,
        rpcUrl: options.arkivRpcUrl, // Kept for backward compatibility but ignored
        wsUrl: options.arkivWsUrl, // Kept for backward compatibility but ignored
        entityExpiration: options.arkivEntityExpiration,
        trackedAgentIds: options.trackedAgentIds,
        historyLimit: options.historyLimit,
      });

    case 'memory':
    default:
      return new MemoryPersistenceBackend({
        historyLimit: options.historyLimit,
      });
  }
}