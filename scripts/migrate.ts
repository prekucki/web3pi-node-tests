import { Database } from "bun:sqlite";

import { latestMigrationVersion, runMigrations } from "@web3pi/server/migrations";

interface CliOptions {
  databasePath?: string;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {};

  for (let i = 0; i < argv.length; i += 1) {
    const current = argv[i];
    if (current === undefined) continue;

    const takeNextValue = (error: string) => {
      const value = argv[++i];
      if (value === undefined) {
        throw new Error(error);
      }
      return value;
    };

    const parseInlineValue = (arg: string, error: string) => {
      const [, value] = arg.split("=", 2);
      if (!value) {
        throw new Error(error);
      }
      return value;
    };

    switch (true) {
      case current === "--help":
      case current === "-h": {
        printUsage();
        process.exit(0);
      }
      case current === "--db":
      case current === "--database": {
        options.databasePath = takeNextValue("--db requires a path");
        break;
      }
      case current.startsWith("--db="): {
        options.databasePath = parseInlineValue(current, "--db requires a path");
        break;
      }
      case current.startsWith("--database="): {
        options.databasePath = parseInlineValue(current, "--database requires a path");
        break;
      }
      default: {
        throw new Error(`Unknown argument: ${current}`);
      }
    }
  }

  return options;
}

function printUsage() {
  console.log(`Usage: bun run scripts/migrate.ts --db <path>

Options:
  --db <path>        SQLite file to apply migrations (required)
  --database <path>  Alias for --db
  --help             Show this message
`);
}

async function main() {
  const { databasePath } = parseArgs(process.argv.slice(2));

  if (!databasePath) {
    printUsage();
    throw new Error("Missing required --db argument");
  }

  const db = new Database(databasePath, { create: true });
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");

  const { applied } = runMigrations(db);
  const target = latestMigrationVersion();

  if (applied.length === 0) {
    console.log(`No migrations needed; database is at version ${target}.`);
  } else {
    console.log(`Applied migrations: ${applied.join(", ")}. Database is now at version ${target}.`);
  }

  db.close();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
