import { createHash } from 'node:crypto';
import type { Message } from 'discord.js';
import { randomInt } from 'node:crypto';
import { prisma } from '../db.js';
import { getSettings } from '../config/settings.js';

/** Total XP required to reach `level`. */
export const xpForLevel = (level: number) => 100 * level * level;
export const levelFromXp = (xp: number) => Math.floor(Math.sqrt(Math.max(0, xp) / 100));

export async function awardMessageXp(msg: Message): Promise<void> {
  if (!msg.inGuild() || msg.author.bot || msg.webhookId || !msg.member) return;
  const s = (await getSettings(msg.guildId)).leveling;
  if (!s.enabled) return;
  const text = msg.content.trim();
  if (text.length < 5) return; // ignore trivial messages
  const hash = createHash('sha1').update(text.toLowerCase()).digest('hex');
  const guildId = msg.guildId, userId = msg.author.id;
  await prisma.memberLevel.createMany({ data: [{ guildId, userId }], skipDuplicates: true });
  const cutoff = new Date(Date.now() - s.cooldownSec * 1000);
  const gain = randomInt(Math.min(s.xpMin, s.xpMax), Math.max(s.xpMin, s.xpMax) + 1);
  // Single atomic statement: cooldown and duplicate-content checks happen in the WHERE clause.
  const claimed = await prisma.memberLevel.updateMany({
    where: { guildId, userId, AND: [{ OR: [{ lastXpAt: null }, { lastXpAt: { lt: cutoff } }] }, { OR: [{ lastHash: null }, { lastHash: { not: hash } }] }] },
    data: { xp: { increment: gain }, messages: { increment: 1 }, lastXpAt: new Date(), lastHash: hash },
  });
  if (claimed.count !== 1) return;
  const row = await prisma.memberLevel.findUniqueOrThrow({ where: { guildId_userId: { guildId, userId } } });
  const lvl = levelFromXp(row.xp);
  if (lvl <= row.level) return;
  const up = await prisma.memberLevel.updateMany({ where: { guildId, userId, level: row.level }, data: { level: lvl } });
  if (up.count !== 1) return;
  for (const r of s.roleRewards.filter((r) => r.level <= lvl)) {
    if (!msg.member.roles.cache.has(r.roleId)) await msg.member.roles.add(r.roleId, 'UNHEALING level reward').catch(() => undefined);
  }
  if (s.announce) {
    const ch = (s.announceChannelId && msg.guild.channels.cache.get(s.announceChannelId)) || msg.channel;
    if (ch && 'send' in ch) await ch.send({ content: `${msg.author} reached **level ${lvl}**.`, allowedMentions: { users: [userId] } }).catch(() => undefined);
  }
}

export async function getRank(guildId: string, userId: string) {
  const row = await prisma.memberLevel.findUnique({ where: { guildId_userId: { guildId, userId } } });
  const xp = row?.xp ?? 0;
  const rank = row ? (await prisma.memberLevel.count({ where: { guildId, xp: { gt: xp } } })) + 1 : null;
  const level = levelFromXp(xp);
  return { xp, level, rank, into: xp - xpForLevel(level), needed: xpForLevel(level + 1) - xpForLevel(level) };
}
export const levelBoard = (guildId: string, take = 10) => prisma.memberLevel.findMany({ where: { guildId }, orderBy: { xp: 'desc' }, take });
