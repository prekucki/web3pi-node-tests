import { mkdir } from "node:fs/promises";
import { resolve as resolvePath, join as joinPath } from "node:path";

import type { ScenarioRunResult } from "./types";

interface RunCliOptions {
  serverUrl?: string;
  scenarioPath?: string;
  nodeId?: string;
  wait?: boolean;
  pollIntervalMs: number;
  timeoutSeconds?: number;
  outputDir?: string;
}

export async function runLoadStartCli(argv: string[]) {
  const options: RunCliOptions = {
    pollIntervalMs: 2_000,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;

    const takeValue = (flag: string) => {
      const value = argv[++i];
      if (!value) throw new Error(`${flag} requires a value`);
      return value;
    };

    const parseInline = (flag: string) => {
      const [, value] = arg.split("=", 2);
      if (!value) throw new Error(`${flag} requires a value`);
      return value;
    };

    switch (true) {
      case arg === "--help":
      case arg === "-h": {
        printUsage();
        return;
      }
      case arg === "--server": {
        options.serverUrl = takeValue("--server");
        break;
      }
      case arg.startsWith("--server="): {
        options.serverUrl = parseInline("--server");
        break;
      }
      case arg === "--scenario": {
        options.scenarioPath = takeValue("--scenario");
        break;
      }
      case arg.startsWith("--scenario="): {
        options.scenarioPath = parseInline("--scenario");
        break;
      }
      case arg === "--node": {
        options.nodeId = takeValue("--node");
        break;
      }
      case arg.startsWith("--node="): {
        options.nodeId = parseInline("--node");
        break;
      }
      case arg === "--wait": {
        options.wait = true;
        break;
      }
      case arg === "--out": {
        options.outputDir = takeValue("--out");
        break;
      }
      case arg.startsWith("--out="): {
        options.outputDir = parseInline("--out");
        break;
      }
      case arg === "--poll-interval": {
        const value = takeValue("--poll-interval");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed) || parsed < 500) {
          throw new Error("--poll-interval must be an integer >= 500");
        }
        options.pollIntervalMs = parsed;
        break;
      }
      case arg.startsWith("--poll-interval="): {
        const value = parseInline("--poll-interval");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed) || parsed < 500) {
          throw new Error("--poll-interval must be an integer >= 500");
        }
        options.pollIntervalMs = parsed;
        break;
      }
      case arg === "--timeout": {
        const value = takeValue("--timeout");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed) || parsed <= 0) {
          throw new Error("--timeout must be a positive integer (seconds)");
        }
        options.timeoutSeconds = parsed;
        break;
      }
      case arg.startsWith("--timeout="): {
        const value = parseInline("--timeout");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed) || parsed <= 0) {
          throw new Error("--timeout must be a positive integer (seconds)");
        }
        options.timeoutSeconds = parsed;
        break;
      }
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!options.serverUrl || !options.scenarioPath || !options.nodeId) {
    printUsage();
    throw new Error("Missing required --server, --scenario, or --node option");
  }

  const runId = await startRun(options.serverUrl, options.scenarioPath, options.nodeId);
  console.log(`Triggered load run ${runId}`);

  if (!options.wait) {
    return;
  }

  const deadline = options.timeoutSeconds ? Date.now() + options.timeoutSeconds * 1000 : undefined;
  while (true) {
    if (deadline && Date.now() > deadline) {
      throw new Error(`Timed out waiting for run ${runId}`);
    }

    const result = await fetchResult(options.serverUrl, runId);
    if (result) {
      console.log(JSON.stringify(result, null, 2));
      if (options.outputDir) {
        await writeResultToFile(options.outputDir, runId, result);
      }
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, options.pollIntervalMs));
  }
}

async function startRun(serverUrl: string, scenarioPath: string, nodeId: string): Promise<string> {
  const response = await fetch(new URL("/load/tests", serverUrl).toString(), {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify({ scenarioPath, nodeId }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Failed to start run: HTTP ${response.status} ${text}`);
  }

  const json = (await response.json()) as { runId?: string };
  if (!json.runId) {
    throw new Error("Server did not return a runId");
  }
  return json.runId;
}

async function fetchResult(serverUrl: string, runId: string): Promise<ScenarioRunResult | null> {
  const response = await fetch(new URL(`/load/results/${encodeURIComponent(runId)}`, serverUrl).toString());
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Failed to fetch result: HTTP ${response.status} ${text}`);
  }
  return (await response.json()) as ScenarioRunResult;
}

function printUsage() {
  console.log(`Usage: bun run index.ts load-run --server <http-url> --scenario <path> --node <id> [options]

Options:
  --wait                  Poll for the run to finish and print the result
  --out <dir>             When used with --wait, write JSON result to <dir>/<runId>.json
  --poll-interval <ms>    Polling interval when --wait is set (default 2000)
  --timeout <seconds>     Abort waiting after the given number of seconds
  --help                  Show this message
`);
}
async function writeResultToFile(directory: string, runId: string, result: ScenarioRunResult) {
  const dirPath = resolvePath(directory);
  await mkdir(dirPath, { recursive: true });
  const filePath = joinPath(dirPath, `${runId}.json`);
  await Bun.write(filePath, JSON.stringify(result, null, 2));
  console.log(`Saved run ${runId} to ${filePath}`);
}
