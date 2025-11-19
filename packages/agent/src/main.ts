#!/usr/bin/env node

// Standalone agent entry point for compiled binary
// This replaces runtime environment variable access with build-time configuration

import { runAgentCli } from "./cli";

async function main() {
  const args = process.argv.slice(2);

  console.info("Web3Pi Agent - Standalone Binary");
  console.info("Built with Arkiv integration");

  try {
    await runAgentCli(args);
  } catch (error) {
    console.error("Agent failed:", error);
    process.exitCode = 1;
  }
}

// Handle uncaught errors
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

await main();