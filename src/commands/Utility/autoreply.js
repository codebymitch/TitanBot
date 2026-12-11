import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } from 'discord.js';
import { createEmbed, successEmbed, infoEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import {
    addRule,
    buildResponsePayload,
    clearRules,
    editRule,
    getRule,
    getRules,
    removeRule,
    setRuleEnabled,
} from '../../services/autoReplyService.js';

const TEXT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const RESPONSE_TYPES = [
    { name: 'Teks', value: 'text' },
    { name: 'Embed', value: 'embed' },
];
const MATCH_MODES = [
    { name: 'Mengandung kata', value: 'contains' },
    { name: 'Sama persis', value: 'exact' },
];

function addResponseOptions(builder, { requiredType = false } = {}) {
    builder
        .addStringOption(option =>
            option
                .setName('response_type')
                .setDescription('Format balasan')
                .addChoices(...RESPONSE_TYPES)
                .setRequired(requiredType))
        .addStringOption(option =>
            option
                .setName('reply')
                .setDescription('Isi balasan teks (mendukung placeholder)')
                .setMaxLength(2000)
                .setRequired(false))
        .addStringOption(option =>
            option
                .setName('embed_title')
                .setDescription('Judul embed (maksimal 256 karakter)')
                .setMaxLength(256)
                .setRequired(false))
        .addStringOption(option =>
            option
                .setName('embed_description')
                .setDescription('Deskripsi embed (maksimal 4000 karakter)')
                .setMaxLength(4000)
                .setRequired(false))
        .addStringOption(option =>
            option
                .setName('embed_color')
                .setDescription('Warna hex embed, contoh #5865F2')
                .setMaxLength(7)
                .setRequired(false))
        .addStringOption(option =>
            option
                .setName('embed_footer')
                .setDescription('Footer embed')
                .setMaxLength(2048)
                .setRequired(false))
        .addStringOption(option =>
            option
                .setName('embed_url')
                .setDescription('URL yang dibuka saat judul embed diklik')
                .setMaxLength(2048)
                .setRequired(false))
        .addStringOption(option =>
            option
                .setName('embed_image')
                .setDescription('URL gambar utama embed')
                .setMaxLength(2048)
                .setRequired(false))
        .addStringOption(option =>
            option
                .setName('embed_thumbnail')
                .setDescription('URL thumbnail embed')
                .setMaxLength(2048)
                .setRequired(false));

    return builder;
}

function readEmbedOptions(options, { partial = false } = {}) {
    const fields = [
        ['title', 'embed_title'],
        ['description', 'embed_description'],
        ['color', 'embed_color'],
        ['footer', 'embed_footer'],
        ['url', 'embed_url'],
        ['image', 'embed_image'],
        ['thumbnail', 'embed_thumbnail'],
    ];
    const embed = {};
    let hasValue = false;

    for (const [key, optionName] of fields) {
        const value = options.getString(optionName);
        if (value !== null) {
            embed[key] = value.trim();
            hasValue = true;
        } else if (!partial) {
            embed[key] = '';
        }
    }

    return hasValue || !partial ? embed : undefined;
}

function validateChannel(channel, guild, client, responseType) {
    if (!channel || channel.guildId !== guild.id || !channel.isTextBased()) {
        throw new Error('Pilih channel teks yang berada di server ini.');
    }

    const permissions = channel.permissionsFor(client.user);
    const required = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages];
    if (responseType === 'embed') required.push(PermissionFlagsBits.EmbedLinks);

    if (!permissions?.has(required)) {
        throw new Error(
            responseType === 'embed'
                ? 'Bot perlu izin View Channel, Send Messages, dan Embed Links di channel tujuan.'
                : 'Bot perlu izin View Channel dan Send Messages di channel tujuan.',
        );
    }
}

function addIdOption(builder, description = 'ID aturan dari /autoreply list') {
    return builder.addIntegerOption(option =>
        option
            .setName('id')
            .setDescription(description)
            .setRequired(true)
            .setMinValue(1));
}

function previewLabel(rule) {
    return rule.responseType === 'embed'
        ? `Embed: ${rule.embed.title || rule.embed.description.slice(0, 80)}`
        : rule.reply;
}

