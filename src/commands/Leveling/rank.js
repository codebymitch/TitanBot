import { SlashCommandBuilder, EmbedBuilder, MessageFlags, AttachmentBuilder } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { TitanBotError, ErrorTypes } from '../../utils/errorHandler.js';
import { getUserLevelData, getLevelingConfig, getXpForLevel } from '../../services/leveling/leveling.js';
import { getLevelTierForLevel } from '../../services/progressionRoleService.js';
import { getGuildChannelLocks } from '../../services/channelLockService.js';
import { renderRankCard } from '../../utils/canvasCards.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';

import { InteractionHelper } from '../../utils/interactionHelper.js';
export default {
  data: new SlashCommandBuilder()
    .setName('rank')
    .setDescription("Check your or another user's rank and level")
    .addUserOption((option) =>
      option
        .setName('user')
        .setDescription('The user to check the rank of')
        .setRequired(false)
    )
    .setDMPermission(false),
  category: 'Leveling',

  async execute(interaction, config, client) {
    await InteractionHelper.safeDefer(interaction);

    const levelingConfig = await getLevelingConfig(client, interaction.guildId);
    if (!levelingConfig?.enabled) {
      await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          new EmbedBuilder()
            .setColor('#f1c40f')
            .setDescription('The leveling system is currently disabled on this server.')
        ],
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const targetUser = interaction.options.getUser('user') || interaction.user;
    const member = await interaction.guild.members
      .fetch(targetUser.id)
      .catch(() => null);

    if (!member) {
      throw new TitanBotError(
        `User ${targetUser.id} not found in guild`,
        ErrorTypes.USER_INPUT,
        'Could not find the specified user in this server.'
      );
    }

    const userData = await getUserLevelData(client, interaction.guildId, targetUser.id);

    const safeUserData = {
      level: userData?.level ?? 0,
      xp: userData?.xp ?? 0,
      totalXp: userData?.totalXp ?? 0
    };

    const xpNeeded = getXpForLevel(safeUserData.level + 1);
    const progress = xpNeeded > 0 ? Math.floor((safeUserData.xp / xpNeeded) * 100) : 0;
    const progressBar = createProgressBar(progress, 20);
    const currentTier = getLevelTierForLevel(safeUserData.level);
    const locks = await getGuildChannelLocks(client, interaction.guildId).catch(() => null);
    const tierRoleId = currentTier ? locks?.levelTierRoles?.[currentTier.key] : null;
    const tierDisplay = currentTier
      ? (tierRoleId ? `<@&${tierRoleId}>` : `**${currentTier.name}**`)
      : '*Unranked (Reach Level 2)*';

    const { getGuildEntitlement } = await import('../../services/premiumService.js');
    const [entitlement, guildCfg] = await Promise.all([
      getGuildEntitlement(client, interaction.guildId).catch(() => null),
      getGuildConfig(client, interaction.guildId).catch(() => ({})),
    ]);

    const files = [];
    const customAccent = entitlement?.isPro && /^#[0-9a-fA-F]{6}$/.test(guildCfg?.premiumCards?.accentColor || '')
      ? guildCfg.premiumCards.accentColor
      : '#2ecc71';

    if (entitlement?.isPro && (guildCfg?.premiumCards?.levelUpCardArtUrl || guildCfg?.premiumCards?.accentColor || entitlement?.customCards?.levelUpBgUrl)) {
      const rankBuf = await renderRankCard({
        username: member.displayName || targetUser.username,
        level: safeUserData.level,
        xp: safeUserData.xp,
        xpNeeded,
        totalXp: safeUserData.totalXp,
        tierName: currentTier?.name || 'Unranked',
        avatarUrl: member.displayAvatarURL({ extension: 'png', size: 256 }),
        customArt: { ...(guildCfg?.premiumCards || {}), ...(entitlement.customCards || {}) },
      });
      if (rankBuf) {
        files.push(new AttachmentBuilder(rankBuf, { name: 'rank-card.png' }));
      }
    }

    const embed = new EmbedBuilder()
      .setTitle(`${member.displayName}'s Rank`)
      .setThumbnail(member.displayAvatarURL({ dynamic: true }))
      .addFields(
        {
          name: 'Level',
          value: safeUserData.level.toString(),
          inline: true
        },
        {
          name: 'XP',
          value: `${safeUserData.xp}/${xpNeeded}`,
          inline: true
        },
        {
          name: 'Total XP',
          value: safeUserData.totalXp.toString(),
          inline: true
        },
        {
          name: 'Current Tier',
          value: tierDisplay,
          inline: false
        },
        {
          name: `Progress to Level ${safeUserData.level + 1}`,
          value: `${progressBar} ${progress}%`
        }
      )
      .setColor(customAccent)
      .setTimestamp();

    if (files.length) {
      embed.setImage('attachment://rank-card.png');
    }

    await InteractionHelper.safeEditReply(interaction, {
      embeds: [embed],
      ...(files.length ? { files } : {}),
    });
    logger.debug(`Rank checked for user ${targetUser.id} in guild ${interaction.guildId}`);
  }
};

function createProgressBar(percentage, length = 10) {
  if (percentage < 0 || percentage > 100) {
    percentage = Math.max(0, Math.min(100, percentage));
  }
  const filled = Math.round((percentage / 100) * length);
  return '█'.repeat(filled) + '░'.repeat(length - filled);
}