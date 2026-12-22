import { createServer, type Server } from 'node:http';
import type { Client } from 'discord.js';
import { prisma } from './db.js';

/** GET /health -> 200 only when Discord gateway is ready AND the database answers. */
export function startHealth(client: Client, port: number): Server {
  const server = createServer(async (req, res) => {
    if (req.url !== '/health' && req.url !== '/') { res.writeHead(404).end(); return; }
    const discord = client.isReady();
    let db = false;
    try { await prisma.$queryRaw`SELECT 1`; db = true; } catch { /* reported below */ }
    res.writeHead(discord && db ? 200 : 503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: discord && db ? 'ok' : 'degraded', discord, db, uptimeSec: Math.floor(process.uptime()) }));
  });
  server.listen(port, '0.0.0.0');
  return server;
}
