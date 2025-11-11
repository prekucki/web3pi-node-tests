import { runLoadAgent } from "./agent";

interface AgentCliOptions {
  serverUrl?: string;
  agentId?: string;
  maxConcurrency?: number;
  tags: Record<string, string>;
}

export async function runLoadAgentCli(argv: string[]) {
  const options: AgentCliOptions = {
    tags: {},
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
      case arg === "--id":
      case arg === "--agent-id": {
        options.agentId = takeValue("--id");
        break;
      }
      case arg.startsWith("--id="):
      case arg.startsWith("--agent-id="): {
        options.agentId = parseInline("--id");
        break;
      }
      case arg === "--max-concurrency": {
        const value = takeValue("--max-concurrency");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed) || parsed < 1) {
          throw new Error("--max-concurrency must be a positive integer");
        }
        options.maxConcurrency = parsed;
        break;
      }
      case arg.startsWith("--max-concurrency="): {
        const value = parseInline("--max-concurrency");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed) || parsed < 1) {
          throw new Error("--max-concurrency must be a positive integer");
        }
        options.maxConcurrency = parsed;
        break;
      }
      case arg === "--tag": {
        const value = takeValue("--tag");
        applyTag(options.tags, value);
        break;
      }
      case arg.startsWith("--tag="): {
        const value = parseInline("--tag");
        applyTag(options.tags, value);
        break;
      }
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!options.serverUrl || !options.agentId) {
    printUsage();
    throw new Error("Missing required --server and --id options");
  }

  await runLoadAgent({
    agentId: options.agentId,
    serverUrl: options.serverUrl,
    maxConcurrency: options.maxConcurrency ?? 10,
    tags: options.tags,
  });
}

function applyTag(target: Record<string, string>, value: string) {
  const [key, ...rest] = value.split("=");
  if (!key || rest.length === 0) {
    throw new Error("--tag expects key=value");
  }
  target[key] = rest.join("=");
}

function printUsage() {
  console.log(`Usage: bun run index.ts load-agent --server <ws-url> --id <agent-id> [options]

Options:
  --server <ws-url>           WebSocket URL of the load-test server (required)
  --id <agent-id>             Unique identifier for this agent (required)
  --max-concurrency <n>       Max concurrent scenario clients this agent can run (default 10)
  --tag key=value             Attach tag metadata to the agent (repeatable)
  --help                      Show this message
`);
}
