import { createPublicClient, http } from '@arkiv-network/sdk';
import { mendoza } from '@arkiv-network/sdk/chains';
import { eq } from '@arkiv-network/sdk/query';

export interface DiscoveredAgent {
  agentId: string;
  region?: string;
  tags: Record<string, string>;
  firstSeen: string;
  lastSeen: string;
  totalReports: number;
  recentReports: number;
  networks: string[];
  nodeCount: number;
}

export interface AgentDiscoveryOptions {
  limit?: number;
  includeInactive?: boolean;
  maxAgeHours?: number;
}

export class ArkivAgentDiscovery {
  private publicClient;

  constructor() {
    this.publicClient = createPublicClient({
      chain: mendoza,
      transport: http(),
    });
  }

  async discoverAgents(options: AgentDiscoveryOptions = {}): Promise<DiscoveredAgent[]> {
    const {
      limit = 100,
      includeInactive = true,
      maxAgeHours = 168 // 7 days default
    } = options;

    console.info('🔍 Discovering agents that have reported to Arkiv network...');

    try {
      // Query for all agent-report entities
      const query = this.publicClient.buildQuery()
        .where(eq('type', 'agent-report'))
        .withPayload(true)
        .withAttributes(true)
        .limit(limit * 2); // Get more to account for duplicates

      const queryResult = await query.fetch();
      console.info(`📊 Found ${queryResult.entities.length} total reports`);

      // Process and aggregate agent data
      const agentMap = new Map<string, {
        reports: any[];
        metadata: any;
      }>();

      const cutoffTime = Date.now() - (maxAgeHours * 60 * 60 * 1000);

      for (const entity of queryResult.entities) {
        try {
          // Convert Uint8Array to string if needed
          const payloadString = entity.payload instanceof Uint8Array
            ? new TextDecoder().decode(entity.payload)
            : entity.payload as string;

          // Parse the report payload
          const parsedPayload = JSON.parse(payloadString);
          const report = parsedPayload.entity.entityContent;
          const metadata = parsedPayload.metadata;

          const agentId = report.agent.id;
          const reportTime = new Date(report.generatedAt).getTime();

          // Skip old reports if not including inactive
          if (!includeInactive && reportTime < cutoffTime) {
            continue;
          }

          if (!agentMap.has(agentId)) {
            agentMap.set(agentId, {
              reports: [],
              metadata: report.agent
            });
          }

          const agentData = agentMap.get(agentId)!;
          agentData.reports.push({
            timestamp: reportTime,
            generatedAt: report.generatedAt,
            nodeCount: report.results?.length || 0,
            networks: metadata?.networks || [],
            testTypes: metadata?.testTypes || [],
          });
        } catch (error) {
          console.warn('Failed to parse report:', error);
          continue;
        }
      }

      // Convert to DiscoveredAgent format
      const discoveredAgents: DiscoveredAgent[] = [];

      for (const [agentId, data] of agentMap.entries()) {
        const reports = data.reports.sort((a, b) => b.timestamp - a.timestamp);
        const recentCutoff = Date.now() - (24 * 60 * 60 * 1000); // Last 24 hours

        // Aggregate network information
        const allNetworks = new Set<string>();
        let totalNodes = 0;

        reports.forEach(report => {
          if (Array.isArray(report.networks)) {
            report.networks.forEach((net: string) => allNetworks.add(net));
          }
          totalNodes = Math.max(totalNodes, report.nodeCount || 0);
        });

        const agent: DiscoveredAgent = {
          agentId,
          region: data.metadata.region,
          tags: data.metadata.tags || {},
          firstSeen: new Date(reports[reports.length - 1].timestamp).toISOString(),
          lastSeen: new Date(reports[0].timestamp).toISOString(),
          totalReports: reports.length,
          recentReports: reports.filter(r => r.timestamp > recentCutoff).length,
          networks: Array.from(allNetworks),
          nodeCount: totalNodes,
        };

        discoveredAgents.push(agent);
      }

      // Sort by last seen (most recent first)
      discoveredAgents.sort((a, b) =>
        new Date(b.lastSeen).getTime() - new Date(a.lastSeen).getTime()
      );

      console.info(`✅ Discovered ${discoveredAgents.length} unique agents`);
      return discoveredAgents.slice(0, limit);

    } catch (error) {
      console.error('❌ Failed to discover agents:', error);
      throw error;
    }
  }

