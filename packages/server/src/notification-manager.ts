import webPush, { WebPushError } from "web-push";

import type { AgentReport, RpcTestResult } from "@web3pi/protocol";
import { nowIso, expandAgentReport } from "@web3pi/protocol";
import type { AggregatorStore } from "./store";
import type { PushSubscriptionStore, PushSubscriptionRecord } from "./push-subscriptions";

type AvailabilityStatus = "success" | "failure" | undefined;
type FreshnessStatus = "success" | "failure" | undefined;

interface NodeState {
  successStreak: number;
  failureStreak: number;
  lastAvailabilityStatus: AvailabilityStatus;
  freshnessSuccessStreak: number;
  freshnessFailureStreak: number;
  lastFreshnessStatus: FreshnessStatus;
  freshnessNotifiedStale: boolean;
  staleNotified: boolean;
  lastUpdatedMs?: number;
}

export interface NotificationManagerOptions {
  store: AggregatorStore;
  pushStore: PushSubscriptionStore;
  vapidPublicKey: string;
  vapidPrivateKey: string;
  contactEmail?: string;
  staleThresholdMs?: number;
  streakThreshold?: number;
  stalePollIntervalMs?: number;
}

export type NotificationEventType =
  | "node-down"
  | "node-up"
  | "node-stale"
  | "freshness-stale"
  | "freshness-fresh";

interface PushPayload {
  title: string;
  body: string;
  tag: string;
  data?: Record<string, unknown>;
}

export class NotificationManager {
  private readonly store: AggregatorStore;

  private readonly pushStore: PushSubscriptionStore;

  private readonly staleThresholdMs: number;

  private readonly streakThreshold: number;

  private readonly stalePollIntervalMs: number;

  private readonly nodeState = new Map<string, NodeState>();

  private staleInterval: ReturnType<typeof setInterval> | null = null;

  constructor(options: NotificationManagerOptions) {
    this.store = options.store;
    this.pushStore = options.pushStore;
    this.staleThresholdMs = options.staleThresholdMs ?? 15 * 60 * 1000;
    this.streakThreshold = options.streakThreshold ?? 5;
    this.stalePollIntervalMs = options.stalePollIntervalMs ?? 60 * 1000;

    const contact = options.contactEmail ?? "mailto:notifications@example.com";
    webPush.setVapidDetails(contact, options.vapidPublicKey, options.vapidPrivateKey);
  }

  start() {
    if (this.staleInterval) return;
    this.staleInterval = setInterval(() => {
      this.checkForStaleNodes().catch((error) => {
        console.error("Failed to evaluate stale nodes", error);
      });
    }, this.stalePollIntervalMs);
  }

  stop() {
    if (this.staleInterval) {
      clearInterval(this.staleInterval);
      this.staleInterval = null;
    }
  }

  processReport(report: AgentReport) {
    for (const result of expandAgentReport(report)) {
      if (result.kind === "availability") {
        this.processAvailabilityResult(result);
      } else if (result.kind === "freshness") {
        this.processFreshnessResult(result);
      }
    }
  }

  private processAvailabilityResult(result: RpcTestResult & { kind: "availability" }) {
    const nodeId = this.getNodeId(result);
    if (!nodeId) return;

    const state = this.getOrCreateNodeState(nodeId);
    const previousStatus = state.lastAvailabilityStatus;
    const previousSuccessStreak = state.successStreak;
    const previousFailureStreak = state.failureStreak;

    const timestamp = this.extractTimestamp(result);
    if (timestamp !== null) {
      state.lastUpdatedMs = timestamp;
    }

    if (result.success !== false) {
      state.successStreak += 1;
      state.failureStreak = 0;
      state.lastAvailabilityStatus = "success";

      if (
        previousStatus === "failure" &&
        previousFailureStreak > this.streakThreshold &&
        state.successStreak === 1
      ) {
        void this.dispatchNodeUp(nodeId, result, previousFailureStreak);
      }
    } else {
      state.failureStreak += 1;
      state.successStreak = 0;
      state.lastAvailabilityStatus = "failure";

      if (
        previousStatus === "success" &&
        previousSuccessStreak > this.streakThreshold &&
        state.failureStreak === 1
      ) {
        void this.dispatchNodeDown(nodeId, result, previousSuccessStreak);
      }
    }
  }

