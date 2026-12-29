import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { createEmbed, warningEmbed } from '../../utils/embeds.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import {
  getGuildChannelLocks,
  setGuildChannelEnforcement,
} from '../../services/channelLockService.js';
import {
  buildActivitySetupEmbed,
  setupGuildActivityChannels,
} from '../../services/channelSetupService.js';

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('setup-channels')
    .setDescription('Create or manage themed Activity Hub channels and command locks')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('create')
        .setDescription('Create the Activity Hub category and Bank, Crime, and Games channels'),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('disable-lock')
        .setDescription('Allow economy, crime, and game commands in any channel'),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('enable-lock')
        .setDescription('Restrict economy, crime, and game commands to their dedicated channels'),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('reset')
        .setDescription('Delete and recreate the Activity Hub category and dedicated channels'),
    ),
  category: 'Core',

  async execute(interaction, guildConfig, client) {
    const deferred = await InteractionHelper.safeDefer(interaction, {
      flags: MessageFlags.Ephemeral,
    });
    if (!deferred) return;

    if (!interaction.guild) {
      return await replyUserError(interaction, {
        type: ErrorTypes.VALIDATION,
        message: 'This command can only be used inside a server.',
      });
    }

    if (
      interaction.guild.ownerId !== interaction.user.id &&
      !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
    ) {
      return await replyUserError(interaction, {
        type: ErrorTypes.PERMISSION,
        message: 'You need **Administrator** permission to manage Activity Hub channels.',
      });
    }

    const action = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;

    if (action === 'create' || action === 'reset') {
      const isReset = action === 'reset';
      const result = await setupGuildActivityChannels(interaction.guild, client, {
        forceReset: isReset,
      });

      if (!result.success) {
        return await replyUserError(interaction, {
          type: result.reason === 'missing_permissions' ? ErrorTypes.PERMISSION : ErrorTypes.UNKNOWN,
          message: result.message || 'Could not create Activity Hub channels.',
        });
      }

      const embed = buildActivitySetupEmbed(result.locks, {
        title: isReset
          ? 'Activity Hub Reset'
          : result.alreadyConfigured
            ? 'Activity Hub Already Configured'
            : 'Activity Hub Created',
        description: isReset
          ? 'Recreated the Activity Hub category and channels with channel locks enabled.'
          : result.alreadyConfigured
            ? 'Your server already has Activity Hub channels configured. Run `/setup-channels reset` to recreate them.'
            : 'Created the Activity Hub category and channels, and enabled per-channel command locks.',
        color: result.alreadyConfigured && !isReset ? 'info' : 'success',
      });

      return await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    }

    if (action === 'disable-lock' || action === 'enable-lock') {
      const existing = await getGuildChannelLocks(client, guildId);
      if (!existing) {
        const embed = warningEmbed(
          'Not Configured Yet',
          'No Activity Hub channels are configured for this server yet. Run `/setup-channels create` first.',
        );
        return await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
      }

      const enable = action === 'enable-lock';
      const updated = await setGuildChannelEnforcement(client, guildId, enable);
      if (!updated) {
        return await replyUserError(interaction, {
          type: ErrorTypes.DATABASE,
          message: 'Failed to update channel lock enforcement in the database.',
        });
      }

      const embed = buildActivitySetupEmbed(updated, {
        title: enable ? 'Channel Locks Enabled' : 'Channel Locks Disabled',
        description: enable
          ? 'Economy, Crime, and Mini-Game commands are now restricted to their dedicated channels.'
          : 'Channel locks are disabled. Economy, Crime, and Mini-Game commands can now be run in any channel.',
        color: enable ? 'success' : 'warning',
      });

      return await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    }

    return await InteractionHelper.safeEditReply(interaction, {
      embeds: [
        createEmbed({
          title: 'Unknown Action',
          description: 'Please select `create`, `disable-lock`, `enable-lock`, or `reset`.',
          color: 'warning',
        }),
      ],
    });
  },
};
