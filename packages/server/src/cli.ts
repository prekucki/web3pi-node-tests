import { startAggregator } from "./server";
import type { AggregatorOptions } from "./server";

export async function runAggregatorCli(argv: string[]) {
  const options: AggregatorOptions = {};

  for (let i = 0; i < argv.length; i += 1) {
    const current = argv[i];
    if (current === undefined) {
      continue;
    }

    const arg = current;

    const takeNextValue = (errorMessage: string) => {
      const value = argv[++i];
      if (value === undefined) {
        throw new Error(errorMessage);
      }
      return value;
    };

    const parseInlineValue = (errorMessage: string) => {
      const [, value] = arg.split("=", 2);
      if (!value) {
        throw new Error(errorMessage);
      }
      return value;
    };

    switch (true) {
      case arg === "--help":
      case arg === "-h": {
        printUsage();
        return;
      }
      case arg === "--port": {
        const value = takeNextValue("--port requires a value");
        options.port = Number.parseInt(value, 10);
        if (Number.isNaN(options.port)) throw new Error("--port must be an integer");
        break;
      }
      case arg.startsWith("--port="): {
        const value = parseInlineValue("--port requires a value");
        options.port = Number.parseInt(value, 10);
        if (Number.isNaN(options.port)) throw new Error("--port must be an integer");
        break;
      }
      case arg === "--host":
      case arg === "--hostname": {
        const value = takeNextValue("--host requires a value");
        options.hostname = value;
        break;
      }
      case arg.startsWith("--host="): {
        options.hostname = parseInlineValue("--host requires a value");
        break;
      }
      case arg.startsWith("--hostname="): {
        options.hostname = parseInlineValue("--hostname requires a value");
        break;
      }
      case arg === "--history-limit": {
        const value = takeNextValue("--history-limit requires a value");
        options.historyLimit = Number.parseInt(value, 10);
        if (Number.isNaN(options.historyLimit)) throw new Error("--history-limit must be an integer");
        break;
      }
      case arg.startsWith("--history-limit="): {
        const value = parseInlineValue("--history-limit requires a value");
        options.historyLimit = Number.parseInt(value, 10);
        if (Number.isNaN(options.historyLimit)) throw new Error("--history-limit must be an integer");
        break;
      }
      case arg === "--db":
      case arg === "--database": {
        const value = takeNextValue("--database requires a path");
        options.databasePath = value;
        break;
      }
      case arg.startsWith("--db="): {
        options.databasePath = parseInlineValue("--database requires a path");
        break;
      }
      case arg.startsWith("--database="): {
        options.databasePath = parseInlineValue("--database requires a path");
        break;
      }
      case arg === "--log": {
        options.logRequests = true;
        break;
      }
      default: {
        throw new Error(`Unknown argument: ${arg}`);
      }
    }
  }

  const server = startAggregator(options);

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
  console.log(`Usage: bun run index.ts server [options]

Options:
  --port <port>           Port to listen on (default 8080)
  --host <host>           Hostname to bind to (default 0.0.0.0)
  --history-limit <n>     Max results to retain per node (default 5000)
  --db <path>             Persist reports in SQLite at the provided path (defaults to ./data/aggregator.sqlite)
  --log                   Log each incoming request
  --help                  Show this message

Environment:
  AGGREGATOR_DB_PATH     Override the default SQLite database location
`);
}
