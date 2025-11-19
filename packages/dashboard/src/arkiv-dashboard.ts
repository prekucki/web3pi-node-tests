import { createPublicClient, http } from '@arkiv-network/sdk';
import { mendoza } from '@arkiv-network/sdk/chains';
import { eq } from '@arkiv-network/sdk/query';
import type { Entity, PublicClient, QueryResult } from '@arkiv-network/sdk';

// Agent discovery types
interface DiscoveredAgent {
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

interface AgentDiscoveryOptions {
  limit?: number;
  includeInactive?: boolean;
  maxAgeHours?: number;
}

// Global state
let publicClient: PublicClient | null = null;
let currentResult: QueryResult<Entity> | null = null;
let isConnected = false;

// UI element selectors
const SELECTORS = {
  // Connection controls
  connectBtn: '#connect-btn',
  connectionIndicator: '#connection-indicator',
  connectionStatus: '#connection-status',
  connectionMeta: '#connection-meta',
  chainName: '#chain-name',
  chainId: '#chain-id',
  lastQueryTime: '#last-query-time',
  lastQueryResults: '#last-query-results',

  // Tab controls
  tabEntities: '#tab-entities',
  tabAgents: '#tab-agents',
  entitiesTab: '#entities-tab',
  agentsTab: '#agents-tab',

  // Entity query form elements
  entityKeyInput: '#entity-key',
  querySingleBtn: '#query-single-btn',
  filterAttributeInput: '#filter-attribute',
  filterValueInput: '#filter-value',
  ownerFilterInput: '#owner-filter',
  limitSelect: '#limit-select',
  queryBtn: '#query-btn',

  // Agent query form elements
  agentIdFilter: '#agent-id-filter',
  agentLimit: '#agent-limit',
  agentMaxAge: '#agent-max-age',
  includeInactive: '#include-inactive',
  discoverAgentsBtn: '#discover-agents-btn',

  // Results display
  loading: '#loading',
  error: '#error',
  emptyState: '#empty-state',
  results: '#results',
  pagination: '#pagination',
  prevBtn: '#prev-btn',
  nextBtn: '#next-btn',
  pageInfo: '#page-info'
} as const;

// Utility functions
function $(selector: string): HTMLElement | null {
  return document.querySelector(selector);
}

function updateConnectionStatus(status: string, meta = ''): void {
  const statusEl = $(SELECTORS.connectionStatus);
  const metaEl = $(SELECTORS.connectionMeta);
  const indicatorEl = $(SELECTORS.connectionIndicator);

  if (statusEl) statusEl.textContent = status;
  if (metaEl) metaEl.textContent = meta;

  if (indicatorEl) {
    indicatorEl.className = 'status-indicator ';
    if (status === 'Connected') {
      indicatorEl.className += 'connected';
    } else if (status === 'Connecting...') {
      indicatorEl.className += 'connecting';
    } else {
      indicatorEl.className += 'disconnected';
    }
  }
}

function showError(message: string): void {
  const errorEl = $(SELECTORS.error);
  const loadingEl = $(SELECTORS.loading);
  const resultsEl = $(SELECTORS.results);
  const emptyStateEl = $(SELECTORS.emptyState);

  if (errorEl) {
    errorEl.textContent = message;
    errorEl.style.display = 'block';
  }
  if (loadingEl) loadingEl.style.display = 'none';
  if (resultsEl) resultsEl.style.display = 'none';
  if (emptyStateEl) emptyStateEl.style.display = 'none';
}

function showLoading(): void {
  const errorEl = $(SELECTORS.error);
  const loadingEl = $(SELECTORS.loading);
  const resultsEl = $(SELECTORS.results);
  const emptyStateEl = $(SELECTORS.emptyState);

  if (loadingEl) loadingEl.style.display = 'block';
  if (errorEl) errorEl.style.display = 'none';
  if (resultsEl) resultsEl.style.display = 'none';
  if (emptyStateEl) emptyStateEl.style.display = 'none';
}

function showResults(): void {
  const errorEl = $(SELECTORS.error);
  const loadingEl = $(SELECTORS.loading);
  const resultsEl = $(SELECTORS.results);
  const emptyStateEl = $(SELECTORS.emptyState);

  if (resultsEl) resultsEl.style.display = 'block';
  if (loadingEl) loadingEl.style.display = 'none';
  if (errorEl) errorEl.style.display = 'none';
  if (emptyStateEl) emptyStateEl.style.display = 'none';
}

function showEmptyState(message = 'Connect to Arkiv and run a query to see entities'): void {
  const errorEl = $(SELECTORS.error);
  const loadingEl = $(SELECTORS.loading);
  const resultsEl = $(SELECTORS.results);
  const emptyStateEl = $(SELECTORS.emptyState);

  if (emptyStateEl) {
    emptyStateEl.textContent = message;
    emptyStateEl.style.display = 'block';
  }
  if (loadingEl) loadingEl.style.display = 'none';
  if (errorEl) errorEl.style.display = 'none';
  if (resultsEl) resultsEl.style.display = 'none';
}

function formatEntityKey(key: string): string {
  if (!key) return 'N/A';
  return key.length > 20 ? `${key.substring(0, 10)}...${key.substring(key.length - 10)}` : key;
}

function formatAddress(address: string): string {
  if (!address) return 'N/A';
  return address.length > 20 ? `${address.substring(0, 6)}...${address.substring(address.length - 4)}` : address;
}

function formatTimestamp(timestamp: string | number | undefined): string {
  if (!timestamp) return 'N/A';
  try {
    return new Date(timestamp).toLocaleString();
  } catch (e) {
    return 'N/A';
  }
}

function formatPayload(payload: Uint8Array | undefined): string {
  if (!payload) return 'No payload';

  try {
    // Try to parse as JSON for better formatting
    const text = new TextDecoder().decode(payload);
    const parsed = JSON.parse(text);
    return JSON.stringify(parsed, null, 2);
  } catch (e) {
    // If not JSON, try to decode as text
    try {
      return new TextDecoder().decode(payload);
    } catch (e) {
      return `Binary data (${payload.length} bytes)`;
    }
  }
}

function renderEntity(entity: Entity): string {
  const attributesHtml = entity.attributes
    ? entity.attributes.map(attr =>
        `<span class="attribute-tag">${attr.key}: ${attr.value}</span>`
      ).join('')
    : '<span class="attribute-tag">no attributes</span>';

  const payloadHtml = entity.payload
    ? `<div class="entity-payload">${formatPayload(entity.payload)}</div>`
    : '';

  return `
    <div class="entity-card">
      <div class="entity-header">
        <div>
          <div class="entity-key" title="${entity.key}">${formatEntityKey(entity.key)}</div>
          <div class="entity-owner">Owner: ${formatAddress(entity.owner)}</div>
        </div>
      </div>

      <div class="entity-attributes">
        ${attributesHtml}
      </div>

      ${payloadHtml}

      <div class="entity-meta">
        <span>Content: ${entity.contentType || 'N/A'}</span>
        <span>Expires: ${formatTimestamp(entity.expiresAt)}</span>
      </div>
    </div>
  `;
}

function renderAgent(agent: DiscoveredAgent): string {
  const networks = agent.networks.map(network =>
    `<span class="network-tag">${network}</span>`
  ).join('');

  const tags = Object.entries(agent.tags).map(([key, value]) =>
    `<span class="attribute-tag">${key}: ${value}</span>`
  ).join('') || '<span class="attribute-tag">no tags</span>';

  const lastSeenTime = new Date(agent.lastSeen).toLocaleString();
  const firstSeenTime = new Date(agent.firstSeen).toLocaleString();

  return `
    <div class="agent-card">
      <div class="agent-header">
        <div>
          <div class="agent-id">${agent.agentId}</div>
          <div class="agent-region">${agent.region || 'Unknown Region'}</div>
        </div>
      </div>

      <div class="agent-stats">
        <div class="agent-stat">
          <div class="label">Total Reports</div>
          <div class="value">${agent.totalReports}</div>
        </div>
        <div class="agent-stat">
          <div class="label">Recent (24h)</div>
          <div class="value">${agent.recentReports}</div>
        </div>
        <div class="agent-stat">
          <div class="label">Node Count</div>
          <div class="value">${agent.nodeCount}</div>
        </div>
        <div class="agent-stat">
          <div class="label">Last Seen</div>
          <div class="value" style="font-size: 11px;">${lastSeenTime}</div>
        </div>
      </div>

      <div>
        <div style="margin-bottom: 8px;">
          <span style="font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.1em;">Networks:</span>
        </div>
        <div class="agent-networks">
          ${networks || '<span class="network-tag">none</span>'}
        </div>
      </div>

      <div>
        <div style="margin-bottom: 8px;">
          <span style="font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.1em;">Tags:</span>
        </div>
        <div class="agent-tags">
          ${tags}
        </div>
      </div>
    </div>
  `;
}

function renderResults(data: Entity[] | DiscoveredAgent[]): void {
  const resultsEl = $(SELECTORS.results);
  const lastQueryTimeEl = $(SELECTORS.lastQueryTime);
  const lastQueryResultsEl = $(SELECTORS.lastQueryResults);

  if (!data || data.length === 0) {
    showEmptyState('No results found for this query');
    return;
  }

  if (resultsEl) {
    // Check if we have entities or agents
    const firstItem = data[0];
    if ('key' in firstItem) {
      // Entities
      resultsEl.innerHTML = (data as Entity[]).map(renderEntity).join('');
      if (lastQueryResultsEl) lastQueryResultsEl.textContent = `${data.length} entities found`;
    } else {
      // Agents
      resultsEl.innerHTML = (data as DiscoveredAgent[]).map(renderAgent).join('');
      if (lastQueryResultsEl) lastQueryResultsEl.textContent = `${data.length} agents found`;

      // Make agent cards clickable
      setTimeout(() => {
        const agentCards = resultsEl.querySelectorAll('.agent-card');
        agentCards.forEach((card, index) => {
          const agent = (data as DiscoveredAgent[])[index];
          if (agent) {
            makeAgentCardClickable(card as HTMLElement, agent.agentId);
          }
        });
      }, 100);
    }
  }
  showResults();

  if (lastQueryTimeEl) lastQueryTimeEl.textContent = new Date().toLocaleTimeString();
}

function updatePagination(): void {
  const paginationEl = $(SELECTORS.pagination);
  const nextBtnEl = $(SELECTORS.nextBtn) as HTMLButtonElement | null;
  const prevBtnEl = $(SELECTORS.prevBtn) as HTMLButtonElement | null;
  const pageInfoEl = $(SELECTORS.pageInfo);

  if (!currentResult || !paginationEl) {
    if (paginationEl) paginationEl.style.display = 'none';
    return;
  }

  const hasNext = currentResult.hasNextPage();
  const hasPrev = false; // SDK doesn't support previous page yet

  if (hasNext || hasPrev) {
    paginationEl.style.display = 'flex';
    if (nextBtnEl) nextBtnEl.disabled = !hasNext;
    if (prevBtnEl) prevBtnEl.disabled = !hasPrev;
    if (pageInfoEl) pageInfoEl.textContent = 'Page 1'; // SDK doesn't provide page numbers yet
  } else {
    paginationEl.style.display = 'none';
  }
}

// Connection handling
async function connectToArkiv(): Promise<void> {
  try {
    const connectBtnEl = $(SELECTORS.connectBtn) as HTMLButtonElement | null;

    updateConnectionStatus('Connecting...', 'Initializing Arkiv client...');
    if (connectBtnEl) connectBtnEl.disabled = true;

    // Create public client
    publicClient = createPublicClient({
      chain: mendoza,
      transport: http(),
    });

    // Test connection by getting chain ID
    const testChainId = await publicClient.getChainId();

    isConnected = true;
    updateConnectionStatus('Connected', 'Ready to query entities');

    const chainNameEl = $(SELECTORS.chainName);
    const chainIdEl = $(SELECTORS.chainId);

    if (chainNameEl) chainNameEl.textContent = mendoza.name;
    if (chainIdEl) chainIdEl.textContent = `Chain ID: ${testChainId}`;

    if (connectBtnEl) {
      connectBtnEl.textContent = 'Disconnect';
      connectBtnEl.disabled = false;
    }

    const queryBtnEl = $(SELECTORS.queryBtn) as HTMLButtonElement | null;
    const querySingleBtnEl = $(SELECTORS.querySingleBtn) as HTMLButtonElement | null;
    const discoverAgentsBtnEl = $(SELECTORS.discoverAgentsBtn) as HTMLButtonElement | null;

    if (queryBtnEl) queryBtnEl.disabled = false;
    if (querySingleBtnEl) querySingleBtnEl.disabled = false;
    if (discoverAgentsBtnEl) discoverAgentsBtnEl.disabled = false;

  } catch (err) {
    console.error('Connection error:', err);
    const message = err instanceof Error ? err.message : String(err);
    updateConnectionStatus('Failed', message);

    const connectBtnEl = $(SELECTORS.connectBtn) as HTMLButtonElement | null;
    if (connectBtnEl) connectBtnEl.disabled = false;

    isConnected = false;
  }
}

function disconnect(): void {
  publicClient = null;
  currentResult = null;
  isConnected = false;

  updateConnectionStatus('Disconnected', 'Click connect to start');

  const chainNameEl = $(SELECTORS.chainName);
  const chainIdEl = $(SELECTORS.chainId);
  const lastQueryTimeEl = $(SELECTORS.lastQueryTime);
  const lastQueryResultsEl = $(SELECTORS.lastQueryResults);

  if (chainNameEl) chainNameEl.textContent = '-';
  if (chainIdEl) chainIdEl.textContent = 'Chain ID: -';
  if (lastQueryTimeEl) lastQueryTimeEl.textContent = '-';
  if (lastQueryResultsEl) lastQueryResultsEl.textContent = '- entities found';

  const connectBtnEl = $(SELECTORS.connectBtn) as HTMLButtonElement | null;
  const queryBtnEl = $(SELECTORS.queryBtn) as HTMLButtonElement | null;
  const querySingleBtnEl = $(SELECTORS.querySingleBtn) as HTMLButtonElement | null;
  const discoverAgentsBtnEl = $(SELECTORS.discoverAgentsBtn) as HTMLButtonElement | null;

  if (connectBtnEl) {
    connectBtnEl.textContent = 'Connect to Arkiv';
    connectBtnEl.disabled = false;
  }
  if (queryBtnEl) queryBtnEl.disabled = true;
  if (querySingleBtnEl) querySingleBtnEl.disabled = true;
  if (discoverAgentsBtnEl) discoverAgentsBtnEl.disabled = true;

  showEmptyState('Connect to Arkiv and run a query to see entities');

  const paginationEl = $(SELECTORS.pagination);
  if (paginationEl) paginationEl.style.display = 'none';
}

// Query handling
async function querySingleEntity(): Promise<void> {
  const entityKeyInputEl = $(SELECTORS.entityKeyInput) as HTMLInputElement | null;
  const entityKey = entityKeyInputEl?.value.trim() || '';

  if (!entityKey) {
    showError('Please enter an entity key');
    return;
  }

  if (!publicClient) {
    showError('Not connected to Arkiv');
    return;
  }

  try {
    showLoading();

    const entity = await publicClient.getEntity(entityKey);

    if (entity) {
      renderResults([entity]);
    } else {
      showEmptyState('Entity not found');
    }

  } catch (err) {
    console.error('Query error:', err);
    const message = err instanceof Error ? err.message : String(err);
    showError(`Query failed: ${message}`);
  }
}

async function queryEntities(): Promise<void> {
  if (!publicClient) {
    showError('Not connected to Arkiv');
    return;
  }

  try {
    showLoading();

    const query = publicClient.buildQuery();

    // Add filters
    const filterAttributeInputEl = $(SELECTORS.filterAttributeInput) as HTMLInputElement | null;
    const filterValueInputEl = $(SELECTORS.filterValueInput) as HTMLInputElement | null;
    const ownerFilterInputEl = $(SELECTORS.ownerFilterInput) as HTMLInputElement | null;
    const limitSelectEl = $(SELECTORS.limitSelect) as HTMLSelectElement | null;

    const attributeKey = filterAttributeInputEl?.value.trim() || '';
    const attributeValue = filterValueInputEl?.value.trim() || '';

    if (attributeKey && attributeValue) {
      query.where(eq(attributeKey, attributeValue));
    }

    const ownerAddress = ownerFilterInputEl?.value.trim() || '';
    if (ownerAddress) {
      query.ownedBy(ownerAddress);
    }

    // Configure query options
    const limit = parseInt(limitSelectEl?.value || '10', 10);
    query.limit(limit)
         .withAttributes(true)
         .withPayload(true);

    // Execute query
    currentResult = await query.fetch();

    renderResults(currentResult.entities);
    updatePagination();

  } catch (err) {
    console.error('Query error:', err);
    const message = err instanceof Error ? err.message : String(err);
    showError(`Query failed: ${message}`);
  }
}

async function nextPage(): Promise<void> {
  if (!currentResult || !currentResult.hasNextPage()) return;

  try {
    showLoading();
    await currentResult.next();
    renderResults(currentResult.entities);
    updatePagination();
  } catch (err) {
    console.error('Pagination error:', err);
    const message = err instanceof Error ? err.message : String(err);
    showError(`Failed to load next page: ${message}`);
  }
}

function prevPage(): void {
  // Note: Previous page functionality not yet supported by SDK
  showError('Previous page navigation not yet supported by the SDK');
}

// Tab switching
function switchTab(activeTab: 'entities' | 'agents'): void {
  const entitiesTabEl = $(SELECTORS.entitiesTab);
  const agentsTabEl = $(SELECTORS.agentsTab);
  const entitiesTabBtn = $(SELECTORS.tabEntities);
  const agentsTabBtn = $(SELECTORS.tabAgents);

  if (activeTab === 'entities') {
    if (entitiesTabEl) entitiesTabEl.style.display = 'block';
    if (agentsTabEl) agentsTabEl.style.display = 'none';
    if (entitiesTabBtn) entitiesTabBtn.classList.add('active');
    if (agentsTabBtn) agentsTabBtn.classList.remove('active');
  } else {
    if (entitiesTabEl) entitiesTabEl.style.display = 'none';
    if (agentsTabEl) agentsTabEl.style.display = 'block';
    if (entitiesTabBtn) entitiesTabBtn.classList.remove('active');
    if (agentsTabBtn) agentsTabBtn.classList.add('active');
  }
}

// Agent discovery functions
async function discoverAgents(options: AgentDiscoveryOptions = {}): Promise<DiscoveredAgent[]> {
  if (!publicClient) {
    throw new Error('Not connected to Arkiv');
  }

  const {
    limit = 100,
    includeInactive = true,
    maxAgeHours = 168 // 7 days default
  } = options;

  try {
    // Query for all agent-report entities
    const query = publicClient.buildQuery()
      .where(eq('type', 'agent-report'))
      .withPayload(true)
      .withAttributes(true)
      .limit(limit * 2); // Get more to account for duplicates

    const queryResult = await query.fetch();
    console.log(`Found ${queryResult.entities.length} total reports`);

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
          nodeCount: Array.isArray(report.nodes) ? report.nodes.length : 0,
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

    return discoveredAgents.slice(0, limit);

  } catch (error) {
    console.error('Failed to discover agents:', error);
    throw error;
  }
}

async function getAgentDetails(agentId: string): Promise<DiscoveredAgent | null> {
  if (!publicClient) {
    throw new Error('Not connected to Arkiv');
  }

  try {
    const query = publicClient.buildQuery()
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

    return agent;

  } catch (error) {
    console.error(`Failed to get agent details for ${agentId}:`, error);
    throw error;
  }
}

async function queryAgents(): Promise<void> {
  if (!publicClient) {
    showError('Not connected to Arkiv');
    return;
  }

  try {
    showLoading();

    const agentIdFilterEl = $(SELECTORS.agentIdFilter) as HTMLInputElement | null;
    const agentLimitEl = $(SELECTORS.agentLimit) as HTMLSelectElement | null;
    const agentMaxAgeEl = $(SELECTORS.agentMaxAge) as HTMLSelectElement | null;
    const includeInactiveEl = $(SELECTORS.includeInactive) as HTMLInputElement | null;

    const specificAgentId = agentIdFilterEl?.value.trim() || '';
    const limit = parseInt(agentLimitEl?.value || '10', 10);
    const maxAgeHours = parseInt(agentMaxAgeEl?.value || '168', 10);
    const includeInactive = includeInactiveEl?.checked !== false;

    if (specificAgentId) {
      // Get details for specific agent
      const agent = await getAgentDetails(specificAgentId);
      if (agent) {
        renderResults([agent]);
      } else {
        showEmptyState(`Agent not found: ${specificAgentId}`);
      }
    } else {
      // Discover all agents
      const agents = await discoverAgents({
        limit,
        includeInactive,
        maxAgeHours
      });

      if (agents.length === 0) {
        showEmptyState('No agents found reporting to Arkiv network');
      } else {
        renderResults(agents);
      }
    }

  } catch (err) {
    console.error('Agent query error:', err);
    const message = err instanceof Error ? err.message : String(err);
    showError(`Agent query failed: ${message}`);
  }
}

// Quick discover function for the main button
async function quickDiscoverAgents(): Promise<void> {
  try {
    // Switch to agents tab
    switchTab('agents');

    // Set default options for quick discovery
    const agentLimitEl = $(SELECTORS.agentLimit) as HTMLSelectElement | null;
    const agentMaxAgeEl = $(SELECTORS.agentMaxAge) as HTMLSelectElement | null;
    const includeInactiveEl = $(SELECTORS.includeInactive) as HTMLInputElement | null;

    if (agentLimitEl) agentLimitEl.value = '10';
    if (agentMaxAgeEl) agentMaxAgeEl.value = '168'; // 7 days
    if (includeInactiveEl) includeInactiveEl.checked = true;

    // Run the query
    await queryAgents();
  } catch (error) {
    console.error('Quick discover error:', error);
  }
}

// Make agent cards clickable
function makeAgentCardClickable(agentCard: HTMLElement, agentId: string): void {
  agentCard.style.cursor = 'pointer';
  agentCard.style.transition = 'transform 0.2s ease, box-shadow 0.2s ease';

  agentCard.addEventListener('mouseenter', () => {
    agentCard.style.transform = 'translateY(-2px)';
    agentCard.style.boxShadow = '0 4px 12px rgba(56, 189, 248, 0.15)';
  });

  agentCard.addEventListener('mouseleave', () => {
    agentCard.style.transform = 'translateY(0)';
    agentCard.style.boxShadow = 'none';
  });

  agentCard.addEventListener('click', () => {
    // Navigate to agent detail page
    window.location.hash = `/agent/${encodeURIComponent(agentId)}`;
  });
}

// Router function to handle hash changes
function handleRoute(): void {
  const hash = window.location.hash || '#/';

  if (hash === '#/' || hash === '') {
    showDashboardView();
  } else if (hash.startsWith('#/agent/')) {
    const agentId = hash.slice(8); // Remove '#/agent/'
    if (agentId) {
      showAgentDetailView(decodeURIComponent(agentId));
    } else {
      showDashboardView();
    }
  } else {
    showDashboardView();
  }
}

function showDashboardView(): void {
  const dashboardEl = document.getElementById('dashboard-view');
  const agentDetailEl = document.getElementById('agent-detail-view');

  if (dashboardEl) dashboardEl.style.display = 'block';
  if (agentDetailEl) agentDetailEl.style.display = 'none';

  document.title = 'Arkiv Dashboard';
}

function showAgentDetailView(agentId: string): void {
  const dashboardEl = document.getElementById('dashboard-view');
  const agentDetailEl = document.getElementById('agent-detail-view');

  if (dashboardEl) dashboardEl.style.display = 'none';
  if (agentDetailEl) agentDetailEl.style.display = 'block';

  document.title = `Agent: ${agentId} - Arkiv`;

  // Initialize agent detail for this agent
  initAgentDetail(agentId);
}

// Agent detail state
interface AgentDetail {
  agentId: string;
  region?: string;
  tags: Record<string, string>;
  firstSeen: string;
  lastSeen: string;
  totalReports: number;
  recentReports: number;
  networks: string[];
  nodeCount: number;
  isActive: boolean;
}

interface AgentReport {
  timestamp: number;
  generatedAt: string;
  nodeCount: number;
  networks: string[];
  successCount: number;
  failureCount: number;
  testTypes: string[];
}

let currentAgentDetail: AgentDetail | null = null;
let currentAgentReports: AgentReport[] = [];

// Agent detail functionality
async function initAgentDetail(agentId: string): Promise<void> {
  console.log(`Loading agent detail for: ${agentId}`);

  // Update breadcrumb and title
  const agentIdBreadcrumbEl = document.getElementById('agent-id-breadcrumb');
  const agentTitleEl = document.getElementById('agent-title');

  if (agentIdBreadcrumbEl) agentIdBreadcrumbEl.textContent = agentId;
  if (agentTitleEl) agentTitleEl.textContent = `Agent: ${agentId}`;

  // Show loading state
  const agentInfoEl = document.getElementById('agent-detail-content');
  if (agentInfoEl) {
    agentInfoEl.innerHTML = `
      <div style="padding: 60px; text-align: center; color: var(--muted);">
        <div style="margin-bottom: 16px;">Connecting to Arkiv...</div>
        <div style="font-size: 12px;">Establishing connection to fetch agent data</div>
      </div>
    `;
  }

  try {
    // Ensure we're connected to Arkiv before fetching data
    if (!isConnected || !publicClient) {
      console.log('Not connected to Arkiv, connecting first...');
      await connectToArkiv();
      updateConnectionStatus('Connected', 'Ready to query entities');
    }

    // Update loading message
    if (agentInfoEl) {
      agentInfoEl.innerHTML = `
        <div style="padding: 60px; text-align: center; color: var(--muted);">
          <div style="margin-bottom: 16px;">Loading agent data...</div>
          <div style="font-size: 12px;">Fetching reports from Arkiv network</div>
        </div>
      `;
    }

    // Fetch agent data
    await fetchAgentDetailData(agentId);

    // Render the agent detail UI
    renderAgentDetailUI();

  } catch (error) {
    console.error('Error loading agent detail:', error);
    if (agentInfoEl) {
      agentInfoEl.innerHTML = `
        <div style="padding: 60px; text-align: center;">
          <div style="color: var(--danger); margin-bottom: 16px;">❌ Failed to load agent data</div>
          <div style="color: var(--muted); font-size: 14px; margin-bottom: 24px;">
            ${error instanceof Error ? error.message : String(error)}
          </div>
          <button onclick="initAgentDetail('${agentId}')" style="background: var(--accent); color: white; border: none; border-radius: 6px; padding: 10px 20px; cursor: pointer; margin-right: 12px;">🔄 Retry</button>
          <button onclick="window.location.hash='/'" style="background: transparent; border: 1px solid var(--panel-border); color: var(--text); border-radius: 6px; padding: 10px 20px; cursor: pointer;">← Back to Dashboard</button>
        </div>
      `;
    }
  }
}

async function fetchAgentDetailData(agentId: string): Promise<void> {
  if (!publicClient) {
    throw new Error('Not connected to Arkiv');
  }

  try {
    const query = publicClient.buildQuery()
      .where(eq('type', 'agent-report'))
      .where(eq('agent_id', agentId))
      .withPayload(true)
      .withAttributes(true)
      .limit(50);

    const queryResult = await query.fetch();

    if (queryResult.entities.length === 0) {
      throw new Error(`No reports found for agent: ${agentId}`);
    }

    // Process reports
    const reports: AgentReport[] = [];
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
          nodeCount: Array.isArray(report.nodes) ? report.nodes.length : 0,
          networks: metadata?.networks || [],
          successCount: metadata?.resultsSummary?.success || 0,
          failureCount: metadata?.resultsSummary?.failure || 0,
          testTypes: metadata?.testTypes || [],
        });
      } catch (error) {
        console.warn('Failed to parse report:', error);
        continue;
      }
    }

    if (!agentMetadata || reports.length === 0) {
      throw new Error('No valid agent data found');
    }

    reports.sort((a, b) => b.timestamp - a.timestamp);
    currentAgentReports = reports;

    const recentCutoff = Date.now() - (24 * 60 * 60 * 1000);
    const allNetworks = new Set<string>();
    let maxNodes = 0;

    reports.forEach(report => {
      if (Array.isArray(report.networks)) {
        report.networks.forEach((net: string) => allNetworks.add(net));
      }
      maxNodes = Math.max(maxNodes, report.nodeCount || 0);
    });

    const lastReportTime = reports[0]?.timestamp || 0;
    const isActive = lastReportTime > (Date.now() - (2 * 60 * 60 * 1000)); // Active if reported in last 2 hours

    currentAgentDetail = {
      agentId,
      region: agentMetadata.region,
      tags: agentMetadata.tags || {},
      firstSeen: new Date(reports[reports.length - 1].timestamp).toISOString(),
      lastSeen: new Date(reports[0].timestamp).toISOString(),
      totalReports: reports.length,
      recentReports: reports.filter(r => r.timestamp > recentCutoff).length,
      networks: Array.from(allNetworks),
      nodeCount: maxNodes,
      isActive
    };

  } catch (error) {
    console.error('Error fetching agent data:', error);
    throw error;
  }
}

