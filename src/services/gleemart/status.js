import { joinVoiceChannel, getVoiceConnection } from '@discordjs/voice';
import { STATUS } from './config.js';
import { getState, updateState } from './state.js';
import { logger } from '../../utils/logger.js';

export async function joinStatusVoiceChannel(client, guild, channel) {
  if (!channel || !guild?.voiceAdapterCreator) {
    throw new Error('GleeMart status voice channel is unavailable.');
  }

  const currentChannelId = guild.members.me?.voice?.channelId;
  if (currentChannelId === channel.id) {
    return getVoiceConnection(guild.id) || null;
  }

  const existingConnection = getVoiceConnection(guild.id);
  if (existingConnection) {
    existingConnection.destroy();
  }

  const connection = joinVoiceChannel({
    channelId: channel.id,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator,
    selfMute: true,
    selfDeaf: true,
  });

  logger.info(`GleeMart joined service status voice channel "${channel.name}" in guild ${guild.id}.`);
  return connection;
}

export async function setServiceStatus(client, guild, key) {
  const def = STATUS[key];
  if (!def) throw new Error('Unknown status');
  const state = await getState(client, guild.id);
  const ch = state.channels.status && await guild.channels.fetch(state.channels.status).catch(() => null);
  if (!ch) throw new Error('Service status channel is not set up. Run /gleemart setup first.');
  await updateState(client, guild.id, (s) => { s.status = key; });
  if (ch.name !== def.name) await ch.setName(def.name, 'GleeMart service status');
  await joinStatusVoiceChannel(client, guild, ch);
  return def;
}

/** Re-apply the persisted status after a restart and rejoin the locked voice channel. */
export async function restoreServiceStatuses(client) {
  for (const guild of client.guilds.cache.values()) {
    try {
      const state = await getState(client, guild.id);
      if (!state.channels.status) continue;
      const channel = await guild.channels.fetch(state.channels.status).catch(() => null);
      if (!channel) continue;

      await setServiceStatus(client, guild, state.status);
    } catch (e) {
      logger.warn(`Service status restore failed for ${guild.id}: ${e.message}`);
    }
  }
}
