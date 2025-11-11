const FALLBACK_TITLE = "web3pi Alert";
const STATIC_CACHE = "web3pi-static-v1";
const STATUS_CACHE = "web3pi-status-v1";
const PRECACHE_URLS = ["/", "/status", "/manifest.webmanifest", "/icon.svg"];
const OFFLINE_HTML = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>web3pi (offline)</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      body {
        margin: 0;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        background: #0b1220;
        color: #f8fafc;
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 100vh;
        text-align: center;
        padding: 24px;
      }
      .card {
        background: rgba(15, 23, 42, 0.7);
        border: 1px solid rgba(148, 163, 184, 0.2);
        border-radius: 16px;
        padding: 32px;
        max-width: 420px;
      }
      h1 {
        margin-top: 0;
        font-size: 24px;
      }
      p {
        margin-bottom: 0;
        color: rgba(226, 232, 240, 0.8);
      }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>Offline</h1>
      <p>The latest dashboard data is unavailable right now. Reconnect to refresh.</p>
    </div>
  </body>
</html>`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(STATIC_CACHE);
        await cache.addAll(PRECACHE_URLS);
      } catch (error) {
        console.warn("Pre-cache failed", error);
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== STATIC_CACHE && key !== STATUS_CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate" || (request.headers.get("accept") ?? "").includes("text/html")) {
    event.respondWith(handleNavigationRequest(request));
    return;
  }

  if (url.pathname === "/status.json") {
    event.respondWith(handleStatusRequest(request));
    return;
  }

  if (PRECACHE_URLS.includes(url.pathname)) {
    event.respondWith(cacheFirst(request));
  }
});

self.addEventListener("push", (event) => {
  if (!event.data) {
    event.waitUntil(showNotification({ title: FALLBACK_TITLE, body: "New update available." }));
    return;
  }

  let payload;
  try {
    payload = event.data.json();
  } catch (_error) {
    payload = { title: FALLBACK_TITLE, body: event.data.text() };
  }

  event.waitUntil(showNotification(payload));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const targetUrl = event.notification?.data?.url ?? "/status";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          if (client.url.includes(targetUrl) || targetUrl === "/status") {
            client.focus();
            return;
          }
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    self.registration.pushManager
      .subscribe(event.oldSubscription?.options ?? undefined)
      .then((subscription) => fetch("/push/subscribe", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({ subscription }),
      }))
      .catch((error) => {
        console.error("Failed to resubscribe for push notifications", error);
      }),
  );
});

async function handleNavigationRequest(request) {
  try {
    const response = await fetch(request);
    const cache = await caches.open(STATIC_CACHE);
    cache.put(request, response.clone());
    if (request.url.endsWith("/")) {
      cache.put(new Request("/"), response.clone());
    }
    return response;
  } catch (error) {
    const cache = await caches.open(STATIC_CACHE);
    const cached =
      (await cache.match(request)) ||
      (await cache.match("/status")) ||
      (await cache.match("/"));
    if (cached) {
      return cached;
    }
    return new Response(OFFLINE_HTML, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
}

async function handleStatusRequest(request) {
  const cache = await caches.open(STATUS_CACHE);
  try {
    const response = await fetch(request);
    cache.put(new Request("/status.json"), response.clone());
    cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = (await cache.match(request)) ?? (await cache.match("/status.json"));
    if (cached) {
      return cached;
    }
    return new Response(JSON.stringify({ nodes: [] }), {
      status: 503,
      headers: {
        "content-type": "application/json",
      },
    });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }
  const response = await fetch(request);
  cache.put(request, response.clone());
  return response;
}

function showNotification(payload) {
  const title = typeof payload?.title === "string" ? payload.title : FALLBACK_TITLE;
  const body = typeof payload?.body === "string" ? payload.body : "New update available.";
  const tag = typeof payload?.tag === "string" ? payload.tag : undefined;
  const data = typeof payload?.data === "object" && payload.data ? payload.data : undefined;

  return self.registration.showNotification(title, {
    body,
    tag,
    data,
    timestamp: Date.now(),
  });
}