function renderAgentDetailUI(): void {
  if (!currentAgentDetail) return;

  const agentInfoEl = document.getElementById('agent-detail-content');
  if (!agentInfoEl) return;

  const lastSeenTime = new Date(currentAgentDetail.lastSeen).toLocaleString();
  const firstSeenTime = new Date(currentAgentDetail.firstSeen).toLocaleString();
  const statusIndicator = currentAgentDetail.isActive ? 'active' : 'inactive';
  const statusText = currentAgentDetail.isActive ? 'Active' : 'Inactive';

  // Create tags HTML
  const tagsHtml = Object.entries(currentAgentDetail.tags)
    .map(([key, value]) => `<span style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.14em; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--panel-border); color: var(--text-dim); background: rgba(15, 23, 42, 0.5); margin-right: 8px;">${key}: ${value}</span>`)
    .join('') || '<span style="color: var(--muted);">no tags</span>';

  // Create recent reports HTML
  const reportsHtml = currentAgentReports.slice(0, 10).map(report => {
    const time = new Date(report.generatedAt).toLocaleString();
    const successRate = report.successCount + report.failureCount > 0
      ? Math.round((report.successCount / (report.successCount + report.failureCount)) * 100)
      : 0;

    return `
      <div style="background: rgba(15, 23, 42, 0.4); border: 1px solid var(--panel-border); border-radius: 8px; padding: 12px; display: flex; justify-content: space-between; align-items: center;">
        <div>
          <div style="font-size: 12px; color: var(--muted);">${time}</div>
          <div style="font-size: 14px; margin-top: 4px;">
            ${report.nodeCount} nodes • ${report.networks.join(', ') || 'No networks'}
          </div>
        </div>
        <div style="display: flex; gap: 16px; font-size: 12px;">
          <span style="color: var(--success);">✓ ${report.successCount}</span>
          <span style="color: var(--danger);">✗ ${report.failureCount}</span>
          <span>📊 ${successRate}%</span>
        </div>
      </div>
    `;
  }).join('');

  agentInfoEl.innerHTML = `
    <!-- Agent Info Section -->
    <section style="background: var(--panel); border: 1px solid var(--panel-border); border-radius: 16px; padding: 20px; margin-bottom: 24px;">
      <div style="font-family: monospace; font-size: 16px; color: var(--accent); font-weight: 600; margin-bottom: 8px;">
        ${currentAgentDetail.agentId}
      </div>
      <div style="font-size: 14px; color: var(--text-dim); text-transform: uppercase; letter-spacing: 0.1em; margin-bottom: 16px;">
        ${currentAgentDetail.region || 'Unknown Region'}
      </div>
      <div style="margin-top: 8px;">
        ${tagsHtml}
      </div>
    </section>

    <!-- Status Grid -->
    <section style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; margin-bottom: 24px;">
      <div style="background: var(--panel); border: 1px solid var(--panel-border); border-radius: 14px; padding: 16px;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.14em; color: var(--muted); margin-bottom: 8px;">Status</div>
        <div style="font-size: 24px; font-weight: 600; display: flex; align-items: center; gap: 10px; margin-bottom: 8px;">
          <span style="width: 12px; height: 12px; border-radius: 50%; display: inline-block; background: ${statusIndicator === 'active' ? 'var(--success)' : 'var(--danger)'}; box-shadow: 0 0 12px ${statusIndicator === 'active' ? 'rgba(74, 222, 128, 0.6)' : 'rgba(248, 113, 113, 0.5)'};"></span>
          ${statusText}
        </div>
        <div style="font-size: 12px; color: var(--text-dim);">Last seen: ${lastSeenTime}</div>
      </div>

      <div style="background: var(--panel); border: 1px solid var(--panel-border); border-radius: 14px; padding: 16px;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.14em; color: var(--muted); margin-bottom: 8px;">Total Reports</div>
        <div style="font-size: 24px; font-weight: 600; margin-bottom: 8px;">${currentAgentDetail.totalReports}</div>
        <div style="font-size: 12px; color: var(--text-dim);">Since: ${firstSeenTime}</div>
      </div>

      <div style="background: var(--panel); border: 1px solid var(--panel-border); border-radius: 14px; padding: 16px;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.14em; color: var(--muted); margin-bottom: 8px;">Recent Reports</div>
        <div style="font-size: 24px; font-weight: 600; margin-bottom: 8px;">${currentAgentDetail.recentReports}</div>
        <div style="font-size: 12px; color: var(--text-dim);">Last 24 hours</div>
      </div>

      <div style="background: var(--panel); border: 1px solid var(--panel-border); border-radius: 14px; padding: 16px;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.14em; color: var(--muted); margin-bottom: 8px;">Node Count</div>
        <div style="font-size: 24px; font-weight: 600; margin-bottom: 8px;">${currentAgentDetail.nodeCount}</div>
        <div style="font-size: 12px; color: var(--text-dim);">Networks: ${currentAgentDetail.networks.join(', ') || 'None'}</div>
      </div>
    </section>

    <!-- Push Notifications Section -->
    <section style="background: var(--panel); border: 1px solid var(--panel-border); border-radius: 16px; padding: 24px; margin-bottom: 24px;">
      <h2 style="margin: 0 0 16px 0; font-size: 18px; font-weight: 600;">🔔 Push Notifications</h2>
      <p style="color: var(--text-dim); margin: 0 0 16px 0; font-size: 14px;">
        Get notified when this agent reports failures or stops reporting.
      </p>
      <div style="display: flex; gap: 12px; align-items: end; flex-wrap: wrap; margin-bottom: 16px;">
        <div style="display: flex; flex-direction: column; gap: 6px; min-width: 200px;">
          <label style="font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.1em;">Notification Type</label>
          <select id="notification-type-${currentAgentDetail.agentId}" style="background: var(--panel); border: 1px solid var(--panel-border); color: var(--text); padding: 8px 12px; border-radius: 6px; font-size: 13px;">
            <option value="failures">Failures Only</option>
            <option value="all">All Reports</option>
            <option value="offline">Agent Offline</option>
          </select>
        </div>
        <div style="display: flex; flex-direction: column; gap: 6px; min-width: 150px;">
          <label style="font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.1em;">Threshold</label>
          <select id="threshold-${currentAgentDetail.agentId}" style="background: var(--panel); border: 1px solid var(--panel-border); color: var(--text); padding: 8px 12px; border-radius: 6px; font-size: 13px;">
            <option value="1">1 failure</option>
            <option value="3">3 failures</option>
            <option value="5" selected>5 failures</option>
            <option value="10">10 failures</option>
          </select>
        </div>
        <button onclick="subscribeToAgent('${currentAgentDetail.agentId}')" style="border: 1px solid rgba(56, 189, 248, 0.45); background: rgba(56, 189, 248, 0.12); color: var(--accent); border-radius: 8px; padding: 8px 16px; font-size: 13px; cursor: pointer;">🔔 Subscribe</button>
      </div>
      <div style="background: rgba(248, 113, 113, 0.1); border: 1px solid rgba(248, 113, 113, 0.3); color: var(--danger); border-radius: 8px; padding: 12px;">
        🔕 Push notifications are not enabled for this agent
      </div>
    </section>

    <!-- Recent Reports Section -->
    <section style="background: var(--panel); border: 1px solid var(--panel-border); border-radius: 16px; padding: 24px;">
      <h2 style="margin: 0 0 16px 0; font-size: 18px; font-weight: 600;">📊 Recent Reports</h2>
      <div style="display: flex; flex-direction: column; gap: 12px; max-height: 400px; overflow-y: auto;">
        ${reportsHtml || '<div style="text-align: center; color: var(--muted); padding: 24px;">No reports available</div>'}
      </div>
    </section>
  `;
}

