import { PermissionFlagsBits } from 'discord.js';
import { getState } from './state.js';

export function isStaff(member) {
  return Boolean(member?.permissions?.has(PermissionFlagsBits.ManageGuild)
    || member?.permissions?.has(PermissionFlagsBits.ManageChannels));
}

export async function getRole(guild, name, { create = false } = {}) {
  await guild.roles.fetch().catch(() => null);
  let role = guild.roles.cache.find((r) => r.name === name);
  if (!role && create) role = await guild.roles.create({ name, reason: 'GleeMart setup' });
  return role || null;
}

export async function getGmChannel(client, guild, id) {
  const state = await getState(client, guild.id);
  const cid = state.channels[id];
  if (!cid) return null;
  return guild.channels.fetch(cid).catch(() => null);
}

export async function gmLog(client, guild, channelKey, payload) {
  const ch = await getGmChannel(client, guild, channelKey);
  if (ch?.isTextBased()) await ch.send(payload).catch(() => null);
}

/** Channel/category IDs already used by the existing ticket system (Uber Eats). Never touched. */
export async function protectedIds(client, guildId) {
  const { getGuildConfig } = await import('../config/guildConfig.js');
  const cfg = (await getGuildConfig(client, guildId)) || {};
  const ids = new Set();
  for (const [k, v] of Object.entries(cfg)) {
    if (/(ChannelId|CategoryId)$/i.test(k) && typeof v === 'string' && v) ids.add(v);
  }
  return ids;
}
