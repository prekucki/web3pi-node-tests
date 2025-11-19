import { createPublicClient, http } from '@arkiv-network/sdk';
import { mendoza } from '@arkiv-network/sdk/chains';
import { eq } from '@arkiv-network/sdk/query';
import type { PublicClient } from '@arkiv-network/sdk';

// Agent detail types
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

// Global state
let publicClient: PublicClient | null = null;
let currentAgent: AgentDetail | null = null;
let agentReports: AgentReport[] = [];
let isSubscribed = false;

// UI selectors
const SELECTORS = {
  agentIdBreadcrumb: '#agent-id-breadcrumb',
  agentTitle: '#agent-title',
  agentId: '#agent-id',
  agentRegion: '#agent-region',
  agentTags: '#agent-tags',
  statusGrid: '#status-grid',
  reportsList: '#reports-list',
  subscribeBtn: '#subscribe-btn',
  unsubscribeBtn: '#unsubscribe-btn',
  subscriptionStatus: '#subscription-status',
  notificationType: '#notification-type',
  threshold: '#threshold',
  refreshBtn: '#refresh-btn',
  loading: '#loading',
  error: '#error',
  content: '#content'
} as const;

function $(selector: string): HTMLElement | null {
  return document.querySelector(selector);
}

function showError(message: string): void {
  const errorEl = $(SELECTORS.error);
  const loadingEl = $(SELECTORS.loading);
  const contentEl = $(SELECTORS.content);

  if (errorEl) {
    errorEl.textContent = message;
    errorEl.style.display = 'block';
  }
  if (loadingEl) loadingEl.style.display = 'none';
  if (contentEl) contentEl.style.display = 'none';
}

function showLoading(): void {
  const errorEl = $(SELECTORS.error);
  const loadingEl = $(SELECTORS.loading);
  const contentEl = $(SELECTORS.content);

  if (loadingEl) loadingEl.style.display = 'block';
  if (errorEl) errorEl.style.display = 'none';
  if (contentEl) contentEl.style.display = 'none';
}

function showContent(): void {
  const errorEl = $(SELECTORS.error);
  const loadingEl = $(SELECTORS.loading);
  const contentEl = $(SELECTORS.content);

  if (contentEl) contentEl.style.display = 'block';
  if (loadingEl) loadingEl.style.display = 'none';
  if (errorEl) errorEl.style.display = 'none';
}

function getAgentIdFromUrl(): string | null {
  // Extract agent ID from hash: #/agent/AGENT_ID
  const hash = window.location.hash;
  if (hash.startsWith('#/agent/')) {
    const agentId = hash.slice(8); // Remove '#/agent/'
    return agentId ? decodeURIComponent(agentId) : null;
  }
  return null;
}

async function connectToArkiv(): Promise<void> {
  try {
    publicClient = createPublicClient({
      chain: mendoza,
      transport: http(),
    });

    // Test connection
    await publicClient.getChainId();
    console.log('Connected to Arkiv');
  } catch (error) {
    console.error('Failed to connect to Arkiv:', error);
    throw error;
  }
}