// Placeholder for push notification subscription
function subscribeToAgent(agentId: string): void {
  console.log(`Subscribe to notifications for agent: ${agentId}`);
  alert('Push notification subscription will be implemented when server-side support is available.');
}

// Initialize dashboard
function initArkivDashboard(): void {
  // Event listeners
  const connectBtnEl = $(SELECTORS.connectBtn);
  const querySingleBtnEl = $(SELECTORS.querySingleBtn);
  const queryBtnEl = $(SELECTORS.queryBtn);
  const discoverAgentsBtnEl = $(SELECTORS.discoverAgentsBtn);
  const nextBtnEl = $(SELECTORS.nextBtn);
  const prevBtnEl = $(SELECTORS.prevBtn);
  const entityKeyInputEl = $(SELECTORS.entityKeyInput) as HTMLInputElement | null;
  const filterAttributeInputEl = $(SELECTORS.filterAttributeInput) as HTMLInputElement | null;
  const filterValueInputEl = $(SELECTORS.filterValueInput) as HTMLInputElement | null;
  const ownerFilterInputEl = $(SELECTORS.ownerFilterInput) as HTMLInputElement | null;
  const agentIdFilterEl = $(SELECTORS.agentIdFilter) as HTMLInputElement | null;

  // Tab switching
  const tabEntitiesEl = $(SELECTORS.tabEntities);
  const tabAgentsEl = $(SELECTORS.tabAgents);

  connectBtnEl?.addEventListener('click', () => {
    if (isConnected) {
      disconnect();
    } else {
      connectToArkiv();
    }
  });

  // Tab switching event listeners
  tabEntitiesEl?.addEventListener('click', () => switchTab('entities'));
  tabAgentsEl?.addEventListener('click', () => switchTab('agents'));

  // Entity query event listeners
  querySingleBtnEl?.addEventListener('click', querySingleEntity);
  queryBtnEl?.addEventListener('click', queryEntities);

  // Agent discovery event listeners
  discoverAgentsBtnEl?.addEventListener('click', queryAgents);

  // Pagination
  nextBtnEl?.addEventListener('click', nextPage);
  prevBtnEl?.addEventListener('click', prevPage);

  // Allow Enter key to submit queries
  entityKeyInputEl?.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') querySingleEntity();
  });

  [filterAttributeInputEl, filterValueInputEl, ownerFilterInputEl].forEach(input => {
    input?.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') queryEntities();
    });
  });

  agentIdFilterEl?.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') queryAgents();
  });

  console.log('Arkiv Dashboard initialized');
  console.log('Using Mendoza testnet:', mendoza);

  // Auto-connect on page load
  setTimeout(() => {
    if (!isConnected) {
      console.log('Auto-connecting to Arkiv...');
      connectToArkiv().then(() => {
        // Add main discover button after connection
        addMainDiscoverButton();
      }).catch(error => {
        console.warn('Auto-connect failed:', error);
        addMainDiscoverButton();
      });
    }
  }, 500);
}

