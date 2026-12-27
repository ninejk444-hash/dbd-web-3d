import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { type ClientToServerMessage, NET_PROTOCOL_VERSION, type ServerToClientMessage } from '../../src/net/NetProtocol';
import { type ConnectedClient, RoomManager } from './RoomManager';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '0.0.0.0';
const MAX_PAYLOAD_BYTES = 24 * 1024;
const MAX_CLIENTS = Number(process.env.MAX_CLIENTS ?? 400);
const HEARTBEAT_INTERVAL_MS = 15_000;
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT =
  path.basename(__dirname) === 'dist-server'
    ? path.resolve(__dirname, '..')
    : path.resolve(__dirname, '..', '..');
const DIST_DIR = path.resolve(PROJECT_ROOT, 'dist');
const RELEASES_DIR = path.resolve(PROJECT_ROOT, 'releases');
const PUBLIC_MODELS_DIR = path.resolve(PROJECT_ROOT, 'public', 'models');
const DIST_MODELS_DIR = path.resolve(DIST_DIR, 'models');
const HAS_BUILT_CLIENT = fs.existsSync(path.join(DIST_DIR, 'index.html'));

const MODEL_EXTENSIONS = new Set(['.glb', '.gltf', '.fbx']);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.fbx': 'application/octet-stream',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.txt': 'text/plain; charset=utf-8',
  '.apk': 'application/vnd.android.package-archive',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function scanModelDir(rootDir: string, relativePrefix = ''): string[] {
  if (!fs.existsSync(rootDir)) return [];
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry.name);
    const relPath = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      results.push(...scanModelDir(fullPath, relPath));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (MODEL_EXTENSIONS.has(ext)) {
        results.push(relPath);
      }
    }
  }
  return results;
}

function isOriginAllowed(origin: string | undefined): boolean {
  if (ALLOWED_ORIGINS.length === 0) return true;
  if (!origin) return true;
  return ALLOWED_ORIGINS.includes(origin);
}

function serveStaticFile(reqPath: string, method: string, res: http.ServerResponse): boolean {
  if (!HAS_BUILT_CLIENT) return false;

  const decoded = decodeURIComponent(reqPath.split('?')[0] || '/');
  const cleanRel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const resolved = path.resolve(DIST_DIR, cleanRel);

  // Guard against directory traversal
  if (!resolved.startsWith(DIST_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return true;
  }

  let filePath = resolved;
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // Only SPA-fallback for routes without a file extension
    if (path.extname(cleanRel)) {
      return false;
    }
    filePath = path.join(DIST_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
  const stat = fs.statSync(filePath);
  const isHashedAsset = cleanRel.startsWith('assets/');

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': stat.size,
    'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (method === 'HEAD') {
    res.end();
    return true;
  }
  fs.createReadStream(filePath).pipe(res);
  return true;
}

const roomManager = new RoomManager();
let nextClientSeq = 1;

const httpServer = http.createServer((req, res) => {
  const origin = req.headers.origin;
  if (origin && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGINS.length > 0 ? origin : '*');
  } else if (ALLOWED_ORIGINS.length === 0) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  const method = req.method ?? 'GET';
  if (method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const urlPath = (req.url ?? '/').split('?')[0];

  if (urlPath === '/health' || urlPath === '/api/server-health' || (!HAS_BUILT_CLIENT && urlPath === '/')) {
    const stats = roomManager.getStats();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(
      JSON.stringify({
        ok: true,
        service: 'ashes-before-dawn-server',
        phase: 9,
        protocolVersion: NET_PROTOCOL_VERSION,
        servesStaticClient: HAS_BUILT_CLIENT,
        ...stats,
        uptimeSec: Math.round(process.uptime()),
      }),
    );
    return;
  }

  if (urlPath === '/api/models-scan') {
    const targetDir = fs.existsSync(DIST_MODELS_DIR) ? DIST_MODELS_DIR : PUBLIC_MODELS_DIR;
    const files = scanModelDir(targetDir);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ files }));
    return;
  }

  if (urlPath === '/download/AshesBeforeDawn-Android.apk' && (method === 'GET' || method === 'HEAD')) {
    const apkPath = path.join(RELEASES_DIR, 'AshesBeforeDawn-Android.apk');
    if (!fs.existsSync(apkPath)) {
      res.writeHead(302, {
        Location: 'https://github.com/ninejk444-hash/dbd-web-3d/raw/main/releases/AshesBeforeDawn-Android.apk',
        'Cache-Control': 'no-cache',
      });
      res.end();
      return;
    }
    const stat = fs.statSync(apkPath);
    res.writeHead(200, {
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Length': stat.size,
      'Content-Disposition': 'attachment; filename="AshesBeforeDawn-Android.apk"',
      'Cache-Control': 'no-cache',
    });
    if (method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(apkPath).pipe(res);
    return;
  }

  if ((method === 'GET' || method === 'HEAD') && serveStaticFile(req.url ?? '/', method, res)) {
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: 'Not Found' }));
});

