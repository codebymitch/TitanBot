import { ChannelType, PermissionFlagsBits } from 'discord.js';
import {
    joinVoiceChannel,
    VoiceConnectionStatus,
} from '@discordjs/voice';
import { getGuildConfig, patchGuildConfig } from './config/guildConfig.js';
import { logger } from '../utils/logger.js';

export const VOICE_247_READY_TIMEOUT_MS = 20_000;
const INITIAL_RECONNECT_DELAY_MS = 5_000;
const MAX_RECONNECT_DELAY_MS = 120_000;
const activeConnections = new Map();

export function isVoice247Channel(channel) {
    return channel?.type === ChannelType.GuildVoice;
}

async function canBotJoin(channel, guild) {
    const botMember = guild.members.me
        ?? await guild.members.fetchMe().catch(() => null);
    const permissions = botMember ? channel.permissionsFor(botMember) : null;
    return Boolean(
        permissions?.has(PermissionFlagsBits.ViewChannel) &&
        permissions.has(PermissionFlagsBits.Connect),
    );
}

function clearEntryTimers(entry) {
    if (entry.readyTimer) clearTimeout(entry.readyTimer);
    if (entry.reconnectTimer) clearTimeout(entry.reconnectTimer);
    entry.readyTimer = null;
    entry.reconnectTimer = null;
}

function createConnection(entry) {
    const connection = joinVoiceChannel({
        channelId: entry.channelId,
        guildId: entry.guild.id,
        adapterCreator: entry.guild.voiceAdapterCreator,
        selfDeaf: true,
    });

    entry.connection = connection;
    entry.readyTimer = setTimeout(() => {
        if (
            activeConnections.get(entry.guild.id) === entry &&
            entry.connection === connection &&
            connection.state.status !== VoiceConnectionStatus.Ready &&
            connection.state.status !== VoiceConnectionStatus.Destroyed
        ) {
            scheduleReconnect(entry, 'voice connection did not become ready');
        }
    }, VOICE_247_READY_TIMEOUT_MS);
    entry.readyTimer.unref?.();

    connection.on('stateChange', (_oldState, newState) => {
        if (activeConnections.get(entry.guild.id) !== entry || entry.connection !== connection) {
            return;
        }

        if (newState.status === VoiceConnectionStatus.Ready) {
            if (entry.readyTimer) clearTimeout(entry.readyTimer);
            if (entry.reconnectTimer) clearTimeout(entry.reconnectTimer);
            entry.readyTimer = null;
            entry.reconnectTimer = null;
            entry.retryAttempt = 0;
            logger.info(`24/7 voice connected in guild ${entry.guild.id}, channel ${entry.channelId}`);
        } else if (newState.status === VoiceConnectionStatus.Disconnected) {
            scheduleReconnect(entry, 'voice connection disconnected');
        }
    });

    connection.on('error', (error) => {
        logger.warn(`24/7 voice connection error in guild ${entry.guild.id}`, {
            guildId: entry.guild.id,
            channelId: entry.channelId,
            error,
        });
    });

    return connection;
}

function scheduleReconnect(entry, reason) {
    if (
        activeConnections.get(entry.guild.id) !== entry ||
        entry.reconnectTimer
    ) {
        return;
    }

    if (entry.readyTimer) clearTimeout(entry.readyTimer);
    entry.readyTimer = null;

    const delay = Math.min(
        INITIAL_RECONNECT_DELAY_MS * (2 ** entry.retryAttempt),
        MAX_RECONNECT_DELAY_MS,
    );
    entry.retryAttempt += 1;

    logger.warn(`Scheduling 24/7 voice reconnect for guild ${entry.guild.id}`, {
        guildId: entry.guild.id,
        channelId: entry.channelId,
        delay,
        reason,
    });

    entry.reconnectTimer = setTimeout(() => {
        entry.reconnectTimer = null;
        if (activeConnections.get(entry.guild.id) !== entry) return;

        if (entry.connection?.state.status !== VoiceConnectionStatus.Destroyed) {
            entry.connection?.destroy();
        }

        try {
            createConnection(entry);
        } catch (error) {
            logger.warn(`Could not reconnect 24/7 voice in guild ${entry.guild.id}`, {
                guildId: entry.guild.id,
                channelId: entry.channelId,
                error,
            });
            scheduleReconnect(entry, 'reconnect attempt failed');
        }
    }, delay);
    entry.reconnectTimer.unref?.();
}

