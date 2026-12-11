import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { createEmbed, successEmbed, infoEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import {
    validateTagFormat,
    normalizeTag,
    getTagRoleConfig,
    addTagRole,
    removeTagRole,
    clearTagRoles,
    validateTagRole,
    syncGuildTagRoles,
    getTagRoleEntries,
    buildTagRoleEmbed,
    buildTagRoleDetailEmbed,
} from '../../services/tagRoleService.js';

function canManage(member) {
    return Boolean(member?.permissions?.has(PermissionFlagsBits.ManageRoles));
}

async function handleAdd(interaction, client) {
    const guild = interaction.guild;
    const rawTag = interaction.options.getString('tag');
    const role = interaction.options.getRole('role');

    const formatError = validateTagFormat(rawTag);
    if (formatError) {
        return replyUserError(interaction, { type: ErrorTypes.USER_INPUT, message: formatError });
    }

    const roleError = validateTagRole(guild, role);
    if (roleError) {
        return replyUserError(interaction, { type: ErrorTypes.USER_INPUT, message: roleError });
    }

    const tag = normalizeTag(rawTag);
    const { created, previousRoleId } = await addTagRole(client, guild.id, tag, role.id);

    // Sinkronisasi best-effort: beri role ke member yang sudah memajang tag ini.
    const synced = await syncGuildTagRoles(client, guild);

    const lines = [
        `Member yang memajang tag \`${tag}\` di profilnya akan otomatis mendapat ${role}.`,
        'Role dicabut otomatis saat tag dilepas atau diganti.',
    ];
    if (created) {
        lines.unshift('Pemetaan tag baru ditambahkan.');
    } else if (previousRoleId && previousRoleId !== role.id) {
        lines.unshift('Pemetaan tag diperbarui ke role baru.');
    } else {
        lines.unshift('Pemetaan tag sudah ada dan tidak berubah.');
    }
    if (synced > 0) {
        lines.push(`${synced} member yang sudah memajang tag ini langsung mendapat role.`);
    }

    return InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed('Tag Role disimpan', lines.join('\n'))],
    });
}

async function handleRemove(interaction, client) {
    const guild = interaction.guild;
    const rawTag = interaction.options.getString('tag');

    const formatError = validateTagFormat(rawTag);
    if (formatError) {
        return replyUserError(interaction, { type: ErrorTypes.USER_INPUT, message: formatError });
    }

    const tag = normalizeTag(rawTag);
    const { removedRoleId } = await removeTagRole(client, guild.id, tag);

    if (!removedRoleId) {
        return replyUserError(interaction, {
            type: ErrorTypes.USER_INPUT,
            message: `Tag \`${tag}\` belum terdaftar di server ini.`,
        });
    }

    return InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed(
            'Tag Role dihapus',
            `Pemetaan tag \`${tag}\` dihapus.\n`
            + 'Role yang sudah terpasang di member dibiarkan apa adanya — fitur ini tidak lagi mengelolanya.',
        )],
    });
}

async function handleList(interaction, client) {
    const guild = interaction.guild;
    const config = await getTagRoleConfig(client, guild.id);
    const entries = getTagRoleEntries(config);

    if (entries.length === 0) {
        return InteractionHelper.safeEditReply(interaction, {
            embeds: [infoEmbed('Belum ada Tag Role', 'Belum ada tag yang terhubung. Tambah dengan `/tagrole add`.')],
        });
    }

    const lines = entries.map(({ tag, roleId }) => {
        const role = guild.roles.cache.get(roleId);
        const roleLabel = role ? `${role}` : `⚠️ tidak ditemukan (\`${roleId}\`)`;
        return `\`${tag}\` → ${roleLabel}`;
    });

    return InteractionHelper.safeEditReply(interaction, {
        embeds: [createEmbed({
            title: '🏷️ Daftar Tag Roles',
            description: lines.join('\n'),
            color: 'info',
        })],
    });
}

