import crypto from 'crypto';
import express, {type NextFunction, type Request, type Response} from 'express';
import mongoose from 'mongoose';
import {
  getLocalMernStore,
  getMernEngineMode,
  persistLocalMernStore,
} from '../db/connect.ts';
import {
  hasDisallowedOperatorKey,
  HistoryEntryModel,
  LikedLibraryModel,
  PlaylistModel,
  sanitizeIdString,
  sanitizeOwnerKey,
  sanitizePlaylistPayload,
  sanitizeStudioPrefsPayload,
  sanitizeTrackPayload,
  StudioPrefsModel,
  UserModel,
  type CleanPlaylistPayload,
  type CleanTrackPayload,
} from '../models/MusicModels.ts';

// Ephemeral fallback secret per process if AUTH_SECRET env var is unset (never hardcoded literal)
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
function getAuthSecret(): string {
  return process.env.AUTH_SECRET?.trim() || EPHEMERAL_SECRET;
}

function hashPassword(password: string, saltHex: string): string {
  return crypto.scryptSync(password, saltHex, 64).toString('hex');
}

function signToken(userId: string, displayName: string, email: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      name: displayName,
      email,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getAuthSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token: string): {uid: string; name: string; email: string} | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expectedSig = crypto.createHmac('sha256', getAuthSecret()).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      uid?: string;
      name?: string;
      email?: string;
      exp?: number;
    };
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return {
      uid: parsed.uid,
      name: parsed.name || 'Musicfy Listener',
      email: parsed.email || '',
    };
  } catch {
    return null;
  }
}

function resolveEffectiveOwnerKey(req: Request): string {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const verified = verifyToken(authHeader.slice(7).trim());
    if (verified) {
      return sanitizeOwnerKey(`user-${verified.uid}`);
    }
  }
  const queryOwner = typeof req.query.ownerKey === 'string' ? req.query.ownerKey : undefined;
  const bodyOwner =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>).ownerKey
      : undefined;
  return sanitizeOwnerKey(queryOwner ?? bodyOwner);
}

function rejectUnsafeOperators(req: Request, res: Response, next: NextFunction): void {
  if (hasDisallowedOperatorKey(req.body) || hasDisallowedOperatorKey(req.query)) {
    res.status(400).json({error: 'Invalid characters in request payload.'});
    return;
  }
  next();
}

