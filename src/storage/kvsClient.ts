// Low-level KVS client adapter with safe cursor pagination, batch deletion,
// strict persistence variants for privacy-compliance operations, and local test fallback.
import { kvs as forgeKvs, WhereConditions as ForgeWhereConditions } from '@forge/kvs';

export const memoryFallback = new Map<string, unknown>();

export interface KvsQueryPage {
  results: Array<{ key: string; value?: unknown }>;
  nextCursor?: string;
}

export interface KvsClient {
  get: <T>(key: string) => Promise<T | undefined>;
  set: <T>(key: string, value: T) => Promise<void>;
  delete: (key: string) => Promise<void>;
  batchDelete?: (items: Array<{ key: string }>) => Promise<unknown>;
  query: () => {
    where: (
      field: 'key',
      condition: unknown
    ) => {
      limit: (count: number) => {
        cursor?: (cursor: string) => {
          getMany: () => Promise<KvsQueryPage>;
        };
        getMany: () => Promise<KvsQueryPage>;
      };
      cursor?: (cursor: string) => {
        limit: (count: number) => {
          getMany: () => Promise<KvsQueryPage>;
        };
      };
    };
  };
}

export function isForgeKvsRuntime(): boolean {
  const g = globalThis as Record<string, unknown>;
  return Boolean(
    g.__forge_runtime__ ||
      g.__forge_fetch__ ||
      process.env.FORGE_LOCAL_STORAGE === '1' ||
      process.env.KVS_ENABLED === '1'
  );
}

export async function getKvsModule(): Promise<{
  kvs: KvsClient;
  WhereConditions: { beginsWith: (prefix: string) => unknown };
} | null> {
  if (!isForgeKvsRuntime()) {
    return null;
  }
  return {
    kvs: forgeKvs as unknown as KvsClient,
    WhereConditions: ForgeWhereConditions as unknown as {
      beginsWith: (prefix: string) => unknown;
    },
  };
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  const mod = await getKvsModule();
  if (mod) {
    try {
      return await mod.kvs.get<T>(key);
    } catch {
      return memoryFallback.get(key) as T | undefined;
    }
  }
  return memoryFallback.get(key) as T | undefined;
}

export async function kvGetStrict<T>(key: string): Promise<T | undefined> {
  const mod = await getKvsModule();
  if (mod) {
    return await mod.kvs.get<T>(key);
  }
  return memoryFallback.get(key) as T | undefined;
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  memoryFallback.set(key, value);
  const mod = await getKvsModule();
  if (mod) {
    try {
      await mod.kvs.set<T>(key, value);
    } catch {
      // Fallback already persisted in memory for local test context.
    }
  }
}

export async function kvSetStrict<T>(key: string, value: T): Promise<void> {
  const mod = await getKvsModule();
  if (mod) {
    await mod.kvs.set<T>(key, value);
  }
  memoryFallback.set(key, value);
}

export async function kvDeleteStrict(key: string): Promise<void> {
  const mod = await getKvsModule();
  if (mod) {
    await mod.kvs.delete(key);
  }
  memoryFallback.delete(key);
}

export async function kvBatchDeleteStrict(keys: string[]): Promise<{
  deleted: string[];
  failed: string[];
}> {
  const uniqueKeys = Array.from(new Set(keys.filter(Boolean)));
  if (uniqueKeys.length === 0) {
    return { deleted: [], failed: [] };
  }

  const mod = await getKvsModule();
  const deleted: string[] = [];
  const failed: string[] = [];

  if (!mod) {
    for (const key of uniqueKeys) {
      memoryFallback.delete(key);
      deleted.push(key);
    }
    return { deleted, failed };
  }

  // Forge KVS batchDelete limit is 25 items per request.
  const CHUNK_SIZE = 25;
  for (let i = 0; i < uniqueKeys.length; i += CHUNK_SIZE) {
    const chunk = uniqueKeys.slice(i, i + CHUNK_SIZE);
    if (typeof mod.kvs.batchDelete === 'function') {
      try {
        await mod.kvs.batchDelete(chunk.map((key) => ({ key })));
        for (const key of chunk) {
          memoryFallback.delete(key);
          deleted.push(key);
        }
        continue;
      } catch {
        // Fall through to individual deletes so partial failures identify exact keys.
      }
    }

    for (const key of chunk) {
      try {
        await mod.kvs.delete(key);
        memoryFallback.delete(key);
        deleted.push(key);
      } catch {
        failed.push(key);
      }
    }
  }

  return { deleted, failed };
}

export async function kvQueryKeysByPrefix(
  prefix: string,
  options?: {
    pageSize?: number;
    maxPages?: number;
    includeMemoryFallback?: boolean;
  }
): Promise<string[]> {
  const pageSize = Math.max(1, Math.min(100, options?.pageSize ?? 50));
  const maxPages = Math.max(1, options?.maxPages ?? 200);
  const keys = new Set<string>();
  const includeFallback = options?.includeMemoryFallback ?? !isForgeKvsRuntime();

  if (includeFallback) {
    for (const key of memoryFallback.keys()) {
      if (key.startsWith(prefix)) {
        keys.add(key);
      }
    }
  }

  const mod = await getKvsModule();
  if (mod) {
    let cursor: string | undefined;
    let pageCount = 0;

    do {
      const whereChain = mod.kvs.query().where('key', mod.WhereConditions.beginsWith(prefix));
      const limited = whereChain.limit(pageSize);
      const page =
        cursor && typeof limited.cursor === 'function'
          ? await limited.cursor(cursor).getMany()
          : await limited.getMany();

      for (const entry of page.results ?? []) {
        if (entry?.key) {
          keys.add(entry.key);
        }
      }
      cursor = page.nextCursor;
      pageCount += 1;
    } while (cursor && pageCount < maxPages);
  }

  return Array.from(keys);
}

export function clearMemoryFallback(): void {
  memoryFallback.clear();
}
