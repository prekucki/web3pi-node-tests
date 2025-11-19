import { Database } from "bun:sqlite";
import type { Statement } from "bun:sqlite";

import { runMigrations } from "../migrations";
import type {
  AgentReport,
  AggregatedNodeStatus,
  AggregatorSnapshot,
  RpcTestResult,
} from "@web3pi/protocol";
import { nowIso, expandAgentReport } from "@web3pi/protocol";
import { BasePersistenceBackend, type PersistenceBackendOptions } from "./base";

function getNodeKey(result: RpcTestResult): string {
  return result.context.node.id ?? result.context.node.url;
}

export interface SqliteBackendOptions extends PersistenceBackendOptions {
  databasePath: string;
}

type NodeRow = {
  node_id: string;
  node_json: string;
  last_updated: string;
};

type ResultRow = {
  result_json: string;
};

export class SqlitePersistenceBackend extends BasePersistenceBackend {
  private readonly db: Database;
  private readonly upsertNode: Statement;
  private readonly insertResult: Statement;
  private readonly pruneResults: Statement;
  private readonly ingestTx: (report: AgentReport) => void;

  constructor(options: SqliteBackendOptions) {
    super(options);
    this.db = new Database(options.databasePath, { create: true });
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    runMigrations(this.db);

    this.upsertNode = this.db.prepare(
      `INSERT INTO nodes (node_id, node_json, last_updated)
       VALUES (?, ?, ?)
       ON CONFLICT(node_id) DO UPDATE SET node_json = excluded.node_json, last_updated = excluded.last_updated`,
    );

    this.insertResult = this.db.prepare(
      `INSERT INTO results (node_id, result_json, inserted_at)
       VALUES (?, ?, ?)`,
    );

    this.pruneResults = this.db.prepare(
      `DELETE FROM results
       WHERE node_id = ? AND id NOT IN (
         SELECT id FROM results WHERE node_id = ? ORDER BY id DESC LIMIT ?
       )`,
    );

    this.ingestTx = this.db.transaction((report: AgentReport) => {
      const timestamp = nowIso();
      for (const result of expandAgentReport(report)) {
        const nodeId = getNodeKey(result);
        this.upsertNode.run(nodeId, JSON.stringify(result.context.node), timestamp);
        this.insertResult.run(nodeId, JSON.stringify(result), timestamp);
        this.pruneResults.run(nodeId, nodeId, this.historyLimit);
      }
    });
  }

  ingest(report: AgentReport): void {
    this.ingestTx(report);
  }

  getSnapshot(options: { limitPerNode?: number } = {}): AggregatorSnapshot {
    const limit = this.resolveLimit(options.limitPerNode);
    const rows = this.db
      .query<NodeRow, []>(`SELECT node_id, node_json, last_updated FROM nodes ORDER BY last_updated DESC`)
      .all();
    return {
      nodes: rows.map((row) => {
        const results = this.db
          .query<ResultRow, [string, number]>(
            `SELECT result_json FROM results WHERE node_id = ? ORDER BY id DESC LIMIT ?`,
          )
          .all(row.node_id, limit)
          .map((r) => JSON.parse(r.result_json) as RpcTestResult);
        return {
          node: JSON.parse(row.node_json) as AggregatedNodeStatus["node"],
          lastUpdated: row.last_updated,
          results,
        } satisfies AggregatedNodeStatus;
      }),
    };
  }

  getNodeStatus(nodeId: string, options: { limitPerNode?: number } = {}): AggregatedNodeStatus | undefined {
    const nodeRow = this.db
      .query<NodeRow, [string]>(`SELECT node_id, node_json, last_updated FROM nodes WHERE node_id = ?`)
      .get(nodeId);
    if (!nodeRow) return undefined;
    const limit = this.resolveLimit(options.limitPerNode);
    const results = this.db
      .query<ResultRow, [string, number]>(
        `SELECT result_json FROM results WHERE node_id = ? ORDER BY id DESC LIMIT ?`,
      )
      .all(nodeId, limit)
      .map((r) => JSON.parse(r.result_json) as RpcTestResult);
    return {
      node: JSON.parse(nodeRow.node_json) as AggregatedNodeStatus["node"],
      lastUpdated: nodeRow.last_updated,
      results,
    };
  }

  close(): void {
    this.upsertNode.finalize();
    this.insertResult.finalize();
    this.pruneResults.finalize();
    this.db.close();
  }
}
