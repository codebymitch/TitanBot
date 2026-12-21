import type { Client } from 'discord.js';
import { prisma } from '../db.js';
import { log } from '../utils/logger.js';
import { endGiveaway } from '../services/giveaway.js';
import { blackjackAct } from '../services/casino.js';
import { createBackup, unlock } from '../services/security.js';
import { pruneEvents } from '../services/dedupe.js';
import { bjEmbed, bjRow } from '../commands/economy.js';

const BACKUP_EVERY_MS = 6 * 3_600_000;
let timer: NodeJS.Timeout | null = null;
let busy = false;

async function run(client: Client, kind: string, refId: string) {
  switch (kind) {
    case 'GIVEAWAY_END': await endGiveaway(client, refId); break;
    case 'BJ_TIMEOUT': {
      const g = await prisma.casinoGame.findUnique({ where: { id: refId } });
      if (!g || g.status !== 'ACTIVE') break;
      const v = await blackjackAct(refId, null, 'stand');
      if (g.channelId && g.messageId) {
        const ch = await client.channels.fetch(g.channelId).catch(() => null);
        const msg = ch?.isTextBased() ? await ch.messages.fetch(g.messageId).catch(() => null) : null;
        await msg?.edit({ embeds: [bjEmbed(v.state, v.wager, { result: v.result ?? 'lose', payout: v.payout ?? 0n })], components: [bjRow(refId, true)] }).catch(() => undefined);
      }
      break;
    }
    case 'LOCKDOWN_END': { const guild = client.guilds.cache.get(refId); if (guild) await unlock(guild, 'lockdown expired'); else await prisma.guildConfig.updateMany({ where: { guildId: refId }, data: { lockedAt: null, lockdownUntil: null } }); break; }
    case 'BACKUP': {
      const guild = client.guilds.cache.get(refId);
      if (guild) await createBackup(guild, 'scheduled');
      await prisma.scheduledTask.update({ where: { kind_refId: { kind, refId } }, data: { status: 'PENDING', runAt: new Date(Date.now() + BACKUP_EVERY_MS), attempts: 0 } });
      return 'rescheduled';
    }
    default: log.warn('unknown task kind', { kind });
  }
}

export async function tick(client: Client) {
  if (busy) return;
  busy = true;
  try {
    const due = await prisma.scheduledTask.findMany({ where: { status: 'PENDING', runAt: { lte: new Date() } }, orderBy: { runAt: 'asc' }, take: 25 });
    for (const t of due) {
      // Claim atomically so only one worker/process runs a task.
      const claimed = await prisma.scheduledTask.updateMany({ where: { id: t.id, status: 'PENDING' }, data: { status: 'RUNNING', attempts: { increment: 1 } } });
      if (claimed.count !== 1) continue;
      try {
        const r = await run(client, t.kind, t.refId);
        if (r !== 'rescheduled') await prisma.scheduledTask.deleteMany({ where: { id: t.id } });
      } catch (e) {
        log.error('task failed', { kind: t.kind, ref: t.refId, err: e });
        const dead = t.attempts + 1 >= 5;
        await prisma.scheduledTask.updateMany({ where: { id: t.id }, data: { status: dead ? 'FAILED' : 'PENDING', runAt: new Date(Date.now() + 30_000), lastError: String(e).slice(0, 300) } });
      }
    }
  } finally { busy = false; }
}

export async function startScheduler(client: Client) {
  // Restart recovery: tasks left RUNNING by a crashed process are retried (all handlers are idempotent).
  const r = await prisma.scheduledTask.updateMany({ where: { status: 'RUNNING' }, data: { status: 'PENDING' } });
  if (r.count) log.warn('recovered interrupted tasks', { count: r.count });
  for (const g of client.guilds.cache.values()) await ensureGuildTasks(g.id);
  timer = setInterval(() => void tick(client), 10_000);
  setInterval(() => void pruneEvents().catch((err) => log.warn('event prune failed', { err })), 3_600_000).unref();
  timer.unref();
  void tick(client);
}
export const ensureGuildTasks = (guildId: string) =>
  prisma.scheduledTask.createMany({ data: [{ kind: 'BACKUP', refId: guildId, runAt: new Date(Date.now() + 60_000) }], skipDuplicates: true });
export function stopScheduler() { if (timer) clearInterval(timer); }
