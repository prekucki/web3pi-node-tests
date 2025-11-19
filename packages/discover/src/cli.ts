import { ArkivAgentDiscovery, formatAgentTable, formatAgentDetails, type AgentDiscoveryOptions } from './arkiv-discover';

export async function runDiscoverCli(argv: string[]) {
  const options: AgentDiscoveryOptions = {};
  let agentId: string | undefined;
  let showHelp = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    const takeNextValue = (errorMessage: string) => {
      const value = argv[++i];
      if (value === undefined) {
        throw new Error(errorMessage);
      }
      return value;
    };

    const parseInlineValue = (errorMessage: string) => {
      const [, value] = arg.split('=', 2);
      if (!value) {
        throw new Error(errorMessage);
      }
      return value;
    };

    switch (true) {
      case arg === '--help':
      case arg === '-h': {
        showHelp = true;
        break;
      }
      case arg === '--limit': {
        const value = takeNextValue('--limit requires a value');
        const parsed = parseInt(value, 10);
        if (isNaN(parsed) || parsed < 1) {
          throw new Error('--limit must be a positive integer');
        }
        options.limit = parsed;
        break;
      }
      case arg.startsWith('--limit='): {
        const value = parseInlineValue('--limit requires a value');
        const parsed = parseInt(value, 10);
        if (isNaN(parsed) || parsed < 1) {
          throw new Error('--limit must be a positive integer');
        }
        options.limit = parsed;
        break;
      }
      case arg === '--max-age': {
        const value = takeNextValue('--max-age requires a value');
        const parsed = parseInt(value, 10);
        if (isNaN(parsed) || parsed < 1) {
          throw new Error('--max-age must be a positive integer (hours)');
        }
        options.maxAgeHours = parsed;
        break;
      }
      case arg.startsWith('--max-age='): {
        const value = parseInlineValue('--max-age requires a value');
        const parsed = parseInt(value, 10);
        if (isNaN(parsed) || parsed < 1) {
          throw new Error('--max-age must be a positive integer (hours)');
        }
        options.maxAgeHours = parsed;
        break;
      }
      case arg === '--include-inactive': {
        options.includeInactive = true;
        break;
      }
      case arg === '--active-only': {
        options.includeInactive = false;
        break;
      }
      case arg === '--agent': {
        agentId = takeNextValue('--agent requires an agent ID');
        break;
      }
      case arg.startsWith('--agent='): {
        agentId = parseInlineValue('--agent requires an agent ID');
        break;
      }
      case !arg.startsWith('-'): {
        // If no flag, treat as agent ID
        if (!agentId) {
          agentId = arg;
        } else {
          throw new Error(`Unknown argument: ${arg}`);
        }
        break;
      }
      default: {
        throw new Error(`Unknown argument: ${arg}`);
      }
    }
  }

  if (showHelp) {
    printUsage();
    return;
  }

  const discovery = new ArkivAgentDiscovery();

  try {
    if (agentId) {
      // Get details for specific agent
      console.info(`🔍 Looking up agent: ${agentId}`);
      const agent = await discovery.getAgentDetails(agentId);

      if (agent) {
        formatAgentDetails(agent);
      } else {
        console.error(`❌ Agent not found: ${agentId}`);
        console.info('💡 Use "discover" without arguments to see all available agents');
        process.exitCode = 1;
      }
    } else {
      // Discover all agents
      const agents = await discovery.discoverAgents(options);

      if (agents.length === 0) {
        console.info('❌ No agents found reporting to Arkiv network');
        console.info('💡 Make sure agents are running with --arkiv flag');
        return;
      }

      formatAgentTable(agents);

      console.info(`\n💡 Tips:`);
      console.info(`   • Use "discover <agent-id>" for detailed information`);
      console.info(`   • Use "discover --active-only" to hide inactive agents`);
      console.info(`   • Copy agent IDs to configure dashboard: ARKIV_TRACKED_AGENTS=agent1,agent2`);
    }
  } catch (error) {
    console.error('❌ Discovery failed:', error);
    process.exitCode = 1;
  }
}

function printUsage() {
  console.log(`Usage: bun run index.ts discover [agent-id] [options]

Discover agents that have reported to Arkiv network

Arguments:
  [agent-id]                    Get detailed information for specific agent

Options:
  --limit <n>                   Maximum number of agents to return (default: 50)
  --max-age <hours>             Maximum age of reports to consider (default: 168 = 7 days)
  --include-inactive            Include agents that haven't reported recently (default)
  --active-only                 Show only agents that reported in the last 24 hours
  --agent <agent-id>            Get details for specific agent (same as positional argument)
  --help                        Show this message

Examples:
  bun run index.ts discover                           # List all agents
  bun run index.ts discover --active-only            # List only recently active agents
  bun run index.ts discover --limit 10               # Limit to 10 agents
  bun run index.ts discover agent-sample             # Get details for specific agent
  bun run index.ts discover --agent agent-sample     # Same as above
  bun run index.ts discover --max-age 24             # Only agents from last 24 hours

Use discovered agent IDs to configure dashboard:
  ARKIV_TRACKED_AGENTS=agent-1,agent-2,agent-3 bun run server
`);
}

if (import.meta.main) {
  runDiscoverCli(Bun.argv.slice(2)).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
