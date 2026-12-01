import type { DetectionRecord, ExplainableActionReport } from '../types/disaster';

const DB_NAME = 'isro_dmsp_edge_cache';
const DB_VERSION = 1;
const STORE_SNAPSHOTS = 'mission_snapshots';

export interface CachedMissionSnapshot {
  key: string;
  savedAt: string;
  frameIndex: number;
  detections: DetectionRecord[];
  report: ExplainableActionReport | null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function saveMissionSnapshotOffline(
  snapshot: CachedMissionSnapshot
): Promise<boolean> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      tx.objectStore(STORE_SNAPSHOTS).put(snapshot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function loadMissionSnapshotOffline(
  key = 'latest'
): Promise<CachedMissionSnapshot | null> {
  try {
    const db = await openDb();
    const res = await new Promise<CachedMissionSnapshot | null>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const req = tx.objectStore(STORE_SNAPSHOTS).get(key);
      req.onsuccess = () => resolve((req.result as CachedMissionSnapshot | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}