async function handleClear(interaction, client) {
    const guild = interaction.guild;
    const before = getTagRoleEntries(await getTagRoleConfig(client, guild.id));

    if (before.length === 0) {
        return InteractionHelper.safeEditReply(interaction, {
            embeds: [infoEmbed('Tidak ada yang dihapus', 'Belum ada konfigurasi Tag Role di server ini.')],
        });
    }

    await clearTagRoles(client, guild.id);

    return InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed(
            'Semua Tag Role dihapus',
            `${before.length} pemetaan tag dihapus dari konfigurasi.\n`
            + 'Role yang sudah terpasang di member dibiarkan apa adanya.',
        )],
    });
}

async function handleInfo(interaction, client) {
    const guild = interaction.guild;
    const rawTag = interaction.options.getString('tag');
    const config = await getTagRoleConfig(client, guild.id);

    if (rawTag) {
        const formatError = validateTagFormat(rawTag);
        if (formatError) {
            return replyUserError(interaction, { type: ErrorTypes.USER_INPUT, message: formatError });
        }
        return InteractionHelper.safeEditReply(interaction, {
            embeds: [buildTagRoleDetailEmbed(guild, config, rawTag)],
        });
    }

    return InteractionHelper.safeEditReply(interaction, {
        embeds: [buildTagRoleEmbed(guild, config)],
    });
}

function buildMissingPermissionEmbed() {
    return createEmbed({
        title: 'Permission Kurang',
        description: 'Kamu butuh permission **Manage Roles** atau menjadi Administrator untuk mengatur Tag Roles.',
        color: 'error',
    });
}

export default {
    data: new SlashCommandBuilder()
        .setName('tagrole')
        .setDescription('Hubungkan Discord Server Tag dengan role otomatis')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
        .setDMPermission(false)
        .addSubcommand((subcommand) =>
            subcommand
                .setName('add')
                .setDescription('Hubungkan sebuah Server Tag dengan role')
                .addStringOption((option) =>
                    option
                        .setName('tag')
                        .setDescription('Server Tag yang dipantau (2–4 huruf/angka, mis. ABCD)')
                        .setRequired(true))
                .addRoleOption((option) =>
                    option
                        .setName('role')
                        .setDescription('Role yang diberikan ke member yang memajang tag ini')
                        .setRequired(true)))
        .addSubcommand((subcommand) =>
            subcommand
                .setName('remove')
                .setDescription('Hapus konfigurasi sebuah tag')
                .addStringOption((option) =>
                    option
                        .setName('tag')
                        .setDescription('Server Tag yang dihapus konfigurasinya')
                        .setRequired(true)))
        .addSubcommand((subcommand) =>
            subcommand
                .setName('list')
                .setDescription('Lihat semua tag dan role yang terhubung'))
        .addSubcommand((subcommand) =>
            subcommand
                .setName('clear')
                .setDescription('Hapus seluruh konfigurasi Tag Role'))
        .addSubcommand((subcommand) =>
            subcommand
                .setName('info')
                .setDescription('Lihat detail konfigurasi Tag Role')
                .addStringOption((option) =>
                    option
                        .setName('tag')
                        .setDescription('Tampilkan detail untuk tag tertentu (opsional)')
                        .setRequired(false))),

    async execute(interaction, guildConfig, client) {
        const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        if (!deferred) {
            logger.warn('TagRole interaction defer failed', {
                userId: interaction.user.id,
                guildId: interaction.guildId,
            });
            return;
        }

        if (!canManage(interaction.member)) {
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [buildMissingPermissionEmbed()],
            });
        }

        const subcommand = interaction.options.getSubcommand();

        try {
            switch (subcommand) {
                case 'add':
                    await handleAdd(interaction, client);
                    break;
                case 'remove':
                    await handleRemove(interaction, client);
                    break;
                case 'list':
                    await handleList(interaction, client);
                    break;
                case 'clear':
                    await handleClear(interaction, client);
                    break;
                case 'info':
                    await handleInfo(interaction, client);
                    break;
                default:
                    await replyUserError(interaction, {
                        type: ErrorTypes.VALIDATION,
                        message: 'Subcommand tidak dikenal.',
                    });
            }
        } catch (error) {
            logger.error('tagrole command error:', error);
            await replyUserError(interaction, {
                type: ErrorTypes.UNKNOWN,
                message: 'Terjadi kesalahan saat memproses command Tag Role.',
            });
        }
    },
};
