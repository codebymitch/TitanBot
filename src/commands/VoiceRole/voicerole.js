import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { successEmbed, infoEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import {
    getVoiceRoleConfig,
    saveVoiceRoleConfig,
    setVoiceRoleEnabled,
    validateVoiceRole,
    syncGuildVoiceRoles,
    buildVoiceRoleComponents,
    buildVoiceRoleEmbed,
} from '../../services/voiceRoleService.js';

function canManage(member) {
    return Boolean(member?.permissions?.has(PermissionFlagsBits.ManageGuild));
}

async function handleSetup(interaction, client) {
    const guild = interaction.guild;
    const role = interaction.options.getRole('role');

    const validationError = validateVoiceRole(guild, role);
    if (validationError) {
        return replyUserError(interaction, { type: ErrorTypes.USER_INPUT, message: validationError });
    }

    const saved = await saveVoiceRoleConfig(client, guild.id, { enabled: true, roleId: role.id });
    const synced = await syncGuildVoiceRoles(client, guild);

    const lines = [
        `Member otomatis mendapat ${role} saat masuk Voice Channel, dan role dilepas saat keluar.`,
        'Fitur langsung aktif untuk semua Voice Channel di server ini.',
    ];
    if (synced > 0) {
        lines.push(`${synced} member yang sedang berada di Voice Channel sudah langsung mendapat role.`);
    }

    return InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed('Voice Role diaktifkan', lines.join('\n'))],
        components: buildVoiceRoleComponents(saved),
    });
}

async function handleRemove(interaction, client) {
    const guild = interaction.guild;
    const current = await getVoiceRoleConfig(client, guild.id);

    if (!current.roleId && !current.enabled) {
        return InteractionHelper.safeEditReply(interaction, {
            embeds: [infoEmbed('Belum ada konfigurasi', 'Voice Role belum diatur di server ini. Gunakan `/voicerole setup`.')],
        });
    }

    const saved = await saveVoiceRoleConfig(client, guild.id, { enabled: false, roleId: null });

    return InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed(
            'Voice Role dinonaktifkan',
            'Fitur Voice Role dimatikan dan role yang dikonfigurasi dihapus dari pengaturan.\n'
            + 'Role yang sudah terpasang di member dibiarkan apa adanya.\n'
            + 'Aktifkan lagi kapan saja dengan `/voicerole setup`.',
        )],
        components: buildVoiceRoleComponents(saved),
    });
}

async function handleConfig(interaction, client) {
    const guild = interaction.guild;
    const config = await getVoiceRoleConfig(client, guild.id);

    return InteractionHelper.safeEditReply(interaction, {
        embeds: [buildVoiceRoleEmbed(guild, config)],
        components: buildVoiceRoleComponents(config),
    });
}

async function handleToggle(interaction, client) {
    const guild = interaction.guild;
    const current = await getVoiceRoleConfig(client, guild.id);

    if (!current.roleId) {
        return replyUserError(interaction, {
            type: ErrorTypes.CONFIGURATION,
            message: 'Belum ada role yang diatur. Jalankan `/voicerole setup` dulu.',
        });
    }

    const next = !current.enabled;
    const saved = await setVoiceRoleEnabled(client, guild.id, next);

    if (next) {
        await syncGuildVoiceRoles(client, guild);
    }

    return InteractionHelper.safeEditReply(interaction, {
        embeds: [buildVoiceRoleEmbed(guild, saved)],
        components: buildVoiceRoleComponents(saved),
    });
}

export default {
    data: new SlashCommandBuilder()
        .setName('voicerole')
        .setDescription('Beri role otomatis ke member saat masuk Voice Channel')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false)
        .addSubcommand((subcommand) =>
            subcommand
                .setName('setup')
                .setDescription('Atur role yang diberikan saat member masuk Voice Channel')
                .addRoleOption((option) =>
                    option
                        .setName('role')
                        .setDescription('Role yang diberikan ke member di Voice Channel')
                        .setRequired(true)))
        .addSubcommand((subcommand) =>
            subcommand
                .setName('remove')
                .setDescription('Nonaktifkan fitur Voice Role'))
        .addSubcommand((subcommand) =>
            subcommand
                .setName('config')
                .setDescription('Lihat konfigurasi Voice Role saat ini'))
        .addSubcommand((subcommand) =>
            subcommand
                .setName('toggle')
                .setDescription('Aktifkan atau nonaktifkan fitur Voice Role')),

    async execute(interaction, guildConfig, client) {
        const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        if (!deferred) {
            logger.warn('VoiceRole interaction defer failed', {
                userId: interaction.user.id,
                guildId: interaction.guildId,
            });
            return;
        }

        if (!canManage(interaction.member)) {
            return replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: 'Kamu butuh permission **Manage Server** untuk pakai `/voicerole`.',
            });
        }

        const subcommand = interaction.options.getSubcommand();

        try {
            switch (subcommand) {
                case 'setup':
                    await handleSetup(interaction, client);
                    break;
                case 'remove':
                    await handleRemove(interaction, client);
                    break;
                case 'config':
                    await handleConfig(interaction, client);
                    break;
                case 'toggle':
                    await handleToggle(interaction, client);
                    break;
                default:
                    await replyUserError(interaction, {
                        type: ErrorTypes.VALIDATION,
                        message: 'Subcommand tidak dikenal.',
                    });
            }
        } catch (error) {
            logger.error('voicerole command error:', error);
            await replyUserError(interaction, {
                type: ErrorTypes.UNKNOWN,
                message: 'Terjadi kesalahan saat memproses command Voice Role.',
            });
        }
    },
};