function ensureConnection(guild, channelId) {
    const current = activeConnections.get(guild.id);
    if (
        current?.channelId === channelId &&
        current.connection?.state.status !== VoiceConnectionStatus.Destroyed
    ) {
        return current.connection;
    }

    if (current) destroyEntry(guild.id, current);

    const entry = {
        guild,
        channelId,
        connection: null,
        readyTimer: null,
        reconnectTimer: null,
        retryAttempt: 0,
    };
    activeConnections.set(guild.id, entry);

    try {
        return createConnection(entry);
    } catch (error) {
        logger.warn(`Could not start 24/7 voice connection in guild ${guild.id}`, {
            guildId: guild.id,
            channelId,
            error,
        });
        scheduleReconnect(entry, 'initial connection failed');
        return null;
    }
}

function destroyEntry(guildId, entry) {
    if (activeConnections.get(guildId) === entry) {
        activeConnections.delete(guildId);
    }
    clearEntryTimers(entry);
    if (entry.connection?.state.status !== VoiceConnectionStatus.Destroyed) {
        entry.connection?.destroy();
    }
}

export async function enableVoice247(client, guild, channel) {
    if (!isVoice247Channel(channel) || channel.guildId !== guild.id) {
        throw new TypeError('A voice channel in this server is required.');
    }
    if (!await canBotJoin(channel, guild)) {
        throw new Error('The bot needs View Channel and Connect permissions in the selected voice channel.');
    }

    await patchGuildConfig(client, guild.id, {
        voice247: { enabled: true, channelId: channel.id },
    }, { command: 'join247' });

    const connection = ensureConnection(guild, channel.id);
    return { connection, channel };
}

export async function disableVoice247(client, guildId) {
    await patchGuildConfig(client, guildId, {
        voice247: { enabled: false, channelId: null },
    }, { command: 'leave247' });

    const entry = activeConnections.get(guildId);
    if (entry) destroyEntry(guildId, entry);
    return Boolean(entry);
}

export async function restoreVoice247Connections(client) {
    const summary = { restored: 0, skipped: 0, failed: 0 };

    for (const guild of client.guilds.cache.values()) {
        try {
            const config = await getGuildConfig(client, guild.id, { operation: 'restoreVoice247' });
            const settings = config.voice247;
            if (!settings?.enabled || !settings.channelId) {
                summary.skipped += 1;
                continue;
            }

            let channel = guild.channels.cache.get(settings.channelId);
            if (!channel) {
                channel = await guild.channels.fetch(settings.channelId);
            }

            if (!isVoice247Channel(channel)) {
                logger.warn(`Saved 24/7 voice channel is unavailable in guild ${guild.id}`, {
                    guildId: guild.id,
                    channelId: settings.channelId,
                });
                summary.failed += 1;
                continue;
            }

            if (!await canBotJoin(channel, guild)) {
                logger.warn(`Missing voice permissions for saved 24/7 channel in guild ${guild.id}`, {
                    guildId: guild.id,
                    channelId: channel.id,
                });
                summary.failed += 1;
                continue;
            }

            ensureConnection(guild, channel.id);
            summary.restored += 1;
        } catch (error) {
            summary.failed += 1;
            logger.warn(`Could not restore 24/7 voice connection in guild ${guild.id}`, {
                guildId: guild.id,
                error,
            });
        }
    }

    return summary;
}

export function destroyAllVoice247Connections() {
    for (const [guildId, entry] of activeConnections) {
        destroyEntry(guildId, entry);
    }
}
