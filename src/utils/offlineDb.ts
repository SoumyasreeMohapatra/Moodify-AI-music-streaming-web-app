import type {OfflineTrackRecord, Track} from '../types/music';

const DB_NAME = 'musicfy-offline-vault';
const DB_VERSION = 1;
const STORE_NAME = 'tracks';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, {keyPath: 'id'});
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open offline database'));
  });
}

export async function saveTrackOffline(track: Track): Promise<OfflineTrackRecord> {
  const audioRes = await fetch(track.streamUrl);
  if (!audioRes.ok) {
    throw new Error(`Could not download audio (${audioRes.status})`);
  }
  const audioBlob = await audioRes.blob();

  let artworkBlob: Blob | undefined;
  if (track.artwork && !track.artwork.startsWith('/src/assets')) {
    try {
      const artRes = await fetch(track.artwork, {mode: 'cors'});
      if (artRes.ok) {
        artworkBlob = await artRes.blob();
      }
    } catch {
      // Artwork CORS fallback handled gracefully
    }
  }

  const record: OfflineTrackRecord = {
    id: track.id,
    track,
    audioBlob,
    artworkBlob,
    sizeBytes: audioBlob.size + (artworkBlob?.size || 0),
    savedAt: new Date().toISOString(),
  };

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to store offline track'));
  });
  db.close();
  return record;
}

export async function getAllOfflineTracks(): Promise<OfflineTrackRecord[]> {
  try {
    const db = await openDb();
    const items = await new Promise<OfflineTrackRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as OfflineTrackRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return [];
  }
}

export async function getOfflineTrack(id: string): Promise<OfflineTrackRecord | null> {
  try {
    const db = await openDb();
    const item = await new Promise<OfflineTrackRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as OfflineTrackRecord) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return item;
  } catch {
    return null;
  }
}

export async function removeOfflineTrack(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function clearAllOfflineTracks(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${mb.toFixed(1)} MB`;
}