  private processFreshnessResult(result: RpcTestResult & { kind: "freshness" }) {
    const nodeId = this.getNodeId(result);
    if (!nodeId) return;

    const state = this.getOrCreateNodeState(nodeId);
    const previousStatus = state.lastFreshnessStatus;
    const previousSuccessStreak = state.freshnessSuccessStreak;
    const previousFailureStreak = state.freshnessFailureStreak;

    const timestamp = this.extractTimestamp(result);
    if (timestamp !== null) {
      state.lastUpdatedMs = timestamp;
    }

    if (result.success !== false) {
      state.freshnessSuccessStreak += 1;
      state.freshnessFailureStreak = 0;
      state.lastFreshnessStatus = "success";
      state.freshnessNotifiedStale = false;

      if (
        previousStatus === "failure" &&
        previousFailureStreak > this.streakThreshold &&
        state.freshnessSuccessStreak === 1
      ) {
        void this.dispatchFreshnessRecovered(nodeId, result, previousFailureStreak);
      }
    } else {
      state.freshnessFailureStreak += 1;
      state.freshnessSuccessStreak = 0;
      state.lastFreshnessStatus = "failure";

      if (
        previousStatus === "success" &&
        previousSuccessStreak > this.streakThreshold &&
        state.freshnessFailureStreak === 1 &&
        !state.freshnessNotifiedStale
      ) {
        void this.dispatchFreshnessStale(nodeId, result, previousSuccessStreak);
        state.freshnessNotifiedStale = true;
      }
    }
  }

  async checkForStaleNodes() {
    const now = Date.now();
    const snapshot = this.store.getSnapshot({ limitPerNode: 1 });
    const activeNodeIds = new Set<string>();

    for (const node of snapshot.nodes) {
      const nodeId = this.getNodeIdentifier(node.node.id, node.node.url);
      if (!nodeId) continue;
      activeNodeIds.add(nodeId);
      const state = this.getOrCreateNodeState(nodeId);
      const lastUpdated = Date.parse(node.lastUpdated);
      const isStale = Number.isFinite(lastUpdated) && now - lastUpdated > this.staleThresholdMs;

      if (isStale) {
        if (!state.staleNotified) {
          state.staleNotified = true;
          void this.dispatchNodeStale(nodeId, node.lastUpdated);
        }
      } else {
        state.staleNotified = false;
      }
    }

    // Cleanup state for nodes that disappeared
    for (const key of this.nodeState.keys()) {
      if (!activeNodeIds.has(key)) {
        this.nodeState.delete(key);
      }
    }
  }

  private getOrCreateNodeState(nodeId: string): NodeState {
    const existing = this.nodeState.get(nodeId);
    if (existing) return existing;
    const state: NodeState = {
      successStreak: 0,
      failureStreak: 0,
      lastAvailabilityStatus: undefined,
      freshnessSuccessStreak: 0,
      freshnessFailureStreak: 0,
      lastFreshnessStatus: undefined,
      freshnessNotifiedStale: false,
      staleNotified: false,
      lastUpdatedMs: undefined,
    };
    this.nodeState.set(nodeId, state);
    return state;
  }

  private getNodeId(result: RpcTestResult): string | undefined {
    const node = result.context?.node;
    return this.getNodeIdentifier(node?.id, node?.url);
  }

  private getNodeIdentifier(id?: string | null, fallbackUrl?: string | null): string | undefined {
    if (typeof id === "string" && id.length > 0) return id;
    if (typeof fallbackUrl === "string" && fallbackUrl.length > 0) return fallbackUrl;
    return undefined;
  }

  private extractTimestamp(result: RpcTestResult): number | null {
    const iso =
      result.completedAt ??
      result.startedAt ??
      (result.context ? result.context.requestedAt : undefined) ??
      null;
    if (!iso) return null;
    const parsed = Date.parse(iso);
    return Number.isNaN(parsed) ? null : parsed;
  }

  private async dispatchNodeDown(nodeId: string, result: RpcTestResult, successesBeforeFailure: number) {
    const nodeLabel = this.getNodeLabel(result);
    const latency = this.extractLatency(result);
    const httpStatus = (result as { httpStatus?: number }).httpStatus;

    const detailParts: string[] = [];
    if (typeof httpStatus === "number") {
      detailParts.push(`HTTP ${httpStatus}`);
    }
    if (latency !== null) {
      detailParts.push(`${latency} ms`);
    }
    const detail = detailParts.length ? ` Last response: ${detailParts.join(" · ")}.` : "";

    await this.dispatchNotification({
      type: "node-down",
      nodeId,
      payload: {
        title: `Node ${nodeLabel} down`,
        body: `Availability failing after ${successesBeforeFailure} successful checks.${detail}`,
        tag: `node-down-${nodeId}`,
        data: {
          nodeId,
          type: "node-down",
          url: this.buildNodeUrl(nodeId),
          at: nowIso(),
        },
      },
    });
  }

  private async dispatchNodeUp(nodeId: string, result: RpcTestResult, failuresBeforeSuccess: number) {
    const nodeLabel = this.getNodeLabel(result);
    const latency = this.extractLatency(result);
    const detail = latency !== null ? ` Latest latency ${latency} ms.` : "";
    await this.dispatchNotification({
      type: "node-up",
      nodeId,
      payload: {
        title: `Node ${nodeLabel} recovered`,
        body: `Availability restored after ${failuresBeforeSuccess} failed checks.${detail}`,
        tag: `node-up-${nodeId}`,
        data: {
          nodeId,
          type: "node-up",
          url: this.buildNodeUrl(nodeId),
          at: nowIso(),
        },
      },
    });
  }

