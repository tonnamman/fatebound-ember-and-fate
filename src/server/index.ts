import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import type { WsClientMessage } from '../shared/index.js';
import { RoomManager } from './roomManager.js';

export interface FateboundServerInstance {
  app: express.Express;
  server: http.Server;
  wss: WebSocketServer;
  roomManager: RoomManager;
  port: number;
  close: () => Promise<void>;
}

function resolveClientDistDir(): string | null {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(currentDir, '../client'),
    path.resolve(currentDir, '../../dist/client'),
    path.resolve(process.cwd(), 'dist/client'),
  ];

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

export function createApp(): {
  app: express.Express;
  server: http.Server;
  wss: WebSocketServer;
  roomManager: RoomManager;
} {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true, mode: 'fatebound-server' });
  });

  const clientDistDir = resolveClientDistDir();
  if (clientDistDir) {
    app.use(express.static(clientDistDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      const indexPath = path.join(clientDistDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
        return;
      }
      next();
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  const roomManager = new RoomManager();

  wss.on('connection', (ws: WebSocket) => {
    ws.on('message', (rawData) => {
      let parsed: unknown;
      try {
        const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
        parsed = JSON.parse(text);
      } catch {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'ERROR',
              code: 'INVALID_JSON',
              messageEn: 'Malformed JSON payload.',
              messageTh: 'รูปแบบข้อมูล JSON ไม่ถูกต้อง',
            })
          );
        }
        return;
      }

      if (!parsed || typeof parsed !== 'object' || typeof (parsed as { type?: unknown }).type !== 'string') {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'ERROR',
              code: 'INVALID_MESSAGE',
              messageEn: 'Invalid WebSocket message structure.',
              messageTh: 'โครงสร้างคำสั่ง WebSocket ไม่ถูกต้อง',
            })
          );
        }
        return;
      }

      roomManager.handleMessage(ws, parsed as WsClientMessage);
    });

    ws.on('close', () => {
      roomManager.handleDisconnect(ws);
    });

    ws.on('error', () => {
      roomManager.handleDisconnect(ws);
    });
  });

  return { app, server, wss, roomManager };
}

export async function startServer(port?: number): Promise<FateboundServerInstance> {
  const targetPort = port !== undefined ? port : Number(process.env.PORT ?? 3001);
  const { app, server, wss, roomManager } = createApp();

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(targetPort);
  });

  const addr = server.address();
  const boundPort = typeof addr === 'object' && addr ? addr.port : targetPort;

  const close = async (): Promise<void> => {
    roomManager.disposeAll();
    for (const client of wss.clients) {
      client.terminate();
    }
    await new Promise<void>((resolve) => {
      wss.close(() => resolve());
    });
    if (server.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    }
  };

  return {
    app,
    server,
    wss,
    roomManager,
    port: boundPort,
    close,
  };
}

const isMainEntry = (() => {
  if (process.env.NODE_ENV === 'test' || process.env.VITEST) {
    return false;
  }
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return path.resolve(entry) === path.resolve(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMainEntry) {
  startServer()
    .then((instance) => {
      console.log(`Fatebound Co-op server listening on http://localhost:${instance.port} (WS /ws)`);
    })
    .catch((err) => {
      console.error('Failed to start Fatebound server:', err);
      process.exit(1);
    });
}
