import { createWalletClient, createPublicClient, http, type WalletClient, type PublicClient } from '@arkiv-network/sdk';
import { privateKeyToAccount } from '@arkiv-network/sdk/accounts';
import { mendoza } from '@arkiv-network/sdk/chains';
import { eq, gt } from '@arkiv-network/sdk/query';
import { ExpirationTime, jsonToPayload } from '@arkiv-network/sdk/utils';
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

export interface ArkivBackendOptions extends PersistenceBackendOptions {
  privateKey?: string;
  rpcUrl?: string; // Kept for backward compatibility but ignored (uses mendoza chain)
  wsUrl?: string; // Kept for backward compatibility but ignored
  entityExpiration?: number; // seconds
  trackedAgentIds?: string[]; // For reading from multiple agents
}

export class ArkivPersistenceBackend extends BasePersistenceBackend {
  private walletClient?: WalletClient;
  private publicClient: PublicClient;
  private readonly entityExpiration: ExpirationTime;
  private readonly trackedAgentIds: string[];

  constructor(options: ArkivBackendOptions) {
    super(options);

    if (options.privateKey) {
      this.walletClient = createWalletClient({
        chain: mendoza,
        transport: http(),
        account: privateKeyToAccount(options.privateKey),
      });
    }

    this.publicClient = createPublicClient({
      chain: mendoza,
      transport: http(),
    });

    const expirationSeconds = options.entityExpiration ?? 86400; // 24 hours default
    this.entityExpiration = ExpirationTime.fromSeconds(expirationSeconds);
    this.trackedAgentIds = options.trackedAgentIds ?? [];
  }

  async ingest(report: AgentReport): Promise<void> {
    if (!this.walletClient) {
      throw new Error('Cannot ingest without wallet client (private key required)');
    }

    const timestamp = Date.now();
    const expandedResults = expandAgentReport(report);

    // Extract node IDs for efficient querying
    const nodeIds = expandedResults.map(result => getNodeKey(result));
    const uniqueNodeIds = [...new Set(nodeIds)];

    await this.walletClient.createEntity({
      payload: jsonToPayload({
        entity: {
          entityType: "agent-report",
          entityId: report.agent.id,
          entityContent: report,
        },
        metadata: {
          timestamp,
          generatedAt: report.generatedAt,
          nodeIds: uniqueNodeIds,
          testTypes: [...new Set(expandedResults.map(r => r.kind))],
          agent: report.agent,
        }
      }),
      contentType: 'application/json',
      attributes: [
        { key: 'type', value: 'agent-report' },
        { key: 'agent_id', value: report.agent.id },
        { key: 'timestamp', value: timestamp.toString() },
        { key: 'generated_at', value: report.generatedAt },
        { key: 'node_count', value: report.nodes.length.toString() },
        { key: 'node_ids', value: uniqueNodeIds.join(',') },
        { key: 'test_types', value: [...new Set(expandedResults.map(r => r.kind))].join(',') },
        // Add agent region and tags if available
        ...(report.agent.region ? [{ key: 'agent_region', value: report.agent.region }] : []),
        ...(report.agent.tags ? Object.entries(report.agent.tags).map(([k, v]) => ({ key: `agent_tag_${k}`, value: v })) : []),
      ],
      expiresIn: this.entityExpiration,
    });
  }

  async getSnapshot(options: { limitPerNode?: number } = {}): Promise<AggregatorSnapshot> {
    const limit = this.resolveLimit(options.limitPerNode);
    const reports = await this.fetchRecentReports();
    return this.aggregateReports(reports, limit);
  }

  async getNodeStatus(nodeId: string, options: { limitPerNode?: number } = {}): Promise<AggregatedNodeStatus | undefined> {
    const limit = this.resolveLimit(options.limitPerNode);
    const reports = await this.fetchReportsForNode(nodeId);

    if (reports.length === 0) return undefined;

    const aggregated = this.aggregateReports(reports, limit);
    return aggregated.nodes.find(node =>
      (node.node.id === nodeId) ||
      (node.node.url === nodeId)
    );
  }

  async close(): Promise<void> {
    // Arkiv clients don't need explicit cleanup
  }

