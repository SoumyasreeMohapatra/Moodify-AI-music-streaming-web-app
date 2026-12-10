import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';
import express, {type Request, type Response} from 'express';
import type {ServerTrack} from '../../server.ts';

export interface VibeDjTrack extends ServerTrack {
  linerNote: string;
  energy: number;
}

export interface VibeDjResponse {
  vibeTitle: string;
  sceneSummary: string;
  recommendedEqPresetId: 'flat' | 'bass' | 'vocal' | 'acoustic' | 'electronic' | 'latenight';
  eqReason: string;
  recommendedEnergy: number;
  tracks: VibeDjTrack[];
  swapPool: VibeDjTrack[];
}

export interface VibeDjDeps {
  searchItunesTracks: (
    term: string,
    options?: {limit?: number; language?: string; genre?: string; country?: string}
  ) => Promise<ServerTrack[]>;
  fetchAudiusTracks: (query: string, genre: string, limit?: number) => Promise<ServerTrack[]>;
  searchCsvCatalog: (query: string, genre: string, limit?: number) => ServerTrack[];
}

const VALID_PRESETS = new Set([
  'flat',
  'bass',
  'vocal',
  'acoustic',
  'electronic',
  'latenight',
]);

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

let sharedAiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets to use the AI Vibe & Scene DJ.'
    );
  }
  if (!sharedAiClient) {
    sharedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedAiClient;
}

interface CuratedSlot {
  title: string;
  artist: string;
  language: string;
  genre: string;
  energy: number;
  linerNote: string;
}

async function resolveCuratedSlot(
  slot: CuratedSlot,
  deps: VibeDjDeps
): Promise<VibeDjTrack | null> {
  const query = `${slot.artist} ${slot.title}`.trim();
  const energy = Math.max(5, Math.min(100, Math.round(Number(slot.energy) || 50)));
  const linerNote = String(slot.linerNote || '').trim();

  // 1. Primary catalog: Apple iTunes Search API (clean metadata, 600x600 art, previewUrl)
  const itunesMatches = await deps.searchItunesTracks(query, {
    limit: 3,
    language: slot.language || 'All',
  });
  if (itunesMatches.length > 0) {
    const t = itunesMatches[0];
    return {
      ...t,
      language: slot.language || t.language,
      genre: t.genre || slot.genre,
      linerNote,
      energy,
    };
  }

  // 2. Try Audius independent stream search
  const audiusMatches = await deps.fetchAudiusTracks(query, slot.genre || 'All', 2);
  if (audiusMatches.length > 0) {
    const t = audiusMatches[0];
    return {
      ...t,
      language: slot.language || t.language,
      genre: slot.genre || t.genre,
      linerNote,
      energy,
    };
  }

  // 3. Fallback to 50K CSV catalog match (resolves on play)
  const csvMatches = deps.searchCsvCatalog(query, 'All', 2);
  if (csvMatches.length > 0) {
    const t = csvMatches[0];
    return {
      ...t,
      language: slot.language || t.language,
      genre: slot.genre || t.genre,
      linerNote,
      energy,
    };
  }

  // 4. Construct on-demand resolvable catalog entry so all 12 AI selections remain playable
  const slugId = `ai-${Buffer.from(`${slot.artist}::${slot.title}`)
    .toString('base64url')
    .slice(0, 24)}`;
  return {
    id: slugId,
    title: slot.title,
    artist: slot.artist,
    album: 'AI Vibe Mix',
    genre: slot.genre || 'Music',
    language: slot.language || 'Global',
    duration: 215,
    artwork: '',
    streamUrl: '',
    source: 'csv',
    isFullTrack: true,
    bitrateLabel: 'Full Track · Resolve on Play',
    releaseYear: '2025',
    linerNote,
    energy,
  };
}

