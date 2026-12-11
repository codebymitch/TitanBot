import {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  MessageFlags,
} from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';
import { getLevelingLeaderboard } from '../../services/levelingService.js';

const PAGE_SIZE = 10;

function formatNumber(value) {
  return Number(value || 0).toLocaleString('en-US');
}

function buildEmbed(result, guild) {
  const lines = result.entries.map((entry) => {
    const medal = entry.rank === 1 ? '🥇' : entry.rank === 2 ? '🥈' : entry.rank === 3 ? '🥉' : `\`#${entry.rank}\``;
    return `${medal} <@${entry.userId}> — **Level ${entry.level}** • ${formatNumber(entry.xp)} XP`;
  });

  const body = lines.length ? lines.join('\n') : 'Belum ada aktivitas yang tercatat.';

  return new EmbedBuilder()
    .setColor(0x8B5CF6)
    .setTitle(`🏆 Leaderboard — ${guild?.name || 'Server'}`)
    .setDescription(
      `${body}\n\n**Halaman ${result.page}/${result.totalPages}** • ${result.total} peserta • Total ${formatNumber(result.totalXp)} XP`,
    );
}

function buildComponents(result) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('level_lb_prev')
      .setLabel('Sebelumnya')
      .setEmoji('◀️')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(result.page <= 1),
    new ButtonBuilder()
      .setCustomId('level_lb_next')
      .setLabel('Berikutnya')
      .setEmoji('▶️')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(result.page >= result.totalPages),
  );
  return [row];
}

export default {
  data: new SlashCommandBuilder()
    .setName('level-leaderboard')
    .setDescription('Tampilkan ranking level teratas di server ini')
    .setDMPermission(false)
    .addIntegerOption((option) =>
      option
        .setName('page')
        .setDescription('Halaman yang ingin dibuka')
        .setMinValue(1)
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
      const startPage = interaction.options.getInteger('page') || 1;
      const result = await getLevelingLeaderboard(client, interaction.guildId, {
        page: startPage,
        pageSize: PAGE_SIZE,
      });

      await InteractionHelper.safeEditReply(interaction, {
        embeds: [buildEmbed(result, interaction.guild)],
        components: buildComponents(result),
      });

      const message = await interaction.fetchReply().catch(() => null);
      if (!message || result.totalPages <= 1) return;

      const collector = message.createMessageComponentCollector({
        componentType: ComponentType.Button,
        time: 120_000,
      });

      let currentPage = result.page;

      collector.on('collect', async (buttonInteraction) => {
        if (buttonInteraction.user.id !== interaction.user.id) {
          await buttonInteraction
            .reply({ content: 'Tombol ini bukan untukmu. Jalankan `/level-leaderboard` sendiri.', flags: MessageFlags.Ephemeral })
            .catch(() => {});
          return;
        }

        const delta = buttonInteraction.customId === 'level_lb_prev' ? -1 : 1;
        const nextPage = currentPage + delta;

        try {
          const pageResult = await getLevelingLeaderboard(client, interaction.guildId, {
            page: nextPage,
            pageSize: PAGE_SIZE,
          });
          currentPage = pageResult.page;

          await buttonInteraction.update({
            embeds: [buildEmbed(pageResult, interaction.guild)],
            components: buildComponents(pageResult),
          });
        } catch (error) {
          logger.error('level-leaderboard pagination error:', error);
          await buttonInteraction.deferUpdate().catch(() => {});
        }
      });

      collector.on('end', async (_collected, reason) => {
        if (reason !== 'time') return;
        const finalResult = await getLevelingLeaderboard(client, interaction.guildId, {
          page: currentPage,
          pageSize: PAGE_SIZE,
        }).catch(() => null);
        if (!finalResult) return;

        await InteractionHelper.safeEditReply(interaction, {
          embeds: [buildEmbed(finalResult, interaction.guild)],
          components: [],
        }).catch(() => {});
      });
    } catch (error) {
      logger.error('level-leaderboard command error:', error);
      await replyUserError(interaction, {
        type: ErrorTypes.UNKNOWN,
        message: 'Gagal mengambil leaderboard. Coba lagi nanti.',
      });
    }
  },
};