  private async fetchRecentReports(): Promise<AgentReport[]> {
    const cutoffTime = Date.now() - (this.entityExpiration * 1000);
    const whereConditions = [
      eq('type', 'agent-report'),
      gt('timestamp', cutoffTime.toString())
    ];

    // If specific agents are tracked, filter by them
    if (this.trackedAgentIds.length > 0) {
      // Note: This is a simplified approach. In practice, you might need multiple queries
      // or use OR conditions if arkiv-sdk supports them
      const results: AgentReport[] = [];

      for (const agentId of this.trackedAgentIds) {
        const query = this.publicClient.buildQuery()
          .where(eq('type', 'agent-report'))
          .where(eq('agent_id', agentId))
          .withPayload(true)
          .limit(50);

        const agentResults = await query.fetch();

        for (const entity of agentResults.entities) {
          try {
            // Convert Uint8Array to string if needed
            const payloadString = entity.payload instanceof Uint8Array
              ? new TextDecoder().decode(entity.payload)
              : entity.payload as string;

            // Parse the JSON payload that was created with jsonToPayload
            const parsedPayload = JSON.parse(payloadString);
            const report = parsedPayload.entity.entityContent as AgentReport;
            results.push(report);
          } catch (error) {
            console.warn('Failed to parse agent report from Arkiv entity:', error);
          }
        }
      }

      return results;
    }

    // Fetch all agent reports if no specific tracking
    const query = this.publicClient.buildQuery()
      .where(eq('type', 'agent-report'))
      .withPayload(true)
      .limit(100);

    const queryResult = await query.fetch();

    const reports: AgentReport[] = [];
    for (const entity of queryResult.entities) {
      try {
        // Convert Uint8Array to string if needed
        const payloadString = entity.payload instanceof Uint8Array
          ? new TextDecoder().decode(entity.payload)
          : entity.payload as string;

        // Parse the JSON payload that was created with jsonToPayload
        const parsedPayload = JSON.parse(payloadString);
        const report = parsedPayload.entity.entityContent as AgentReport;
        reports.push(report);
      } catch (error) {
        console.warn('Failed to parse agent report from Arkiv entity:', error);
      }
    }

    return reports;
  }

  private async fetchReportsForNode(nodeId: string): Promise<AgentReport[]> {
    const query = this.publicClient.buildQuery()
      .where(eq('type', 'agent-report'))
      .withPayload(true)
      .limit(100);

    const queryResult = await query.fetch();

    const reports: AgentReport[] = [];
    for (const entity of queryResult.entities) {
      try {
        // Convert Uint8Array to string if needed
        const payloadString = entity.payload instanceof Uint8Array
          ? new TextDecoder().decode(entity.payload)
          : entity.payload as string;

        // Parse the JSON payload that was created with jsonToPayload
        const parsedPayload = JSON.parse(payloadString);
        const report = parsedPayload.entity.entityContent as AgentReport;

        // Filter reports that contain results for the requested node
        const hasNodeResults = expandAgentReport(report).some(result =>
          getNodeKey(result) === nodeId
        );

        if (hasNodeResults) {
          reports.push(report);
        }
      } catch (error) {
        console.warn('Failed to parse agent report from Arkiv entity:', error);
      }
    }

    return reports;
  }

  private aggregateReports(reports: AgentReport[], limit: number): AggregatorSnapshot {
    const nodeMap = new Map<string, AggregatedNodeStatus>();

    // Sort reports by timestamp (newest first)
    const sortedReports = reports.sort((a, b) =>
      new Date(b.generatedAt).getTime() - new Date(a.generatedAt).getTime()
    );

    for (const report of sortedReports) {
      for (const result of expandAgentReport(report)) {
        const nodeKey = getNodeKey(result);
        const existing = nodeMap.get(nodeKey);

        if (!existing) {
          nodeMap.set(nodeKey, {
            node: result.context.node,
            lastUpdated: report.generatedAt,
            results: [result],
          });
          continue;
        }

        // Only add if we haven't reached the limit
        if (existing.results.length < limit) {
          existing.results.push(result);
        }

        // Update last updated time if this report is newer
        if (new Date(report.generatedAt) > new Date(existing.lastUpdated)) {
          existing.lastUpdated = report.generatedAt;
          existing.node = result.context.node; // Update node info
        }
      }
    }

    // Ensure each node's results are sorted by timestamp and limited
    const nodes = Array.from(nodeMap.values()).map(node => ({
      ...node,
      results: node.results
        .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime())
        .slice(0, limit),
    }));

    return { nodes };
  }
}
