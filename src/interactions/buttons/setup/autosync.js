import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { createGameEmbed } from '../../../commands/Fun/modules/gameUtils.js';
import {
  cleanupPreviousSetupMessage,
  removeGuildSetup,
  runInteractiveSetupWizard,
} from '../../../services/channelSetupService.js';
import { getGuildChannelLocks, saveGuildChannelLocks } from '../../../services/channelLockService.js';
import { logger } from '../../../utils/logger.js';

const customizeHandler = {
  name: 'autosync_customize',
  async execute(interaction, client, args) {
    try {
      await interaction.deferUpdate().catch(() => null);

      const guildId = args?.[0];
      const guild = guildId
        ? client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null))
        : interaction.guild;

      if (!guild) {
        await interaction.followUp({
          content: 'Could not resolve that server. Please run `/setup wizard` directly inside your server.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      const member = await guild.members.fetch(interaction.user.id).catch(() => null);
      const isAuthorized =
        interaction.user.id === guild.ownerId ||
        Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator));

      if (!isAuthorized) {
        await interaction.followUp({
          content: '⛔ Only the **Server Owner** or an **Administrator** can customize setup.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      const dmChannel = interaction.channel || (await interaction.user.createDM().catch(() => null));
      await interaction.message?.delete?.().catch(() => null);

      if (dmChannel) {
        await runInteractiveSetupWizard({
          guild,
          client,
          messageTarget: dmChannel,
          isOwnerDm: !interaction.guild,
        });
      }
    } catch (error) {
      logger.warn('Error in autosync_customize button:', error?.message || error);
    }
  },
};

const removeHandler = {
  name: 'autosync_remove',
  async execute(interaction, client, args) {
    try {
      await interaction.deferUpdate().catch(() => null);

      const guildId = args?.[0];
      const guild = guildId
        ? client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null))
        : interaction.guild;

      if (!guild) {
        await interaction.followUp({
          content: 'Could not resolve that server. Run `/setup remove` inside the server.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      const member = await guild.members.fetch(interaction.user.id).catch(() => null);
      const isAuthorized =
        interaction.user.id === guild.ownerId ||
        Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator));

      if (!isAuthorized) {
        await interaction.followUp({
          content: '⛔ Only the **Server Owner** or an **Administrator** can unlink setup.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => null);
        return;
      }

      const result = await removeGuildSetup(guild, client, { deleteChannels: false, deleteRoles: false });
      await interaction.message?.delete?.().catch(() => null);

      if (interaction.channel) {
        const msg = await interaction.channel.send({
          embeds: [
            createGameEmbed({
              title: result?.success ? '🧹 Setup Unlinked' : '⚠️ Cleanup Incomplete',
              description: result?.success
                ? `Unlinked Fallen Angel setup for **${guild.name}** in PostgreSQL. All Discord channels & roles were left intact.\n\nRun \`/setup wizard\` anytime to set up again.`
                : result?.message || 'Could not unlink setup.',
              color: result?.success ? 'info' : 'warning',
            }),
          ],
        }).catch(() => null);
        if (msg) {
          setTimeout(() => msg.delete().catch(() => null), 15_000).unref();
        }
      }
    } catch (error) {
      logger.warn('Error in autosync_remove button:', error?.message || error);
    }
  },
};

const dismissHandler = {
  name: 'autosync_dismiss',
  async execute(interaction, client, args) {
    try {
      await interaction.deferUpdate().catch(() => null);
      const guildId = args?.[0];
      if (guildId) {
        const locks = await getGuildChannelLocks(client, guildId).catch(() => null);
        if (locks) {
          await saveGuildChannelLocks(client, guildId, {
            ...locks,
            lastSetupDmId: null,
            lastSetupChannelId: null,
          }).catch(() => null);
        }
      }
      await interaction.message?.delete?.().catch(async () => {
        await interaction.deleteReply().catch(() => null);
      });
    } catch (error) {
      logger.debug('Error dismissing auto-sync DM:', error?.message || error);
    }
  },
};

export function buildAutoSyncActionRow(guildId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`autosync_customize:${guildId}`)
      .setLabel('Customize Setup')
      .setEmoji('🛠️')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`autosync_remove:${guildId}`)
      .setLabel('Unlink Setup')
      .setEmoji('🧹')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`autosync_dismiss:${guildId}`)
      .setLabel('Dismiss')
      .setEmoji('✖️')
      .setStyle(ButtonStyle.Danger),
  );
}

export default [customizeHandler, removeHandler, dismissHandler];
