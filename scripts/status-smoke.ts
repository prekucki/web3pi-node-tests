import { startAggregator } from "../src/server/server";

async function main() {
  const server = startAggregator({ port: 0 });
  const address = `http://127.0.0.1:${server.port}`;

  const statusJsonRes = await fetch(`${address}/status.json`);
  const statusJson = (await statusJsonRes.json()) as Record<string, unknown>;

  const statusHtmlRes = await fetch(`${address}/status`, {
    headers: { Accept: "text/html" },
  });
  const statusHtml = await statusHtmlRes.text();

  console.log("status.json keys:", Object.keys(statusJson));
  console.log("status html length:", statusHtml.length);

  server.stop();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
