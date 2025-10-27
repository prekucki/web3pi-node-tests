import type { AgentReport } from "../common/types";
import { createAggregatorStore } from "./store";
import type { StoreFactoryOptions, AggregatorStore } from "./store";

const STATUS_HTML_URL = new URL("../../public/status.html", import.meta.url);

export interface AggregatorOptions extends StoreFactoryOptions {
  port?: number;
  hostname?: string;
  logRequests?: boolean;
}

export function startAggregator(options: AggregatorOptions = {}) {
  const port = options.port ?? Number.parseInt(process.env.PORT ?? "8080", 10);
  const hostname = options.hostname ?? "0.0.0.0";
  const store: AggregatorStore = createAggregatorStore({
    historyLimit: options.historyLimit,
    databasePath: options.databasePath,
  });

  const server = Bun.serve({
    port,
    hostname,
    fetch: async (request) => {
      const url = new URL(request.url);

      if (options.logRequests) {
        console.info(`${request.method} ${url.pathname}`);
      }

      try {
        if (request.method === "GET" && url.pathname === "/") {
          return jsonResponse({ service: "web3pi-aggregator", status: "ok" });
        }

        if (request.method === "GET" && url.pathname === "/health") {
          return jsonResponse({ status: "ok" });
        }

        if (request.method === "POST" && url.pathname === "/reports") {
          const payload = (await request.json()) as AgentReport;
          store.ingest(payload);
          return jsonResponse({ status: "accepted" }, 202);
        }

        if (request.method === "GET" && url.pathname === "/status") {
          const accepts = request.headers.get("accept") ?? "";
          const wantsHtml = accepts.includes("text/html") && !accepts.includes("application/json");

          if (wantsHtml) {
            const html = await loadStatusHtml();
            if (!html) {
              return jsonResponse(store.getSnapshot());
            }

            return new Response(html, {
              headers: {
                "content-type": "text/html; charset=utf-8",
              },
            });
          }

          return jsonResponse(store.getSnapshot());
        }

        if (request.method === "GET" && url.pathname === "/status.json") {
          return jsonResponse(store.getSnapshot());
        }

        if (request.method === "GET" && url.pathname.startsWith("/nodes/")) {
          const nodeId = decodeURIComponent(url.pathname.replace("/nodes/", ""));
          const status = store.getNodeStatus(nodeId);
          if (!status) {
            return jsonResponse({ error: `Node ${nodeId} not found` }, 404);
          }
          return jsonResponse(status);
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
    return originalStop();
  };

  return server;
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: {
      "content-type": "application/json",
    },
  });
}

async function loadStatusHtml(): Promise<string | null> {
  try {
    const file = Bun.file(STATUS_HTML_URL);
    if (!(await file.exists())) {
      return null;
    }
    return await file.text();
  } catch (error) {
    console.error("Failed to load status UI", error);
    return null;
  }
}
