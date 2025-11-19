#!/usr/bin/env node

import { runAggregatorCli } from "./cli";

async function main() {
  const args = process.argv.slice(2);

  console.info("Web3Pi Aggregator - Standalone Binary");

  try {
    await runAggregatorCli(args);
  } catch (error) {
    console.error("Aggregator failed:", error);
    process.exitCode = 1;
  }
}

process.on("uncaughtException", (error) => {
  console.error("Uncaught Exception:", error);
  process.exit(1);
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled Rejection at:", promise, "reason:", reason);
  process.exit(1);
});

await main();
