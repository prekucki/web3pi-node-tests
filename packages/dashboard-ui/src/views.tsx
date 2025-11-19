import { useEffect } from "react";
import type { DiscoveredAgent } from "@web3pi/discover/arkiv";

export interface LandingProps {
  logo: string;
  onConnectArkiv: () => void;
}

export interface ArkivViewProps {
  logo: string;
  onBack: () => void;
  onRefresh: () => void;
  loading: boolean;
  error: string | null;
  lastUpdated: Date | null;
  selectedAgentIds: string[];
  toggleAgentSelection: (agentId: string) => void;
  agents: DiscoveredAgent[];
  totalAgents: number;
  nodeCards: NodeAggregate[];
  loadingNodes: boolean;
}

export type NodeAggregate = {
  id: string;
  agentId: string;
  network?: string;
  success: number;
  total: number;
  lastSeen: string;
  url?: string;
  availability?: StatusMetric;
  validity?: StatusMetric;
  freshness?: StatusMetric;
  availabilitySeries?: MetricPoint[];
  freshnessSeries?: MetricPoint[];
};

type StatusMetric = {
  status: string;
  detail?: string;
  latencyMs?: number;
  deltaSeconds?: number;
};

type MetricPoint = {
  success: boolean;
  latencyMs?: number;
  timestamp: number;
  deltaSeconds?: number;
};

export function LandingView({ logo, onConnectArkiv }: LandingProps) {
  return (
    <div className="relative overflow-hidden min-h-screen">
      <div className="relative max-w-5xl mx-auto px-6 py-12 lg:py-16 space-y-12">
        <header className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <div className="h-16 w-16 md:h-18 md:w-18 rounded-2xl bg-[var(--bg-soft)] border border-[var(--border-subtle)] flex items-center justify-center shadow-[0_18px_60px_rgba(0,0,0,0.35)]">
              <img src={logo} alt="Web3PI" className="h-12 w-12" />
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.32em] text-[var(--text-muted)]">Web3PI</p>
              <h1 className="text-3xl md:text-4xl font-semibold leading-tight text-[var(--text-primary)]">
                Monitoring Dashboard
              </h1>
              <p className="text-sm text-[var(--text-muted)]">Operational surface for rollup observability</p>
            </div>
          </div>
          <div className="flex gap-3 text-xs text-[var(--text-muted)]">
            <span className="px-3 py-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-soft)]">Arkiv ready</span>
            <span className="px-3 py-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-soft)]">
              Aggregator ready
            </span>
          </div>
        </header>

        <main className="grid gap-10 lg:grid-cols-[1.1fr_0.9fr] items-start">
          <section className="space-y-8">
            <div className="space-y-4">
              <p className="text-sm font-semibold tracking-[0.18em] text-[var(--accent-teal)] uppercase">Purpose-built for operators</p>
              <h2 className="text-4xl md:text-5xl font-semibold leading-[1.05] text-[var(--text-primary)]">
                Stay ahead of incidents with a focused, Web3PI-native experience.
              </h2>
              <p className="text-lg text-[var(--text-secondary)] max-w-2xl leading-relaxed">
                The dashboard brings together Arkiv traces and Aggregator signals so you can act quickly without juggling
                tools. Start by picking the data source that matches your stack.
              </p>
            </div>
          </section>

          <aside className="space-y-6">
            <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-soft)] p-7 space-y-6 shadow-[0_18px_60px_rgba(0,0,0,0.35)]">
              <div className="space-y-2">
                <p className="text-xs uppercase tracking-[0.28em] text-[var(--text-muted)]">Connect</p>
                <h3 className="text-2xl font-semibold text-[var(--text-primary)]">Choose your monitoring data source</h3>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                  Arkiv discovery mirrors the CLI output; Aggregator wiring will follow your chosen endpoints next.
                </p>
              </div>

              <div className="grid gap-2">
                <button
                  type="button"
                  onClick={onConnectArkiv}
                  className="group relative overflow-hidden rounded-full border border-[var(--accent-pink)] bg-[var(--accent-pink)] px-4 py-3 text-left text-sm font-semibold text-[var(--text-primary)] shadow-[0_12px_30px_rgba(0,0,0,0.35)] transition duration-200 hover:-translate-y-[2px] hover:bg-[var(--accent-pink-soft)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-pink-soft)] focus:ring-offset-2 focus:ring-offset-[var(--bg-primary)]"
                >
                  <span className="flex items-center justify-between gap-3">
                    <span>Connect to Arkiv</span>
                    <ArrowIcon />
                  </span>
                </button>
                <button
                  type="button"
                  className="group rounded-full border border-[var(--border-strong)] bg-[var(--bg-soft)] px-4 py-3 text-left text-sm font-semibold text-[var(--text-primary)] shadow-[0_12px_28px_rgba(0,0,0,0.3)] transition duration-200 hover:-translate-y-[2px] hover:bg-[var(--bg-elevated)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)] focus:ring-offset-2 focus:ring-offset-[var(--bg-primary)]"
                >
                  <span className="flex items-center justify-between gap-3">
                    <span>Connect to Aggregator</span>
                    <ArrowIcon />
                  </span>
                </button>
              </div>

              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                Arkiv setup guidance lives in <code className="text-[var(--text-primary)]">docs/arkiv-sdk-tutorial.md</code>.
                Complete your node wiring there before continuing here; the dashboard will pick up real signals once connected.
              </p>
            </div>
          </aside>
        </main>
      </div>
    </div>
  );
}

