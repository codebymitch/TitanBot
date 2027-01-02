import { PermissionFlagsBits } from 'discord.js';

export const VOICE_CHANNEL_DENIAL =
    'You need to be in the same voice channel as the bot to use music controls.';

export function canControlMusic(member, player) {
    const memberChannel = member?.voice?.channel;
    if (!memberChannel || !player?.voiceChannel) {
        return false;
    }
    return memberChannel.id === player.voiceChannel;
}

export function requireVoiceChannel(member) {
    return Boolean(member?.voice?.channel);
}

export function memberHasDjAccess(member, guildConfig) {
    const djRoleId = guildConfig?.music?.djRoleId;
    if (!djRoleId) return true;
    if (!member) return false;
    if (member.guild?.ownerId === member.id) return true;
    if (member.permissions?.has(PermissionFlagsBits.Administrator) || member.permissions?.has(PermissionFlagsBits.ManageGuild)) {
        return true;
    }
    if (member.roles?.cache?.has(djRoleId)) return true;

    const voiceMembers = member.voice?.channel?.members?.filter((m) => !m.user?.bot);
    if (voiceMembers && voiceMembers.size <= 1) {
        return true;
    }
    return false;
}

export function isMusicChannelAllowed(channelId, guildConfig) {
    const restricted = guildConfig?.music?.restrictedChannelIds;
    if (!Array.isArray(restricted) || restricted.length === 0) {
        return true;
    }
    return restricted.includes(channelId);
}