  private async dispatchFreshnessStale(nodeId: string, result: RpcTestResult, successesBeforeFailure: number) {
    const nodeLabel = this.getNodeLabel(result);
    const blockLag = (result as { blockLatencySeconds?: number }).blockLatencySeconds;
    const maxAllowed = (result as { metadata?: Record<string, unknown> }).metadata?.maxBlockLatencySeconds;
    const detailParts: string[] = [];
    if (typeof blockLag === "number") {
      detailParts.push(`${Math.round(blockLag)}s behind`);
    }
    if (typeof maxAllowed === "number") {
      detailParts.push(`limit ${Math.round(maxAllowed)}s`);
    }
    const detail = detailParts.length ? ` (${detailParts.join(" · ")})` : "";

    await this.dispatchNotification({
      type: "freshness-stale",
      nodeId,
      payload: {
        title: `Node ${nodeLabel} freshness stale`,
        body: `Block freshness failing after ${successesBeforeFailure} fresh checks${detail}.`,
        tag: `freshness-stale-${nodeId}`,
        data: {
          nodeId,
          type: "freshness-stale",
          url: this.buildNodeUrl(nodeId),
          at: nowIso(),
        },
      },
    });
  }

  private async dispatchFreshnessRecovered(nodeId: string, result: RpcTestResult, failuresBeforeSuccess: number) {
    const nodeLabel = this.getNodeLabel(result);
    const blockLag = (result as { blockLatencySeconds?: number }).blockLatencySeconds;
    const detail = typeof blockLag === "number" ? ` Latest lag ${Math.round(blockLag)}s.` : "";

    await this.dispatchNotification({
      type: "freshness-fresh",
      nodeId,
      payload: {
        title: `Node ${nodeLabel} freshness recovered`,
        body: `Blocks back in sync after ${failuresBeforeSuccess} stale checks.${detail}`,
        tag: `freshness-fresh-${nodeId}`,
        data: {
          nodeId,
          type: "freshness-fresh",
          url: this.buildNodeUrl(nodeId),
          at: nowIso(),
        },
      },
    });
  }

  private async dispatchNodeStale(nodeId: string, lastUpdatedIso: string) {
    const formatted = this.formatIso(lastUpdatedIso);
    await this.dispatchNotification({
      type: "node-stale",
      nodeId,
      payload: {
        title: `No recent tests for ${nodeId}`,
        body: `No new reports in the last 15 minutes. Last update ${formatted}.`,
        tag: `node-stale-${nodeId}`,
        data: {
          nodeId,
          type: "node-stale",
          url: this.buildNodeUrl(nodeId),
          at: nowIso(),
        },
      },
    });
  }

  private async dispatchNotification(input: {
    type: NotificationEventType;
    nodeId: string;
    payload: PushPayload;
  }) {
    const subscriptions = this.pushStore.all();
    if (subscriptions.length === 0) return;

    const deliveries = subscriptions.map((subscription) => this.sendPush(subscription, input.payload));
    await Promise.all(deliveries);
  }

  private async sendPush(subscription: PushSubscriptionRecord, payload: PushPayload) {
    try {
      await webPush.sendNotification(subscription, JSON.stringify(payload));
    } catch (error) {
      if (error instanceof WebPushError) {
        if (error.statusCode === 404 || error.statusCode === 410) {
          this.pushStore.remove(subscription.endpoint);
          return;
        }
        console.warn("WebPush error", error.statusCode, error.body);
      } else {
        console.error("Failed to send push notification", error);
      }
    }
  }

  private extractLatency(result: RpcTestResult): number | null {
    const metadata = (result as { metadata?: Record<string, unknown> }).metadata;
    const latency =
      typeof (result as { latencyMs?: number }).latencyMs === "number"
        ? (result as { latencyMs?: number }).latencyMs
        : typeof metadata?.latencyMs === "number"
          ? (metadata.latencyMs as number)
          : null;
    if (latency === null || Number.isNaN(latency)) return null;
    return Math.round(latency);
  }

  private getNodeLabel(result: RpcTestResult): string {
    const node = result.context?.node;
    return node?.id ?? node?.url ?? "Unknown node";
  }

  private buildNodeUrl(nodeId: string): string {
    return `/node/${encodeURIComponent(nodeId)}`;
  }

  private formatIso(value: string): string {
    const parsed = Date.parse(value);
    if (Number.isNaN(parsed)) return value;
    return new Date(parsed).toLocaleString();
  }
}
