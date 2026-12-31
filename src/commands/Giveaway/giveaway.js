// giveaway.js — Giveaway Boat-style /giveaway command suite

import {
  ActionRowBuilder,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { createGameEmbed, sendInitialGameMessage } from '../Fun/modules/gameUtils.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { handleInteractionError } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';
import { getGuildConfig, updateGuildConfig } from '../../services/config/guildConfig.js';
import { getGuildChannelLocks } from '../../services/channelLockService.js';
import { deleteGiveaway, getGuildGiveaways, isGiveawayEnded, saveGiveaway } from '../../utils/giveaways.js';
import {
  createGiveawayButtons,
  createGiveawayEmbed,
  createGiveawayPreviewButtons,
  deliverGiveawayRewards,
  endGiveaway,
  formatDurationHuman,
  GIVEAWAY_COLOR_CHOICES,
  handleGiveawayDurationAutocomplete,
  handleGiveawayMessageAutocomplete,
  isValidHttpUrl,
  parseDuration,
  scheduleShortGiveawayTimer,
  selectWinners,
  validatePrize,
  validateWinnerCount,
} from '../../services/giveawayService.js';
import { EVENT_TYPES, logEvent } from '../../services/loggingService.js';

async function hasGiveawayCreatorPermission(interaction, client, guildConfig = null) {
  if (
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ||
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageEvents)
  ) {
    return true;
  }
  const cfg = guildConfig || (await getGuildConfig(client, interaction.guildId).catch(() => null));
  const creatorRoles = Array.isArray(cfg?.giveawayCreatorRoles) ? cfg.giveawayCreatorRoles : [];
  return creatorRoles.some((roleId) => interaction.member?.roles?.cache?.has(roleId));
}

async function resolveDefaultGiveawayChannel(interaction, client) {
  const locks = await getGuildChannelLocks(client, interaction.guildId).catch(() => null);
  if (locks?.giveawaysChannelId) {
    const ch =
      interaction.guild.channels.cache.get(locks.giveawaysChannelId) ||
      (await interaction.guild.channels.fetch(locks.giveawaysChannelId).catch(() => null));
    if (ch?.isTextBased?.()) return ch;
  }
  return interaction.channel;
}

