import { create } from 'zustand';
import type { QueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { localDb, type SyncQueueItem } from './db';
import { detectDeviceInfo } from './device';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

interface SyncState {
  status: SyncStatus;
  isOnline: boolean;
  pendingCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  currentDeviceId: string | null;
  setStatus: (status: SyncStatus, error?: string | null) => void;
  setOnline: (isOnline: boolean) => void;
  setPendingCount: (count: number) => void;
  setLastSyncedAt: (iso: string) => void;
  setCurrentDeviceId: (id: string | null) => void;
}

export const useSyncStore = create<SyncState>((set) => ({
  status: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'idle',
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  pendingCount: 0,
  lastSyncedAt: null,
  lastError: null,
  currentDeviceId: null,
  setStatus: (status, error = null) => set({ status, lastError: error }),
  setOnline: (isOnline) =>
    set((prev) => ({
      isOnline,
      status: !isOnline ? 'offline' : prev.status === 'offline' ? 'idle' : prev.status,
    })),
  setPendingCount: (pendingCount) => set({ pendingCount }),
  setLastSyncedAt: (lastSyncedAt) => set({ lastSyncedAt }),
  setCurrentDeviceId: (currentDeviceId) => set({ currentDeviceId }),
}));

let isFlushingQueue = false;

export async function refreshPendingQueueCount(): Promise<number> {
  try {
    const count = await localDb.syncQueue.count();
    useSyncStore.getState().setPendingCount(count);
    return count;
  } catch {
    return 0;
  }
}

export async function enqueueOfflineMutation(
  table: string,
  operation: SyncQueueItem['operation'],
  recordId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const dedupeKey = `${table}:${recordId}`;
  const existing = await localDb.syncQueue.where('dedupeKey').equals(dedupeKey).first();

  if (existing?.id) {
    const mergedPayload =
      operation === 'delete'
        ? payload
        : { ...(existing.payload || {}), ...payload };
    const nextOp =
      existing.operation === 'upsert' && operation === 'update'
        ? 'upsert'
        : operation;

    await localDb.syncQueue.update(existing.id, {
      operation: nextOp,
      payload: mergedPayload,
      createdAt: Date.now(),
      lastError: null,
    });
  } else {
    await localDb.syncQueue.add({
      dedupeKey,
      table,
      operation,
      recordId,
      payload,
      createdAt: Date.now(),
      retries: 0,
      lastError: null,
    });
  }

  await refreshPendingQueueCount();
}

function isNetworkError(err: unknown): boolean {
  if (!navigator.onLine) return true;
  if (!err || typeof err !== 'object') return false;
  const msg = String((err as { message?: string }).message ?? '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('timeout')
  );
}

/**
 * Executa mutação na nuvem com fallback automático para fila offline (IndexedDB)
 * sem duplicidade (UUID idempotente) e sincronização automática ao voltar online.
 */
export async function mutateCloudWithOfflineFallback(params: {
  table: string;
  operation: 'upsert' | 'update' | 'delete';
  recordId: string;
  payload: Record<string, unknown>;
  onConflict?: string;
}): Promise<{ synced: boolean; error: Error | null }> {
  const { table, operation, recordId, payload, onConflict = 'id' } = params;
  const store = useSyncStore.getState();

  if (!navigator.onLine) {
    await enqueueOfflineMutation(table, operation, recordId, payload);
    store.setStatus('offline');
    return { synced: false, error: null };
  }

  store.setStatus('syncing');
  try {
    let dbError: { message: string } | null = null;

    if (operation === 'upsert') {
      const res = await supabase.from(table).upsert(payload, { onConflict });
      dbError = res.error;
    } else if (operation === 'update') {
      const res = await supabase.from(table).update(payload).eq('id', recordId);
      dbError = res.error;
    } else {
      const res = await supabase.from(table).delete().eq('id', recordId);
      dbError = res.error;
    }

    if (dbError) {
      if (isNetworkError(dbError)) {
        await enqueueOfflineMutation(table, operation, recordId, payload);
        store.setStatus('offline');
        return { synced: false, error: null };
      }
      store.setStatus('error', dbError.message);
      return { synced: false, error: new Error(dbError.message) };
    }

    store.setStatus('synced');
    store.setLastSyncedAt(new Date().toISOString());
    return { synced: true, error: null };
  } catch (err) {
    if (isNetworkError(err)) {
      await enqueueOfflineMutation(table, operation, recordId, payload);
      store.setStatus('offline');
      return { synced: false, error: null };
    }
    const message = err instanceof Error ? err.message : 'Erro desconhecido ao sincronizar';
    store.setStatus('error', message);
    return { synced: false, error: new Error(message) };
  }
}

/**
 * Envia todas as operações pendentes acumuladas na fila offline em ordem cronológica.
 */
export async function flushOfflineSyncQueue(queryClient?: QueryClient): Promise<number> {
  if (isFlushingQueue || !navigator.onLine) return 0;

  const items = await localDb.syncQueue.orderBy('createdAt').toArray();
  if (items.length === 0) {
    useSyncStore.getState().setPendingCount(0);
    return 0;
  }

  isFlushingQueue = true;
  const store = useSyncStore.getState();
  store.setStatus('syncing');
  let syncedCount = 0;

  try {
    for (const item of items) {
      if (!navigator.onLine) break;
      try {
        let error: { message: string } | null = null;
        if (item.operation === 'upsert') {
          const res = await supabase.from(item.table).upsert(item.payload, { onConflict: 'id' });
          error = res.error;
        } else if (item.operation === 'update') {
          const res = await supabase.from(item.table).update(item.payload).eq('id', item.recordId);
          error = res.error;
        } else {
          const res = await supabase.from(item.table).delete().eq('id', item.recordId);
          error = res.error;
        }

        if (!error) {
          if (item.id !== undefined) {
            await localDb.syncQueue.delete(item.id);
          }
          syncedCount += 1;
        } else if (isNetworkError(error)) {
          store.setStatus('offline');
          break;
        } else if (item.id !== undefined) {
          await localDb.syncQueue.update(item.id, {
            retries: item.retries + 1,
            lastError: error.message,
          });
          store.setStatus('error', error.message);
        }
      } catch (err) {
        if (isNetworkError(err)) {
          store.setStatus('offline');
          break;
        }
      }
    }

    const remaining = await refreshPendingQueueCount();
    if (remaining === 0 && navigator.onLine) {
      store.setStatus('synced');
      store.setLastSyncedAt(new Date().toISOString());
    }
    if (syncedCount > 0 && queryClient) {
      await queryClient.invalidateQueries();
    }
  } finally {
    isFlushingQueue = false;
  }

  return syncedCount;
}

/**
 * Registra ou atualiza o dispositivo atual na tabela `user_devices`.
 */
export async function registerCurrentDevice(userId: string): Promise<string | null> {
  if (!navigator.onLine) return null;
  const info = detectDeviceInfo();
  const { data, error } = await supabase
    .from('user_devices')
    .upsert(
      {
        user_id: userId,
        device_fingerprint: info.fingerprint,
        device_name: info.deviceName,
        browser: info.browser,
        os: info.os,
        device_type: info.deviceType,
        last_seen_at: new Date().toISOString(),
        is_revoked: false,
        revoked_at: null,
      },
      { onConflict: 'user_id,device_fingerprint' },
    )
    .select('id')
    .single();

  if (error) {
    console.warn('[ATLAS] Falha ao registrar dispositivo:', error.message);
    return null;
  }

  useSyncStore.getState().setCurrentDeviceId(data?.id ?? null);
  return data?.id ?? null;
}

const REALTIME_TABLE_QUERY_MAP: Record<string, string[][]> = {
  profiles: [['profile']],
  user_devices: [['user_devices']],
  productivity_settings: [['productivity_settings']],
  task_categories: [['task_categories'], ['unified_timeline']],
  tasks: [['tasks'], ['unified_timeline'], ['task_history']],
  task_occurrences: [['task_occurrences'], ['unified_timeline']],
  calendar_events: [['calendar_events'], ['unified_timeline']],
  subjects: [['subjects'], ['study_cycles'], ['unified_timeline']],
  study_topics: [['study_topics']],
  study_cycles: [['study_cycles']],
  study_cycle_subjects: [['study_cycles'], ['study_cycle_subjects']],
  study_sessions: [['study_sessions'], ['active_study_session'], ['unified_timeline'], ['study_cycles']],
  study_session_pauses: [['active_study_session'], ['study_sessions']],
  study_goals: [['study_goals']],
  productivity_goals: [['productivity_goals']],
  time_entries: [['time_entries'], ['unified_timeline']],
  notifications: [['notifications']],
  notification_preferences: [['notification_preferences']],
  weekly_reports: [['weekly_reports']],
};

/**
 * Inicia assinatura Supabase Realtime para sincronização em tempo real entre dispositivos
 * e detecção instantânea de encerramento remoto de sessão.
 */
export function startRealtimeSync(
  userId: string,
  queryClient: QueryClient,
  onRemoteRevoke: () => void,
): () => void {
  const currentFingerprint = detectDeviceInfo().fingerprint;
  const channel = supabase.channel(`atlas-sync-${userId}`);

  Object.keys(REALTIME_TABLE_QUERY_MAP).forEach((table) => {
    const filter = table === 'profiles' ? `id=eq.${userId}` : `user_id=eq.${userId}`;
    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table, filter },
      (payload) => {
        if (table === 'user_devices') {
          const nextRow = payload.new as { device_fingerprint?: string; is_revoked?: boolean } | null;
          if (nextRow?.device_fingerprint === currentFingerprint && nextRow.is_revoked) {
            onRemoteRevoke();
            return;
          }
        }

        const keys = REALTIME_TABLE_QUERY_MAP[table] ?? [];
        keys.forEach((queryKey) => {
          void queryClient.invalidateQueries({ queryKey });
        });
        useSyncStore.getState().setLastSyncedAt(new Date().toISOString());
        if (navigator.onLine) {
          useSyncStore.getState().setStatus('synced');
        }
      },
    );
  });

  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      useSyncStore.getState().setStatus(navigator.onLine ? 'synced' : 'offline');
      useSyncStore.getState().setLastSyncedAt(new Date().toISOString());
    }
  });

  const handleOnline = () => {
    useSyncStore.getState().setOnline(true);
    void flushOfflineSyncQueue(queryClient);
  };

  const handleOffline = () => {
    useSyncStore.getState().setOnline(false);
  };

  const handleVisibility = () => {
    if (document.visibilityState === 'visible' && navigator.onLine) {
      void flushOfflineSyncQueue(queryClient);
    }
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  document.addEventListener('visibilitychange', handleVisibility);

  void refreshPendingQueueCount();
  if (navigator.onLine) {
    void flushOfflineSyncQueue(queryClient);
  }

  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    document.removeEventListener('visibilitychange', handleVisibility);
    void supabase.removeChannel(channel);
  };
}