export default {
    data: new SlashCommandBuilder()
        .setName('autoreply')
        .setDescription('Kelola balasan otomatis berdasarkan pesan dan channel')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false)
        .addSubcommand(subcommand => {
            subcommand
                .setName('add')
                .setDescription('Tambah aturan auto-reply')
                .addChannelOption(option =>
                    option
                        .setName('channel')
                        .setDescription('Channel yang dipantau')
                        .setRequired(true)
                        .addChannelTypes(...TEXT_CHANNEL_TYPES));
            addResponseOptions(subcommand, { requiredType: true });
            return subcommand
                .addStringOption(option =>
                    option
                        .setName('trigger')
                        .setDescription('Kata/frasa pemicu. Isi * untuk balas semua pesan di channel (kosongkan = semua pesan)')
                        .setRequired(false)
                        .setMaxLength(100))
                .addStringOption(option =>
                    option
                        .setName('match_mode')
                        .setDescription('Cara mencocokkan pesan')
                        .addChoices(...MATCH_MODES)
                        .setRequired(false))
                .addIntegerOption(option =>
                    option
                        .setName('cooldown')
                        .setDescription('Cooldown per pengguna dalam detik (0 = nonaktif)')
                        .setMinValue(0)
                        .setMaxValue(3600)
                        .setRequired(false));
        })
        .addSubcommand(subcommand => {
            const builder = subcommand
                .setName('edit')
                .setDescription('Edit aturan autoreply');
            addIdOption(builder, 'ID aturan yang ingin diedit');
            builder
                .addChannelOption(option =>
                    option
                        .setName('channel')
                        .setDescription('Channel baru untuk rule')
                        .addChannelTypes(...TEXT_CHANNEL_TYPES)
                        .setRequired(false))
                .addStringOption(option =>
                    option
                        .setName('trigger')
                        .setDescription('Kata/frasa pemicu baru. Isi * untuk balas semua pesan')
                        .setMaxLength(100)
                        .setRequired(false))
                .addStringOption(option =>
                    option
                        .setName('match_mode')
                        .setDescription('Cara mencocokkan pesan')
                        .addChoices(...MATCH_MODES)
                        .setRequired(false))
                .addIntegerOption(option =>
                    option
                        .setName('cooldown')
                        .setDescription('Cooldown baru per pengguna dalam detik')
                        .setMinValue(0)
                        .setMaxValue(3600)
                        .setRequired(false));
            addResponseOptions(builder);
            return builder;
        })
        .addSubcommand(subcommand =>
            subcommand
                .setName('remove')
                .setDescription('Hapus aturan auto-reply')
                .addIntegerOption(option =>
                    option.setName('id').setDescription('ID aturan').setRequired(true).setMinValue(1)))
        .addSubcommand(subcommand =>
            subcommand
                .setName('list')
                .setDescription('Lihat semua aturan auto-reply'))
        .addSubcommand(subcommand =>
            subcommand
                .setName('toggle')
                .setDescription('Aktif/nonaktifkan aturan auto-reply')
                .addIntegerOption(option =>
                    option.setName('id').setDescription('ID aturan').setRequired(true).setMinValue(1)))
        .addSubcommand(subcommand =>
            subcommand
                .setName('test')
                .setDescription('Preview balasan aturan secara privat')
                .addIntegerOption(option =>
                    option.setName('id').setDescription('ID aturan').setRequired(true).setMinValue(1)))
        .addSubcommand(subcommand =>
            subcommand
                .setName('clear')
                .setDescription('Hapus semua aturan auto-reply di server')
                .addBooleanOption(option =>
                    option.setName('confirm').setDescription('Konfirmasi hapus semua rule').setRequired(true))),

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

        try {
            if (subcommand === 'add') {
                const channel = options.getChannel('channel');
                const responseType = options.getString('response_type');
                validateChannel(channel, guild, client, responseType);

                const reply = options.getString('reply');
                const embed = readEmbedOptions(options);
                const input = {
                    channelId: channel.id,
                    trigger: options.getString('trigger'),
                    matchMode: options.getString('match_mode') || 'contains',
                    responseType,
                    cooldownSeconds: options.getInteger('cooldown') ?? 0,
                    ...(reply !== null ? { reply } : {}),
                    ...(responseType === 'embed' ? { embed } : {}),
                };
                const { rule, created } = await addRule(client, guild.id, input);
                const triggerLabel = rule.trigger
                    ? `**${rule.trigger}** (${rule.matchMode})`
                    : '**semua pesan**';

                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [created
                        ? successEmbed(
                            'Autoreply ditambahkan',
                            `Rule **#${rule.id}** aktif di ${channel}.\n` +
                            `Trigger: ${triggerLabel}\n` +
                            `Balasan: **${rule.responseType}** | Cooldown: **${rule.cooldownSeconds}s**`,
                        )
                        : infoEmbed('Rule sudah ada', `Trigger tersebut sudah terdaftar di ${channel}.`)],
                });
            }

            if (subcommand === 'edit') {
                const id = String(options.getInteger('id'));
                const existing = await getRule(client, guild.id, id);
                if (!existing) throw new Error(`Rule **#${id}** tidak ditemukan.`);

                const channel = options.getChannel('channel');
                const responseType = options.getString('response_type') || existing.responseType;
                const targetChannel = channel
                    || guild.channels.cache.get(existing.channelId)
                    || await guild.channels.fetch(existing.channelId).catch(() => null);
                validateChannel(targetChannel, guild, client, responseType);

                const updates = {
                    ...(channel ? { channelId: channel.id } : {}),
                    ...(options.getString('trigger') !== null ? { trigger: options.getString('trigger') } : {}),
                    ...(options.getString('match_mode') !== null ? { matchMode: options.getString('match_mode') } : {}),
                    ...(options.getInteger('cooldown') !== null ? { cooldownSeconds: options.getInteger('cooldown') } : {}),
                    ...(options.getString('response_type') !== null ? { responseType } : {}),
                    ...(options.getString('reply') !== null ? { reply: options.getString('reply') } : {}),
                };
                const embed = readEmbedOptions(options, { partial: true });
                if (embed) updates.embed = embed;

                const updated = await editRule(client, guild.id, id, updates);
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed('Autoreply diperbarui', `Rule **#${updated.id}** berhasil diperbarui.`)],
                });
            }

            if (subcommand === 'remove') {
                const id = String(options.getInteger('id'));
                const removed = await removeRule(client, guild.id, id);
                if (!removed) throw new Error(`Rule **#${id}** tidak ditemukan.`);

                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed('Autoreply dihapus', `Rule **#${id}** berhasil dihapus.`)],
                });
            }

            if (subcommand === 'toggle') {
                const id = String(options.getInteger('id'));
                const existing = await getRule(client, guild.id, id);
                if (!existing) throw new Error(`Rule **#${id}** tidak ditemukan.`);
                const updated = await setRuleEnabled(client, guild.id, id, !existing.enabled);
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed(
                        updated.enabled ? 'Autoreply diaktifkan' : 'Autoreply dinonaktifkan',
                        `Rule **#${id}** sekarang ${updated.enabled ? 'aktif' : 'nonaktif'}.`,
                    )],
                });
            }

            if (subcommand === 'list') {
                const rules = await getRules(client, guild.id);
                if (rules.length === 0) {
                    return InteractionHelper.safeEditReply(interaction, {
                        embeds: [infoEmbed('Belum ada rule', 'Tambah aturan dengan `/autoreply add`.')],
                    });
                }

                const pages = [];
                for (let index = 0; index < rules.length; index += 10) {
                    const lines = rules.slice(index, index + 10).map((rule) => {
                        const channel = guild.channels.cache.get(rule.channelId);
                        const channelLabel = channel ? channel.toString() : `#${rule.channelId}`;
                        const match = rule.trigger
                            ? `\`${rule.trigger}\` (${rule.matchMode})`
                            : '_semua pesan_';
                        return `${rule.enabled ? '🟢' : '🔴'} **#${rule.id}** ${channelLabel}\n` +
                            `Trigger: ${match} | ${rule.responseType} | cooldown ${rule.cooldownSeconds}s\n` +
                            `↳ ${previewLabel(rule).slice(0, 120)}`;
                    });
                    pages.push(createEmbed({
                        title: `Autoreply (${index + 1}-${Math.min(index + 10, rules.length)} dari ${rules.length})`,
                        description: lines.join('\n\n'),
                        color: 'info',
                    }));
                }

                return InteractionHelper.safeEditReply(interaction, {
                    embeds: pages,
                    allowedMentions: { parse: [] },
                });
            }

            if (subcommand === 'test') {
                const id = String(options.getInteger('id'));
                const rule = await getRule(client, guild.id, id);
                if (!rule) throw new Error(`Rule **#${id}** tidak ditemukan.`);
                const channel = guild.channels.cache.get(rule.channelId)
                    || await guild.channels.fetch(rule.channelId).catch(() => null);
                validateChannel(channel, guild, client, rule.responseType);

                const preview = buildResponsePayload(rule, {
                    author: {
                        id: interaction.user.id,
                        username: interaction.user.username,
                        globalName: interaction.user.globalName,
                        displayName: interaction.member?.displayName,
                    },
                    guild,
                    channel,
                });
                return InteractionHelper.safeEditReply(interaction, {
                    content: `Preview privat rule **#${id}**:`,
                    ...preview,
                });
            }

            if (subcommand === 'clear') {
                if (!options.getBoolean('confirm')) {
                    throw new Error('Konfirmasi penghapusan semua rule dengan `confirm: true`.');
                }
                const removed = await clearRules(client, guild.id);
                return InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed('Autoreply dibersihkan', `${removed} rule berhasil dihapus.`)],
                });
            }
        } catch (error) {
            logger.warn('Autoreply command failed', {
                guildId: guild.id,
                userId: interaction.user.id,
                error: error.message,
            });
            return replyUserError(interaction, {
                type: ErrorTypes.USER_INPUT,
                message: error.message || 'Terjadi kesalahan saat mengelola autoreply.',
            });
        }
    },
};
