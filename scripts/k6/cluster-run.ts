import { $ } from "bun";
import { join } from "node:path";

interface NodeConfig {
  id: string;
  url: string;
  labels?: Record<string, string>;
}

interface RootConfig {
  nodes: NodeConfig[];
}

async function main() {
  const configPath = process.env.CONFIG_PATH ?? "examples/geth.rpc.nodes.json";
  const k6Script = process.env.K6_SCRIPT ?? "scripts/k6/ethereum-basics.js";
  const stages = process.env.K6_STAGES;
  const baseTags = parseTags(process.env.K6_EXTRA_TAGS ?? "");
  const dryRun = process.env.DRY_RUN === "1";
  const concurrency = Number.parseInt(process.env.PARALLEL ?? "2", 10);

  const config = (await Bun.file(configPath).json()) as RootConfig;
  if (!config.nodes || config.nodes.length === 0) {
    throw new Error(`No nodes found in ${configPath}`);
  }

  console.log(`Loaded ${config.nodes.length} nodes from ${configPath}`);

  const queue = [...config.nodes];
  const active: Promise<void>[] = [];

  const runNode = async (node: NodeConfig) => {
  const envOverrides: Record<string, string> = {
    TARGET_URL: node.url,
    NODE_ID: node.id,
    EXTRA_TAGS: buildTagString(baseTags, node.labels),
  };

  const useCloud = process.env.K6_RUNNER === "cloud";
  const commandDescription = useCloud ? `k6 cloud run ${k6Script}` : `k6 run ${k6Script}`;

  console.log(`\n=== Running ${commandDescription} for ${node.id} ===`);
  const stageArgs = stages ? buildStageArgs(stages) : [];
  console.log(`   TARGET_URL=${node.url} NODE_ID=${node.id} EXTRA_TAGS=${envOverrides.EXTRA_TAGS ?? ""}`);
  if (stageArgs.length > 0) {
    const stageValues = stageArgs.filter((_, idx) => idx % 2 === 1);
    console.log(`   --stage ${stageValues.join(" | ")}`);
  }

  if (dryRun) {
    console.log("   Dry run enabled, skipping execution.");
    return;
  }

  const envArgs = buildCloudEnvArgs(envOverrides);
  const args = useCloud
    ? ["cloud", "run", ...envArgs, ...stageArgs, k6Script]
    : ["run", ...stageArgs, k6Script];

  const k6Binary = resolveK6Binary();
  if (!k6Binary) {
    console.error("k6 executable not found. Set K6_BIN or ensure k6 is on PATH.");
    return;
  }

  try {
    const childEnv = { ...process.env } as Record<string, string>;
    delete childEnv.K6_STAGES;
    delete childEnv.STAGES;
    for (const [key, value] of Object.entries(envOverrides)) {
      childEnv[key] = value;
    }

    const proc = Bun.spawn([k6Binary, ...args], {
      cwd: join(process.cwd()),
      stdout: "inherit",
      stderr: "inherit",
      env: childEnv,
    });
    const exitCode = await proc.exited;
    if (exitCode !== 0) {
      console.error(`k6 run failed for ${node.id} with exit code ${exitCode}`);
    }
  } catch (error) {
    console.error(`k6 run failed for ${node.id}`, error);
  }
};

  while (queue.length > 0 || active.length > 0) {
    while (queue.length > 0 && active.length < concurrency) {
      const node = queue.shift()!;
      const promise = runNode(node).finally(() => {
        const index = active.indexOf(promise);
        if (index >= 0) active.splice(index, 1);
      });
      active.push(promise);
    }
    if (active.length > 0) {
      await Promise.race(active);
    }
  }

  console.log("\nAll k6 runs completed.");
}

function parseTags(raw: string) {
  const tags: Record<string, string> = {};
  for (const pair of raw.split(",")) {
    const trimmed = pair.trim();
    if (!trimmed) continue;
    const [key, value] = trimmed.split("=", 2);
    if (key && value) {
      tags[key.trim()] = value.trim();
    }
  }
  return tags;
}

function buildTagString(base: Record<string, string>, labels?: Record<string, string>) {
  const entries = new Map<string, string>(Object.entries(base));
  if (labels) {
    for (const [key, value] of Object.entries(labels)) {
      entries.set(key, value);
    }
  }
  return Array.from(entries.entries())
    .map(([key, value]) => `${key}=${value}`)
    .join(",");
}

function resolveK6Binary() {
  if (process.env.K6_BIN) {
    return process.env.K6_BIN;
  }
  const resolved = Bun.which("k6");
  return resolved ?? null;
}

function buildCloudEnvArgs(env: Record<string, string | undefined>) {
  const keys = [
    "TARGET_URL",
    "NODE_ID",
    "EXTRA_TAGS",
    "LATENCY_THRESHOLD_MS",
    "REQUEST_TIMEOUT_MS",
    "PAUSE_BETWEEN_STEPS_MS",
  ];
  return keys
    .map((key) => [key, env[key]] as const)
    .filter(([, value]) => typeof value === "string" && value.length > 0)
    .flatMap(([key, value]) => ["--env", `${key}=${value}`]);
}

function buildStageArgs(raw: string) {
  const segments = raw.split(",").map((segment) => segment.trim()).filter(Boolean);
  const args: string[] = [];
  segments
    .map((segment) => {
      const [vus, seconds] = segment.split(":", 2);
      const target = Number.parseInt(vus, 10);
      const duration = Number.parseInt(seconds ?? "60", 10);
      if (Number.isNaN(target) || Number.isNaN(duration)) {
        throw new Error(`Invalid STAGES segment '${segment}'. Expected format VUS:seconds`);
      }
      return `${duration}s:${target}`;
    })
    .forEach((stage) => {
      args.push("--stage", stage);
    });
  return args;
}

await main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
