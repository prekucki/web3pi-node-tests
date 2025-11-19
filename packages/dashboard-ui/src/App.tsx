import { useEffect, useMemo, useRef, useState } from "react";
import { ArkivAgentDiscovery, type AgentReportSummary, type DiscoveredAgent } from "@web3pi/discover/arkiv";
import "./index.css";

import logo from "./logo.svg";
import { ArkivView, LandingView, useHashRouting, type NodeAggregate } from "./views";

export function App() {
  const discoveryRef = useRef<ArkivAgentDiscovery | null>(null);
  const [agents, setAgents] = useState<DiscoveredAgent[]>([]);
  const [loadingArkiv, setLoadingArkiv] = useState(false);
  const [arkivError, setArkivError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>([]);
  const [view, setView] = useState<"landing" | "arkiv">("landing");
  const [nodeCards, setNodeCards] = useState<NodeAggregate[]>([]);
  const [loadingNodes, setLoadingNodes] = useState(false);

  const activeAgents = useMemo(() => agents, [agents]);

  const handleConnectArkiv = async () => {
    setArkivError(null);
    setLoadingArkiv(true);
    try {
      if (!discoveryRef.current) {
        discoveryRef.current = new ArkivAgentDiscovery();
      }
      const discovered = await discoveryRef.current.discoverAgents({
        limit: 50,
        includeInactive: true,
        maxAgeHours: 168,
        onProgress: (partial) => {
          setAgents(partial);
          setLastUpdated(new Date());
          console.info(`[Arkiv] Progress: ${partial.length} agents`);
        },
      });
      setAgents(discovered);
      setLastUpdated(new Date());
    } catch (error) {
      setArkivError(error instanceof Error ? error.message : "Failed to connect to Arkiv");
    } finally {
      setLoadingArkiv(false);
    }
  };

  useEffect(() => {
    if (view === "arkiv" && agents.length === 0 && !loadingArkiv) {
      handleConnectArkiv();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  useHashRouting(view, setView);

  const toggleAgentSelection = (agentId: string) => {
    setSelectedAgentIds((prev) => (prev.includes(agentId) ? prev.filter((id) => id !== agentId) : [...prev, agentId]));
  };

  useEffect(() => {
    const loadNodes = async () => {
      if (selectedAgentIds.length === 0) {
        setNodeCards([]);
        return;
      }
      if (!discoveryRef.current) return;
      setLoadingNodes(true);
      try {
        const reportBatches = await Promise.all(
          selectedAgentIds.map((agentId) => discoveryRef.current!.fetchRecentAgentReports(agentId, 50))
        );
        const aggregates = aggregateNodes(reportBatches.flat());
        setNodeCards(aggregates);
      } finally {
        setLoadingNodes(false);
      }
    };
    loadNodes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAgentIds]);

  return (
    <>
      {view === "arkiv" ? (
        <ArkivView
          logo={logo}
          onBack={() => setView("landing")}
          onRefresh={handleConnectArkiv}
          loading={loadingArkiv}
          error={arkivError}
          lastUpdated={lastUpdated}
          selectedAgentIds={selectedAgentIds}
          toggleAgentSelection={toggleAgentSelection}
          agents={activeAgents}
          totalAgents={agents.length}
          nodeCards={nodeCards}
          loadingNodes={loadingNodes}
        />
      ) : (
        <LandingView
          logo={logo}
          onConnectArkiv={() => {
            setView("arkiv");
            handleConnectArkiv();
          }}
        />
      )}
    </>
  );
}

export default App;

function aggregateNodes(reports: AgentReportSummary[]): NodeAggregate[] {
  const map = new Map<string, NodeAggregate>();
  const seriesLimit = 24;

  for (const report of reports) {
    const ts = new Date(report.generatedAt).getTime();
    for (const result of report.results) {
      const key = `${report.agentId}:${result.nodeId}`;
      if (!map.has(key)) {
        map.set(key, {
          id: result.nodeId,
          agentId: report.agentId,
          network: result.network,
          success: 0,
          total: 0,
          lastSeen: report.generatedAt,
          url: result.url,
          availability: undefined,
          validity: undefined,
          freshness: undefined,
          availabilitySeries: [],
          freshnessSeries: [],
        });
      }
      const entry = map.get(key)!;
      entry.total += 1;
      if (result.success) entry.success += 1;
      if (ts > new Date(entry.lastSeen).getTime()) {
        entry.lastSeen = report.generatedAt;
      }

      if (result.kind === "availability") {
        entry.availability = {
          status: result.success ? "up" : "down",
          latencyMs: result.latencyMs,
          detail: result.chainId ? `HTTP · Chain ID ${result.chainId}` : undefined,
        };
        entry.availabilitySeries =
          entry.availabilitySeries?.length
            ? trimSeries(
                [...(entry.availabilitySeries ?? []), { timestamp: ts, success: result.success, latencyMs: result.latencyMs }],
                seriesLimit,
              )
            : [{ timestamp: ts, success: result.success, latencyMs: result.latencyMs }];
      }

      if (result.kind === "validity") {
        entry.validity = {
          status: result.success ? "match" : "mismatch",
          detail: result.chainId ? `Chain ID ${result.chainId}` : undefined,
          latencyMs: result.latencyMs,
        };
      }

      if (result.kind === "freshness") {
        const delta = result.blockLatencySeconds;
        entry.freshness = {
          status: delta !== undefined && delta > 60 ? "stale" : "fresh",
          deltaSeconds: delta,
          latencyMs: result.latencyMs,
        };
        entry.freshnessSeries =
          entry.freshnessSeries?.length
            ? trimSeries(
                [...(entry.freshnessSeries ?? []), { timestamp: ts, success: result.success, deltaSeconds: delta }],
                seriesLimit,
              )
            : [{ timestamp: ts, success: result.success, deltaSeconds: delta }];
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => new Date(b.lastSeen).getTime() - new Date(a.lastSeen).getTime());
}

function trimSeries<T>(series: T[], limit: number): T[] {
  return series.length > limit ? series.slice(series.length - limit) : series;
}
