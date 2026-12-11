import { SlashCommandBuilder, EmbedBuilder } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { formatProgressBar } from '../../utils/embeds.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';
import {
  computeLevelInfo,
  getLevelingConfig,
  getUserLevelingData,
  getUserRank,
} from '../../services/levelingService.js';

function formatNumber(value) {
  return Number(value || 0).toLocaleString('en-US');
}

export default {
  data: new SlashCommandBuilder()
    .setName('level')
    .setDescription('Lihat informasi level dan XP kamu, atau pengguna lain')
    .setDMPermission(false)
    .addUserOption((option) =>
      option
        .setName('user')
        .setDescription('Pengguna yang ingin dilihat (default: kamu)')
        .setRequired(false)),

  category: 'Leveling',

  async execute(interaction, guildConfig, client) {
    if (!interaction.guildId) {
      await replyUserError(interaction, {
        type: ErrorTypes.CONFIGURATION,
        message: 'Command ini hanya bisa dipakai di dalam server.',
      });
      return;
    }

    await InteractionHelper.safeDefer(interaction);

    try {
      const target = interaction.options.getUser('user') || interaction.user;
      const member = await interaction.guild.members.fetch(target.id).catch(() => null);
      const [data, rankInfo, config] = await Promise.all([
        getUserLevelingData(client, interaction.guildId, target.id),
        getUserRank(client, interaction.guildId, target.id),
        getLevelingConfig(client, interaction.guildId),
      ]);
      const info = computeLevelInfo(data.xp);

      const embed = new EmbedBuilder()
        .setColor(0x8B5CF6)
        .setAuthor({
          name: member?.displayName || target.username,
          iconURL: target.displayAvatarURL({ size: 128 }),
        })
        .setTitle('Manay Activity Rank')
        .setThumbnail(target.displayAvatarURL({ size: 256 }))
        .addFields(
          { name: 'Level', value: `**${info.level}**`, inline: true },
          {
            name: 'Server Rank',
            value: rankInfo.ranked ? `**#${rankInfo.rank}** / ${rankInfo.total}` : '**Unranked**',
            inline: true,
          },
          { name: 'Total XP', value: `${formatNumber(data.xp)} XP`, inline: true },
          {
            name: `Progress ke Level ${info.level + 1}`,
            value: `${formatProgressBar(info.xpIntoLevel, info.xpToNext, 14)}\n${formatNumber(info.xpIntoLevel)} / ${formatNumber(info.xpToNext)} XP`,
            inline: false,
          },
          { name: 'Total Pesan', value: `${formatNumber(data.totalMessages)} pesan`, inline: true },
          {
            name: 'Status Sistem',
            value: config.enabled ? '🟢 Aktif' : '🔴 Nonaktif',
            inline: true,
          },
        );

      await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    } catch (error) {
      logger.error('level command error:', error);
      await replyUserError(interaction, {
        type: ErrorTypes.UNKNOWN,
        message: 'Gagal mengambil data level. Coba lagi nanti.',
      });
    }
  },
};