export function ArkivView(props: ArkivViewProps) {
  const {
    logo,
    onBack,
    onRefresh,
    loading,
    error,
    lastUpdated,
    selectedAgentIds,
    toggleAgentSelection,
    agents,
    totalAgents,
    nodeCards,
    loadingNodes,
  } = props;

  const progressWidth = loading ? "60%" : agents.length > 0 ? "100%" : "35%";

  return (
    <div className="relative overflow-hidden min-h-screen">
      <div className="relative max-w-5xl mx-auto px-6 py-12 lg:py-16 space-y-8">
        <Breadcrumb onBack={onBack} />

        <header className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <div className="h-16 w-16 rounded-2xl bg-[var(--bg-soft)] border border-[var(--border-subtle)] flex items-center justify-center shadow-[0_18px_60px_rgba(0,0,0,0.35)]">
              <img src={logo} alt="Web3PI" className="h-12 w-12" />
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.32em] text-[var(--text-muted)]">Web3PI</p>
              <h1 className="text-3xl md:text-4xl font-semibold leading-tight text-[var(--text-primary)]">Arkiv Discovery</h1>
              <p className="text-sm text-[var(--text-muted)]">Live agent discovery (mirrors CLI output)</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onBack}
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-soft)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] transition duration-150 hover:-translate-y-[1px] hover:bg-[var(--bg-elevated)]"
            >
              Back to overview
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="rounded-full border border-[var(--accent-pink)] bg-[var(--accent-pink)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition duration-150 hover:-translate-y-[1px] hover:bg-[var(--accent-pink-soft)] disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading ? "Refreshing…" : "Refresh discovery"}
            </button>
          </div>
        </header>

        <section className="space-y-6">
          <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-soft)] p-6 space-y-4 shadow-[0_18px_60px_rgba(0,0,0,0.35)]">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-[0.26em] text-[var(--text-muted)]">Connection</p>
                <h2 className="text-xl font-semibold text-[var(--text-primary)]">Connecting to Arkiv network</h2>
              </div>
              <span className="text-xs px-3 py-1 rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                {loading ? "In progress" : `Active agents: ${agents.length}`}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] overflow-hidden">
              <div
                className={`h-full bg-[var(--accent-pink)] transition-all duration-500 ${loading ? "animate-pulse" : ""}`}
                style={{ width: progressWidth }}
              />
            </div>
            <div className="grid gap-2 text-xs text-[var(--text-secondary)] sm:grid-cols-3">
              <p>Fetch source: Arkiv public client (mendoza)</p>
              <p>Results: {agents.length} active of {totalAgents} discovered</p>
              <p>Updated: {lastUpdated ? lastUpdated.toLocaleString() : "pending"}</p>
            </div>
            {error && <p className="text-sm text-[var(--danger)]">Arkiv error: {error}</p>}
          </div>

          <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-soft)] p-6 space-y-4 shadow-[0_18px_60px_rgba(0,0,0,0.35)]">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-[0.26em] text-[var(--text-muted)]">Active agents</p>
                <h3 className="text-lg font-semibold text-[var(--text-primary)]">Select agents</h3>
              </div>
              <span className="text-xs text-[var(--text-muted)]">
                {loading ? "Fetching…" : `${agents.length} active`}
              </span>
            </div>

            {loading && agents.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)]">Discovering agents…</p>
            ) : agents.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">
                No active agents yet. Verify your Arkiv wiring or try a refresh.
              </p>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm text-left">
                    <thead className="bg-[var(--bg-soft)] text-[11px] uppercase tracking-[0.12em] text-[var(--text-muted)]">
                      <tr>
                        <th className="w-16 px-4 py-3 font-semibold">Select</th>
                        <th className="px-4 py-3 font-semibold">Owner</th>
                        <th className="px-4 py-3 font-semibold">Agent</th>
                        <th className="px-4 py-3 font-semibold">Reports / Last seen</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {agents.map((agent) => {
                        const owner = pickOwner(agent);
                        const selected = selectedAgentIds.includes(agent.agentId);
                        return (
                          <tr
                            key={agent.agentId}
                            className="hover:bg-[var(--bg-soft)] transition text-[var(--text-secondary)]"
                          >
                            <td className="px-4 py-3 align-top">
                              <input
                                type="checkbox"
                                className="h-4 w-4 rounded border-[var(--border-subtle)] bg-[var(--bg-soft)] text-[var(--accent-teal)] focus:ring-[var(--accent-teal)]"
                                checked={selected}
                                onChange={() => toggleAgentSelection(agent.agentId)}
                                aria-label={`Select agent ${agent.agentId}`}
                              />
                            </td>
                            <td className="px-4 py-3 align-top font-mono text-[var(--accent-teal)] break-all" title={owner || "unknown"}>
                              {formatOwner(owner)}
                            </td>
                            <td className="px-4 py-3 align-top">
                              <p className="text-[var(--text-primary)] font-semibold break-words">{agent.agentId}</p>
                              <p className="text-[11px] text-[var(--text-muted)]">
                                {agent.nodeCount ? `${agent.nodeCount} nodes` : "nodes unknown"}
                              </p>
                            </td>
                            <td className="px-4 py-3 align-top text-[12px] leading-relaxed">
                              <div>
                                <span className="text-[var(--text-primary)] font-semibold">{agent.recentReports}</span>
                                <span className="text-[var(--text-muted)]"> / {agent.totalReports}</span>
                              </div>
                              <p className="text-[11px] text-[var(--text-muted)] mt-1">{formatTimestamp(agent.lastSeen)}</p>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-soft)] p-6 space-y-4 shadow-[0_18px_60px_rgba(0,0,0,0.35)]">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-[0.26em] text-[var(--text-muted)]">Node results</p>
                <h3 className="text-lg font-semibold text-[var(--text-primary)]">Latest checks</h3>
              </div>
              <span className="text-xs text-[var(--text-muted)]">
                {loadingNodes ? "Loading…" : `${nodeCards.length} nodes`}
              </span>
            </div>
            {loadingNodes && nodeCards.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)]">Loading recent reports for selected agents…</p>
            ) : nodeCards.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">Select an agent to fetch recent node results.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {nodeCards.map((node) => (
                  <div
                    key={`${node.agentId}:${node.id}`}
                    className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="text-xs text-[var(--text-muted)] uppercase tracking-[0.14em]">Node</p>
                        <p className="text-[var(--text-primary)] font-semibold break-words">{node.id}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">{node.network || "network unknown"}</p>
                      </div>
                      <span className="text-[11px] text-[var(--text-muted)]">Agent: {node.agentId}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[var(--text-primary)] font-semibold">{node.success}</span>
                      <span className="text-[var(--text-muted)] text-[12px]">/ {node.total} success</span>
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)]">Last seen {formatTimeAgo(node.lastSeen)}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      <StatusPill label="Availability" metric={node.availability} />
                      <StatusPill label="Validity" metric={node.validity} />
                      <StatusPill label="Freshness" metric={node.freshness} />
                    </div>
                    {node.availabilitySeries?.length ? (
                      <div className="mt-2">
                        <Sparkline points={node.availabilitySeries} />
                      </div>
                    ) : null}
                    {node.url && <p className="text-[11px] text-[var(--accent-teal)] break-all">{node.url}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

export function useHashRouting(view: "landing" | "arkiv", setView: (view: "landing" | "arkiv") => void) {
  useEffect(() => {
    const applyHashView = () => {
      const hash = window.location.hash.replace(/^#/, "");
      if (hash === "/arkiv") {
        setView("arkiv");
      } else {
        setView("landing");
      }
    };
    applyHashView();
    window.addEventListener("hashchange", applyHashView);
    return () => window.removeEventListener("hashchange", applyHashView);
  }, [setView]);

  useEffect(() => {
    const targetHash = view === "arkiv" ? "#/arkiv" : "#/";
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, [view]);
}

export function ArrowIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="h-5 w-5 text-white/80 transition group-hover:translate-x-1"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <path d="M5 19 19 5m0 0H9m10 0v10" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Breadcrumb({ onBack }: { onBack: () => void }) {
  return (
    <nav className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
      <button type="button" onClick={onBack} className="underline-offset-4 hover:underline text-[var(--accent-teal)]">
        Home
      </button>
      <span className="text-[var(--text-muted)]">/</span>
      <span className="text-[var(--text-secondary)]">Arkiv</span>
      <span className="ml-2 rounded-full border border-[var(--border-subtle)] px-2 py-0.5 text-[var(--text-muted)]">
        #/arkiv
      </span>
    </nav>
  );
}

export function pickOwner(agent: DiscoveredAgent): string | undefined {
  return agent.owner || agent.tags?.owner;
}

export function formatOwner(owner?: string): string {
  if (!owner) return "—";
  const normalized = owner.trim();
  const isAddress = /^0x[a-fA-F0-9]{40}$/.test(normalized);
  if (isAddress) {
    return `${normalized.slice(0, 6)}…${normalized.slice(-4)}`;
  }
  return normalized;
}

export function formatTimestamp(iso: string): string {
  try {
    const date = new Date(iso);
    return date.toLocaleString();
  } catch {
    return iso;
  }
}

export function formatTimeAgo(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return iso;
  const diff = Math.max(0, Date.now() - ts);
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return `${seconds} seconds ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  return `${days} days ago`;
}

function StatusPill({ label, metric }: { label: string; metric?: StatusMetric }) {
  const statusText = metric?.status ?? "unknown";
  const detail = metric?.detail;
  const latency = metric?.latencyMs ? `${metric.latencyMs.toFixed(2)} ms` : undefined;
  const delta = metric?.deltaSeconds !== undefined ? `${metric.deltaSeconds}s behind` : undefined;

  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-soft)] px-3 py-2 flex flex-col gap-1">
      <span className="text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">{label}</span>
      <span className="text-[var(--text-primary)] text-[12px] font-semibold">{statusText}</span>
      <span className="text-[10px] text-[var(--text-muted)]">
        {[detail, latency, delta].filter(Boolean).join(" · ") || "—"}
      </span>
    </div>
  );
}

function Sparkline({ points }: { points: MetricPoint[] }) {
  const maxLatency = Math.max(...points.map((p) => p.latencyMs ?? 0), 1);
  const width = 160;
  const height = 36;
  const step = points.length > 1 ? width / (points.length - 1) : width;
  const coords = points.map((p, idx) => {
    const x = idx * step;
    const y = p.latencyMs !== undefined ? height - (p.latencyMs / maxLatency) * height : height / 2;
    return `${x},${Math.max(0, Math.min(height, y))}`;
  });
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-10 text-[var(--accent-teal)]">
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        points={coords.join(" ")}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {points.map((p, idx) => {
        const x = idx * step;
        const y = p.latencyMs !== undefined ? height - (p.latencyMs / maxLatency) * height : height / 2;
        return <circle key={idx} cx={x} cy={y} r="2.2" fill={p.success ? "#34d399" : "#f87171"} />;
      })}
    </svg>
  );
}