// Add main discover button after connection status
function addMainDiscoverButton(): void {
  const statusSection = document.querySelector('.connection-status');
  if (!statusSection || document.getElementById('main-discover-btn')) return;

  const discoverCard = document.createElement('div');
  discoverCard.className = 'status-card';
  discoverCard.innerHTML = `
    <div class="label">Quick Actions</div>
    <div class="value">
      <button id="main-discover-btn" class="button" ${!isConnected ? 'disabled' : ''}>
        🔍 Discover Agents
      </button>
    </div>
    <div class="meta">Find the latest 10 reporting agents</div>
  `;

  statusSection.appendChild(discoverCard);

  // Add click handler
  const mainDiscoverBtn = document.getElementById('main-discover-btn');
  mainDiscoverBtn?.addEventListener('click', quickDiscoverAgents);

  // Update button state when connection changes
  const updateDiscoverButton = () => {
    const btn = document.getElementById('main-discover-btn') as HTMLButtonElement | null;
    if (btn) btn.disabled = !isConnected;
  };

  // Check connection state periodically
  setInterval(updateDiscoverButton, 1000);
}

// Make initArkivDashboard available globally
(window as any).initArkivDashboard = initArkivDashboard;

// Set up routing when dashboard initializes
function setupRouting(): void {
  // Handle hash changes
  window.addEventListener('hashchange', handleRoute);

  // Handle initial route
  handleRoute();
}

// Call setup routing after dashboard is initialized
(window as any).setupRouting = setupRouting;
