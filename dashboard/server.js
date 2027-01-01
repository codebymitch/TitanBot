import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { handleApiRequest } from './lib/router.js';
import { applySecurityHeaders, sendJson } from './lib/security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3001);

function mimeType(file) {
  const ext = path.extname(file).toLowerCase();
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.gif': 'image/gif',
  };
  return types[ext] || 'application/octet-stream';
}

function serveProductionFile(req, res, pathname) {
  const dist = path.join(__dirname, 'dist');
  if (!fs.existsSync(dist)) {
    return sendJson(req, res, 404, { error: 'Frontend build not found.' });
  }

  let requested = pathname === '/' ? '/index.html' : pathname;
  const resolvedDist = path.resolve(dist);
  const filePath = path.resolve(dist, '.' + requested);

  if (!filePath.startsWith(resolvedDist)) {
    return sendJson(req, res, 403, { error: 'Forbidden.' });
  }

  applySecurityHeaders(res);
  res.removeHeader('X-Frame-Options');
  res.setHeader(
    'Content-Security-Policy',
    "frame-ancestors 'self' https://discord.com https://*.discord.com https://*.discordsays.com"
  );
  if (
    pathname === '/servers' ||
    pathname.startsWith('/servers/') ||
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/portal')
  ) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    res.writeHead(200, { 'Content-Type': mimeType(filePath) });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  const index = path.join(dist, 'index.html');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(index).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    // Never trust req.headers.host for redirects; parse path/query against fixed local origin
    const url = new URL(req.url, 'http://local.invalid');
    const pathname = url.pathname;

    if (pathname.startsWith('/auth/') || pathname.startsWith('/api/')) {
      return await handleApiRequest(req, res, pathname, url);
    }

    if (process.env.NODE_ENV === 'production') {
      return serveProductionFile(req, res, pathname);
    }

    return sendJson(req, res, 404, { error: 'Not found.' });
  } catch (error) {
    console.error('FallenAngel server error:', error);
    if (!res.headersSent) {
      return sendJson(req, res, 500, { error: 'Internal server error.' });
    }
    res.end();
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`FallenAngel dashboard backend running on port ${PORT}`);
});

if (process.env.NODE_ENV !== 'production' && process.env.DISABLE_VITE_SPAWN !== '1') {
  const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const vite = spawn(npmCommand, ['run', 'dev:web'], { stdio: 'inherit', shell: true });
  process.on('SIGINT', () => {
    vite.kill();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    vite.kill();
    process.exit(0);
  });
}