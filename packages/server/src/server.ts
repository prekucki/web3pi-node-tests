import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { nowIso, safeParseAgentReport } from "@web3pi/protocol";
import type { AgentReport, AggregatorSnapshot } from "@web3pi/protocol";
import { ArkivAgentDiscovery } from "@web3pi/discover/arkiv";
import { createAggregatorStore } from "./store";
import type { StoreFactoryOptions, AggregatorStore } from "./store";
import type { BackendType } from "./backends";
import { STATUS_HTML, NODE_HTML, ARKIV_DASHBOARD_HTML, AGENT_DETAIL_HTML, SERVICE_WORKER_JS, MANIFEST_JSON, ICON_SVG, ARKIV_DASHBOARD_JS } from "@web3pi/dashboard/assets";
import { createPushSubscriptionStore } from "./push-subscriptions";
import type { PushSubscriptionStore, PushSubscriptionRecord } from "./push-subscriptions";
import { NotificationManager } from "./notification-manager";

const DEFAULT_STATUS_RESULTS_LIMIT = 200;
const DEFAULT_NODE_RESULTS_LIMIT = 500;
const DEFAULT_DISCOVERY_LIMIT = 25;
const ALLOWED_ARKIV_ENDPOINTS = [
  "https://mendoza.hoodi.arkiv.network",
  "https://explorer.mendoza.hoodi.arkiv.network",
  "wss://mendoza.hoodi.arkiv.network",
];

const SECURITY_HEADERS: Record<string, string> = {
  "referrer-policy": "no-referrer",
  "permissions-policy": "geolocation=(), microphone=(), camera=(), accelerometer=(), gyroscope=()",
  "x-content-type-options": "nosniff",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "content-security-policy": [
    "default-src 'self'",
    "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self' 'unsafe-inline'",
    `connect-src 'self' ${ALLOWED_ARKIV_ENDPOINTS.join(" ")}`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "base-uri 'self'",
  ].join("; ") + ";",
};

export interface AggregatorOptions extends StoreFactoryOptions {
  port?: number;
  hostname?: string;
  logRequests?: boolean;
  vapidPublicKey?: string;
  vapidPrivateKey?: string;
  vapidContactEmail?: string;
  disablePush?: boolean;

  // Backend selection options (can also be set via environment variables)
  backendType?: BackendType;

  // Arkiv-specific options
  arkivPrivateKey?: string;
  arkivRpcUrl?: string;
  arkivWsUrl?: string;
  arkivEntityExpiration?: number;
  trackedAgentIds?: string[];
}

