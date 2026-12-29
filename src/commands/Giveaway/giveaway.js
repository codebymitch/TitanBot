import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { logger } from '../../utils/logger.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { createGameEmbed } from '../Fun/modules/gameUtils.js';
import {
  deleteGiveaway,
  getGuildGiveaways,
  saveGiveaway,
} from '../../utils/giveaways.js';
import {
  createGiveawayButtons,
  createGiveawayEmbed,
  endGiveaway as endGiveawayService,
  parseDuration,
  scheduleShortGiveawayTimer,
  selectWinners,
  validatePrize,
  validateWinnerCount,
} from '../../services/giveawayService.js';
import { getGuildConfig, updateGuildConfig } from '../../services/config/guildConfig.js';
import { getGuildChannelLocks } from '../../services/channelLockService.js';
import { logEvent, EVENT_TYPES } from '../../services/loggingService.js';
import { botConfig } from '../../config/bot.js';

const GIVEAWAY_MIN_WINNERS = botConfig.giveaways?.minimumWinners ?? 1;
const GIVEAWAY_MAX_WINNERS = botConfig.giveaways?.maximumWinners ?? 10;

async function hasGiveawayCreatorAccess(interaction, client) {
  if (
    interaction.member?.permissions?.has(PermissionFlagsBits.Administrator) ||
    interaction.member?.permissions?.has(PermissionFlagsBits.ManageGuild)
  ) {
    return true;
  }
  const guildConfig = await getGuildConfig(client, interaction.guildId).catch(() => null);
  const creatorRoles = Array.isArray(guildConfig?.giveawayCreatorRoles)
    ? guildConfig.giveawayCreatorRoles
    : [];
  return creatorRoles.some((roleId) => interaction.member?.roles?.cache?.has(roleId));
}

async function resolveDefaultGiveawayChannel(interaction, client) {
  const explicit = interaction.options.getChannel('channel');
  if (explicit) return explicit;

  const locks = await getGuildChannelLocks(client, interaction.guildId).catch(() => null);
  if (locks?.giveawaysChannelId) {
    const ch =
      interaction.guild.channels.cache.get(locks.giveawaysChannelId) ||
      (await interaction.guild.channels.fetch(locks.giveawaysChannelId).catch(() => null));
    if (ch?.isTextBased?.()) return ch;
  }

  const byName = interaction.guild.channels.cache.find(
    (ch) =>
      ch.isTextBased() &&
      !ch.isThread() &&
      ['giveaway', 'giveaways'].includes(ch.name.toLowerCase().replace(/[^a-z0-9]/g, '')),
  );
  return byName || interaction.channel;
}

async function resolveDefaultPingRole(interaction, client) {
  const explicit = interaction.options.getRole('ping_role');
  if (explicit) return explicit;

  const locks = await getGuildChannelLocks(client, interaction.guildId).catch(() => null);
  if (locks?.pingRoleIds?.giveaway) {
    const role = interaction.guild.roles.cache.get(locks.pingRoleIds.giveaway);
    if (role) return role;
  }

  return (
    interaction.guild.roles.cache.find((r) => r.name.toLowerCase() === 'giveaway ping') || null
  );
}

