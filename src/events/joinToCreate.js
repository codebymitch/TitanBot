// joinToCreate.js
//
// Creates a temporary voice room when a member joins a configured trigger
// channel (named with the 🔊  voice {voiceDisplay} template) and removes the
// room once it becomes empty. The created room name is left untouched after
// creation — nothing else renames it.

import { logger } from '../utils/logger.js';
import {
    getJoinToCreateConfig,
    registerTemporaryChannel,
    unregisterTemporaryChannel,
    getTemporaryChannelInfo,
} from '../utils/database.js';
import { createTemporaryChannel } from '../services/joinToCreateService.js';

const DEFAULT_CHANNEL_NAME_TEMPLATE = '🔊  voice {voiceDisplay}';

export default {
    name: 'voiceStateUpdate',
    async execute(oldState, newState, client) {
        try {
            const member = newState.member || oldState.member;
            if (!member) return;

            const guild = newState.guild || oldState.guild;
            if (!guild) return;

            const oldChannelId = oldState.channelId;
            const newChannelId = newState.channelId;
            const isBot = Boolean(member.user?.bot);

            // Bot tidak boleh memicu pembuatan room, tapi keluarnya bot tetap
            // diproses agar room yang hanya berisi bot ikut dihapus.
            if (!isBot && newChannelId && newChannelId !== oldChannelId) {
                await handleJoin(client, guild, member, newChannelId);
            }

            if (oldChannelId && oldChannelId !== newChannelId) {
                await handleLeave(client, guild, oldChannelId);
            }
        } catch (error) {
            logger.error(`joinToCreate error for guild ${newState?.guild?.id || oldState?.guild?.id}:`, error);
        }
    }
};

async function handleJoin(client, guild, member, channelId) {
    const config = await getJoinToCreateConfig(client, guild.id);

    if (!config.enabled || !config.triggerChannels?.includes(channelId)) {
        return;
    }

    // Kalau user sudah punya temporary room, pindahkan ke situ supaya tidak
    // terbuat room ganda saat event join terpanggil ulang.
    const existingEntry = Object.entries(config.temporaryChannels || {})
        .find(([, info]) => info && info.ownerId === member.id);

    if (existingEntry) {
        const existingChannel = guild.channels.cache.get(existingEntry[0])
            || await guild.channels.fetch(existingEntry[0]).catch(() => null);

        if (existingChannel) {
            if (member.voice?.channelId !== existingChannel.id) {
                await member.voice.setChannel(existingChannel).catch((error) => {
                    logger.warn(`Could not move ${member.user.tag} into existing temporary room ${existingChannel.id}: ${error.message}`);
                });
            }
            return;
        }
    }

    // Pastikan user masih berada di trigger channel sebelum membuat room.
    if (member.voice?.channelId !== channelId) {
        return;
    }

    const channelOptions = config.channelOptions?.[channelId] || {};
    // Nama channel dikunci ke template "🔊  voice {voiceDisplay}".
    // Abaikan template lawas seperti "{username}'s Room" yang mungkin tersimpan.
    const nameTemplate = DEFAULT_CHANNEL_NAME_TEMPLATE;
    const userLimit = channelOptions.userLimit ?? config.userLimit ?? 0;
    const bitrate = channelOptions.bitrate ?? config.bitrate ?? 64000;
    const parentId = channelOptions.categoryId || config.categoryId || null;

    const created = await createTemporaryChannel(guild, member, {
        nameTemplate,
        userLimit,
        bitrate,
        parentId,
    });

    await registerTemporaryChannel(client, guild.id, created.id, member.id, channelId);

    const tempChannel = guild.channels.cache.get(created.id)
        || await guild.channels.fetch(created.id).catch(() => null);

    if (tempChannel && member.voice?.channelId !== tempChannel.id) {
        await member.voice.setChannel(tempChannel).catch((error) => {
            logger.warn(`Could not move ${member.user.tag} into temporary room ${created.id}: ${error.message}`);
        });
    }
}

async function handleLeave(client, guild, channelId) {
    const tempInfo = await getTemporaryChannelInfo(client, guild.id, channelId);
    if (!tempInfo) {
        return;
    }

    let channel = guild.channels.cache.get(channelId);
    if (!channel) {
        channel = await guild.channels.fetch(channelId).catch(() => null);
        if (!channel) {
            // Channel benar-benar sudah tidak ada, cukup bersihkan data temp.
            await unregisterTemporaryChannel(client, guild.id, channelId);
            return;
        }
    }

    // Bot (mis. bot musik) tidak dihitung sebagai penghuni, sehingga room
    // tetap dihapus saat semua member manusia sudah keluar.
    if (channel.members.filter(m => !m.user.bot).size > 0) {
        return;
    }

    await channel.delete('Temporary Join to Create room is empty').catch((error) => {
        logger.warn(`Could not delete temporary room ${channelId}: ${error.message}`);
    });

    await unregisterTemporaryChannel(client, guild.id, channelId);
}