  async getAgentDetails(agentId: string): Promise<DiscoveredAgent | null> {
    console.info(`🔍 Getting details for agent: ${agentId}`);

    try {
      const query = this.publicClient.buildQuery()
        .where(eq('type', 'agent-report'))
        .where(eq('agent_id', agentId))
        .withPayload(true)
        .withAttributes(true)
        .limit(50);

      const queryResult = await query.fetch();

      if (queryResult.entities.length === 0) {
        console.warn(`No reports found for agent: ${agentId}`);
        return null;
      }

      // Process reports for this specific agent
      const reports: any[] = [];
      let agentMetadata: any = null;

      for (const entity of queryResult.entities) {
        try {
          // Convert Uint8Array to string if needed
          const payloadString = entity.payload instanceof Uint8Array
            ? new TextDecoder().decode(entity.payload)
            : entity.payload as string;

          const parsedPayload = JSON.parse(payloadString);
          const report = parsedPayload.entity.entityContent;
          const metadata = parsedPayload.metadata;

          if (!agentMetadata) {
            agentMetadata = report.agent;
          }

          reports.push({
            timestamp: new Date(report.generatedAt).getTime(),
            generatedAt: report.generatedAt,
            nodeCount: report.results?.length || 0,
            networks: metadata?.networks || [],
            successCount: metadata?.resultsSummary?.success || 0,
            failureCount: metadata?.resultsSummary?.failure || 0,
          });
        } catch (error) {
          console.warn('Failed to parse report:', error);
          continue;
        }
      }

      if (!agentMetadata || reports.length === 0) {
        return null;
      }

      reports.sort((a, b) => b.timestamp - a.timestamp);
      const recentCutoff = Date.now() - (24 * 60 * 60 * 1000);

      const allNetworks = new Set<string>();
      let maxNodes = 0;

      reports.forEach(report => {
        if (Array.isArray(report.networks)) {
          report.networks.forEach((net: string) => allNetworks.add(net));
        }
        maxNodes = Math.max(maxNodes, report.nodeCount || 0);
      });

      const agent: DiscoveredAgent = {
        agentId,
        region: agentMetadata.region,
        tags: agentMetadata.tags || {},
        firstSeen: new Date(reports[reports.length - 1].timestamp).toISOString(),
        lastSeen: new Date(reports[0].timestamp).toISOString(),
        totalReports: reports.length,
        recentReports: reports.filter(r => r.timestamp > recentCutoff).length,
        networks: Array.from(allNetworks),
        nodeCount: maxNodes,
      };

      console.info(`✅ Found agent details for: ${agentId}`);
      return agent;

    } catch (error) {
      console.error(`❌ Failed to get agent details for ${agentId}:`, error);
      throw error;
    }
  }
}

export function formatAgentTable(agents: DiscoveredAgent[]): void {
  if (agents.length === 0) {
    console.info('No agents found.');
    return;
  }

  console.info('\n📋 Discovered Agents:');
  console.info('─'.repeat(120));
  console.info(
    `${'Agent ID'.padEnd(20)} ${'Region'.padEnd(12)} ${'Last Seen'.padEnd(20)} ${'Reports'.padEnd(8)} ${'Recent'.padEnd(8)} ${'Nodes'.padEnd(6)} ${'Networks'.padEnd(15)} ${'Tags'}`
  );
  console.info('─'.repeat(120));

  agents.forEach(agent => {
    const lastSeen = new Date(agent.lastSeen).toLocaleString();
    const networks = agent.networks.slice(0, 2).join(',') + (agent.networks.length > 2 ? '...' : '');
    const tags = Object.entries(agent.tags).map(([k, v]) => `${k}=${v}`).join(',') || '-';
    const tagsDisplay = tags.length > 25 ? tags.substring(0, 22) + '...' : tags;

    console.info(
      `${agent.agentId.padEnd(20)} ${(agent.region || '-').padEnd(12)} ${lastSeen.padEnd(20)} ${agent.totalReports.toString().padEnd(8)} ${agent.recentReports.toString().padEnd(8)} ${agent.nodeCount.toString().padEnd(6)} ${networks.padEnd(15)} ${tagsDisplay}`
    );
  });

  console.info('─'.repeat(120));
  console.info(`Total: ${agents.length} agents`);
}

export function formatAgentDetails(agent: DiscoveredAgent): void {
  console.info(`\n🔍 Agent Details: ${agent.agentId}`);
  console.info('─'.repeat(60));
  console.info(`Region:          ${agent.region || 'Unknown'}`);
  console.info(`First Seen:      ${new Date(agent.firstSeen).toLocaleString()}`);
  console.info(`Last Seen:       ${new Date(agent.lastSeen).toLocaleString()}`);
  console.info(`Total Reports:   ${agent.totalReports}`);
  console.info(`Recent Reports:  ${agent.recentReports} (last 24h)`);
  console.info(`Node Count:      ${agent.nodeCount}`);
  console.info(`Networks:        ${agent.networks.join(', ') || 'None'}`);

  if (Object.keys(agent.tags).length > 0) {
    console.info(`Tags:`);
    Object.entries(agent.tags).forEach(([key, value]) => {
      console.info(`  ${key}: ${value}`);
    });
  } else {
    console.info(`Tags:            None`);
  }
}