import { join, isAbsolute } from "node:path";
import { cwd } from "node:process";

export interface JsonRpcPayloadDefinition {
  method: string;
  params: unknown[];
  jsonrpc?: string;
  id?: number | string;
}

const payloadCache = new Map<string, JsonRpcPayloadDefinition>();

function clonePayload<T>(value: T): T {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

function normalizePath(path: string): string {
  return isAbsolute(path) ? path : join(cwd(), path);
}

export async function loadJsonRpcPayload(path: string): Promise<JsonRpcPayloadDefinition> {
  const resolved = normalizePath(path);

  if (payloadCache.has(resolved)) {
    const cached = payloadCache.get(resolved)!;
    return {
      ...cached,
      params: clonePayload(cached.params),
    };
  }

  const file = Bun.file(resolved);
  if (!(await file.exists())) {
    throw new Error(`JSON-RPC payload file not found at ${path}`);
  }

  let data: unknown;
  try {
    data = await file.json();
  } catch (error) {
    throw new Error(
      `Failed to parse JSON-RPC payload at ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (!data || typeof data !== "object") {
    throw new Error(`JSON-RPC payload at ${path} must be a JSON object`);
  }

  const { method, params, jsonrpc, id } = data as Record<string, unknown>;

  if (typeof method !== "string") {
    throw new Error(`JSON-RPC payload at ${path} must include a string "method" field`);
  }

  if (!Array.isArray(params)) {
    throw new Error(`JSON-RPC payload at ${path} must include an array "params" field`);
  }

  const definition: JsonRpcPayloadDefinition = {
    method,
    params,
    jsonrpc: typeof jsonrpc === "string" ? jsonrpc : undefined,
    id: typeof id === "string" || typeof id === "number" ? id : undefined,
  };

  payloadCache.set(resolved, definition);

  return {
    ...definition,
    params: clonePayload(definition.params),
  };
}

export function clearJsonRpcPayloadCache() {
  payloadCache.clear();
}
