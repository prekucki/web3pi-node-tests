import { startAggregator } from "@web3pi/server";

async function main() {
  const server = startAggregator({ port: 0 });
  const address = `http://127.0.0.1:${server.port}`;

  const apiNodesRes = await fetch(`${address}/api/nodes`);
  const apiNodes = (await apiNodesRes.json()) as Record<string, unknown>;

  const statusHtmlRes = await fetch(`${address}/status`, {
    headers: { Accept: "text/html" },
  });
  const statusHtml = await statusHtmlRes.text();

  const summaryRes = await fetch(`${address}/api/summary`);
  const summary = (await summaryRes.json()) as Record<string, unknown>;

  console.log("api nodes keys:", Object.keys(apiNodes));
  console.log("status html length:", statusHtml.length);
  console.log("summary keys:", Object.keys(summary));

  server.stop();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
