import { getColor } from '../../config/bot.js';
import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder, MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import {
    getLevelingConfig,
    saveLevelingConfig,
    addLevels,
    removeLevels,
    setUserLevel,
    getUserLevelData,
} from '../../services/leveling/leveling.js';
import { syncMemberLevelTierRole } from '../../services/progressionRoleService.js';
import { botHasPermission } from '../../utils/permissionGuard.js';
import { TitanBotError, ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { logger } from '../../utils/logger.js';
import levelDashboard from './modules/level_dashboard.js';

export default {
    data: new SlashCommandBuilder()
        .setName('level')
        .setDescription('Manage the leveling system')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false)
        .addSubcommand((subcommand) =>
            subcommand
                .setName('setup')
                .setDescription('Set up the leveling system — this also enables it')
                .addChannelOption((option) =>
                    option
                        .setName('channel')
                        .setDescription('Channel to send level-up notifications in')
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true),
                )
                .addIntegerOption((option) =>
                    option
                        .setName('xp_min')
                        .setDescription('Minimum XP awarded per message (default: 15)')
                        .setMinValue(1)
                        .setMaxValue(500)
                        .setRequired(false),
                )
                .addIntegerOption((option) =>
                    option
                        .setName('xp_max')
                        .setDescription('Maximum XP awarded per message (default: 25)')
                        .setMinValue(1)
                        .setMaxValue(500)
                        .setRequired(false),
                )
                .addStringOption((option) =>
                    option
                        .setName('message')
                        .setDescription(
                            'Level-up message. Use {user} and {level} as placeholders (default provided)',
                        )
                        .setMaxLength(500)
                        .setRequired(false),
                )
                .addIntegerOption((option) =>
                    option
                        .setName('xp_cooldown')
                        .setDescription('Seconds between XP grants per user (default: 60)')
                        .setMinValue(0)
                        .setMaxValue(3600)
                        .setRequired(false),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('dashboard')
                .setDescription('Open the interactive leveling configuration dashboard'),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('add')
                .setDescription('Add levels to a user')
                .addUserOption((option) =>
                    option
                        .setName('user')
                        .setDescription('The user to add levels to')
                        .setRequired(true),
                )
                .addIntegerOption((option) =>
                    option
                        .setName('levels')
                        .setDescription('Number of levels to add')
                        .setRequired(true)
                        .setMinValue(1),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('remove')
                .setDescription('Remove levels from a user')
                .addUserOption((option) =>
                    option
                        .setName('user')
                        .setDescription('The user to remove levels from')
                        .setRequired(true),
                )
                .addIntegerOption((option) =>
                    option
                        .setName('levels')
                        .setDescription('Number of levels to remove')
                        .setRequired(true)
                        .setMinValue(1),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('set')
                .setDescription("Set a user's level to a specific value")
                .addUserOption((option) =>
                    option
                        .setName('user')
                        .setDescription('The user to set the level for')
                        .setRequired(true),
                )
                .addIntegerOption((option) =>
                    option
                        .setName('level')
                        .setDescription('The level to set')
                        .setRequired(true)
                        .setMinValue(0),
                ),
        ),
    category: 'Leveling',

    async execute(interaction, config, client) {
        const deferred = await InteractionHelper.safeDefer(interaction, {
            flags: MessageFlags.Ephemeral,
        });
        if (!deferred) return;

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return await replyUserError(interaction, { type: ErrorTypes.PERMISSION, message: 'You need the **Manage Server** permission to use this command.' });
        }

        const subcommand = interaction.options.getSubcommand();

        if (subcommand === 'dashboard') {
            return levelDashboard.execute(interaction, config, client);
        }

        if (subcommand === 'add' || subcommand === 'remove' || subcommand === 'set') {
            const levelingConfig = await getLevelingConfig(client, interaction.guildId);
            if (!levelingConfig?.enabled) {
                return await InteractionHelper.safeEditReply(interaction, {
                    embeds: [
                        new EmbedBuilder()
                            .setColor('#f1c40f')
                            .setDescription('The leveling system is currently disabled on this server.'),
                    ],
                    flags: MessageFlags.Ephemeral,
                });
            }

            const targetUser = interaction.options.getUser('user');
            const member = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
            if (!member) {
                throw new TitanBotError(
                    `User ${targetUser.id} not found in this guild`,
                    ErrorTypes.USER_INPUT,
                    'The specified user is not in this server.',
                );
            }

            if (subcommand === 'add') {
                const levelsToAdd = interaction.options.getInteger('levels');
                const userData = await addLevels(client, interaction.guildId, targetUser.id, levelsToAdd);
                const tierSync = await syncMemberLevelTierRole(client, interaction.guild, member, userData.level).catch(() => null);
                logger.info(`[ADMIN] User ${interaction.user.tag} added ${levelsToAdd} levels to ${targetUser.tag} in guild ${interaction.guildId}`);
                return await InteractionHelper.safeEditReply(interaction, {
                    embeds: [
                        createEmbed({
                            title: 'Levels Added',
                            description: `Successfully added ${levelsToAdd} levels to ${targetUser.tag}.\n**New Level:** ${userData.level}${tierSync?.unlockedRoleId ? `\n**Tier Role:** <@&${tierSync.unlockedRoleId}>` : ''}`,
                            color: 'success',
                        }),
                    ],
                });
            }

            if (subcommand === 'remove') {
                const levelsToRemove = interaction.options.getInteger('levels');
                const currentData = await getUserLevelData(client, interaction.guildId, targetUser.id);
                if (currentData.level === 0) {
                    throw new TitanBotError(
                        `User ${targetUser.id} is already at minimum level`,
                        ErrorTypes.VALIDATION,
                        `${targetUser.tag} is already at level 0 and cannot have levels removed.`,
                    );
                }
                const updatedData = await removeLevels(client, interaction.guildId, targetUser.id, levelsToRemove);
                const tierSync = await syncMemberLevelTierRole(client, interaction.guild, member, updatedData.level).catch(() => null);
                logger.info(`[ADMIN] User ${interaction.user.tag} removed ${levelsToRemove} levels from ${targetUser.tag} in guild ${interaction.guildId}`);
                return await InteractionHelper.safeEditReply(interaction, {
                    embeds: [
                        createEmbed({
                            title: 'Levels Removed',
                            description: `Successfully removed ${levelsToRemove} levels from ${targetUser.tag}.\n**New Level:** ${updatedData.level}${tierSync?.unlockedRoleId ? `\n**Tier Role:** <@&${tierSync.unlockedRoleId}>` : ''}`,
                            color: 'success',
                        }),
                    ],
                });
            }

            const newLevel = interaction.options.getInteger('level');
            const userData = await setUserLevel(client, interaction.guildId, targetUser.id, newLevel);
            const tierSync = await syncMemberLevelTierRole(client, interaction.guild, member, userData.level).catch(() => null);
            logger.info(`[ADMIN] User ${interaction.user.tag} set ${targetUser.tag}'s level to ${newLevel} in guild ${interaction.guildId}`);
            return await InteractionHelper.safeEditReply(interaction, {
                embeds: [
                    createEmbed({
                        title: 'Level Set',
                        description: `Successfully set ${targetUser.tag}'s level to **${newLevel}**.\n**Total XP:** ${userData.totalXp}${tierSync?.unlockedRoleId ? `\n**Tier Role:** <@&${tierSync.unlockedRoleId}>` : ''}`,
                        color: 'success',
                    }),
                ],
            });
        }

        if (subcommand === 'setup') {
            const channel = interaction.options.getChannel('channel');
            const xpMin = interaction.options.getInteger('xp_min') ?? 15;
            const xpMax = interaction.options.getInteger('xp_max') ?? 25;
            const message =
                interaction.options.getString('message') ??
                '{user} has leveled up to level {level}!';
            const xpCooldown = interaction.options.getInteger('xp_cooldown') ?? 60;

            if (xpMin > xpMax) {
                return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: `Minimum XP (**${xpMin}**) cannot be greater than maximum XP (**${xpMax}**).` });
            }

            if (!botHasPermission(channel, ['SendMessages', 'EmbedLinks'])) {
                throw new TitanBotError(
                    'Bot missing permissions in the specified channel',
                    ErrorTypes.PERMISSION,
                    `I need **SendMessages** and **EmbedLinks** permissions in ${channel} to send level-up notifications.`,
                );
            }

            const existingConfig = await getLevelingConfig(client, interaction.guildId);

            if (existingConfig.configured) {
                return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: `The leveling system is already set up on this server (level-up notifications go to <#${existingConfig.levelUpChannel}>).\n\nUse \`/level dashboard\` to adjust any settings.` });
            }

            const newConfig = {
                ...existingConfig,
                configured: true,
                enabled: true,
                levelUpChannel: channel.id,
                xpRange: { min: xpMin, max: xpMax },
                xpCooldown: xpCooldown,
                levelUpMessage: message,
                announceLevelUp: true,
            };

            await saveLevelingConfig(client, interaction.guildId, newConfig);

            logger.info(`Leveling system set up in guild ${interaction.guildId}`, {
                channelId: channel.id,
                xpMin,
                xpMax,
                xpCooldown,
                userId: interaction.user.id,
            });

            return await InteractionHelper.safeEditReply(interaction, {
                embeds: [
                    createEmbed({
                        title: 'Leveling System Set Up',
                        description:
                            `The leveling system is now **enabled** and ready to go.\n\n` +
                            `**Level-up Channel:** ${channel}\n` +
                            `**XP per Message:** ${xpMin} – ${xpMax}\n` +
                            `**XP Cooldown:** ${xpCooldown}s\n` +
                            `**Level-up Message:** \`${message}\`\n\n` +
                            `Use \`/level dashboard\` to adjust any of these settings at any time.`,
                        color: 'success',
                    }),
                ],
            });
        }
    },
};