export function registerVibeDjRoutes(app: express.Express, deps: VibeDjDeps) {
  app.post('/api/ai/vibe-dj', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 500) : '';
      const rawImageBase64 =
        typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
      const rawMime =
        typeof body.imageMimeType === 'string' ? body.imageMimeType.trim().toLowerCase() : '';

      if (!prompt && !rawImageBase64) {
        res.status(400).json({
          error: 'Describe your moment or upload a photo of your surroundings to generate a mix.',
        });
        return;
      }

      if (rawImageBase64) {
        if (!ALLOWED_IMAGE_MIME_TYPES.has(rawMime)) {
          res.status(400).json({
            error: 'Unsupported image format. Please upload a JPEG, PNG, or WebP photo.',
          });
          return;
        }
        if (rawImageBase64.length > 5_500_000) {
          res.status(400).json({
            error: 'Image is too large. Please choose a photo under 4 MB.',
          });
          return;
        }
      }

      const ai = getGeminiClient();

      const instruction = `You are Moodify's AI Vibe & Scene DJ.
Analyze the listener's moment description and/or attached scene photograph.
1. Create a short, evocative mix title (3-5 words) and a warm 1-2 sentence scene reflection.
2. Pick the single best Studio EQ preset id from: "flat", "bass", "vocal", "acoustic", "electronic", "latenight".
3. Estimate the natural baseline energy of the scene (1 to 100).
4. Curate EXACTLY 16 real, well-known songs spanning multiple languages and regions (e.g. English, Hindi, Korean, Spanish, Japanese, French, Instrumental/Lo-Fi) that authentically match the scene:
   - First 12 songs ("primarySlots"): ordered as a flowing 12-track setlist with varied energy centered around the scene's mood.
   - Next 4 songs ("swapSlots"): 2 extra ultra-calm tracks (energy 10-30) and 2 extra high-energy tracks (energy 82-98) for real-time Vibe Shift swapping.
5. For every song, write a concise 1-sentence liner note explaining specifically WHY that song fits the user's moment or photo.`;

      const userText = prompt
        ? `Listener moment: "${prompt}".${rawImageBase64 ? ' Also consider the attached scene photo.' : ''}`
        : 'Analyze the mood, lighting, environment, and atmosphere of this scene photograph and curate the soundtrack.';

      const parts: Array<
        {text: string} | {inlineData: {mimeType: string; data: string}}
      > = [];
      if (rawImageBase64) {
        parts.push({
          inlineData: {
            mimeType: rawMime === 'image/jpg' ? 'image/jpeg' : rawMime,
            data: rawImageBase64,
          },
        });
      }
      parts.push({text: userText});

      const slotSchema = {
        type: Type.OBJECT,
        properties: {
          title: {type: Type.STRING, description: 'Exact song title'},
          artist: {type: Type.STRING, description: 'Primary performing artist name'},
          language: {
            type: Type.STRING,
            description: 'Song language (e.g. English, Hindi, Korean, Spanish, Japanese, Instrumental)',
          },
          genre: {type: Type.STRING, description: 'Music genre'},
          energy: {type: Type.INTEGER, description: 'Energy level 1 to 100'},
          linerNote: {
            type: Type.STRING,
            description: 'One concise sentence explaining why this song fits the moment.',
          },
        },
        required: ['title', 'artist', 'language', 'genre', 'energy', 'linerNote'],
      };

      const requestConfig = {
        model: 'gemini-4-hydrogen',
        contents: {parts},
        config: {
          systemInstruction: instruction,
          thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              vibeTitle: {type: Type.STRING},
              sceneSummary: {type: Type.STRING},
              recommendedEqPresetId: {type: Type.STRING},
              eqReason: {type: Type.STRING},
              recommendedEnergy: {type: Type.INTEGER},
              primarySlots: {
                type: Type.ARRAY,
                items: slotSchema,
              },
              swapSlots: {
                type: Type.ARRAY,
                items: slotSchema,
              },
            },
            required: [
              'vibeTitle',
              'sceneSummary',
              'recommendedEqPresetId',
              'eqReason',
              'recommendedEnergy',
              'primarySlots',
              'swapSlots',
            ],
          },
        },
      };

      let response;
      try {
        response = await ai.models.generateContent(requestConfig);
      } catch (firstErr) {
        const firstMsg = firstErr instanceof Error ? firstErr.message : '';
        if (
          firstMsg.includes('503') ||
          firstMsg.includes('UNAVAILABLE') ||
          firstMsg.includes('429')
        ) {
          await new Promise((r) => setTimeout(r, 900));
          response = await ai.models.generateContent(requestConfig);
        } else {
          throw firstErr;
        }
      }

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as {
        vibeTitle?: string;
        sceneSummary?: string;
        recommendedEqPresetId?: string;
        eqReason?: string;
        recommendedEnergy?: number;
        primarySlots?: CuratedSlot[];
        swapSlots?: CuratedSlot[];
      };

      const rawPrimary = Array.isArray(parsed.primarySlots) ? parsed.primarySlots.slice(0, 12) : [];
      const rawSwap = Array.isArray(parsed.swapSlots) ? parsed.swapSlots.slice(0, 6) : [];

      if (rawPrimary.length === 0) {
        res.status(502).json({error: 'AI DJ could not generate a playlist right now. Please try again.'});
        return;
      }

      // Resolve all tracks concurrently against real playable audio sources
      const [resolvedPrimary, resolvedSwap] = await Promise.all([
        Promise.all(rawPrimary.map((slot) => resolveCuratedSlot(slot, deps))),
        Promise.all(rawSwap.map((slot) => resolveCuratedSlot(slot, deps))),
      ]);

      const tracks = resolvedPrimary.filter((t): t is VibeDjTrack => Boolean(t));
      const swapPool = resolvedSwap.filter((t): t is VibeDjTrack => Boolean(t));

      const rawPreset = String(parsed.recommendedEqPresetId || 'flat').toLowerCase().trim();
      const recommendedEqPresetId = (
        VALID_PRESETS.has(rawPreset) ? rawPreset : 'flat'
      ) as VibeDjResponse['recommendedEqPresetId'];

      const payload: VibeDjResponse = {
        vibeTitle: String(parsed.vibeTitle || 'Your AI Vibe Mix').slice(0, 80),
        sceneSummary: String(parsed.sceneSummary || 'Curated to match your moment.').slice(0, 280),
        recommendedEqPresetId,
        eqReason: String(parsed.eqReason || 'Matched to your scene atmosphere.').slice(0, 180),
        recommendedEnergy: Math.max(1, Math.min(100, Math.round(Number(parsed.recommendedEnergy) || 55))),
        tracks,
        swapPool,
      };

      res.json(payload);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to reach AI Vibe DJ.';
      console.error('AI Vibe DJ error:', err);
      if (rawMsg.includes('GEMINI_API_KEY')) {
        res.status(503).json({error: rawMsg});
        return;
      }
      if (rawMsg.includes('503') || rawMsg.includes('UNAVAILABLE')) {
        res.status(503).json({
          error: 'AI DJ is momentarily busy. Please try again in a few seconds.',
        });
        return;
      }
      res.status(500).json({error: 'Could not generate a mix right now. Please try again.'});
    }
  });
}
