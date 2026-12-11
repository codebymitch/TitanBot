import { SlashCommandBuilder, AttachmentBuilder } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';
import {
  computeLevelInfo,
  getUserLevelingData,
  getUserRank,
} from '../../services/levelingService.js';
import { renderLevelCard } from '../../services/levelCard.js';

export default {
  data: new SlashCommandBuilder()
    .setName('level-rank')
    .setDescription('Tampilkan rank card levelmu, atau milik pengguna lain')
    .setDMPermission(false)
    .addUserOption((option) =>
      option
        .setName('user')
        .setDescription('Pengguna yang ingin ditampilkan (default: kamu)')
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
      const data = await getUserLevelingData(client, interaction.guildId, target.id);
      const rankInfo = await getUserRank(client, interaction.guildId, target.id);
      const info = computeLevelInfo(data.xp);

      const buffer = await renderLevelCard({
        user: target,
        displayName: member?.displayName || target.username,
        info,
        totalXp: data.xp,
        rank: rankInfo.rank,
        ranked: rankInfo.ranked,
        totalMessages: data.totalMessages,
      });

      const attachment = new AttachmentBuilder(buffer, { name: 'rank.png' });
      await InteractionHelper.safeEditReply(interaction, { files: [attachment] });
    } catch (error) {
      logger.error('level-rank command error:', error);
      await replyUserError(interaction, {
        type: ErrorTypes.UNKNOWN,
        message: 'Gagal membuat rank card. Coba lagi nanti.',
      });
    }
  },
};
