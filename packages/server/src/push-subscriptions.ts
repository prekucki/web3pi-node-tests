import { Database } from "bun:sqlite";

import { nowIso } from "@web3pi/protocol";
import { runMigrations } from "./migrations";

export interface PushSubscriptionRecord {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface PushSubscriptionStore {
  upsert(subscription: PushSubscriptionRecord): void;
  remove(endpoint: string): void;
  all(): PushSubscriptionRecord[];
  close(): void;
}

interface SqlitePushSubscriptionStoreOptions {
  databasePath: string;
}

class InMemoryPushSubscriptionStore implements PushSubscriptionStore {
  private readonly subscriptions = new Map<string, PushSubscriptionRecord>();

  upsert(subscription: PushSubscriptionRecord) {
    this.subscriptions.set(subscription.endpoint, subscription);
  }

  remove(endpoint: string) {
    this.subscriptions.delete(endpoint);
  }

  all(): PushSubscriptionRecord[] {
    return Array.from(this.subscriptions.values(), (record) => ({ ...record, keys: { ...record.keys } }));
  }

  close() {
    this.subscriptions.clear();
  }
}

class SqlitePushSubscriptionStore implements PushSubscriptionStore {
  private readonly db: Database;

  private readonly upsertStmt;

  private readonly deleteStmt;

  private readonly selectAllStmt;

  constructor(options: SqlitePushSubscriptionStoreOptions) {
    this.db = new Database(options.databasePath, { create: true });
    runMigrations(this.db);

    this.upsertStmt = this.db.prepare(
      `INSERT INTO push_subscriptions (endpoint, p256dh, auth, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth`,
    );

    this.deleteStmt = this.db.prepare(`DELETE FROM push_subscriptions WHERE endpoint = ?`);

    this.selectAllStmt = this.db.prepare<
      { endpoint: string; p256dh: string; auth: string }[],
      []
    >(`SELECT endpoint, p256dh, auth FROM push_subscriptions ORDER BY id ASC`);
  }

  upsert(subscription: PushSubscriptionRecord) {
    this.upsertStmt.run(subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth, nowIso());
  }

  remove(endpoint: string) {
    this.deleteStmt.run(endpoint);
  }

  all(): PushSubscriptionRecord[] {
    return this.selectAllStmt.all().map((row) => ({
      endpoint: row.endpoint,
      keys: {
        p256dh: row.p256dh,
        auth: row.auth,
      },
    }));
  }

  close() {
    this.upsertStmt.finalize();
    this.deleteStmt.finalize();
    this.selectAllStmt.finalize();
    this.db.close();
  }
}

export function createPushSubscriptionStore(options: { databasePath?: string } = {}): PushSubscriptionStore {
  if (options.databasePath) {
    return new SqlitePushSubscriptionStore({ databasePath: options.databasePath });
  }
  return new InMemoryPushSubscriptionStore();
}