interface AliveWebSocket extends WebSocket {
  isAlive?: boolean;
}

const wss = new WebSocketServer({
  server: httpServer,
  maxPayload: MAX_PAYLOAD_BYTES,
  // Disable per-message zlib deflate to avoid CPU stalls on shared cloud vCPUs & keep p99 latency flat
  perMessageDeflate: false,
  verifyClient: (info, cb) => {
    if (wss.clients.size >= MAX_CLIENTS) {
      cb(false, 503, 'Server full');
      return;
    }
    if (!isOriginAllowed(info.origin)) {
      cb(false, 403, 'Origin not allowed');
      return;
    }
    cb(true);
  },
});

wss.on('connection', (rawWs: WebSocket, req) => {
  const ws = rawWs as AliveWebSocket;
  // Disable Nagle's algorithm (TCP_NODELAY) immediately — eliminates 40-200ms artificial packet coalescing lag!
  try {
    req.socket?.setNoDelay?.(true);
    req.socket?.setKeepAlive?.(true, 10_000);
  } catch {
    // Ignore on non-TCP mock sockets
  }
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  const clientId = `cli_${nextClientSeq++}_${Math.random().toString(36).slice(2, 6)}`;
  const reconnectToken = `tok_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const send = (msg: ServerToClientMessage): void => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  };
  const getBufferedAmount = (): number => (ws.readyState === WebSocket.OPEN ? ws.bufferedAmount : 0);

  const client: ConnectedClient = {
    id: clientId,
    reconnectToken,
    name: `Player-${nextClientSeq - 1}`,
    roomCode: null,
    send,
    getBufferedAmount,
    lastChatMs: 0,
  };

  roomManager.registerClient(client);
  send({
    type: 'welcome',
    clientId,
    reconnectToken,
    protocolVersion: NET_PROTOCOL_VERSION,
    serverTime: Date.now(),
  });

  ws.on('message', (data) => {
    ws.isAlive = true;
    try {
      const raw = typeof data === 'string' ? data : data.toString('utf8');
      if (raw.length > MAX_PAYLOAD_BYTES) return;
      const parsed = JSON.parse(raw) as ClientToServerMessage;
      if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') return;
      roomManager.handleMessage(client, parsed);
    } catch {
      send({ type: 'error', code: 'MALFORMED_JSON', message: 'รูปแบบข้อมูลแพ็กเก็ตไม่ถูกต้อง' });
    }
  });

  ws.on('close', () => {
    roomManager.unregisterClient(clientId);
  });

  ws.on('error', () => {
    roomManager.unregisterClient(clientId);
  });
});

// Reap dead half-open WebSocket connections & stale idle rooms
const heartbeatTimer = setInterval(() => {
  for (const rawWs of wss.clients) {
    const ws = rawWs as AliveWebSocket;
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch {
      ws.terminate();
    }
  }
}, HEARTBEAT_INTERVAL_MS);

const idleCleanupTimer = setInterval(() => {
  roomManager.cleanupIdleRooms();
}, 60_000);

httpServer.listen(PORT, HOST, () => {
  console.log(`[Ashes Before Dawn] Authoritative 4v1 Multiplayer Server listening on http://${HOST}:${PORT}`);
  console.log(`[Ashes Before Dawn] WebSocket endpoint: ws://${HOST}:${PORT}/ws`);
  console.log(`[Ashes Before Dawn] Health endpoint: http://127.0.0.1:${PORT}/health`);
  if (HAS_BUILT_CLIENT) {
    console.log(`[Ashes Before Dawn] Serving built web client from ${DIST_DIR}`);
  } else {
    console.log(`[Ashes Before Dawn] No dist/ build found — running in API/WebSocket-only mode (run "npm run build" for unified hosting)`);
  }
});

let shuttingDown = false;
function shutdown(): void {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(heartbeatTimer);
  clearInterval(idleCleanupTimer);
  roomManager.dispose();

  for (const ws of wss.clients) {
    try {
      ws.terminate();
    } catch {
      // Ignore
    }
  }

  const forceExit = setTimeout(() => process.exit(0), 4000);
  forceExit.unref();

  wss.close(() => {
    httpServer.close(() => process.exit(0));
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', (err) => {
  console.error('[Ashes Before Dawn] Uncaught exception:', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[Ashes Before Dawn] Unhandled rejection:', reason);
});
