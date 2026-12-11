import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } from 'discord.js';
import { createEmbed, successEmbed, infoEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import { getRules, addRule, removeRules, setRuleEnabled } from '../../services/chatRoleRewardService.js';

const TEXT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

export default {
    data: new SlashCommandBuilder()
        .setName('chatrole')
        .setDescription('Beri role otomatis ke member yang chat di channel tertentu')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false)
        .addSubcommand(subcommand =>
            subcommand
                .setName('add')
                .setDescription('Tambah aturan: siapa yang chat di channel ini dapat role')
                .addChannelOption(option =>
                    option
                        .setName('channel')
                        .setDescription('Channel yang dipantau')
                        .setRequired(true)
                        .addChannelTypes(...TEXT_CHANNEL_TYPES))
                .addRoleOption(option =>
                    option
                        .setName('role')
                        .setDescription('Role yang diberikan')
                        .setRequired(true)))
        .addSubcommand(subcommand =>
            subcommand
                .setName('remove')
                .setDescription('Hapus aturan chat role')
                .addChannelOption(option =>
                    option
                        .setName('channel')
                        .setDescription('Channel aturan yang dihapus')
                        .setRequired(true)
                        .addChannelTypes(...TEXT_CHANNEL_TYPES))
                .addRoleOption(option =>
                    option
                        .setName('role')
                        .setDescription('Kosongkan untuk hapus semua role di channel itu')
                        .setRequired(false)))
        .addSubcommand(subcommand =>
            subcommand
                .setName('list')
                .setDescription('Lihat semua aturan chat role'))
        .addSubcommand(subcommand =>
            subcommand
                .setName('toggle')
                .setDescription('Aktif/nonaktifkan aturan chat role di sebuah channel')
                .addChannelOption(option =>
                    option
                        .setName('channel')
                        .setDescription('Channel aturan yang di-toggle')
                        .setRequired(true)
                        .addChannelTypes(...TEXT_CHANNEL_TYPES))
                .addRoleOption(option =>
                    option
                        .setName('role')
                        .setDescription('Role spesifik (opsional)')
                        .setRequired(false))),

    async execute(interaction, config, client) {
        const deferred = await InteractionHelper.safeDefer(interaction, {
            flags: MessageFlags.Ephemeral,
        });
        if (!deferred) {
            logger.warn('Chatrole interaction defer failed', {
                userId: interaction.user.id,
                guildId: interaction.guildId,
            });
            return;
        }

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: 'Kamu butuh permission **Manage Server** untuk pakai `/chatrole`.',
            });
        }

        const { options, guild } = interaction;
        const subcommand = options.getSubcommand();

        if (subcommand === 'add') {
            const channel = options.getChannel('channel');
            const role = options.getRole('role');

            const validationError = validateAssignableRole(guild, role);
            if (validationError) {
                return replyUserError(interaction, { type: ErrorTypes.USER_INPUT, message: validationError });
            }

            const { created } = await addRule(guild.id, { channelId: channel.id, roleId: role.id });

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [created
                    ? successEmbed('Chat role ditambahkan', `Member yang chat di ${channel} akan otomatis dapat ${role}.`)
                    : infoEmbed('Sudah terdaftar', `Aturan chat di ${channel} → ${role} sudah ada.`)],
            });
            return;
        }

        if (subcommand === 'remove') {
            const channel = options.getChannel('channel');
            const role = options.getRole('role');

            const removed = await removeRules(guild.id, {
                channelId: channel.id,
                roleId: role?.id ?? null,
            });

            if (removed === 0) {
                return replyUserError(interaction, {
                    type: ErrorTypes.USER_INPUT,
                    message: 'Tidak ada aturan yang cocok untuk dihapus.',
                });
            }

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed(
                    'Chat role dihapus',
                    `${removed} aturan dihapus${role ? ` (${role})` : ` untuk ${channel}`}.`,
                )],
            });
            return;
        }

        if (subcommand === 'list') {
            const rules = await getRules(client, guild.id);

            if (rules.length === 0) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [infoEmbed('Belum ada aturan', 'Belum ada chat role. Tambah dengan `/chatrole add`.')],
                });
            }

            const lines = rules.map((rule) => {
                const channel = guild.channels.cache.get(rule.channelId);
                const role = guild.roles.cache.get(rule.roleId);
                const status = rule.enabled ? '🟢' : '🔴';
                const channelLabel = channel ? channel.toString() : `#${rule.channelId}`;
                const roleLabel = role ? role.toString() : `role:${rule.roleId}`;
                return `${status} ${channelLabel} → ${roleLabel}`;
            });

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({
                    title: 'Chat Roles',
                    description: lines.join('\n'),
                    color: 'info',
                })],
            });
            return;
        }

        if (subcommand === 'toggle') {
            const channel = options.getChannel('channel');
            const role = options.getRole('role');

            const allRules = await getRules(client, guild.id);
            const targets = allRules.filter(
                (rule) => rule.channelId === channel.id && (!role || rule.roleId === role.id),
            );

            if (targets.length === 0) {
                return replyUserError(interaction, {
                    type: ErrorTypes.USER_INPUT,
                    message: 'Tidak ada aturan yang cocok untuk di-toggle.',
                });
            }

            // Kalau semua sudah aktif → matikan; kalau ada yang nonaktif → nyalakan.
            const nextEnabled = !targets.every((rule) => rule.enabled);

            for (const rule of targets) {
                await setRuleEnabled(guild.id, rule.id, nextEnabled);
            }

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed(
                    nextEnabled ? 'Diaktifkan' : 'Dinonaktifkan',
                    `${targets.length} aturan di ${channel} sekarang ${nextEnabled ? 'aktif' : 'nonaktif'}.`,
                )],
            });
        }
    },
};

/**
 * Pastikan bot benar-benar bisa memberikan role ini.
 * @returns {string|null} pesan error, atau null kalau valid
 */
function validateAssignableRole(guild, role) {
    if (!guild.members.me?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
        return 'Aku butuh permission **Manage Roles** untuk memberi role.';
    }

    if (role.id === guild.id) {
        return 'Role @everyone tidak bisa dipakai.';
    }

    if (role.managed) {
        return 'Role itu dikelola integrasi/bot lain, jadi tidak bisa diberikan manual.';
    }

    if (role.position >= guild.members.me.roles.highest.position) {
        return 'Role itu lebih tinggi dari role tertinggi bot, jadi aku tidak bisa memberikannya. Naikkan posisi role bot dulu.';
    }

    return null;
}
