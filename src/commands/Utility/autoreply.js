import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } from 'discord.js';
import { createEmbed, successEmbed, infoEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import { getRules, addRule, removeRule, setRuleEnabled } from '../../services/autoReplyService.js';

const TEXT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

export default {
    data: new SlashCommandBuilder()
        .setName('autoreply')
        .setDescription('Bot otomatis membalas pesan di channel tertentu dengan teks custom')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false)
        .addSubcommand(subcommand =>
            subcommand
                .setName('add')
                .setDescription('Tambah aturan auto-reply')
                .addChannelOption(option =>
                    option
                        .setName('channel')
                        .setDescription('Channel yang dipantau')
                        .setRequired(true)
                        .addChannelTypes(...TEXT_CHANNEL_TYPES))
                .addStringOption(option =>
                    option
                        .setName('reply')
                        .setDescription('Pesan balasan bot. Placeholder: {user} {username} {server}')
                        .setRequired(true)
                        .setMaxLength(2000))
                .addStringOption(option =>
                    option
                        .setName('trigger')
                        .setDescription('Kata kunci pemicu (opsional; kosong = balas semua pesan)')
                        .setRequired(false)
                        .setMaxLength(100)))
        .addSubcommand(subcommand =>
            subcommand
                .setName('remove')
                .setDescription('Hapus aturan auto-reply berdasarkan ID')
                .addIntegerOption(option =>
                    option
                        .setName('id')
                        .setDescription('ID aturan yang dihapus (lihat dari /autoreply list)')
                        .setRequired(true)
                        .setMinValue(1)))
        .addSubcommand(subcommand =>
            subcommand
                .setName('list')
                .setDescription('Lihat semua aturan auto-reply'))
        .addSubcommand(subcommand =>
            subcommand
                .setName('toggle')
                .setDescription('Aktif/nonaktifkan aturan auto-reply berdasarkan ID')
                .addIntegerOption(option =>
                    option
                        .setName('id')
                        .setDescription('ID aturan yang di-toggle (lihat dari /autoreply list)')
                        .setRequired(true)
                        .setMinValue(1))),

    async execute(interaction, config, client) {
        const deferred = await InteractionHelper.safeDefer(interaction, {
            flags: MessageFlags.Ephemeral,
        });
        if (!deferred) {
            logger.warn('Autoreply interaction defer failed', {
                userId: interaction.user.id,
                guildId: interaction.guildId,
            });
            return;
        }

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: 'Kamu butuh permission **Manage Server** untuk pakai `/autoreply`.',
            });
        }

        const { options, guild } = interaction;
        const subcommand = options.getSubcommand();

        if (subcommand === 'add') {
            const channel = options.getChannel('channel');
            const reply = options.getString('reply');
            const trigger = options.getString('trigger') || null;

            const { created } = await addRule(guild.id, {
                channelId: channel.id,
                reply,
                trigger,
            });

            const triggerText = trigger ? `saat pesan mengandung **${trigger}**` : 'untuk semua pesan';
            const preview = reply.length > 120 ? `${reply.slice(0, 120)}…` : reply;

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [created
                    ? successEmbed('Auto-reply ditambahkan', `Bot akan membalas ${triggerText} di ${channel}.\n\nPesan: \`\`\`${preview}\`\`\``)
                    : infoEmbed('Sudah terdaftar', `Aturan auto-reply di ${channel} ${trigger ? `dengan trigger "${trigger}"` : '(semua pesan)'} sudah ada.`)],
            });
            return;
        }

        if (subcommand === 'remove') {
            const id = String(options.getInteger('id'));
            const removed = await removeRule(guild.id, id);

            if (!removed) {
                return replyUserError(interaction, {
                    type: ErrorTypes.USER_INPUT,
                    message: `Tidak ada aturan dengan ID **${id}**. Cek ID di \`/autoreply list\`.`,
                });
            }

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed('Auto-reply dihapus', `Aturan dengan ID **${id}** dihapus.`)],
            });
            return;
        }

        if (subcommand === 'list') {
            const rules = await getRules(client, guild.id);

            if (rules.length === 0) {
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [infoEmbed('Belum ada aturan', 'Belum ada auto-reply. Tambah dengan `/autoreply add`.')],
                });
            }

            const lines = rules.map((rule) => {
                const channel = guild.channels.cache.get(rule.channelId);
                const status = rule.enabled ? '🟢' : '🔴';
                const channelLabel = channel ? channel.toString() : `#${rule.channelId}`;
                const triggerLabel = rule.trigger ? `\`${rule.trigger}\`` : '_semua pesan_';
                const replyPreview = rule.reply.length > 60 ? `${rule.reply.slice(0, 60)}…` : rule.reply;
                return `${status} **#${rule.id}** ${channelLabel} | trigger: ${triggerLabel}\n↳ \`${replyPreview}\``;
            });

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [createEmbed({
                    title: 'Auto-reply Rules',
                    description: lines.join('\n\n'),
                    color: 'info',
                })],
            });
            return;
        }

        if (subcommand === 'toggle') {
            const id = String(options.getInteger('id'));
            const allRules = await getRules(client, guild.id);
            const target = allRules.find((rule) => rule.id === id);

            if (!target) {
                return replyUserError(interaction, {
                    type: ErrorTypes.USER_INPUT,
                    message: `Tidak ada aturan dengan ID **${id}**. Cek ID di \`/autoreply list\`.`,
                });
            }

            const nextEnabled = !target.enabled;
            await setRuleEnabled(guild.id, id, nextEnabled);

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [successEmbed(
                    nextEnabled ? 'Diaktifkan' : 'Dinonaktifkan',
                    `Aturan **#${id}** sekarang ${nextEnabled ? 'aktif' : 'nonaktif'}.`,
                )],
            });
        }
    },
};
