import {
    SlashCommandBuilder,
    PermissionFlagsBits,
    ChannelType,
    MessageFlags,
} from 'discord.js';
import { entersState, VoiceConnectionStatus } from '@discordjs/voice';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import { infoEmbed, successEmbed, warningEmbed } from '../../utils/embeds.js';
import {
    enableVoice247,
    isVoice247Channel,
    VOICE_247_READY_TIMEOUT_MS,
} from '../../services/voice247Service.js';

const REQUIRED_VOICE_PERMISSIONS = [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.Connect,
];

export default {
    data: new SlashCommandBuilder()
        .setName('join247')
        .setDescription('Keep the bot connected to your voice channel 24/7.')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false),

    async execute(interaction, _config, client) {
        const deferred = await InteractionHelper.safeDefer(interaction, {
            flags: MessageFlags.Ephemeral,
        });
        if (!deferred) return;

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: 'Kamu butuh izin **Manage Server** untuk memakai `/join247`.',
            });
        }

        const channel = interaction.member?.voice?.channel;
        if (!isVoice247Channel(channel) || channel.type !== ChannelType.GuildVoice) {
            return replyUserError(interaction, {
                type: ErrorTypes.USER_INPUT,
                message: 'Masuk ke voice channel terlebih dahulu, lalu jalankan `/join247`.',
            });
        }

        const botMember = interaction.guild.members.me
            ?? await interaction.guild.members.fetchMe().catch(() => null);
        const permissions = botMember ? channel.permissionsFor(botMember) : null;
        if (!REQUIRED_VOICE_PERMISSIONS.every((permission) => permissions?.has(permission))) {
            return replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: `Bot membutuhkan izin **View Channel** dan **Connect** di ${channel}.`,
            });
        }

        const { connection } = await enableVoice247(client, interaction.guild, channel);
        if (!connection) {
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [infoEmbed(
                    '24/7 Voice Diaktifkan',
                    `Channel ${channel} tersimpan. Bot sedang mencoba menyambungkan ulang secara otomatis.`,
                )],
            });
        }

        try {
            await entersState(connection, VoiceConnectionStatus.Ready, VOICE_247_READY_TIMEOUT_MS);
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed(
                    '24/7 Voice Aktif',
                    `Bot terhubung ke ${channel} dan akan mencoba kembali otomatis jika terputus. Pengaturan ini dipulihkan saat bot restart.`,
                )],
            });
        } catch {
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [warningEmbed(
                    'Koneksi Sedang Dicoba',
                    `Pengaturan ${channel} sudah disimpan. Bot akan mencoba tersambung otomatis. Pastikan bot memiliki izin **View Channel** dan **Connect**.`,
                )],
            });
        }
    },
};