async function fetchAgentData(agentId: string): Promise<void> {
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
    agentReports = reports;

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

    currentAgent = {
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

function renderAgentInfo(): void {
  if (!currentAgent) return;

  const agentIdBreadcrumbEl = $(SELECTORS.agentIdBreadcrumb);
  const agentTitleEl = $(SELECTORS.agentTitle);
  const agentIdEl = $(SELECTORS.agentId);
  const agentRegionEl = $(SELECTORS.agentRegion);
  const agentTagsEl = $(SELECTORS.agentTags);

  if (agentIdBreadcrumbEl) agentIdBreadcrumbEl.textContent = currentAgent.agentId;
  if (agentTitleEl) agentTitleEl.textContent = `Agent: ${currentAgent.agentId}`;
  if (agentIdEl) agentIdEl.textContent = currentAgent.agentId;
  if (agentRegionEl) agentRegionEl.textContent = currentAgent.region || 'Unknown Region';

  if (agentTagsEl) {
    const tagsHtml = Object.entries(currentAgent.tags)
      .map(([key, value]) => `<span class="badge">${key}: ${value}</span>`)
      .join('') || '<span class="badge">no tags</span>';
    agentTagsEl.innerHTML = tagsHtml;
  }
}

function renderStatusCards(): void {
  if (!currentAgent) return;

  const statusGridEl = $(SELECTORS.statusGrid);
  if (!statusGridEl) return;

  const lastSeenTime = new Date(currentAgent.lastSeen).toLocaleString();
  const firstSeenTime = new Date(currentAgent.firstSeen).toLocaleString();

  const statusIndicator = currentAgent.isActive ? 'active' : 'inactive';
  const statusText = currentAgent.isActive ? 'Active' : 'Inactive';

  const cards = [
    {
      title: 'Status',
      value: `<span class="status-indicator ${statusIndicator}"></span>${statusText}`,
      meta: `Last seen: ${lastSeenTime}`
    },
    {
      title: 'Total Reports',
      value: currentAgent.totalReports.toString(),
      meta: `Since: ${firstSeenTime}`
    },
    {
      title: 'Recent Reports',
      value: currentAgent.recentReports.toString(),
      meta: 'Last 24 hours'
    },
    {
      title: 'Node Count',
      value: currentAgent.nodeCount.toString(),
      meta: `Networks: ${currentAgent.networks.join(', ') || 'None'}`
    }
  ];

  const cardsHtml = cards.map(card => `
    <div class="status-card">
      <div class="title">${card.title}</div>
      <div class="value">${card.value}</div>
      <div class="meta">${card.meta}</div>
    </div>
  `).join('');

  statusGridEl.innerHTML = cardsHtml;
}

function renderReports(): void {
  const reportsListEl = $(SELECTORS.reportsList);
  if (!reportsListEl) return;

  if (agentReports.length === 0) {
    reportsListEl.innerHTML = '<div style="text-align: center; color: var(--muted); padding: 24px;">No reports available</div>';
    return;
  }

  const reportsHtml = agentReports.slice(0, 20).map(report => {
    const time = new Date(report.generatedAt).toLocaleString();
    const successRate = report.successCount + report.failureCount > 0
      ? Math.round((report.successCount / (report.successCount + report.failureCount)) * 100)
      : 0;

    return `
      <div class="report-item">
        <div>
          <div class="report-time">${time}</div>
          <div style="font-size: 14px; margin-top: 4px;">
            ${report.nodeCount} nodes • ${report.networks.join(', ') || 'No networks'}
          </div>
        </div>
        <div class="report-stats">
          <span style="color: var(--success);">✓ ${report.successCount}</span>
          <span style="color: var(--danger);">✗ ${report.failureCount}</span>
          <span>📊 ${successRate}%</span>
        </div>
      </div>
    `;
  }).join('');

  reportsListEl.innerHTML = reportsHtml;
}

// Push notification management
async function checkNotificationSupport(): Promise<boolean> {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function requestNotificationPermission(): Promise<boolean> {
  if (!await checkNotificationSupport()) return false;

  const permission = await Notification.requestPermission();
  return permission === 'granted';
}

async function subscribeToNotifications(): Promise<void> {
  try {
    if (!await requestNotificationPermission()) {
      throw new Error('Notification permission denied');
    }

    // Get VAPID key from server
    const vapidResponse = await fetch('/push/vapid-key');
    if (!vapidResponse.ok) {
      throw new Error('Push notifications not supported by server');
    }
    const { publicKey } = await vapidResponse.json();

    // Register service worker
    const registration = await navigator.serviceWorker.register('/sw.js');
    await registration.update();

    // Subscribe to push notifications
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: publicKey
    });

    // Send subscription to server
    const subscribeResponse = await fetch('/push/subscribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        subscription,
        agentId: currentAgent?.agentId,
        notificationType: ($(SELECTORS.notificationType) as HTMLSelectElement)?.value || 'failures',
        threshold: parseInt(($(SELECTORS.threshold) as HTMLSelectElement)?.value || '5', 10)
      })
    });

    if (!subscribeResponse.ok) {
      throw new Error('Failed to subscribe to notifications');
    }

    isSubscribed = true;
    updateSubscriptionUI();

  } catch (error) {
    console.error('Subscription error:', error);
    showError(`Failed to subscribe to notifications: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function unsubscribeFromNotifications(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (registration) {
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await subscription.unsubscribe();

        // Notify server
        await fetch('/push/unsubscribe', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            endpoint: subscription.endpoint
          })
        });
      }
    }

    isSubscribed = false;
    updateSubscriptionUI();

  } catch (error) {
    console.error('Unsubscribe error:', error);
    showError(`Failed to unsubscribe: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function updateSubscriptionUI(): void {
  const subscribeBtnEl = $(SELECTORS.subscribeBtn);
  const unsubscribeBtnEl = $(SELECTORS.unsubscribeBtn);
  const subscriptionStatusEl = $(SELECTORS.subscriptionStatus);

  if (subscribeBtnEl) subscribeBtnEl.style.display = isSubscribed ? 'none' : 'inline-block';
  if (unsubscribeBtnEl) unsubscribeBtnEl.style.display = isSubscribed ? 'inline-block' : 'none';

  if (subscriptionStatusEl) {
    subscriptionStatusEl.className = `subscription-status ${isSubscribed ? 'subscribed' : 'not-subscribed'}`;
    subscriptionStatusEl.textContent = isSubscribed
      ? `✅ You will receive notifications for this agent`
      : `🔕 Push notifications are not enabled for this agent`;
  }
}

async function checkExistingSubscription(): Promise<void> {
  try {
    if (!await checkNotificationSupport()) return;

    const registration = await navigator.serviceWorker.getRegistration();
    if (registration) {
      const subscription = await registration.pushManager.getSubscription();
      isSubscribed = !!subscription;
    }
  } catch (error) {
    console.warn('Error checking subscription:', error);
  }

  updateSubscriptionUI();
}

async function refreshData(): Promise<void> {
  const agentId = getAgentIdFromUrl();
  if (!agentId) {
    showError('Invalid agent ID');
    return;
  }

  showLoading();

  try {
    await fetchAgentData(agentId);
    renderAgentInfo();
    renderStatusCards();
    renderReports();
    showContent();
  } catch (error) {
    console.error('Refresh error:', error);
    showError(error instanceof Error ? error.message : String(error));
  }
}

// Initialize agent detail page
async function initAgentDetail(): Promise<void> {
  const agentId = getAgentIdFromUrl();
  if (!agentId) {
    showError('No agent ID provided in URL');
    return;
  }

  console.log(`Loading agent detail for: ${agentId}`);

  try {
    // Connect to Arkiv
    await connectToArkiv();

    // Load agent data
    await refreshData();

    // Check for existing push subscription
    await checkExistingSubscription();

    // Setup event listeners
    const subscribeBtnEl = $(SELECTORS.subscribeBtn);
    const unsubscribeBtnEl = $(SELECTORS.unsubscribeBtn);
    const refreshBtnEl = $(SELECTORS.refreshBtn);

    subscribeBtnEl?.addEventListener('click', subscribeToNotifications);
    unsubscribeBtnEl?.addEventListener('click', unsubscribeFromNotifications);
    refreshBtnEl?.addEventListener('click', refreshData);

    console.log('Agent detail page initialized');

  } catch (error) {
    console.error('Initialization error:', error);
    showError(error instanceof Error ? error.message : String(error));
  }
}

// Make initAgentDetail available globally
(window as any).initAgentDetail = initAgentDetail;