export function startAggregator(options: AggregatorOptions = {}) {
  const port = options.port ?? Number.parseInt(process.env.PORT ?? "8080", 10);
  const hostname = options.hostname ?? "0.0.0.0";
  const requestedBackend = options.backendType ?? options.type ?? (process.env.BACKEND_TYPE as BackendType | undefined);
  const resolvedDatabasePath =
    options.databasePath ??
    process.env.AGGREGATOR_DB_PATH ??
    (requestedBackend === "memory" ? undefined : "./data/aggregator.sqlite");

  if (resolvedDatabasePath) {
    ensureDirectoryExists(dirname(resolvedDatabasePath));
  }

  const store: AggregatorStore = createAggregatorStore({
    historyLimit: options.historyLimit,
    databasePath: resolvedDatabasePath,
    type: requestedBackend,
    arkivPrivateKey: options.arkivPrivateKey,
    arkivRpcUrl: options.arkivRpcUrl,
    arkivWsUrl: options.arkivWsUrl,
    arkivEntityExpiration: options.arkivEntityExpiration,
    trackedAgentIds: options.trackedAgentIds,
  });
  const pushStore: PushSubscriptionStore = createPushSubscriptionStore({
    databasePath: resolvedDatabasePath,
  });

  const vapidPublicKey = options.vapidPublicKey ?? process.env.VAPID_PUBLIC_KEY ?? "";
  const vapidPrivateKey = options.vapidPrivateKey ?? process.env.VAPID_PRIVATE_KEY ?? "";
  const vapidContactEmail = options.vapidContactEmail ?? process.env.VAPID_CONTACT_EMAIL ?? process.env.VAPID_CONTACT;
  const pushEnabled = Boolean(!options.disablePush && vapidPublicKey && vapidPrivateKey);

  const notificationManager = pushEnabled
    ? new NotificationManager({
        store,
        pushStore,
        vapidPublicKey,
        vapidPrivateKey,
        contactEmail: vapidContactEmail,
      })
    : null;

  notificationManager?.start();
  if (pushEnabled) {
    console.info("Push notifications enabled (service worker + web push)");
  } else if (!options.disablePush) {
    console.info("Push notifications disabled (missing VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY)");
  }

  if (resolvedDatabasePath) {
    console.info(`Aggregator persistence: sqlite (${resolvedDatabasePath})`);
  } else {
    console.info("Aggregator persistence: in-memory");
  }

  const server = Bun.serve({
    port,
    hostname,
    idleTimeout: 120, // 2 minutes timeout for large data requests
    fetch: async (request) => {
      const url = new URL(request.url);

      if (options.logRequests) {
        console.info(`${request.method} ${url.pathname}`);
      }

      try {
        if (request.method === "GET" && url.pathname === "/") {
          const accepts = request.headers.get("accept") ?? "";
          const wantsHtml = accepts.includes("text/html") || accepts === "*/*" || accepts.trim() === "";
          if (wantsHtml) {
            const html = await loadStatusHtml();
            if (!html) {
              return jsonResponse(await store.getSnapshot({ limitPerNode: DEFAULT_STATUS_RESULTS_LIMIT }));
            }
            return htmlResponse(html);
          }
          return jsonResponse({ service: "web3pi-aggregator", status: "ok" });
        }

        if (request.method === "GET" && url.pathname === "/assets/arkiv-dashboard.js") {
          const js = await loadArkivDashboardJs();
          if (!js) {
            return new Response("console.warn('dashboard bundle unavailable')", {
              status: 404,
              headers: buildHeaders({ "content-type": "application/javascript; charset=utf-8" }),
            });
          }
          return new Response(js, {
            headers: buildHeaders({ "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=60" }),
          });
        }

        if (request.method === "GET" && url.pathname === "/health") {
          return jsonResponse({ status: "ok" });
        }

        if (request.method === "POST" && (url.pathname === "/reports" || url.pathname === "/api/reports")) {
          let payload: AgentReport;
          try {
            const parsed = safeParseAgentReport(await request.json());
            if (!parsed.success) {
              return jsonResponse({ error: "Invalid agent report", details: parsed.error.format() }, 400);
            }
            payload = parsed.data;
          } catch (error) {
            return jsonResponse({ error: error instanceof Error ? error.message : "Invalid JSON payload" }, 400);
          }
          store.ingest(payload);
          notificationManager?.processReport(payload);
          return jsonResponse({ status: "accepted" }, 202);
        }

        if (request.method === "GET" && url.pathname === "/api/summary") {
          const snapshot = await store.getSnapshot({ limitPerNode: 1 });
          return jsonResponse(buildSnapshotSummary(snapshot));
        }

        if (request.method === "GET" && url.pathname === "/api/arkiv/agents") {
          const idsParam = url.searchParams.get("ids");
          const limitParam = url.searchParams.get("limit");
          const includeInactive = url.searchParams.get("includeInactive");
          const maxAgeHoursParam = url.searchParams.get("maxAgeHours");

          try {
            if (idsParam && idsParam.trim() !== "") {
              const ids = idsParam
                .split(",")
                .map((id) => id.trim())
                .filter((id) => id.length > 0);
              const uniqueIds = Array.from(new Set(ids));
              const agents = await Promise.all(
                uniqueIds.map(async (agentId) => ({
                  agentId,
                  data: await arkivDiscovery.getAgentDetails(agentId),
                })),
              );
              const found = agents
                .map(({ data }) => data)
                .filter((agent): agent is NonNullable<typeof agent> => Boolean(agent));
              return jsonResponse({ agents: found, missing: agents.filter(({ data }) => !data).map((entry) => entry.agentId) });
            }

            const limit = limitParam ? Math.max(1, Math.min(100, Number.parseInt(limitParam, 10))) : DEFAULT_DISCOVERY_LIMIT;
            const maxAgeHours = maxAgeHoursParam ? Math.max(1, Number.parseInt(maxAgeHoursParam, 10)) : undefined;
            const agents = await arkivDiscovery.discoverAgents({
              limit,
              includeInactive: includeInactive === null ? true : includeInactive !== "false",
              maxAgeHours,
            });
            return jsonResponse({ agents });
          } catch (error) {
            console.error("Arkiv discovery error", error);
            return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 500);
          }
        }

        if (request.method === "GET" && url.pathname === "/api/nodes") {
          const limitResult = parseLimitParam(url.searchParams.get("limit"), DEFAULT_STATUS_RESULTS_LIMIT);
          if (limitResult.error) {
            return jsonResponse({ error: limitResult.error }, 400);
          }
          const snapshot = limitResult.useFullHistory
            ? await store.getSnapshot()
            : await store.getSnapshot({ limitPerNode: limitResult.limit });
          return jsonResponse(snapshot);
        }

        if (request.method === "GET" && url.pathname.startsWith("/api/nodes/")) {
          const nodeId = decodeURIComponent(url.pathname.replace("/api/nodes/", ""));
          const limitResult = parseLimitParam(url.searchParams.get("limit"), DEFAULT_NODE_RESULTS_LIMIT);
          if (limitResult.error) {
            return jsonResponse({ error: limitResult.error }, 400);
          }
          const status = limitResult.useFullHistory
            ? await store.getNodeStatus(nodeId)
            : await store.getNodeStatus(nodeId, { limitPerNode: limitResult.limit });
          if (!status) {
            return jsonResponse({ error: `Node ${nodeId} not found` }, 404);
          }
          return jsonResponse(status);
        }

        if (request.method === "GET" && url.pathname === "/status") {
          const accepts = request.headers.get("accept") ?? "";
          const wantsHtml = accepts.includes("text/html") && !accepts.includes("application/json");

          if (wantsHtml) {
            const html = await loadStatusHtml();
            if (!html) {
              return jsonResponse(await store.getSnapshot());
            }

          return htmlResponse(html);
          }

          const limitResult = parseLimitParam(url.searchParams.get("limit"), DEFAULT_STATUS_RESULTS_LIMIT);
          if (limitResult.error) {
            return jsonResponse({ error: limitResult.error }, 400);
          }
          const snapshot = limitResult.useFullHistory
            ? await store.getSnapshot()
            : await store.getSnapshot({ limitPerNode: limitResult.limit });
          return jsonResponse(snapshot);
        }

        if (request.method === "GET" && url.pathname.startsWith("/node/")) {
          const html = await loadNodeHtml();
          if (!html) {
            return jsonResponse({ error: "Node detail page not available" }, 404);
          }

          return htmlResponse(html);
        }

        if (request.method === "GET" && url.pathname === "/arkiv-dashboard") {
          const html = await loadArkivDashboardHtml();
          if (!html) {
            return jsonResponse({ error: "Arkiv dashboard not available" }, 404);
          }

          return htmlResponse(html);
        }

        if (request.method === "GET" && url.pathname.startsWith("/agent/")) {
          const html = await loadAgentDetailHtml();
          if (!html) {
            return jsonResponse({ error: "Agent detail page not available" }, 404);
          }
          return htmlResponse(html);
        }

        if (request.method === "GET" && url.pathname === "/sw.js") {
          const script = await loadServiceWorkerJs();
          if (!script) {
            return new Response("/* service worker unavailable */", {
              status: 404,
              headers: buildHeaders({
                "content-type": "application/javascript; charset=utf-8",
                "service-worker-allowed": "/",
              }),
            });
          }
          return new Response(script, {
            headers: buildHeaders({
              "content-type": "application/javascript; charset=utf-8",
              "cache-control": "no-cache",
              "service-worker-allowed": "/",
            }),
          });
        }

        if (request.method === "GET" && url.pathname === "/status.json") {
          const limitResult = parseLimitParam(url.searchParams.get("limit"), DEFAULT_STATUS_RESULTS_LIMIT);
          if (limitResult.error) {
            return jsonResponse({ error: limitResult.error }, 400);
          }
          const snapshot = limitResult.useFullHistory
            ? await store.getSnapshot()
            : await store.getSnapshot({ limitPerNode: limitResult.limit });
          return jsonResponse(snapshot);
        }

        if (request.method === "GET" && url.pathname === "/manifest.webmanifest") {
          const manifest = await loadManifestJson();
          if (!manifest) {
            return jsonResponse({ error: "Manifest not available" }, 404);
          }
          return new Response(manifest, {
            headers: buildHeaders({
              "content-type": "application/manifest+json; charset=utf-8",
              "cache-control": "public, max-age=3600",
            }),
          });
        }

        if (request.method === "GET" && url.pathname === "/icon.svg") {
          const icon = await loadIconSvg();
          if (!icon) {
            return new Response("<!-- icon unavailable -->", {
              status: 404,
              headers: buildHeaders({
                "content-type": "image/svg+xml; charset=utf-8",
              }),
            });
          }
          return new Response(icon, {
            headers: buildHeaders({
              "content-type": "image/svg+xml; charset=utf-8",
              "cache-control": "public, max-age=86400",
            }),
          });
        }

        if (request.method === "GET" && url.pathname.startsWith("/nodes/")) {
          const nodeId = decodeURIComponent(url.pathname.replace("/nodes/", ""));
          const limitResult = parseLimitParam(url.searchParams.get("limit"), DEFAULT_NODE_RESULTS_LIMIT);
          if (limitResult.error) {
            return jsonResponse({ error: limitResult.error }, 400);
          }
          const status = limitResult.useFullHistory
            ? await store.getNodeStatus(nodeId)
            : await store.getNodeStatus(nodeId, { limitPerNode: limitResult.limit });
          if (!status) {
            return jsonResponse({ error: `Node ${nodeId} not found` }, 404);
          }
          return jsonResponse(status);
        }

        if (request.method === "GET" && url.pathname === "/push/vapid-key") {
          if (!pushEnabled) {
            return jsonResponse({ error: "Push notifications disabled" }, 503);
          }
          return jsonResponse({ publicKey: vapidPublicKey });
        }

        if (request.method === "POST" && url.pathname === "/push/subscribe") {
          if (!pushEnabled) {
            return jsonResponse({ error: "Push notifications disabled" }, 503);
          }
          let body: unknown;
          try {
            body = await request.json();
          } catch {
            return jsonResponse({ error: "Invalid JSON payload" }, 400);
          }
          const subscription = parsePushSubscription(body);
          if (!subscription) {
            return jsonResponse({ error: "Invalid subscription" }, 400);
          }
          pushStore.upsert(subscription);
          return jsonResponse({ status: "subscribed" }, 201);
        }

        if (request.method === "POST" && url.pathname === "/push/unsubscribe") {
          if (!pushEnabled) {
            return jsonResponse({ error: "Push notifications disabled" }, 503);
          }
          let body: unknown;
          try {
            body = await request.json();
          } catch {
            return jsonResponse({ error: "Invalid JSON payload" }, 400);
          }
          const endpoint = typeof body === "object" && body !== null ? (body as { endpoint?: unknown }).endpoint : undefined;
          if (typeof endpoint !== "string" || endpoint.length === 0) {
            return jsonResponse({ error: "endpoint is required" }, 400);
          }
          pushStore.remove(endpoint);
          return jsonResponse({ status: "unsubscribed" }, 200);
        }

        return jsonResponse({ error: "Not found" }, 404);
      } catch (error) {
        console.error("Aggregator error", error);
        return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 500);
      }
    },
  });

  console.info(`Aggregator listening on http://${hostname}:${port}`);

  const originalStop = server.stop.bind(server);
  server.stop = () => {
    store.close();
    pushStore.close();
    notificationManager?.stop();
    return originalStop();
  };

  return server;
}

