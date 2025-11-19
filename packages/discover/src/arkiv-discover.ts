import { createPublicClient, http } from '@arkiv-network/sdk';
import { mendoza } from '@arkiv-network/sdk/chains';
import { eq } from '@arkiv-network/sdk/query';
import { expandAgentReport, parseAgentReport } from "@web3pi/protocol/schema";

const PAGE_SIZE = 50;

export interface DiscoveredAgent {
  agentId: string;
  owner?: string;
  region?: string;
  tags: Record<string, string>;
  lastSeen: string;
  recentReports: number;
  totalReports: number;
  nodeCount: number;
  networks: string[];
}

export interface AgentDiscoveryOptions {
  limit?: number;
  includeInactive?: boolean;
  maxAgeHours?: number;
  onProgress?: (agents: DiscoveredAgent[]) => void;
  maxPages?: number;
}

export interface AgentReportSummary {
  agentId: string;
  generatedAt: string;
  results: {
    nodeId: string;
    network?: string;
    success: boolean;
    kind?: string;
    latencyMs?: number;
    blockLatencySeconds?: number;
    chainId?: string;
    url?: string;
  }[];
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
      limit = 50,
      includeInactive = true,
      maxAgeHours = 168, // 7 days default
      maxPages,
      onProgress,
    } = options;

    console.info('🔍 Discovering agents that have reported to Arkiv network...');

    try {
      // Query for agent-report entities; use attributes only for speed
      const query = this.publicClient.buildQuery()
        .where(eq("type", "agent-report"))
        .withPayload(false)
        .withAttributes(true)
        .withMetadata()
        .limit(PAGE_SIZE);

      const maxEntitiesToProcess = Math.max(limit * 3, PAGE_SIZE * 3); // allow duplicates/owners
      const agentMap = new Map<
        string,
        {
          reports: {
            timestamp: number;
            nodeCount: number;
            networks: string[];
            tags: Record<string, string>;
          }[];
          owner?: string;
        }
      >();

      const cutoffTime = Date.now() - maxAgeHours * 60 * 60 * 1000;

      const buildAgents = (): DiscoveredAgent[] => {
        const list: DiscoveredAgent[] = [];
        for (const [agentId, data] of agentMap.entries()) {
          const reports = data.reports.sort((a, b) => b.timestamp - a.timestamp);
          const recentCutoff = Date.now() - 24 * 60 * 60 * 1000;
          const networks = new Set<string>();
          reports.forEach((r) => r.networks.forEach((n) => networks.add(n)));
          const agent: DiscoveredAgent = {
            agentId,
            region: reports[0]?.tags.agent_region,
            tags: reports[0]?.tags || {},
            owner: data.owner,
            lastSeen: reports[0] ? new Date(reports[0].timestamp).toISOString() : "",
            recentReports: reports.filter((r) => r.timestamp > recentCutoff).length,
            totalReports: reports.length,
            nodeCount: reports[0]?.nodeCount ?? 0,
            networks: Array.from(networks),
          };

          list.push(agent);
        }

        list.sort((a, b) => new Date(b.lastSeen).getTime() - new Date(a.lastSeen).getTime());
        return list.slice(0, limit);
      };

      const processEntities = (entities: any[]) => {
        for (const entity of entities) {
          try {
            const agentId = getAttributeValue(entity, "agent_id");
            if (!agentId) continue;
            const timestamp = Number.parseInt(getAttributeValue(entity, "timestamp") ?? "0", 10);
            const nodeCount = Number.parseInt(getAttributeValue(entity, "node_count") ?? "0", 10);
            const networks = (getAttributeValue(entity, "networks") ?? "")
              .split(",")
              .map((n) => n.trim())
              .filter(Boolean);
            const owner = typeof entity.owner === "string" ? entity.owner : undefined;
            const { tags, region } = extractTags(entity.attributes);
            if (region) {
              tags.agent_region = region;
            }

            if (!includeInactive && timestamp < cutoffTime) {
              continue;
            }

            if (!agentMap.has(agentId)) {
              agentMap.set(agentId, {
                reports: [],
                owner,
              });
            }

            const agentData = agentMap.get(agentId)!;
            if (owner && !agentData.owner) {
              agentData.owner = owner;
            }
            agentData.reports.push({
              timestamp,
              nodeCount: Number.isFinite(nodeCount) ? nodeCount : 0,
              networks,
              tags,
            });
          } catch (error) {
            console.warn("Failed to parse report:", error);
            continue;
          }
        }
      };

      let pagesSeen = 0;
      await fetchEntitiesWithPaging(
        query,
        maxEntitiesToProcess,
        (pageEntities) => {
          processEntities(pageEntities);
          pagesSeen += 1;
          if (!maxPages || pagesSeen <= maxPages) {
            onProgress?.(buildAgents());
          }
          console.info(`Arkiv discovery progress: ${agentMap.size} agents (page ${pagesSeen})`);
        },
        maxPages
      );

      const discoveredAgents = buildAgents();

      console.info(`✅ Discovered ${discoveredAgents.length} unique agents`);
      return discoveredAgents.slice(0, limit);
    } catch (error) {
      console.error('❌ Failed to discover agents:', error);
      throw error;
    }
  }

  async fetchRecentAgentReports(agentId: string, limit: number = 50): Promise<AgentReportSummary[]> {
    const fetchCap = Math.max(limit, 50);
    const query = this.publicClient
      .buildQuery()
      .where(eq("type", "agent-report"))
      .where(eq("agent_id", agentId))
      .withPayload(true)
      .withAttributes(true)
      .limit(fetchCap);

    const entities = await fetchEntitiesWithPaging(query, fetchCap);
    const reports: AgentReportSummary[] = [];

    for (const entity of entities) {
      try {
        const payloadString =
          entity.payload instanceof Uint8Array ? new TextDecoder().decode(entity.payload) : (entity.payload as string);
        const parsedPayload = JSON.parse(payloadString);
        const parsedReport = parseAgentReport(parsedPayload?.entity?.entityContent);
        const flattenedResults = expandAgentReport(parsedReport);
        const results =
          flattenedResults.length > 0
            ? flattenedResults.map((r: any) => ({
                nodeId: r.context?.node?.id ?? r.context?.node?.url ?? "unknown",
                network: r.context?.node?.network,
                success: Boolean(r.success),
                kind: r.kind,
                latencyMs: typeof r.latencyMs === "number" ? r.latencyMs : undefined,
                blockLatencySeconds: typeof r.blockLatencySeconds === "number" ? r.blockLatencySeconds : undefined,
                chainId: r.expectedChainId ?? r.chainId ?? r.context?.node?.chainId,
                url: r.context?.node?.url,
              }))
            : [];
        const fallbackTimestamp = getAttributeValue(entity, "timestamp");
        reports.push({
          agentId,
          generatedAt: parsedReport.generatedAt ?? (fallbackTimestamp ? new Date(Number(fallbackTimestamp)).toISOString() : new Date().toISOString()),
          results,
        });
      } catch (error) {
        console.warn("Failed to parse agent report payload", error);
        continue;
      }
    }

    // Sort most recent first and limit
    return reports
      .sort((a, b) => new Date(b.generatedAt).getTime() - new Date(a.generatedAt).getTime())
      .slice(0, limit);
  }

  async getAgentDetails(agentId: string): Promise<DiscoveredAgent | null> {
    console.info(`🔍 Getting details for agent: ${agentId}`);

    try {
      const query = this.publicClient.buildQuery()
        .where(eq('type', 'agent-report'))
        .where(eq('agent_id', agentId))
        .withPayload(false)
        .withAttributes(true)
        .withMetadata()
        .limit(PAGE_SIZE);

      const entities = await fetchEntitiesWithPaging(query, PAGE_SIZE * 4);

      if (entities.length === 0) {
        console.warn(`No reports found for agent: ${agentId}`);
        return null;
      }

      // Process reports for this specific agent
      const reports: any[] = [];
      let agentMetadata: any = null;
      const owners = new Set<string>();

      for (const entity of entities) {
        try {
          // Convert Uint8Array to string if needed
          const payloadString = entity.payload instanceof Uint8Array
            ? new TextDecoder().decode(entity.payload)
            : entity.payload as string;

          const parsedPayload = JSON.parse(payloadString);
          const report = parsedPayload.entity.entityContent;
          const metadata = parsedPayload.metadata;
          const owner = typeof entity.owner === "string" ? entity.owner : undefined;
          if (owner) {
            owners.add(owner);
          }

          if (!agentMetadata) {
            agentMetadata = report.agent;
          }

          reports.push({
            timestamp: new Date(report.generatedAt).getTime(),
            generatedAt: report.generatedAt,
            nodeCount: Array.isArray(report.nodes) ? report.nodes.length : 0,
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

      const ownerList = Array.from(owners);
      const agent: DiscoveredAgent = {
        agentId,
        region: agentMetadata.region,
        tags: agentMetadata.tags || {},
        owner: ownerList[0],
        owners: ownerList,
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
    `${'Agent ID'.padEnd(20)} ${'Last Seen'.padEnd(20)} ${'Owner'.padEnd(16)} ${'Reports'.padEnd(8)} ${'Recent'.padEnd(8)} ${'Nodes'.padEnd(6)}`
  );
  console.info('─'.repeat(120));

  agents.forEach(agent => {
    const lastSeen = new Date(agent.lastSeen).toLocaleString();
    const owner = agent.owner || agent.tags.owner || '-';
    const ownerDisplay = owner.length > 14 ? owner.slice(0, 6) + '...' + owner.slice(-4) : owner;

    console.info(
      `${agent.agentId.padEnd(20)} ${lastSeen.padEnd(20)} ${ownerDisplay.padEnd(16)} ${agent.totalReports.toString().padEnd(8)} ${agent.recentReports.toString().padEnd(8)} ${agent.nodeCount.toString().padEnd(6)}`
    );
  });

  console.info('─'.repeat(120));
  console.info(`Total: ${agents.length} agents`);
}

export function formatAgentDetails(agent: DiscoveredAgent): void {
  console.info(`\n🔍 Agent Details: ${agent.agentId}`);
  console.info('─'.repeat(60));
  console.info(`Last Seen:       ${new Date(agent.lastSeen).toLocaleString()}`);
  console.info(`Total Reports:   ${agent.totalReports}`);
  console.info(`Recent Reports:  ${agent.recentReports} (last 24h)`);
  console.info(`Node Count:      ${agent.nodeCount}`);
  console.info(`Networks:        ${agent.networks.join(', ') || 'None'}`);
  console.info(`Owner:           ${agent.owner || 'Unknown'}`);

  if (Object.keys(agent.tags).length > 0) {
    console.info(`Tags:`);
    Object.entries(agent.tags).forEach(([key, value]) => {
      console.info(`  ${key}: ${value}`);
    });
  } else {
    console.info(`Tags:            None`);
  }
}

async function fetchEntitiesWithPaging(
  query: ReturnType<ReturnType<typeof createPublicClient>["buildQuery"]>,
  cap: number,
  onPage?: (entities: any[]) => void,
  maxPages?: number
) {
  const collected: any[] = [];
  let page = await query.limit(PAGE_SIZE).fetch();
  collected.push(...page.entities);
  onPage?.(page.entities);

  let pagesSeen = 1;

  while (page.hasNextPage() && collected.length < cap) {
    if (maxPages && pagesSeen >= maxPages) {
      break;
    }
    await page.next(); // Mutates page in-place
    pagesSeen += 1;
    if (page.entities) {
      collected.push(...page.entities);
      onPage?.(page.entities);
    }
  }

  return collected.slice(0, cap);
}

function getAttributeValue(entity: any, key: string): string | undefined {
  const attribute = Array.isArray(entity.attributes)
    ? entity.attributes.find((attr: any) => attr && attr.key === key)
    : undefined;
  const value = attribute?.value ?? attribute?.rawValue ?? attribute?.attributeValue;
  if (value === undefined || value === null) return undefined;
  return String(value);
}

function extractTags(attributes: any[] | undefined): { tags: Record<string, string>; region?: string } {
  const tags: Record<string, string> = {};
  let region: string | undefined;

  if (Array.isArray(attributes)) {
    for (const attr of attributes) {
      if (!attr?.key) continue;
      const key = String(attr.key);
      const val = attr.value ?? attr.rawValue ?? attr.attributeValue;
      if (val === undefined || val === null) continue;
      const value = String(val);

      if (key === "agent_region") {
        region = value;
      } else if (key.startsWith("agent_tag_")) {
        tags[key.replace("agent_tag_", "")] = value;
      }
    }
  }

  return { tags, region };
}