export function createMernRouter() {
  const router = express.Router();
  router.use(rejectUnsafeOperators);

  // Architecture & database health endpoint
  router.get('/status', (_req: Request, res: Response) => {
    const engine = getMernEngineMode();
    res.json({
      stack: 'MERN',
      engine,
      connected: engine === 'mongodb',
      mongooseVersion: mongoose.version,
      collections: ['users', 'playlists', 'likedlibraries', 'historyentries', 'studioprefs'],
    });
  });

  // Register MERN listener account (scrypt + HMAC-SHA256 Bearer token)
  router.post('/auth/register', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const displayName =
        typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 80) : '';
      const email =
        typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 160) : '';
      const password = typeof body.password === 'string' ? body.password : '';

      if (!displayName || !email || !email.includes('@') || password.length < 6) {
        res.status(400).json({
          error: 'Display name, valid email, and password (6+ characters) are required.',
        });
        return;
      }

      const salt = crypto.randomBytes(16).toString('hex');
      const passwordHash = hashPassword(password, salt);
      const userId = `u_${crypto.randomBytes(8).toString('hex')}`;
      const nowIso = new Date().toISOString();

      if (getMernEngineMode() === 'mongodb') {
        const existing = await UserModel.findOne({email}).lean();
        if (existing) {
          res.status(409).json({error: 'An account with this email already exists.'});
          return;
        }
        await UserModel.create({userId, displayName, email, passwordHash, salt});
      } else {
        const store = getLocalMernStore();
        const exists = Object.values(store.users).some((u) => u.email === email);
        if (exists) {
          res.status(409).json({error: 'An account with this email already exists.'});
          return;
        }
        store.users[email] = {
          userId,
          displayName,
          email,
          passwordHash,
          salt,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        persistLocalMernStore();
      }

      const token = signToken(userId, displayName, email);
      res.status(201).json({
        token,
        user: {userId, displayName, email},
      });
    } catch {
      res.status(500).json({error: 'Unable to create account right now.'});
    }
  });

  // Sign in to MERN listener account
  router.post('/auth/login', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const email =
        typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 160) : '';
      const password = typeof body.password === 'string' ? body.password : '';

      if (!email || !password) {
        res.status(400).json({error: 'Email and password are required.'});
        return;
      }

      let found:
        | {userId: string; displayName: string; email: string; passwordHash: string; salt: string}
        | null = null;

      if (getMernEngineMode() === 'mongodb') {
        found = (await UserModel.findOne({email}).lean()) as typeof found;
      } else {
        const store = getLocalMernStore();
        found = store.users[email] || null;
      }

      if (!found) {
        res.status(401).json({error: 'Invalid email or password.'});
        return;
      }

      const candidateHash = hashPassword(password, found.salt);
      const a = Buffer.from(candidateHash, 'hex');
      const b = Buffer.from(found.passwordHash, 'hex');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({error: 'Invalid email or password.'});
        return;
      }

      const token = signToken(found.userId, found.displayName, found.email);
      res.json({
        token,
        user: {userId: found.userId, displayName: found.displayName, email: found.email},
      });
    } catch {
      res.status(500).json({error: 'Unable to sign in right now.'});
    }
  });

  // Load full user workspace from MongoDB / MERN store
  router.get('/bootstrap', async (req: Request, res: Response) => {
    try {
      const ownerKey = resolveEffectiveOwnerKey(req);

      if (getMernEngineMode() === 'mongodb') {
        const [plDocs, likedDoc, histDocs, prefsDoc] = await Promise.all([
          PlaylistModel.find({ownerKey}).sort({updatedAt: -1}).limit(60).lean(),
          LikedLibraryModel.findOne({ownerKey}).lean(),
          HistoryEntryModel.find({ownerKey}).sort({playedAt: -1}).limit(150).lean(),
          StudioPrefsModel.findOne({ownerKey}).lean(),
        ]);

        res.json({
          engine: 'mongodb',
          ownerKey,
          playlists: plDocs.map((d: Record<string, unknown>) => ({
            id: d.playlistId,
            name: d.name,
            description: d.description || '',
            coverAccent: d.coverAccent || 'emerald',
            coverImage: d.coverImage,
            tracks: d.tracks || [],
            isFeatured: Boolean(d.isFeatured),
            createdAt: d.clientCreatedAt || new Date().toISOString(),
            updatedAt: d.clientUpdatedAt || new Date().toISOString(),
          })),
          likedTracks: likedDoc && Array.isArray((likedDoc as Record<string, unknown>).tracks)
            ? (likedDoc as Record<string, unknown>).tracks
            : null,
          history: histDocs.map((h: Record<string, unknown>) => ({
            id: h.entryId,
            track: h.track,
            playedAt: h.playedAt,
          })),
          studioPrefs: prefsDoc ? sanitizeStudioPrefsPayload(prefsDoc) : null,
        });
        return;
      }

      const store = getLocalMernStore();
      res.json({
        engine: 'server-store',
        ownerKey,
        playlists: (store.playlistsByOwner[ownerKey] as CleanPlaylistPayload[]) || [],
        likedTracks: (store.likedByOwner[ownerKey] as CleanTrackPayload[]) || null,
        history: store.historyByOwner[ownerKey] || [],
        studioPrefs: store.studioPrefsByOwner[ownerKey]
          ? sanitizeStudioPrefsPayload(store.studioPrefsByOwner[ownerKey])
          : null,
      });
    } catch (err) {
      console.error('MERN bootstrap error:', err);
      res.status(500).json({error: 'Failed to load MERN workspace data.'});
    }
  });

  // Upsert playlist
  router.put('/playlists/:id', async (req: Request, res: Response) => {
    try {
      const ownerKey = resolveEffectiveOwnerKey(req);
      const playlistId = sanitizeIdString(req.params.id, 120);
      const body = (req.body || {}) as Record<string, unknown>;
      const clean = sanitizePlaylistPayload({...body, id: playlistId});

      if (!playlistId || !clean) {
        res.status(400).json({error: 'Valid playlist id and name are required.'});
        return;
      }

      if (getMernEngineMode() === 'mongodb') {
        await PlaylistModel.findOneAndUpdate(
          {ownerKey, playlistId: clean.id},
          {
            ownerKey,
            playlistId: clean.id,
            name: clean.name,
            description: clean.description,
            coverAccent: clean.coverAccent,
            coverImage: clean.coverImage,
            tracks: clean.tracks,
            isFeatured: Boolean(clean.isFeatured),
            clientCreatedAt: clean.createdAt,
            clientUpdatedAt: clean.updatedAt,
          },
          {upsert: true, new: true}
        );
      } else {
        const store = getLocalMernStore();
        const existing = (store.playlistsByOwner[ownerKey] as CleanPlaylistPayload[]) || [];
        const idx = existing.findIndex((p) => p.id === clean.id);
        if (idx >= 0) {
          existing[idx] = clean;
        } else {
          existing.unshift(clean);
        }
        store.playlistsByOwner[ownerKey] = existing.slice(0, 60);
        persistLocalMernStore();
      }

      res.json({playlist: clean});
    } catch {
      res.status(500).json({error: 'Failed to save playlist.'});
    }
  });

  // Delete playlist
  router.delete('/playlists/:id', async (req: Request, res: Response) => {
    try {
      const ownerKey = resolveEffectiveOwnerKey(req);
      const playlistId = sanitizeIdString(req.params.id, 120);
      if (!playlistId) {
        res.status(400).json({error: 'Invalid playlist id.'});
        return;
      }

      if (getMernEngineMode() === 'mongodb') {
        await PlaylistModel.deleteOne({ownerKey, playlistId});
      } else {
        const store = getLocalMernStore();
        const existing = (store.playlistsByOwner[ownerKey] as CleanPlaylistPayload[]) || [];
        store.playlistsByOwner[ownerKey] = existing.filter((p) => p.id !== playlistId);
        persistLocalMernStore();
      }

      res.json({deleted: playlistId});
    } catch {
      res.status(500).json({error: 'Failed to delete playlist.'});
    }
  });

  // Sync liked tracks
  router.put('/liked', async (req: Request, res: Response) => {
    try {
      const ownerKey = resolveEffectiveOwnerKey(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const rawTracks = Array.isArray(body.tracks) ? body.tracks.slice(0, 200) : [];
      const tracks = rawTracks
        .map(sanitizeTrackPayload)
        .filter((t): t is CleanTrackPayload => Boolean(t));

      if (getMernEngineMode() === 'mongodb') {
        await LikedLibraryModel.findOneAndUpdate(
          {ownerKey},
          {ownerKey, tracks},
          {upsert: true, new: true}
        );
      } else {
        const store = getLocalMernStore();
        store.likedByOwner[ownerKey] = tracks;
        persistLocalMernStore();
      }

      res.json({count: tracks.length});
    } catch {
      res.status(500).json({error: 'Failed to save liked songs.'});
    }
  });

  // Record a play in listening history
  router.post('/history', async (req: Request, res: Response) => {
    try {
      const ownerKey = resolveEffectiveOwnerKey(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const cleanTrack = sanitizeTrackPayload(body.track);
      if (!cleanTrack) {
        res.status(400).json({error: 'Valid track is required.'});
        return;
      }
      const entryId =
        sanitizeIdString(body.id, 120) ||
        `h-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
      const playedAt =
        typeof body.playedAt === 'string' ? body.playedAt.slice(0, 64) : new Date().toISOString();

      if (getMernEngineMode() === 'mongodb') {
        await HistoryEntryModel.create({
          entryId,
          ownerKey,
          track: cleanTrack,
          playedAt,
        });
      } else {
        const store = getLocalMernStore();
        const existing = (store.historyByOwner[ownerKey] as Array<{id: string; track: CleanTrackPayload; playedAt: string}>) || [];
        existing.unshift({id: entryId, track: cleanTrack, playedAt});
        store.historyByOwner[ownerKey] = existing.slice(0, 200);
        persistLocalMernStore();
      }

      res.status(201).json({id: entryId, playedAt});
    } catch {
      res.status(500).json({error: 'Failed to record play history.'});
    }
  });

  // Clear listening history
  router.delete('/history', async (req: Request, res: Response) => {
    try {
      const ownerKey = resolveEffectiveOwnerKey(req);
      if (getMernEngineMode() === 'mongodb') {
        await HistoryEntryModel.deleteMany({ownerKey});
      } else {
        const store = getLocalMernStore();
        store.historyByOwner[ownerKey] = [];
        persistLocalMernStore();
      }
      res.json({cleared: true});
    } catch {
      res.status(500).json({error: 'Failed to clear listening history.'});
    }
  });

  // Save persistent Studio EQ & playback preferences
  router.put('/preferences', async (req: Request, res: Response) => {
    try {
      const ownerKey = resolveEffectiveOwnerKey(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const clean = sanitizeStudioPrefsPayload(body.studioPrefs ?? body);

      if (getMernEngineMode() === 'mongodb') {
        await StudioPrefsModel.findOneAndUpdate(
          {ownerKey},
          {ownerKey, ...clean},
          {upsert: true, new: true}
        );
      } else {
        const store = getLocalMernStore();
        store.studioPrefsByOwner[ownerKey] = clean;
        persistLocalMernStore();
      }

      res.json({studioPrefs: clean});
    } catch {
      res.status(500).json({error: 'Failed to save Studio EQ preferences.'});
    }
  });

  return router;
}