function ensureDirectoryExists(path: string | undefined) {
  if (!path || path === "." || path === "/") {
    return;
  }
  mkdirSync(path, { recursive: true });
}

function buildHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { ...SECURITY_HEADERS, ...extra };
}

function jsonResponse(payload: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: buildHeaders({ "content-type": "application/json", ...extraHeaders }),
  });
}

export interface SnapshotSummary {
  generatedAt: string;
  totals: {
    nodes: number;
    agents: number;
    results: number;
    successes: number;
    failures: number;
    successRate: number;
    failingNodes: number;
  };
  networks: Record<
    string,
    {
      nodes: number;
      failingNodes: number;
    }
  >;
}

function buildSnapshotSummary(snapshot: AggregatorSnapshot): SnapshotSummary {
  const agentIds = new Set<string>();
  let results = 0;
  let successes = 0;
  let failures = 0;
  let failingNodes = 0;
  const networks: SnapshotSummary["networks"] = {};

  for (const node of snapshot.nodes) {
    const networkKey = node.node.network ?? "unknown";
    if (!networks[networkKey]) {
      networks[networkKey] = { nodes: 0, failingNodes: 0 };
    }
    networks[networkKey].nodes += 1;

    const latest = node.results[0];
    if (latest) {
      agentIds.add(latest.context.agent.id);
      if (!latest.success) {
        failingNodes += 1;
        networks[networkKey].failingNodes += 1;
      }
    }

    for (const result of node.results) {
      results += 1;
      if (result.success) successes += 1;
      else failures += 1;
      agentIds.add(result.context.agent.id);
    }
  }

  const successRate = results === 0 ? 1 : successes / results;

  return {
    generatedAt: nowIso(),
    totals: {
      nodes: snapshot.nodes.length,
      agents: agentIds.size,
      results,
      successes,
      failures,
      successRate,
      failingNodes,
    },
    networks,
  };
}

