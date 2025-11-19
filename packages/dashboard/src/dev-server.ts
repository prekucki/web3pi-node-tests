#!/usr/bin/env bun

import { mkdirSync, existsSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";

type BuildOutputs = Awaited<ReturnType<typeof Bun.build>>["outputs"];

const ROOT_DIR = fileURLToPath(new URL("..", import.meta.url));
const PUBLIC_DIR = join(ROOT_DIR, "public");
const DIST_DIR = join(ROOT_DIR, "dist");
const DIST_ASSETS_DIR = join(DIST_DIR, "assets");
const TEMPLATE_PATH = join(ROOT_DIR, "src", "arkiv-dashboard.html");
const PUBLIC_HTML_PATH = join(PUBLIC_DIR, "arkiv-dashboard.html");
const PORT = Number(process.env.DASHBOARD_PORT ?? process.env.PORT ?? 5173);
const API_TARGET = process.env.DASHBOARD_API_URL ?? process.env.API_URL ?? "http://127.0.0.1:8080";

function ensureDir(path: string) {
  if (!existsSync(path)) {
    mkdirSync(path, { recursive: true });
  }
}

async function syncHtmlTemplate() {
  const template = await Bun.file(TEMPLATE_PATH).text();
  await Bun.write(PUBLIC_HTML_PATH, template);
  ensureDir(DIST_DIR);
  await Bun.write(join(DIST_DIR, "arkiv-dashboard.html"), template);
}

async function copyOutputsToDist(outputs: BuildOutputs) {
  ensureDir(DIST_ASSETS_DIR);
  for (const artifact of outputs) {
    const filename = artifact.path?.split("/").pop();
    if (!filename) continue;
    const buffer = await artifact.arrayBuffer();
    await Bun.write(join(DIST_ASSETS_DIR, filename), buffer);
  }
}

const build = await Bun.build({
  entrypoints: ["./src/arkiv-dashboard.ts"],
  target: "browser",
  format: "esm",
  minify: false,
  sourcemap: "inline",
  outdir: "./public/assets",
  splitting: false,
  watch: {
    onRebuild(result) {
      if (!result.success) {
        console.error("⚠️  Dashboard rebuild failed:");
        for (const log of result.logs) {
          if (log.kind === "error") {
            console.error(log.message);
          }
        }
        return;
      }
      syncHtmlTemplate()
        .then(() => copyOutputsToDist(result.outputs))
        .then(() => console.info(`✓ Dashboard updated (${new Date().toLocaleTimeString()})`))
        .catch((error) => {
          console.error("Failed to update dashboard assets:", error);
        });
    },
  },
});

if (!build.success) {
  console.error("❌ Initial dashboard build failed:");
  for (const log of build.logs) {
    console.error(log.message);
  }
  process.exit(1);
}

await syncHtmlTemplate();
await copyOutputsToDist(build.outputs);
console.info(`✓ Dashboard updated (${new Date().toLocaleTimeString()})`);

const STATUS_HTML_PATH = join(PUBLIC_DIR, "status.html");
const NODE_HTML_PATH = join(PUBLIC_DIR, "node.html");

const server = Bun.serve({
  port: PORT,
  async fetch(request) {
    const url = new URL(request.url);
    if (
      url.pathname.startsWith("/api/") ||
      url.pathname.startsWith("/reports") ||
      url.pathname.startsWith("/nodes/") ||
      url.pathname === "/status.json" ||
      url.pathname === "/health" ||
      url.pathname.startsWith("/push/")
    ) {
      return proxyToAggregator(request);
    }
    if (url.pathname === "/" || url.pathname === "/arkiv-dashboard" || url.pathname === "/arkiv-dashboard.html") {
      return new Response(Bun.file(PUBLIC_HTML_PATH), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }

    if (url.pathname === "/status" || url.pathname === "/status.html") {
      return new Response(Bun.file(STATUS_HTML_PATH), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }

    if (url.pathname === "/node" || url.pathname === "/node.html" || url.pathname.startsWith("/node/")) {
      return new Response(Bun.file(NODE_HTML_PATH), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }

    const relativePath = url.pathname.replace(/^\/+/, "");
    if (relativePath.length > 0) {
      const staticPath = join(PUBLIC_DIR, relativePath);
      const file = Bun.file(staticPath);
      if (await file.exists()) {
        const contentType =
          url.pathname.endsWith(".js")
            ? "application/javascript"
            : url.pathname.endsWith(".css")
              ? "text/css; charset=utf-8"
              : undefined;
        return new Response(file, contentType ? { headers: { "content-type": contentType } } : undefined);
      }
    }

    return new Response("Not Found", { status: 404 });
  },
  development: {
    hmr: true,
    watch: ["./public"],
  },
});

console.info(`🚀 Dashboard dev server running at http://localhost:${server.port}`);
console.info("   Watching src/* for changes...");
console.info(`   API proxy: ${API_TARGET}`);

process.on("SIGINT", () => server.stop());
process.on("SIGTERM", () => server.stop());

async function proxyToAggregator(request: Request) {
  const targetOrigin = new URL(API_TARGET);
  const targetUrl = new URL(request.url);
  targetUrl.protocol = targetOrigin.protocol;
  targetUrl.host = targetOrigin.host;
  const proxied = await fetch(new Request(targetUrl.toString(), request));
  const headers = new Headers(proxied.headers);
  headers.set("access-control-allow-origin", "*");
  return new Response(proxied.body, {
    status: proxied.status,
    statusText: proxied.statusText,
    headers,
  });
}
