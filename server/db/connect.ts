import fs from 'fs';
import mongoose from 'mongoose';
import os from 'os';
import path from 'path';

export type MernEngineMode = 'mongodb' | 'server-store';

export interface LocalMernStore {
  users: Record<
    string,
    {
      userId: string;
      displayName: string;
      email: string;
      passwordHash: string;
      salt: string;
      createdAt: string;
      updatedAt: string;
    }
  >;
  playlistsByOwner: Record<string, unknown[]>;
  likedByOwner: Record<string, unknown[]>;
  historyByOwner: Record<string, unknown[]>;
  studioPrefsByOwner: Record<string, unknown>;
}

const LOCAL_MERN_DB_FILE = path.join(os.tmpdir(), 'musicfy-mern-db.json');

let engineMode: MernEngineMode = 'server-store';
let connectPromise: Promise<MernEngineMode> | null = null;
let localStoreCache: LocalMernStore | null = null;

function createEmptyStore(): LocalMernStore {
  return {
    users: {},
    playlistsByOwner: {},
    likedByOwner: {},
    historyByOwner: {},
    studioPrefsByOwner: {},
  };
}

export function getLocalMernStore(): LocalMernStore {
  if (localStoreCache) return localStoreCache;
  try {
    if (fs.existsSync(LOCAL_MERN_DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_MERN_DB_FILE, 'utf-8')) as Partial<LocalMernStore>;
      localStoreCache = {
        users: parsed.users || {},
        playlistsByOwner: parsed.playlistsByOwner || {},
        likedByOwner: parsed.likedByOwner || {},
        historyByOwner: parsed.historyByOwner || {},
        studioPrefsByOwner: parsed.studioPrefsByOwner || {},
      };
      return localStoreCache;
    }
  } catch {
    // Fallback to clean store if cache file is unreadable
  }
  localStoreCache = createEmptyStore();
  return localStoreCache;
}

export function persistLocalMernStore(): void {
  if (!localStoreCache) return;
  try {
    fs.writeFileSync(LOCAL_MERN_DB_FILE, JSON.stringify(localStoreCache), 'utf-8');
  } catch {
    // Ignore transient temp disk errors
  }
}

export async function connectMernDatabase(): Promise<MernEngineMode> {
  if (connectPromise) return connectPromise;

  connectPromise = (async () => {
    // Enable Mongoose query filter sanitization globally to guard against NoSQL operator injection
    mongoose.set('sanitizeFilter', true);

    const mongoUri = (process.env.MONGODB_URI || '').trim();
    if (!mongoUri) {
      engineMode = 'server-store';
      getLocalMernStore();
      console.log('MERN Store initialized in local server-store mode (set MONGODB_URI to connect MongoDB Atlas/local)');
      return engineMode;
    }

    try {
      await mongoose.connect(mongoUri, {
        serverSelectionTimeoutMS: 5000,
      });
      engineMode = 'mongodb';
      console.log('Connected to MongoDB via Mongoose ODM');
      return engineMode;
    } catch (err) {
      console.warn('MongoDB connection unavailable, falling back to local server-store:', err instanceof Error ? err.message : err);
      engineMode = 'server-store';
      getLocalMernStore();
      return engineMode;
    }
  })();

  return connectPromise;
}

export function getMernEngineMode(): MernEngineMode {
  if (engineMode === 'mongodb' && mongoose.connection.readyState === 1) {
    return 'mongodb';
  }
  return 'server-store';
}
