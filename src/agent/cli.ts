import { runAgent } from "./agent";
import type { AgentRunOptions } from "./agent";
import type { PerformanceRequestConfig } from "../common/config";
import { getArkivPrivateKey, getArkivEntityExpiration } from "../config/arkiv-build";

export async function runAgentCli(argv: string[]) {
  const options: AgentRunOptions = {
    configPath: "",
  };

  const tags: Record<string, string> = {};
  const performanceRequest: PerformanceRequestConfig = {};
  let performanceRequestOverride = false;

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

    const enablePerformance = () => {
      performanceRequestOverride = true;
      if (options.includePerformance !== false) {
        options.includePerformance = true;
      }
    };

    switch (true) {
      case arg === "--help":
      case arg === "-h": {
        printUsage();
        return;
      }
      case arg === "--config": {
        const value = takeNextValue("--config requires a value");
        options.configPath = value;
        break;
      }
      case arg.startsWith("--config="): {
        options.configPath = parseInlineValue("--config requires a value");
        break;
      }
      case arg === "--aggregator": {
        const value = takeNextValue("--aggregator requires a value");
        options.aggregatorUrl = value;
        break;
      }
      case arg.startsWith("--aggregator="): {
        options.aggregatorUrl = parseInlineValue("--aggregator requires a value");
        break;
      }
      case arg === "--interval": {
        const value = takeNextValue("--interval requires a value");
        options.intervalSeconds = Number.parseFloat(value);
        if (Number.isNaN(options.intervalSeconds)) {
          throw new Error("--interval must be a number");
        }
        options.once = false;
        break;
      }
      case arg.startsWith("--interval="): {
        const value = parseInlineValue("--interval requires a value");
        options.intervalSeconds = Number.parseFloat(value);
        if (Number.isNaN(options.intervalSeconds)) {
          throw new Error("--interval must be a number");
        }
        options.once = false;
        break;
      }
      case arg === "--once": {
        options.once = true;
        break;
      }
      case arg === "--loop": {
        options.once = false;
        if (!options.intervalSeconds) {
          options.intervalSeconds = 60;
        }
        break;
      }
      case arg === "--performance": {
        options.includePerformance = true;
        break;
      }
      case arg === "--no-performance": {
        options.includePerformance = false;
        break;
      }
      case arg === "--performance-iterations": {
        const value = takeNextValue("--performance-iterations requires a value");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed)) {
          throw new Error("--performance-iterations must be an integer");
        }
        options.performanceIterations = parsed;
        options.includePerformance = true;
        break;
      }
      case arg.startsWith("--performance-iterations="): {
        const value = parseInlineValue("--performance-iterations requires a value");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed)) {
          throw new Error("--performance-iterations must be an integer");
        }
        options.performanceIterations = parsed;
        options.includePerformance = true;
        break;
      }
      case arg === "--performance-method": {
        const value = takeNextValue("--performance-method requires a value");
        performanceRequest.method = value;
        enablePerformance();
        break;
      }
      case arg.startsWith("--performance-method="): {
        const value = parseInlineValue("--performance-method requires a value");
        performanceRequest.method = value;
        enablePerformance();
        break;
      }
      case arg === "--performance-label": {
        const value = takeNextValue("--performance-label requires a value");
        performanceRequest.label = value;
        enablePerformance();
        break;
      }
      case arg.startsWith("--performance-label="): {
        const value = parseInlineValue("--performance-label requires a value");
        performanceRequest.label = value;
        enablePerformance();
        break;
      }
      case arg === "--performance-payload": {
        const value = takeNextValue("--performance-payload requires a value");
        performanceRequest.payloadPath = value;
        enablePerformance();
        break;
      }
      case arg.startsWith("--performance-payload="): {
        const value = parseInlineValue("--performance-payload requires a value");
        performanceRequest.payloadPath = value;
        enablePerformance();
        break;
      }
      case arg === "--dry-run": {
        options.dryRun = true;
        break;
      }
      case arg.startsWith("--tag="): {
        const value = parseInlineValue("--tag requires value in key=value format");
        applyTag(tags, value);
        break;
      }
      case arg === "--tag": {
        const value = takeNextValue("--tag requires value in key=value format");
        applyTag(tags, value);
        break;
      }
      case arg === "--max-concurrency": {
        const value = takeNextValue("--max-concurrency requires a value");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed) || parsed < 1) {
          throw new Error("--max-concurrency must be a positive integer");
        }
        options.maxConcurrency = parsed;
        break;
      }
      case arg.startsWith("--max-concurrency="): {
        const value = parseInlineValue("--max-concurrency requires a value");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed) || parsed < 1) {
          throw new Error("--max-concurrency must be a positive integer");
        }
        options.maxConcurrency = parsed;
        break;
      }
      case arg === "--arkiv": {
        options.useArkiv = true;
        break;
      }
      case arg === "--arkiv-private-key": {
        const value = takeNextValue("--arkiv-private-key requires a value");
        options.arkivPrivateKey = value;
        options.useArkiv = true;
        break;
      }
      case arg.startsWith("--arkiv-private-key="): {
        options.arkivPrivateKey = parseInlineValue("--arkiv-private-key requires a value");
        options.useArkiv = true;
        break;
      }
      case arg === "--arkiv-rpc-url": {
        const value = takeNextValue("--arkiv-rpc-url requires a value");
        options.arkivRpcUrl = value;
        options.useArkiv = true;
        break;
      }
      case arg.startsWith("--arkiv-rpc-url="): {
        options.arkivRpcUrl = parseInlineValue("--arkiv-rpc-url requires a value");
        options.useArkiv = true;
        break;
      }
      case arg === "--arkiv-expiration": {
        const value = takeNextValue("--arkiv-expiration requires a value");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed) || parsed < 1) {
          throw new Error("--arkiv-expiration must be a positive integer (seconds)");
        }
        options.arkivEntityExpiration = parsed;
        break;
      }
      case arg.startsWith("--arkiv-expiration="): {
        const value = parseInlineValue("--arkiv-expiration requires a value");
        const parsed = Number.parseInt(value, 10);
        if (Number.isNaN(parsed) || parsed < 1) {
          throw new Error("--arkiv-expiration must be a positive integer (seconds)");
        }
        options.arkivEntityExpiration = parsed;
        break;
      }
      default: {
        throw new Error(`Unknown argument: ${arg}`);
      }
    }
  }

  if (!options.configPath) {
    printUsage();
    throw new Error("Missing --config option");
  }

  if (Object.keys(tags).length > 0) {
    options.mergeTags = tags;
  }

  if (performanceRequestOverride) {
    options.performanceRequest = performanceRequest;
  }

  // Check build-time and environment variables for Arkiv configuration if not provided via CLI
  if (options.useArkiv) {
    // Priority: CLI option > build-time config > runtime env
    options.arkivPrivateKey = options.arkivPrivateKey || getArkivPrivateKey();
    options.arkivRpcUrl = options.arkivRpcUrl || process.env.ARKIV_RPC_URL; // Backward compatibility

    if (!options.arkivEntityExpiration) {
      options.arkivEntityExpiration = getArkivEntityExpiration();
    }
  }

  await runAgent(options);
}

