import Dexie, { type Table } from 'dexie';

export interface SyncQueueItem {
  id?: number;
  dedupeKey: string; // `${table}:${recordId}`
  table: string;
  operation: 'upsert' | 'update' | 'delete';
  recordId: string;
  payload: Record<string, unknown>;
  createdAt: number;
  retries: number;
  lastError?: string | null;
}

export interface LocalCacheEntry {
  key: string;
  userId: string;
  data: unknown;
  updatedAt: number;
}

class AtlasLocalDatabase extends Dexie {
  syncQueue!: Table<SyncQueueItem, number>;
  cache!: Table<LocalCacheEntry, string>;

  constructor() {
    super('atlas_local_cache_v1');
    this.version(1).stores({
      syncQueue: '++id, &dedupeKey, table, createdAt',
      cache: '&key, userId, updatedAt',
    });
  }
}

export const localDb = new AtlasLocalDatabase();

export async function saveLocalCache<T>(userId: string, key: string, data: T): Promise<void> {
  try {
    await localDb.cache.put({
      key: `${userId}:${key}`,
      userId,
      data,
      updatedAt: Date.now(),
    });
  } catch (err) {
    console.warn('[ATLAS Cache] Falha ao salvar cache local:', err);
  }
}

export async function readLocalCache<T>(userId: string, key: string): Promise<T | null> {
  try {
    const entry = await localDb.cache.get(`${userId}:${key}`);
    return entry ? (entry.data as T) : null;
  } catch {
    return null;
  }
}

export async function clearUserLocalData(userId: string): Promise<void> {
  try {
    await localDb.cache.where('userId').equals(userId).delete();
  } catch (err) {
    console.warn('[ATLAS Cache] Falha ao limpar cache do usuário:', err);
  }
}
