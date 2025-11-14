import { runAgentCli } from "./src/agent/cli";
import { runAggregatorCli } from "./src/server/cli";
import { runLoadAgentCli } from "./src/load/agent-cli";
import { runLoadServerCli } from "./src/load/server-cli";
import { runLoadStartCli } from "./src/load/run-cli";
import { runDiscoverCli } from "./src/tools/discover-cli";

async function main() {
  const [, , command, ...args] = Bun.argv;

  switch (command) {
    case "agent":
      await runAgentCli(args);
      break;
    case "server":
      await runAggregatorCli(args);
      break;
    case "load-agent":
      await runLoadAgentCli(args);
      break;
    case "load-server":
      await runLoadServerCli(args);
      break;
    case "load-run":
      await runLoadStartCli(args);
      break;
    case "discover":
      await runDiscoverCli(args);
      break;
    case "help":
    case undefined:
      printUsage();
      break;
    default:
      console.error(`Unknown command: ${command}`);
      printUsage();
      process.exitCode = 1;
  }
}

function printUsage() {
  console.log(`Usage: bun run index.ts <command> [options]
Commands:
  agent        Run a test agent that probes RPC nodes
  server       Run the aggregation service to collect reports
  load-agent   Run a load-testing agent that executes scenarios on demand
  load-server  Run the load-test orchestrator server
  load-run     Trigger a load-test run via the orchestrator HTTP API
  discover     Discover agents that have reported to Arkiv network
  help         Show this message
`);
}

await main();