async function loadStatusHtml(): Promise<string | null> {
  return STATUS_HTML;
}

async function loadNodeHtml(): Promise<string | null> {
  return NODE_HTML;
}

async function loadArkivDashboardHtml(): Promise<string | null> {
  return ARKIV_DASHBOARD_HTML;
}

async function loadArkivDashboardJs(): Promise<string | null> {
  return ARKIV_DASHBOARD_JS;
}

async function loadAgentDetailHtml(): Promise<string | null> {
  return AGENT_DETAIL_HTML;
}

async function loadServiceWorkerJs(): Promise<string | null> {
  return SERVICE_WORKER_JS;
}

async function loadManifestJson(): Promise<string | null> {
  return MANIFEST_JSON;
}

async function loadIconSvg(): Promise<string | null> {
  return ICON_SVG;
}

function htmlResponse(html: string, extraHeaders: Record<string, string> = {}) {
  return new Response(html, {
    headers: buildHeaders({ "content-type": "text/html; charset=utf-8", "cache-control": "no-cache", ...extraHeaders }),
  });
}

function parseLimitParam(value: string | null, defaultLimit: number): {
  limit?: number;
  useFullHistory: boolean;
  error?: string;
} {
  if (value === null || value.trim() === "") {
    return { limit: defaultLimit, useFullHistory: false };
  }

  const normalized = value.trim().toLowerCase();
  if (normalized === "full" || normalized === "all" || normalized === "max") {
    return { useFullHistory: true };
  }

  const parsed = Number.parseInt(normalized, 10);
  if (Number.isNaN(parsed) || parsed <= 0) {
    return { useFullHistory: false, error: "limit must be a positive integer or 'full'" };
  }

  return { limit: parsed, useFullHistory: false };
}

function parsePushSubscription(payload: unknown): PushSubscriptionRecord | null {
  if (typeof payload !== "object" || payload === null) return null;
  const body = payload as { subscription?: unknown; endpoint?: unknown; keys?: unknown };
  const source = typeof body.subscription === "object" && body.subscription !== null ? body.subscription : body;
  const endpoint = (source as { endpoint?: unknown }).endpoint;
  const keys = (source as { keys?: unknown }).keys;
  if (typeof endpoint !== "string" || endpoint.length === 0) {
    return null;
  }
  if (typeof keys !== "object" || keys === null) {
    return null;
  }
  const p256dh = (keys as { p256dh?: unknown }).p256dh;
  const auth = (keys as { auth?: unknown }).auth;
  if (typeof p256dh !== "string" || typeof auth !== "string" || p256dh.length === 0 || auth.length === 0) {
    return null;
  }
  return {
    endpoint,
    keys: {
      p256dh,
      auth,
    },
  };
}
  const arkivDiscovery = new ArkivAgentDiscovery();