export default {
  slashOnly: true,
  category: 'Giveaway',
  data: new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('Create and manage PostgreSQL-backed community giveaways')
    .setDMPermission(false)
    .addSubcommand((sub) =>
      sub
        .setName('create')
        .setDescription('Start a new giveaway in #giveaway or a chosen channel')
        .addStringOption((opt) =>
          opt
            .setName('duration')
            .setDescription('Duration (e.g. 10m, 2h, 3d)')
            .setRequired(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('winners')
            .setDescription('Number of winners')
            .setMinValue(GIVEAWAY_MIN_WINNERS)
            .setMaxValue(GIVEAWAY_MAX_WINNERS)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName('prize')
            .setDescription('Prize to give away')
            .setRequired(true),
        )
        .addChannelOption((opt) =>
          opt
            .setName('channel')
            .setDescription('Target channel (defaults to #🎀・giveaway)')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(false),
        )
        .addRoleOption((opt) =>
          opt
            .setName('ping_role')
            .setDescription('Role to ping (defaults to Giveaway Ping)')
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('end')
        .setDescription('End an active giveaway immediately and pick winners')
        .addStringOption((opt) =>
          opt
            .setName('message_id')
            .setDescription('Message ID of the giveaway')
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('reroll')
        .setDescription('Reroll winner(s) for an ended giveaway')
        .addStringOption((opt) =>
          opt
            .setName('message_id')
            .setDescription('Message ID of the ended giveaway')
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('edit')
        .setDescription('Edit an active giveaway prize or winner count')
        .addStringOption((opt) =>
          opt
            .setName('message_id')
            .setDescription('Message ID of the active giveaway')
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName('new_prize')
            .setDescription('New prize description')
            .setRequired(false),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('new_winners')
            .setDescription('New number of winners')
            .setMinValue(GIVEAWAY_MIN_WINNERS)
            .setMaxValue(GIVEAWAY_MAX_WINNERS)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('delete')
        .setDescription('Delete a giveaway message and remove it from PostgreSQL')
        .addStringOption((opt) =>
          opt
            .setName('message_id')
            .setDescription('Message ID of the giveaway to delete')
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('creator-roles')
        .setDescription('Allow or remove a role that can host giveaways (or list current roles)')
        .addRoleOption((opt) =>
          opt
            .setName('role')
            .setDescription('Role to add or remove from giveaway creators (leave empty to list)')
            .setRequired(false),
        )
        .addStringOption((opt) =>
          opt
            .setName('action')
            .setDescription('Add or remove the role (defaults to toggle)')
            .addChoices(
              { name: 'Add', value: 'add' },
              { name: 'Remove', value: 'remove' },
            )
            .setRequired(false),
        ),
    ),

  async execute(interaction, guildConfig, client) {
    const deferred = await InteractionHelper.safeDefer(interaction, {
      flags: MessageFlags.Ephemeral,
    });
    if (!deferred) return;

    if (!interaction.inGuild()) {
      return await replyUserError(interaction, {
        type: ErrorTypes.VALIDATION,
        message: 'This command can only be used inside a server.',
      });
    }

    const subcommand = interaction.options.getSubcommand();

    if (subcommand === 'creator-roles') {
      if (
        !interaction.member?.permissions?.has(PermissionFlagsBits.ManageGuild) &&
        !interaction.member?.permissions?.has(PermissionFlagsBits.Administrator)
      ) {
        return await replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message: 'You need **Manage Server** or **Administrator** permission to manage giveaway creator roles.',
        });
      }

      const role = interaction.options.getRole('role');
      const action = interaction.options.getString('action');
      const latestConfig = guildConfig || (await getGuildConfig(client, interaction.guildId));
      const current = new Set(
        Array.isArray(latestConfig?.giveawayCreatorRoles) ? latestConfig.giveawayCreatorRoles : [],
      );

      if (!role) {
        const listText = current.size > 0
          ? [...current].map((id) => `• <@&${id}>`).join('\n')
          : 'No custom giveaway creator roles set. Currently only **Manage Server** / **Administrator** members can host giveaways.';
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: '🎀 Giveaway Creator Roles',
              description: listText,
              color: 'info',
            }),
          ],
        });
      }

      const shouldRemove = action === 'remove' || (!action && current.has(role.id));
      if (shouldRemove) {
        current.delete(role.id);
      } else {
        current.add(role.id);
      }

      await updateGuildConfig(client, interaction.guildId, {
        giveawayCreatorRoles: [...current],
      });

      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: shouldRemove ? '➖ Creator Role Removed' : '✅ Creator Role Added',
            description: shouldRemove
              ? `${role} can no longer host giveaways.`
              : `${role} can now host and manage giveaways with \`/giveaway\`.`,
            color: shouldRemove ? 'warning' : 'success',
          }),
        ],
      });
    }

    if (!(await hasGiveawayCreatorAccess(interaction, client))) {
      return await replyUserError(interaction, {
        type: ErrorTypes.PERMISSION,
        message: 'You need **Manage Server** or a configured **Giveaway Creator** role to use `/giveaway`.',
      });
    }

    if (subcommand === 'create') {
      const durationStr = interaction.options.getString('duration', true);
      const winnerCount = interaction.options.getInteger('winners', true);
      const prizeInput = interaction.options.getString('prize', true);

      const durationMs = parseDuration(durationStr);
      validateWinnerCount(winnerCount);
      const prize = validatePrize(prizeInput);

      const targetChannel = await resolveDefaultGiveawayChannel(interaction, client);
      if (!targetChannel?.isTextBased?.()) {
        return await replyUserError(interaction, {
          type: ErrorTypes.VALIDATION,
          message: 'Target channel must be a text channel.',
        });
      }

      const botMember = interaction.guild.members.me;
      const perms = botMember ? targetChannel.permissionsFor(botMember) : null;
      if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
        return await replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message: `I lack permissions to send giveaway embeds in ${targetChannel}.`,
        });
      }

      const pingRole = await resolveDefaultPingRole(interaction, client);
      const endTime = Date.now() + durationMs;

      const giveawayData = {
        messageId: 'placeholder',
        channelId: targetChannel.id,
        guildId: interaction.guildId,
        prize,
        hostId: interaction.user.id,
        endTime,
        endsAt: endTime,
        winnerCount,
        participants: [],
        isEnded: false,
        ended: false,
        createdAt: new Date().toISOString(),
      };

      const embed = createGiveawayEmbed(giveawayData, 'active');
      const row = createGiveawayButtons(false, 0);
      const contentLine = pingRole
        ? `🎉 **NEW GIVEAWAY** 🎉 <@&${pingRole.id}>`
        : '🎉 **NEW GIVEAWAY** 🎉';

      const msg = await targetChannel.send({
        content: contentLine,
        embeds: [embed],
        components: [row],
      });

      giveawayData.messageId = msg.id;
      await saveGiveaway(client, interaction.guildId, giveawayData);
      scheduleShortGiveawayTimer(client, endTime);

      await logEvent({
        client,
        guildId: interaction.guildId,
        eventType: EVENT_TYPES.GIVEAWAY_CREATE,
        data: {
          description: `Giveaway created: ${prize}`,
          channelId: targetChannel.id,
          userId: interaction.user.id,
          fields: [
            { name: 'Prize', value: prize, inline: true },
            { name: 'Winners', value: String(winnerCount), inline: true },
            { name: 'Duration', value: durationStr, inline: true },
          ],
        },
      }).catch(() => {});

      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: '🎉 Giveaway Started!',
            description: `Started **${prize}** in ${targetChannel} ending <t:${Math.floor(endTime / 1000)}:R>.\n\n**Message ID:** \`${msg.id}\``,
            color: 'success',
          }),
        ],
      });
    }

    const messageId = interaction.options.getString('message_id', true).trim();
    if (!/^\d+$/.test(messageId)) {
      return await replyUserError(interaction, {
        type: ErrorTypes.VALIDATION,
        message: 'Please provide a valid numeric Discord message ID.',
      });
    }

    const giveaways = await getGuildGiveaways(client, interaction.guildId);
    const giveaway = giveaways.find((g) => g.messageId === messageId);
    if (!giveaway) {
      return await replyUserError(interaction, {
        type: ErrorTypes.VALIDATION,
        message: `No giveaway was found with message ID \`${messageId}\`.`,
      });
    }

    if (subcommand === 'end') {
      const endResult = await endGiveawayService(client, giveaway, interaction.guildId, interaction.user.id);
      const updated = endResult.giveaway;
      const winners = endResult.winners;
      await saveGiveaway(client, interaction.guildId, updated);

      const channel = await client.channels.fetch(updated.channelId).catch(() => null);
      if (channel?.isTextBased?.()) {
        const msg = await channel.messages.fetch(messageId).catch(() => null);
        if (msg) {
          await msg.edit({
            content: '🎉 **GIVEAWAY ENDED** 🎉',
            embeds: [createGiveawayEmbed(updated, 'ended', winners)],
            components: [createGiveawayButtons(true, (updated.participants || []).length)],
          }).catch(() => {});
        }
        const winnerText = winners.length > 0
          ? `🎉 Congratulations ${winners.map((id) => `<@${id}>`).join(', ')}! You won **${updated.prize}**!`
          : `The giveaway for **${updated.prize}** ended with no valid entries.`;
        await channel.send({ content: winnerText }).catch(() => {});
      }

      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: '🛑 Giveaway Ended',
            description: winners.length > 0
              ? `Ended **${updated.prize}**.\nWinners: ${winners.map((id) => `<@${id}>`).join(', ')}`
              : `Ended **${updated.prize}** with no entries.`,
            color: 'success',
          }),
        ],
      });
    }

    if (subcommand === 'reroll') {
      if (!giveaway.ended && !giveaway.isEnded) {
        return await replyUserError(interaction, {
          type: ErrorTypes.VALIDATION,
          message: 'That giveaway is still active! Use `/giveaway end` first.',
        });
      }

      const participants = giveaway.participants || [];
      if (participants.length === 0) {
        return await replyUserError(interaction, {
          type: ErrorTypes.VALIDATION,
          message: 'There are no participants to reroll from.',
        });
      }

      const newWinners = selectWinners(participants, giveaway.winnerCount || 1);
      const updated = {
        ...giveaway,
        winnerIds: newWinners,
        rerolledAt: new Date().toISOString(),
        rerolledBy: interaction.user.id,
      };
      await saveGiveaway(client, interaction.guildId, updated);

      const channel = await client.channels.fetch(updated.channelId).catch(() => null);
      if (channel?.isTextBased?.()) {
        const msg = await channel.messages.fetch(messageId).catch(() => null);
        if (msg) {
          await msg.edit({
            content: '🔄 **GIVEAWAY REROLLED** 🔄',
            embeds: [createGiveawayEmbed(updated, 'reroll', newWinners)],
            components: [createGiveawayButtons(true, participants.length)],
          }).catch(() => {});
        }
        await channel.send({
          content: `🔄 **Rerolled Winners for ${updated.prize}:** ${newWinners.map((id) => `<@${id}>`).join(', ')}!`,
        }).catch(() => {});
      }

      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: '🔄 Giveaway Rerolled',
            description: `New winner(s): ${newWinners.map((id) => `<@${id}>`).join(', ')}`,
            color: 'success',
          }),
        ],
      });
    }

    if (subcommand === 'edit') {
      if (giveaway.ended || giveaway.isEnded) {
        return await replyUserError(interaction, {
          type: ErrorTypes.VALIDATION,
          message: 'You cannot edit a giveaway that has already ended.',
        });
      }

      const newPrize = interaction.options.getString('new_prize');
      const newWinners = interaction.options.getInteger('new_winners');

      if (!newPrize && !newWinners) {
        return await replyUserError(interaction, {
          type: ErrorTypes.VALIDATION,
          message: 'Provide `new_prize` and/or `new_winners` to update.',
        });
      }

      const updated = { ...giveaway };
      if (newPrize) updated.prize = validatePrize(newPrize);
      if (newWinners) {
        validateWinnerCount(newWinners);
        updated.winnerCount = newWinners;
      }

      await saveGiveaway(client, interaction.guildId, updated);

      const channel = await client.channels.fetch(updated.channelId).catch(() => null);
      if (channel?.isTextBased?.()) {
        const msg = await channel.messages.fetch(messageId).catch(() => null);
        if (msg) {
          await msg.edit({
            embeds: [createGiveawayEmbed(updated, 'active')],
            components: [createGiveawayButtons(false, (updated.participants || []).length)],
          }).catch(() => {});
        }
      }

      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: '✏️ Giveaway Updated',
            description: `Updated **${updated.prize}** (**${updated.winnerCount}** winner(s)).`,
            color: 'success',
          }),
        ],
      });
    }

    if (subcommand === 'delete') {
      const channel = await client.channels.fetch(giveaway.channelId).catch(() => null);
      if (channel?.isTextBased?.()) {
        const msg = await channel.messages.fetch(messageId).catch(() => null);
        if (msg) {
          await msg.delete().catch(() => {});
        }
      }

      await deleteGiveaway(client, interaction.guildId, messageId);
      logger.info(`Giveaway ${messageId} deleted by ${interaction.user.tag} in guild ${interaction.guildId}`);

      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: '🗑️ Giveaway Deleted',
            description: `Removed giveaway \`${messageId}\` from Discord and PostgreSQL.`,
            color: 'info',
          }),
        ],
      });
    }
  },
};
