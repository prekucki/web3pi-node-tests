import { Database } from "bun:sqlite";

import { nowIso } from "@web3pi/protocol";

type Migration = {
  version: number;
  description: string;
  statements: readonly string[];
};

const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    description: "Initial aggregator schema",
    statements: [
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        description TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );`,
      `CREATE TABLE IF NOT EXISTS nodes (
        node_id TEXT PRIMARY KEY,
        node_json TEXT NOT NULL,
        last_updated TEXT NOT NULL
      );`,
      `CREATE TABLE IF NOT EXISTS results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        node_id TEXT NOT NULL,
        result_json TEXT NOT NULL,
        inserted_at TEXT NOT NULL,
        FOREIGN KEY (node_id) REFERENCES nodes(node_id) ON DELETE CASCADE
      );`,
      `CREATE INDEX IF NOT EXISTS idx_results_node_id_id ON results(node_id, id DESC);`,
    ],
  },
  {
    version: 2,
    description: "Push subscription storage",
    statements: [
      `CREATE TABLE IF NOT EXISTS push_subscriptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        endpoint TEXT NOT NULL UNIQUE,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        created_at TEXT NOT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS idx_push_subscriptions_created_at ON push_subscriptions(created_at);`,
    ],
  },
];

export function latestMigrationVersion(): number {
  return MIGRATIONS.at(-1)?.version ?? 0;
}

export function runMigrations(db: Database): { applied: number[] } {
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      description TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db
    .query<{ version: number }, []>(`SELECT version FROM schema_migrations ORDER BY version ASC`)
    .all();
  const appliedSet = new Set(appliedRows.map((row) => row.version));

  const appliedVersions: number[] = [];

  const insertMigration = db.prepare(
    `INSERT INTO schema_migrations (version, description, applied_at) VALUES (?, ?, ?)`,
  );

  for (const migration of MIGRATIONS) {
    if (appliedSet.has(migration.version)) {
      continue;
    }

    db.transaction(() => {
      for (const statement of migration.statements) {
        db.exec(statement);
      }

      insertMigration.run(migration.version, migration.description, nowIso());
    })();

    appliedVersions.push(migration.version);
  }

  insertMigration.finalize();

  return { applied: appliedVersions };
}
