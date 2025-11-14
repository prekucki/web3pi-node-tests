import { createWalletClient, http, type WalletClient } from '@arkiv-network/sdk';
import { privateKeyToAccount } from '@arkiv-network/sdk/accounts';
import { mendoza } from '@arkiv-network/sdk/chains';
import { ExpirationTime, jsonToPayload } from '@arkiv-network/sdk/utils';
import type { AgentReport } from '../common/types';
import { getArkivPrivateKey, getArkivEntityExpiration } from '../config/arkiv-build';

export interface ArkivReporterOptions {
  privateKey: string;
  entityExpiration?: number; // seconds
}

export class ArkivReporter {
  private walletClient: WalletClient;
  private readonly entityExpiration: ExpirationTime;

  constructor(options: ArkivReporterOptions) {
    this.walletClient = createWalletClient({
      chain: mendoza, // Using Arkiv testnet
      transport: http(),
      account: privateKeyToAccount(options.privateKey),
    });

    const expirationSeconds = options.entityExpiration ?? 86400; // 24 hours default
    this.entityExpiration = ExpirationTime.fromSeconds(expirationSeconds);
  }

  async submitReport(report: AgentReport): Promise<string> {
    const timestamp = Date.now();

    // Extract metadata for efficient querying
    const nodeIds = [...new Set(report.results.map(result =>
      result.context.node.id ?? result.context.node.url
    ))];
    const testTypes = [...new Set(report.results.map(r => r.kind))];
    const networks = [...new Set(report.results
      .map(r => r.context.node.network)
      .filter(Boolean)
    )];

    // Create entity with comprehensive attributes for querying
    const { entityKey, txHash } = await this.walletClient.createEntity({
      payload: jsonToPayload({
        entity: {
          entityType: "agent-report",
          entityId: report.agent.id,
          entityContent: report,
        },
        metadata: {
          timestamp,
          generatedAt: report.generatedAt,
          nodeIds,
          testTypes,
          networks,
          agent: report.agent,
          resultsSummary: {
            total: report.results.length,
            success: report.results.filter(r => r.success).length,
            failure: report.results.filter(r => !r.success).length,
          }
        }
      }),
      contentType: 'application/json',
      attributes: [
        // Core identifiers
        { key: 'type', value: 'agent-report' },
        { key: 'agent_id', value: report.agent.id },
        { key: 'timestamp', value: timestamp.toString() },
        { key: 'generated_at', value: report.generatedAt },

        // Content metadata
        { key: 'node_count', value: report.results.length.toString() },
        { key: 'node_ids', value: nodeIds.join(',') },
        { key: 'test_types', value: testTypes.join(',') },

        // Network information
        ...(networks.length > 0 ? [{ key: 'networks', value: networks.join(',') }] : []),

        // Agent context
        ...(report.agent.region ? [{ key: 'agent_region', value: report.agent.region }] : []),

        // Agent tags as separate attributes for efficient filtering
        ...(report.agent.tags ? Object.entries(report.agent.tags).map(([k, v]) =>
          ({ key: `agent_tag_${k}`, value: v })
        ) : []),

        // Test results summary
        { key: 'success_count', value: report.results.filter(r => r.success).length.toString() },
        { key: 'failure_count', value: report.results.filter(r => !r.success).length.toString() },

        // Time range of tests
        { key: 'earliest_test', value: Math.min(...report.results.map(r => new Date(r.startedAt).getTime())).toString() },
        { key: 'latest_test', value: Math.max(...report.results.map(r => new Date(r.completedAt).getTime())).toString() },
      ],
      expiresIn: this.entityExpiration,
    });

    console.info(`Agent report submitted to Arkiv: ${entityKey} (tx: ${txHash})`);
    return entityKey;
  }

  async submitReportWithRetry(report: AgentReport, maxRetries: number = 3): Promise<string> {
    let lastError: Error | undefined;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        return await this.submitReport(report);
      } catch (error) {
        lastError = error as Error;
        console.warn(`Arkiv report submission failed (attempt ${attempt}/${maxRetries}):`, error);

        if (attempt < maxRetries) {
          // Exponential backoff: 1s, 2s, 4s
          const delayMs = 1000 * Math.pow(2, attempt - 1);
          await new Promise(resolve => setTimeout(resolve, delayMs));
        }
      }
    }

    throw new Error(`Failed to submit report to Arkiv after ${maxRetries} attempts: ${lastError?.message}`);
  }
}

// Utility function for agent configuration
export function createArkivReporter(options: {
  privateKey?: string;
  rpcUrl?: string; // Kept for backward compatibility but ignored (uses mendoza chain)
  entityExpiration?: number;
}): ArkivReporter | null {
  // Priority: CLI option > build-time config > runtime env
  const privateKey = options.privateKey || getArkivPrivateKey();

  if (!privateKey) {
    console.warn('Arkiv reporter disabled: missing ARKIV_PRIVATE_KEY (set via env var or compile into binary)');
    return null;
  }

  // Use provided option, then build-time config, then runtime env
  const entityExpiration = options.entityExpiration || getArkivEntityExpiration();

  return new ArkivReporter({
    privateKey,
    entityExpiration,
  });
}