export default {
  deferEphemeral: true,
  data: new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('Create, manage, preview, reroll, and configure server giveaways')
    .setDMPermission(false)
    .addSubcommand((sub) =>
      sub
        .setName('create')
        .setDescription('Preview and launch a new Giveaway Boat-style giveaway')
        .addStringOption((opt) =>
          opt
            .setName('duration')
            .setDescription('How long the giveaway should run (e.g. 10 minutes, 1 hour, 1 day)')
            .setRequired(true)
            .setAutocomplete(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('winners')
            .setDescription('Number of winners (1 - 50)')
            .setRequired(true)
            .setMinValue(1)
            .setMaxValue(50),
        )
        .addStringOption((opt) =>
          opt
            .setName('prize')
            .setDescription('Prize to give away (e.g. 5000 coins, 100 Robux, Nitro)')
            .setRequired(true)
            .setMaxLength(150),
        )
        .addChannelOption((opt) =>
          opt
            .setName('channel')
            .setDescription('Channel to post in (defaults to #🎀・giveaway)')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        )
        .addUserOption((opt) =>
          opt.setName('host').setDescription('Host displayed on the giveaway (defaults to you)'),
        )
        .addRoleOption((opt) =>
          opt.setName('required-role').setDescription('Require a specific role to enter'),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('required-level')
            .setDescription('Minimum server level required to enter')
            .setMinValue(1)
            .setMaxValue(500),
        )
        .addRoleOption((opt) =>
          opt.setName('extra-entries').setDescription('Role that receives +1 bonus entry'),
        )
        .addStringOption((opt) =>
          opt
            .setName('claim-time')
            .setDescription('Recommended prize claim timeframe for winners')
            .setAutocomplete(true),
        )
        .addRoleOption((opt) =>
          opt.setName('winner-role').setDescription('Role automatically awarded to winner(s)'),
        )
        .addRoleOption((opt) =>
          opt.setName('ping-role').setDescription('Role to ping when giveaway launches (defaults to Giveaway Ping)'),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('economy_amount')
            .setDescription('Bot coins to automatically deposit into winner bank (optional)')
            .setMinValue(1)
            .setMaxValue(1000000000),
        )
        .addStringOption((opt) =>
          opt
            .setName('color')
            .setDescription('Accent color while active')
            .addChoices(...GIVEAWAY_COLOR_CHOICES),
        )
        .addStringOption((opt) =>
          opt
            .setName('end-color')
            .setDescription('Accent color after ending')
            .addChoices(...GIVEAWAY_COLOR_CHOICES),
        )
        .addStringOption((opt) =>
          opt.setName('image').setDescription('Optional banner image URL (https://...)'),
        )
        .addStringOption((opt) =>
          opt.setName('thumbnail').setDescription('Optional thumbnail image URL (https://...)'),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('end')
        .setDescription('End an active giveaway immediately')
        .addStringOption((opt) =>
          opt
            .setName('message-id')
            .setDescription('Select or paste the giveaway message ID')
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('reroll')
        .setDescription('Reroll winner(s) for a completed giveaway')
        .addStringOption((opt) =>
          opt
            .setName('message-id')
            .setDescription('Select or paste the ended giveaway message ID')
            .setRequired(true)
            .setAutocomplete(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('winners')
            .setDescription('Override how many winners to reroll (optional)')
            .setMinValue(1)
            .setMaxValue(50),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('edit')
        .setDescription('Edit an active giveaway prize, winners, duration, or coins')
        .addStringOption((opt) =>
          opt
            .setName('message-id')
            .setDescription('Select the active giveaway to edit')
            .setRequired(true)
            .setAutocomplete(true),
        )
        .addStringOption((opt) =>
          opt.setName('new_prize').setDescription('Updated prize title').setMaxLength(150),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('new_winners')
            .setDescription('Updated winner count')
            .setMinValue(1)
            .setMaxValue(50),
        )
        .addStringOption((opt) =>
          opt
            .setName('add_duration')
            .setDescription('Extend remaining duration (e.g. 1 hour, 1 day)')
            .setAutocomplete(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('economy_amount')
            .setDescription('Updated auto-deposit economy coins amount')
            .setMinValue(1)
            .setMaxValue(1000000000),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('delete')
        .setDescription('Delete a giveaway and remove its message')
        .addStringOption((opt) =>
          opt
            .setName('message-id')
            .setDescription('Select the giveaway to delete')
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('fix')
        .setDescription('Repair a stuck giveaway message/buttons or force-finalize if overdue')
        .addStringOption((opt) =>
          opt
            .setName('message-id')
            .setDescription('Select the giveaway to fix')
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('creator-roles')
        .setDescription('Manage roles permitted to host giveaways')
        .addStringOption((opt) =>
          opt
            .setName('action')
            .setDescription('What change to make')
            .setRequired(true)
            .addChoices(
              { name: 'Add Creator Role', value: 'add' },
              { name: 'Remove Creator Role', value: 'remove' },
              { name: 'List Creator Roles', value: 'list' },
              { name: 'Clear All Creator Roles', value: 'clear' },
            ),
        )
        .addRoleOption((opt) => opt.setName('role').setDescription('Role to add or remove')),
    ),

  async autocomplete(interaction, client) {
    const subcommand = interaction.options.getSubcommand(false);
    const focusedOption = interaction.options.getFocused(true);

    if (focusedOption.name === 'duration' || focusedOption.name === 'claim-time' || focusedOption.name === 'add_duration') {
      return handleGiveawayDurationAutocomplete(interaction);
    }

    if (focusedOption.name === 'message-id') {
      if (subcommand === 'end' || subcommand === 'edit') {
        return handleGiveawayMessageAutocomplete(interaction, client, { onlyActive: true });
      }
      if (subcommand === 'reroll') {
        return handleGiveawayMessageAutocomplete(interaction, client, { onlyEnded: true });
      }
      return handleGiveawayMessageAutocomplete(interaction, client);
    }

    await interaction.respond([]).catch(() => {});
  },

  async execute(interaction, client) {
    if (!interaction.deferred && !interaction.replied) {
      await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
    }

    const subcommand = interaction.options.getSubcommand();
    const guildConfig = await getGuildConfig(client, interaction.guildId).catch(() => null);

    if (subcommand === 'creator-roles') {
      if (
        !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) &&
        !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
      ) {
        return InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: '⛔ Permission Required',
              description: 'You need **Manage Server** or **Administrator** permissions to configure giveaway creator roles.',
              color: 0xef4444,
            }),
          ],
        });
      }

      const action = interaction.options.getString('action');
      const role = interaction.options.getRole('role');
      const current = new Set(
        Array.isArray(guildConfig?.giveawayCreatorRoles) ? guildConfig.giveawayCreatorRoles : [],
      );

      if ((action === 'add' || action === 'remove') && !role) {
        return InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: '⚠️ Role Missing',
              description: 'Please select a `role` option when adding or removing a giveaway creator role.',
              color: 0xf59e0b,
            }),
          ],
        });
      }

      if (action === 'add') current.add(role.id);
      if (action === 'remove') current.delete(role.id);
      if (action === 'clear') current.clear();

      if (action !== 'list') {
        await updateGuildConfig(client, interaction.guildId, {
          giveawayCreatorRoles: [...current],
        });
      }

      const formattedList =
        current.size > 0
          ? [...current].map((id) => `• <@&${id}>`).join('\n')
          : '*No custom creator roles set (Administrators & Manage Server still have access).*';

      return InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: '🎟️ Giveaway Creator Roles',
            description: formattedList,
            color: 0x8b5cf6,
          }),
        ],
      });
    }

    const allowed = await hasGiveawayCreatorPermission(interaction, client, guildConfig);
    if (!allowed) {
      return InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: '⛔ Permission Denied',
            description:
              'You need **Manage Server**, **Manage Events**, or a configured Giveaway Creator role (`/giveaway creator-roles`) to manage giveaways.',
            color: 0xef4444,
          }),
        ],
      });
    }

    if (subcommand === 'create') {
      const { getGuildEntitlement } = await import('../../services/premiumService.js');
      const [existingGiveaways, entitlement] = await Promise.all([
        getGuildGiveaways(client, interaction.guildId).catch(() => []),
        getGuildEntitlement(client, interaction.guildId).catch(() => ({ isPro: false })),
      ]);
      const activeCount = (Array.isArray(existingGiveaways) ? existingGiveaways : []).filter(
        (g) => !g.ended && !g.isEnded && !isGiveawayEnded(g),
      ).length;
      if (!entitlement?.isPro && activeCount >= 3) {
        return InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: '🎁 Free Giveaway Limit Reached (3/3 Active)',
              description:
                'Free servers can run up to **3 concurrent active giveaways**. End an existing giveaway or upgrade to **Fallen Angel Pro** for unlimited concurrent giveaways!',
              color: 0xf5c418,
            }),
          ],
        });
      }

      const durationStr = interaction.options.getString('duration', true);
      const winnersRaw = interaction.options.getInteger('winners', true);
      const prizeRaw = interaction.options.getString('prize', true);
      const targetChannel =
        interaction.options.getChannel('channel') || (await resolveDefaultGiveawayChannel(interaction, client));
      const hostUser = interaction.options.getUser('host') || interaction.user;
      const requiredRole = interaction.options.getRole('required-role');
      const requiredLevel = interaction.options.getInteger('required-level');
      const extraEntriesRole = interaction.options.getRole('extra-entries');
      const claimTimeStr = interaction.options.getString('claim-time');
      const winnerRole = interaction.options.getRole('winner-role');
      const explicitPingRole = interaction.options.getRole('ping-role');
      const economyAmount = interaction.options.getInteger('economy_amount');
      const colorChoice = interaction.options.getString('color');
      const endColorChoice = interaction.options.getString('end-color');
      const imageUrl = interaction.options.getString('image');
      const thumbnailUrl = interaction.options.getString('thumbnail');

      let durationMs;
      let claimTimeMs = 0;
      let prize;
      let winnerCount;
      try {
        durationMs = parseDuration(durationStr);
        if (claimTimeStr) claimTimeMs = parseDuration(claimTimeStr);
        prize = validatePrize(prizeRaw);
        winnerCount = validateWinnerCount(winnersRaw);
      } catch (validationErr) {
        return InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: '⚠️ Invalid Giveaway Option',
              description: validationErr?.userMessage || validationErr?.message || 'Check your giveaway options.',
              color: 0xef4444,
            }),
          ],
        });
      }

      if ((imageUrl && !isValidHttpUrl(imageUrl)) || (thumbnailUrl && !isValidHttpUrl(thumbnailUrl))) {
        return InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: '⚠️ Invalid Image URL',
              description: 'Image and thumbnail URLs must start with `http://` or `https://`.',
              color: 0xef4444,
            }),
          ],
        });
      }

      const locks = await getGuildChannelLocks(client, interaction.guildId).catch(() => null);
      const pingRoleId = explicitPingRole?.id || locks?.pingRoleIds?.giveaway || null;

      const draftGiveaway = {
        messageId: 'placeholder',
        channelId: targetChannel.id,
        guildId: interaction.guildId,
        hostId: hostUser.id,
        prize,
        winnerCount,
        durationMs,
        endTime: Date.now() + durationMs,
        requiredRoleId: requiredRole?.id || null,
        requiredLevel: requiredLevel || null,
        extraEntriesRoleId: extraEntriesRole?.id || null,
        extraEntriesBonus: extraEntriesRole ? 1 : 0,
        claimTimeMs,
        winnerRoleId: winnerRole?.id || null,
        pingRoleId,
        economyAmount: economyAmount || 0,
        color: colorChoice || '#8B5CF6',
        endColor: endColorChoice || null,
        imageUrl: imageUrl || null,
        thumbnailUrl: thumbnailUrl || null,
        participants: [],
        participantEntries: {},
        ended: false,
        isEnded: false,
      };

      const sessionId = `${interaction.user.id}_${Date.now().toString(36)}`;

      const previewMessage = await sendInitialGameMessage(interaction, {
        content:
          "Review your giveaway and click **Start** to publish it. This preview expires in 15 minutes.\n" +
          `**Target Channel:** <#${targetChannel.id}>${pingRoleId ? ` • **Ping:** <@&${pingRoleId}>` : ''}`,
        embeds: [createGiveawayEmbed(draftGiveaway, 'preview')],
        components: [createGiveawayPreviewButtons(sessionId)],
        flags: MessageFlags.Ephemeral,
      });

      if (!previewMessage?.createMessageComponentCollector) return;

      const collector = previewMessage.createMessageComponentCollector({
        time: 15 * 60 * 1000,
        filter: (i) => i.user.id === interaction.user.id && i.customId.endsWith(`:${sessionId}`),
      });

      collector.on('collect', async (btnInt) => {
        try {
          if (btnInt.customId === `gw_preview_cancel:${sessionId}`) {
            await btnInt.deferUpdate();
            await btnInt
              .editReply({
                content: 'Giveaway creation cancelled.',
                embeds: [],
                components: [],
              })
              .catch(() =>
                interaction.editReply({
                  content: 'Giveaway creation cancelled.',
                  embeds: [],
                  components: [],
                }),
              );
            collector.stop('cancelled');
            return;
          }

          if (btnInt.customId === `gw_preview_edit:${sessionId}`) {
            const modalId = `gw_edit_modal_${sessionId}_${Date.now()}`;
            const modal = new ModalBuilder()
              .setCustomId(modalId)
              .setTitle('Edit Giveaway Details')
              .addComponents(
                new ActionRowBuilder().addComponents(
                  new TextInputBuilder()
                    .setCustomId('prize')
                    .setLabel('Prize')
                    .setStyle(TextInputStyle.Short)
                    .setValue(draftGiveaway.prize.slice(0, 150))
                    .setRequired(true),
                ),
                new ActionRowBuilder().addComponents(
                  new TextInputBuilder()
                    .setCustomId('duration')
                    .setLabel('Duration (e.g. 10 minutes, 2 hours, 3 days)')
                    .setStyle(TextInputStyle.Short)
                    .setValue(formatDurationHuman(draftGiveaway.durationMs))
                    .setRequired(true),
                ),
                new ActionRowBuilder().addComponents(
                  new TextInputBuilder()
                    .setCustomId('winners')
                    .setLabel('Winners (1 - 50)')
                    .setStyle(TextInputStyle.Short)
                    .setValue(String(draftGiveaway.winnerCount))
                    .setRequired(true),
                ),
                new ActionRowBuilder().addComponents(
                  new TextInputBuilder()
                    .setCustomId('economy_amount')
                    .setLabel('Economy Coins Payout (blank if item)')
                    .setStyle(TextInputStyle.Short)
                    .setValue(draftGiveaway.economyAmount > 0 ? String(draftGiveaway.economyAmount) : '')
                    .setRequired(false),
                ),
              );

            await btnInt.showModal(modal);

            const submitted = await btnInt
              .awaitModalSubmit({
                time: 5 * 60 * 1000,
                filter: (m) => m.customId === modalId && m.user.id === interaction.user.id,
              })
              .catch(() => null);

            if (!submitted) return;
            await submitted.deferUpdate();

            try {
              const editedPrize = validatePrize(submitted.fields.getTextInputValue('prize'));
              const editedDurationMs = parseDuration(submitted.fields.getTextInputValue('duration'));
              const editedWinners = validateWinnerCount(
                parseInt(submitted.fields.getTextInputValue('winners'), 10),
              );
              const editedEconRaw = submitted.fields.getTextInputValue('economy_amount')?.trim();
              const editedEcon = editedEconRaw ? parseInt(editedEconRaw, 10) : 0;

              draftGiveaway.prize = editedPrize;
              draftGiveaway.durationMs = editedDurationMs;
              draftGiveaway.endTime = Date.now() + editedDurationMs;
              draftGiveaway.winnerCount = editedWinners;
              draftGiveaway.economyAmount = Number.isInteger(editedEcon) && editedEcon > 0 ? editedEcon : 0;

              await submitted
                .editReply({
                  content:
                    "Preview updated. Click **Start** when you're ready to launch.\n" +
                    `**Target Channel:** <#${targetChannel.id}>${pingRoleId ? ` • **Ping:** <@&${pingRoleId}>` : ''}`,
                  embeds: [createGiveawayEmbed(draftGiveaway, 'preview')],
                  components: [createGiveawayPreviewButtons(sessionId)],
                })
                .catch(() =>
                  interaction.editReply({
                    content:
                      "Preview updated. Click **Start** when you're ready to launch.\n" +
                      `**Target Channel:** <#${targetChannel.id}>${pingRoleId ? ` • **Ping:** <@&${pingRoleId}>` : ''}`,
                    embeds: [createGiveawayEmbed(draftGiveaway, 'preview')],
                    components: [createGiveawayPreviewButtons(sessionId)],
                  }),
                );
            } catch (editErr) {
              await submitted
                .followUp({
                  content: `${editErr?.userMessage || editErr?.message || 'Invalid edited value.'}`,
                  flags: MessageFlags.Ephemeral,
                })
                .catch(() => {});
            }
            return;
          }

          if (btnInt.customId === `gw_preview_start:${sessionId}`) {
            await btnInt.deferUpdate();

            const botPerms = targetChannel.permissionsFor(interaction.guild.members.me);
            if (
              !botPerms?.has([
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.EmbedLinks,
              ])
            ) {
              await btnInt.followUp({
                content: `Missing permission to send embeds in <#${targetChannel.id}>.`,
                flags: MessageFlags.Ephemeral,
              });
              return;
            }

            const endTime = Date.now() + draftGiveaway.durationMs;
            const finalGiveaway = {
              ...draftGiveaway,
              endTime,
              endsAt: endTime,
              createdAt: new Date().toISOString(),
            };

            const pingText = finalGiveaway.pingRoleId ? `<@&${finalGiveaway.pingRoleId}>` : undefined;
            const sentMsg = await targetChannel.send({
              content: pingText,
              embeds: [createGiveawayEmbed(finalGiveaway, 'active')],
              components: [createGiveawayButtons(false, 0)],
            });

            finalGiveaway.messageId = sentMsg.id;
            let saved = false;
            try {
              saved = await saveGiveaway(client, interaction.guildId, finalGiveaway);
            } catch (saveErr) {
              const shortCode = saveErr?.code || 'SQL_ERR';
              console.error('[Giveaway Start DB Error]', {
                message: saveErr?.message,
                code: saveErr?.code,
                detail: saveErr?.detail,
                column: saveErr?.column,
                guildId: interaction.guildId,
                messageId: sentMsg.id,
              });
              logger.error(`Giveaway Start DB Error [${shortCode}]:`, {
                message: saveErr?.message,
                code: saveErr?.code,
                detail: saveErr?.detail,
                column: saveErr?.column,
                stack: saveErr?.stack,
                guildId: interaction.guildId,
                messageId: sentMsg.id,
              });
              logger.debug(`[GW_START:${shortCode}] ${saveErr?.message}`);
              await sentMsg.delete().catch(() => null);
              throw saveErr;
            }
            if (!saved) {
              const persistErr = new Error(`Failed to persist giveaway ${sentMsg.id} to PostgreSQL.`);
              persistErr.code = 'GIVEAWAY_PERSIST_FALSE';
              console.error('[Giveaway Start DB Error]', {
                message: persistErr.message,
                code: persistErr.code,
                detail: 'saveGiveaway returned false',
                column: null,
                guildId: interaction.guildId,
                messageId: sentMsg.id,
              });
              logger.error('Giveaway Start DB Error [GIVEAWAY_PERSIST_FALSE]:', {
                message: persistErr.message,
                code: 'GIVEAWAY_PERSIST_FALSE',
                detail: 'saveGiveaway returned false',
                column: null,
                guildId: interaction.guildId,
                messageId: sentMsg.id,
              });
              logger.debug(`[GW_START:GIVEAWAY_PERSIST_FALSE] messageId=${sentMsg.id}`);
              await sentMsg.delete().catch(() => null);
              throw persistErr;
            }

            await sentMsg
              .edit({
                embeds: [createGiveawayEmbed(finalGiveaway, 'active')],
              })
              .catch(() => {});

            if (finalGiveaway.endTime - Date.now() <= 65 * 1000) {
              scheduleShortGiveawayTimer(client, finalGiveaway.endTime);
            }

            await logEvent({
              client,
              guildId: interaction.guildId,
              eventType: EVENT_TYPES.GIVEAWAY_CREATE || 'giveaway.create',
              data: {
                description: `Giveaway started: ${finalGiveaway.prize}`,
                fields: [
                  { name: 'Prize', value: finalGiveaway.prize, inline: true },
                  { name: 'Channel', value: `<#${targetChannel.id}>`, inline: true },
                  { name: 'Winners', value: String(finalGiveaway.winnerCount), inline: true },
                ],
              },
            }).catch(() => {});

            await btnInt
              .editReply({
                content: `✅ Giveaway started! [Jump to Giveaway](${sentMsg.url})`,
                embeds: [],
                components: [],
              })
              .catch(() =>
                interaction.editReply({
                  content: `✅ Giveaway started! [Jump to Giveaway](${sentMsg.url})`,
                  embeds: [],
                  components: [],
                }),
              );
            collector.stop('started');
          }
        } catch (err) {
          logger.error('Error in giveaway preview collector:', {
            error: err?.message || String(err),
            stack: err?.stack,
            customId: btnInt?.customId,
            guildId: interaction.guildId,
            userId: interaction.user?.id,
          });
          await handleInteractionError(btnInt, err, {
            source: 'giveaway.preview_collector',
            customId: btnInt?.customId,
            commandName: 'giveaway',
          }).catch(() => {});
        }
      });

      collector.on('end', (_collected, reason) => {
        if (reason === 'time') {
          interaction
            .editReply({
              content: 'This giveaway preview expired after 15 minutes. Run `/giveaway create` again when ready.',
              embeds: [],
              components: [],
            })
            .catch(() => {});
        }
      });
      return;
    }

    const messageId = interaction.options.getString('message-id', true).trim();
    const giveaways = await getGuildGiveaways(client, interaction.guildId);
    const giveaway = giveaways.find((g) => g.messageId === messageId);

    if (!giveaway) {
      return InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: 'Giveaway Not Found',
            description: `Could not find a giveaway with message ID \`${messageId}\` in this server.`,
            color: 0xef4444,
          }),
        ],
      });
    }

    if (subcommand === 'end') {
      if (giveaway.ended || giveaway.isEnded) {
        return InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: 'Already Ended',
              description: `The giveaway for **${giveaway.prize}** has already ended.`,
              color: 0xf59e0b,
            }),
          ],
        });
      }

      const winners = await endGiveaway(client, giveaway, interaction.guildId, interaction.user.id);
      return InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: 'Giveaway Ended',
            description:
              winners.length > 0
                ? `Ended **${giveaway.prize}**. Winner(s): ${winners.map((id) => `<@${id}>`).join(', ')}`
                : `Ended **${giveaway.prize}** — no valid entries were found.`,
            color: 0x10b981,
          }),
        ],
      });
    }

    if (subcommand === 'reroll') {
      if (!giveaway.ended && !giveaway.isEnded && !isGiveawayEnded(giveaway)) {
        return InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: 'Giveaway Still Active',
              description: 'Use `/giveaway end` first before rerolling.',
              color: 0xf59e0b,
            }),
          ],
        });
      }

      const participants = Array.isArray(giveaway.participants) ? giveaway.participants : [];
      if (participants.length === 0) {
        return InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: 'No Participants',
              description: 'There are no participants to reroll from.',
              color: 0xf59e0b,
            }),
          ],
        });
      }

      const overrideWinners = interaction.options.getInteger('winners');
      const count = overrideWinners || giveaway.winnerCount || 1;
      const newWinners = selectWinners(participants, count, giveaway.participantEntries);

      giveaway.winners = newWinners;
      giveaway.rerolledAt = Date.now();
      giveaway.rerolledBy = interaction.user.id;
      await saveGiveaway(client, interaction.guildId, giveaway);

      const ch =
        interaction.guild.channels.cache.get(giveaway.channelId) ||
        (await interaction.guild.channels.fetch(giveaway.channelId).catch(() => null));
      if (ch?.isTextBased?.()) {
        const msg = await ch.messages.fetch(giveaway.messageId).catch(() => null);
        if (msg) {
          await msg
            .edit({
              embeds: [createGiveawayEmbed(giveaway, 'reroll', newWinners)],
              components: [
                createGiveawayButtons(true, participants.length, {
                  guildId: interaction.guildId,
                  channelId: giveaway.channelId,
                  messageId: giveaway.messageId,
                }),
              ],
            })
            .catch(() => {});
        }
      }

      await deliverGiveawayRewards({
        client,
        guild: interaction.guild,
        giveaway,
        winners: newWinners,
        sourceChannel: ch || interaction.channel,
        isReroll: true,
      });

      return InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: 'Giveaway Rerolled',
            description: `New winner(s) for **${giveaway.prize}**: ${newWinners.map((id) => `<@${id}>`).join(', ')}`,
            color: 0x10b981,
          }),
        ],
      });
    }

    if (subcommand === 'edit') {
      if (giveaway.ended || giveaway.isEnded) {
        return InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: 'Giveaway Already Ended',
              description: 'Ended giveaways cannot be edited.',
              color: 0xf59e0b,
            }),
          ],
        });
      }

      const newPrize = interaction.options.getString('new_prize');
      const newWinners = interaction.options.getInteger('new_winners');
      const addDuration = interaction.options.getString('add_duration');
      const newEconAmount = interaction.options.getInteger('economy_amount');

      try {
        if (newPrize) giveaway.prize = validatePrize(newPrize);
        if (newWinners) giveaway.winnerCount = validateWinnerCount(newWinners);
        if (addDuration) giveaway.endTime = Number(giveaway.endTime || Date.now()) + parseDuration(addDuration);
        if (newEconAmount) giveaway.economyAmount = newEconAmount;
      } catch (err) {
        return InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: 'Invalid Update',
              description: err?.userMessage || err?.message || 'Could not update giveaway fields.',
              color: 0xef4444,
            }),
          ],
        });
      }

      await saveGiveaway(client, interaction.guildId, giveaway);
      if (giveaway.endTime - Date.now() <= 65 * 1000) {
        scheduleShortGiveawayTimer(client, giveaway.endTime);
      }

      const ch =
        interaction.guild.channels.cache.get(giveaway.channelId) ||
        (await interaction.guild.channels.fetch(giveaway.channelId).catch(() => null));
      if (ch?.isTextBased?.()) {
        const msg = await ch.messages.fetch(giveaway.messageId).catch(() => null);
        if (msg) {
          await msg
            .edit({
              embeds: [createGiveawayEmbed(giveaway, 'active')],
              components: [createGiveawayButtons(false, giveaway.participants?.length || 0)],
            })
            .catch(() => {});
        }
      }

      return InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: 'Giveaway Updated',
            description: `Updated **${giveaway.prize}** (<t:${Math.floor(giveaway.endTime / 1000)}:R>, **${giveaway.winnerCount}** winner${giveaway.winnerCount === 1 ? '' : 's'}).`,
            color: 0x10b981,
          }),
        ],
      });
    }

    if (subcommand === 'delete') {
      const ch =
        interaction.guild.channels.cache.get(giveaway.channelId) ||
        (await interaction.guild.channels.fetch(giveaway.channelId).catch(() => null));
      if (ch?.isTextBased?.()) {
        const msg = await ch.messages.fetch(giveaway.messageId).catch(() => null);
        if (msg) await msg.delete().catch(() => {});
      }

      await deleteGiveaway(client, interaction.guildId, giveaway.messageId);
      return InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: 'Giveaway Deleted',
            description: `Deleted giveaway **${giveaway.prize}** (\`${giveaway.messageId}\`).`,
            color: 0x10b981,
          }),
        ],
      });
    }

    if (subcommand === 'fix') {
      if (!giveaway.ended && !giveaway.isEnded && isGiveawayEnded(giveaway)) {
        const winners = await endGiveaway(client, giveaway, interaction.guildId, interaction.user.id);
        return InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: 'Giveaway Fixed & Finalized',
              description: `Overdue giveaway **${giveaway.prize}** was finalized (${winners.length} winner(s)).`,
              color: 0x10b981,
            }),
          ],
        });
      }

      const ch =
        interaction.guild.channels.cache.get(giveaway.channelId) ||
        (await interaction.guild.channels.fetch(giveaway.channelId).catch(() => null));
      if (ch?.isTextBased?.()) {
        const msg = await ch.messages.fetch(giveaway.messageId).catch(() => null);
        if (msg) {
          const ended = Boolean(giveaway.ended || giveaway.isEnded);
          await msg.edit({
            embeds: [createGiveawayEmbed(giveaway, ended ? 'ended' : 'active', giveaway.winners || [])],
            components: [
              createGiveawayButtons(ended, giveaway.participants?.length || 0, {
                guildId: interaction.guildId,
                channelId: giveaway.channelId,
                messageId: giveaway.messageId,
              }),
            ],
          });
        }
      }

      return InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: 'Giveaway Synced',
            description: `Refreshed embed and buttons for **${giveaway.prize}** from the database.`,
            color: 0x06b6d4,
          }),
        ],
      });
    }
  },
};
