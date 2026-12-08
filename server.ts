import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createCampusStore, type CampusStore } from './server/campusStore.ts';
import { diagnoseMaintenanceAsset, generateCampusBrief } from './server/geminiClient.ts';
import {
  AiBriefRequestSchema,
  AiDiagnoseRequestSchema,
  CreateMaintenanceSchema,
  CreateSessionSchema,
  OptimizeRequestSchema,
  UpdateMaintenanceStatusSchema,
} from './src/shared/validation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface RateBucket {
  count: number;
  windowStart: number;
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || 'local';
    const now = Date.now();
    const existing = buckets.get(key);

    if (!existing || now - existing.windowStart > windowMs) {
      buckets.set(key, { count: 1, windowStart: now });
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      const retryAfterSec = Math.ceil((windowMs - (now - existing.windowStart)) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, retryAfterSec)));
      res.status(429).json({
        error: 'Rate limit exceeded for AI operations. Please wait a moment and try again.',
      });
      return;
    }

    existing.count += 1;
    next();
  };
}

export interface CreateAppOptions {
  store?: CampusStore;
  aiHandlers?: {
    diagnose?: typeof diagnoseMaintenanceAsset;
    brief?: typeof generateCampusBrief;
  };
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  const store = options.store ?? createCampusStore();
  const diagnoseFn = options.aiHandlers?.diagnose ?? diagnoseMaintenanceAsset;
  const briefFn = options.aiHandlers?.brief ?? generateCampusBrief;

  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Baseline HTTP security headers (iframe-compatible)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const aiRateLimiter = createRateLimiter(12, 60_000);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'campusgrid-api',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/campus/state', (_req, res) => {
    res.json(store.getSnapshot());
  });

  app.post('/api/campus/sessions', (req, res, next) => {
    try {
      const parsed = CreateSessionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid course session payload.',
          details: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
        });
        return;
      }
      const created = store.addSession(parsed.data);
      res.status(201).json({
        session: created,
        snapshot: store.getSnapshot(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/campus/sessions/:id', (req, res) => {
    const id = req.params.id;
    if (!/^[a-zA-Z0-9_-]{3,40}$/.test(id)) {
      res.status(400).json({ error: 'Invalid session identifier.' });
      return;
    }
    const removed = store.removeSession(id);
    if (!removed) {
      res.status(404).json({ error: 'Course session not found.' });
      return;
    }
    res.json({ snapshot: store.getSnapshot() });
  });

  app.post('/api/campus/optimize', (req, res) => {
    const parsed = OptimizeRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid optimization configuration.',
        details: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
      return;
    }
    const snapshot = store.runOptimization(parsed.data);
    res.json({ snapshot });
  });

  app.post('/api/campus/reset', (_req, res) => {
    res.json({ snapshot: store.reset() });
  });

  app.post('/api/campus/maintenance', (req, res) => {
    const parsed = CreateMaintenanceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid maintenance sensor input.',
        details: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
      return;
    }
    const created = store.addMaintenanceAsset(parsed.data);
    res.status(201).json({
      asset: created,
      snapshot: store.getSnapshot(),
    });
  });

  app.patch('/api/campus/maintenance/:id', (req, res) => {
    const id = req.params.id;
    if (!/^[a-zA-Z0-9_-]{3,40}$/.test(id)) {
      res.status(400).json({ error: 'Invalid maintenance asset identifier.' });
      return;
    }
    const parsed = UpdateMaintenanceStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status value.' });
      return;
    }
    const updated = store.updateMaintenanceStatus(id, parsed.data.status);
    if (!updated) {
      res.status(404).json({ error: 'Maintenance asset not found.' });
      return;
    }
    res.json({
      asset: updated,
      snapshot: store.getSnapshot(),
    });
  });

  app.post('/api/ai/diagnose', aiRateLimiter, async (req, res, next) => {
    try {
      const parsed = AiDiagnoseRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid assetId for diagnosis.' });
        return;
      }
      const asset = store.getMaintenanceAssetById(parsed.data.assetId);
      if (!asset) {
        res.status(404).json({ error: 'Maintenance asset not found.' });
        return;
      }
      const diagnosis = await diagnoseFn(asset);
      res.json({ diagnosis });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ai/brief', aiRateLimiter, async (req, res, next) => {
    try {
      const parsed = AiBriefRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid focusArea for brief generation.' });
        return;
      }
      const snapshot = store.getSnapshot();
      const brief = await briefFn(snapshot, parsed.data.focusArea);
      res.json({ brief });
    } catch (err) {
      next(err);
    }
  });

  // Centralized API error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const statusCode =
      typeof err === 'object' && err !== null && 'statusCode' in err
        ? Number((err as { statusCode?: number }).statusCode) || 500
        : 500;
    const message = err instanceof Error ? err.message : 'Unexpected server error.';
    if (statusCode >= 500) {
      console.error('[CampusGrid API Error]', err);
    }
    res.status(statusCode).json({ error: message });
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CampusGrid server listening on http://localhost:${PORT}`);
  });
}

const isDirectEntry =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectEntry) {
  startServer().catch((err) => {
    console.error('Failed to start CampusGrid server:', err);
    process.exit(1);
  });
}
