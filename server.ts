import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { handleAssistantChat, handleAssistantStatus } from './api/_assistantCore.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  if (IS_PROD) {
    app.set('trust proxy', 1);
  }

  app.use((req: Request, res: Response, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');

    if (IS_PROD) {
      res.setHeader(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains; preload'
      );
      res.setHeader('X-Frame-Options', 'DENY');

      const rawProto = req.headers['x-forwarded-proto'];
      const proto = (Array.isArray(rawProto) ? rawProto[0] : rawProto)
        ?.split(',')[0]
        ?.trim()
        .toLowerCase();
      const rawHost = (req.headers.host || '').trim();
      const host = rawHost.split(':')[0].toLowerCase();
      const isValidHost = /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(rawHost);
      const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
      if (proto === 'http' && isValidHost && !isLocal) {
        res.redirect(301, `https://${rawHost}${req.originalUrl}`);
        return;
      }
    }

    next();
  });

  app.use(express.json({ limit: '512kb' }));

  app.get('/api/assistant/status', (req: Request, res: Response) => {
    handleAssistantStatus(req, res);
  });

  app.post('/api/assistant/chat', async (req: Request, res: Response) => {
    await handleAssistantChat(req, res);
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexPath = path.join(distDir, 'index.html');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((_req: Request, res: Response) => {
        res.sendFile(indexPath);
      });
    }
  }

  app.listen(PORT, HOST, () => {
    console.log(`[Tommy Oliver] Server listening on http://${HOST}:${PORT} (${IS_PROD ? 'prod' : 'dev'})`);
  });
}

startServer().catch((err) => {
  console.error('[Tommy Oliver] Failed to start server:', err);
  process.exit(1);
});
