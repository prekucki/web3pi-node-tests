import { runAgentCli } from "./src/agent/cli";
import { runAggregatorCli } from "./src/server/cli";

async function main() {
  const [, , command, ...args] = Bun.argv;

  switch (command) {
    case "agent":
      await runAgentCli(args);
      break;
    case "server":
      await runAggregatorCli(args);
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
  agent   Run a test agent that probes RPC nodes
  server  Run the aggregator server to collect reports
  help    Show this message
`);
}

await main();