function applyTag(target: Record<string, string>, value: string) {
  const [key, ...rest] = value.split("=");
  if (!key || rest.length === 0) {
    throw new Error("--tag expects key=value");
  }
  target[key] = rest.join("=");
}

function printUsage() {
  console.log(`Usage: bun run index.ts agent --config <path> [options]

Options:
  --config <path>               Path to agent config JSON file (required)
  --aggregator <url>            Override aggregator URL
  --interval <seconds>          Run continuously with interval between cycles
  --loop                        Shortcut for --interval 60
  --once                        Run a single test cycle (default)
  --performance                 Enable performance tests (otherwise on-demand)
  --performance-iterations <n>  Set performance sample size and enable the test
  --performance-payload <path>  Load JSON-RPC payload from disk for the performance request
  --performance-method <name>   Override the RPC method for the performance request
  --performance-label <label>   Human label for performance metadata/UI
  --no-performance              Explicitly disable performance test
  --max-concurrency <n>         Max concurrent node tests (default: 3)
  --dry-run                     Skip submitting results to aggregator
  --tag key=value               Add/override agent tag (repeatable)

  Arkiv Options (alternative to --aggregator):
  --arkiv                       Enable Arkiv reporting (uses env vars if no explicit config)
  --arkiv-private-key <key>     Private key for Arkiv publishing (or ARKIV_PRIVATE_KEY env var)
  --arkiv-rpc-url <url>         Arkiv RPC endpoint (or ARKIV_RPC_URL env var)
  --arkiv-expiration <seconds>  Entity expiration time in seconds (default: 86400, or ARKIV_ENTITY_EXPIRATION env var)

  Note: When --arkiv is used, reports are sent to Arkiv network instead of HTTP aggregator

  --help                        Show this message
`);
}
