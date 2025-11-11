import { startLoadServer } from "./server";

interface ServerCliOptions {
  configPath?: string;
  port?: number;
  hostname?: string;
  scenarioRoot?: string;
}

export async function runLoadServerCli(argv: string[]) {
  const options: ServerCliOptions = {};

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
      case arg === "--config": {
        options.configPath = takeValue("--config");
        break;
      }
      case arg.startsWith("--config="): {
        options.configPath = parseInline("--config");
        break;
      }
      case arg === "--port": {
        const value = takeValue("--port");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed)) throw new Error("--port must be an integer");
        options.port = parsed;
        break;
      }
      case arg.startsWith("--port="): {
        const value = parseInline("--port");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed)) throw new Error("--port must be an integer");
        options.port = parsed;
        break;
      }
      case arg === "--host":
      case arg === "--hostname": {
        options.hostname = takeValue("--host");
        break;
      }
      case arg.startsWith("--host="):
      case arg.startsWith("--hostname="): {
        options.hostname = parseInline("--host");
        break;
      }
      case arg === "--scenario-root": {
        options.scenarioRoot = takeValue("--scenario-root");
        break;
      }
      case arg.startsWith("--scenario-root="): {
        options.scenarioRoot = parseInline("--scenario-root");
        break;
      }
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!options.configPath) {
    printUsage();
    throw new Error("Missing required --config option");
  }

  const server = await startLoadServer({
    configPath: options.configPath,
    port: options.port,
    hostname: options.hostname,
    scenarioRoot: options.scenarioRoot,
  });

  await new Promise<void>((resolve) => {
    const shutdown = () => {
      server.stop();
      resolve();
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  });
}

function printUsage() {
  console.log(`Usage: bun run index.ts load-server --config <path> [options]

Options:
  --config <path>        Path to JSON config with the nodes to test (required)
  --port <port>          Port to listen on (default 9090)
  --host <host>          Hostname to bind to (default 0.0.0.0)
  --scenario-root <dir>  Directory containing scenario YAML files (default ./scenarios)
  --help                 Show this message
`);
}
