import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  UserSelectMenuBuilder,
  ComponentType,
  MessageFlags,
  EmbedBuilder,
} from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';
import { successEmbed, warningEmbed } from '../../utils/embeds.js';
import { startDashboardSession } from '../../utils/dashboardSession.js';
import {
  getUserLevelingData,
  setUserXp,
  setUserLevel,
  applyXpGain,
  resetUserLeveling,
  MAX_LEVEL,
} from '../../services/levelingService.js';
import { buildManageSelect, formatNumber } from './modules/levelingUi.js';

function buildEmbed(guild) {
  return new EmbedBuilder()
    .setColor(0x8B5CF6)
    .setTitle('🛠️ Manage Level & XP')
    .setDescription(
      `Kelola XP dan level pengguna di **${guild?.name || 'server'}**.\n\n` +
        '• **Set Total XP** — tetapkan total XP ke nilai pasti.\n' +
        '• **Tambah / Kurangi XP** — gunakan angka negatif untuk mengurangi.\n' +
        '• **Set Level** — tetapkan level langsung (XP menyesuaikan).\n' +
        '• **Reset Data Level** — hapus seluruh XP pengguna.',
    )
    .setFooter({ text: 'Dashboard menutup otomatis setelah 10 menit tidak aktif' });
}

function buildComponents(guildId) {
  return [new ActionRowBuilder().addComponents(buildManageSelect(guildId))];
}

async function refresh(rootInteraction, guild) {
  await InteractionHelper.safeEditReply(rootInteraction, {
    embeds: [buildEmbed(guild)],
    components: buildComponents(guild.id),
  }).catch(() => {});
}

async function withUserTarget({ sel, rootInteraction, guildId, title, description, onUser }) {
  await sel.deferUpdate();

  const userSelect = new UserSelectMenuBuilder()
    .setCustomId('level_mg_user')
    .setPlaceholder('Pilih pengguna...')
    .setMaxValues(1);

  await sel.followUp({
    embeds: [new EmbedBuilder().setColor(0x8B5CF6).setTitle(title).setDescription(description)],
    components: [new ActionRowBuilder().addComponents(userSelect)],
    flags: MessageFlags.Ephemeral,
  });

  const collector = rootInteraction.channel.createMessageComponentCollector({
    componentType: ComponentType.UserSelect,
    filter: (i) => i.user.id === sel.user.id && i.customId === 'level_mg_user',
    time: 60_000,
    max: 1,
  });

  collector.on('collect', async (userInteraction) => {
    await onUser(userInteraction);
  });

  collector.on('end', (collected, reason) => {
    if (reason === 'time' && collected.size === 0) {
      sel.followUp({ embeds: [warningEmbed('Dibatalkan', 'Tidak ada pengguna dipilih.')], flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  });
}

function buildNumberModal(modalId, title, inputId, label, value) {
  return new ModalBuilder()
    .setCustomId(modalId)
    .setTitle(title)
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId(inputId)
          .setLabel(label)
          .setStyle(TextInputStyle.Short)
          .setValue(String(value ?? ''))
          .setRequired(true)
          .setMaxLength(8),
      ),
    );
}

export default {
  data: new SlashCommandBuilder()
    .setName('level-manage')
    .setDescription('Kelola XP dan level pengguna')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),

  category: 'Leveling',

  async execute(interaction, guildConfig, client) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await replyUserError(interaction, {
        type: ErrorTypes.PERMISSION,
        message: 'Kamu perlu izin **Manage Server** untuk mengelola XP dan level.',
      });
      return;
    }

    await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });

    try {
      const guildId = interaction.guild.id;
      const guild = interaction.guild;

      await startDashboardSession({
        interaction,
        embeds: [buildEmbed(guild)],
        components: buildComponents(guildId),
        selectMenuId: `level_mg_${guildId}`,
        onSelect: async (sel) => {
          const value = sel.values[0];

          if (value === 'set_xp') {
            await withUserTarget({
              sel,
              rootInteraction: interaction,
              guildId,
              title: '🎯 Set Total XP',
              description: 'Pilih pengguna yang total XP-nya ingin ditetapkan.',
              onUser: async (userInteraction) => {
                const target = userInteraction.users.first();
                const data = await getUserLevelingData(client, guildId, target.id);
                const modal = buildNumberModal('level_mg_set_xp', 'Set Total XP', 'xp', 'Total XP', data.xp);
                await userInteraction.showModal(modal);
                const submitted = await userInteraction
                  .awaitModalSubmit({ filter: (i) => i.customId === 'level_mg_set_xp' && i.user.id === userInteraction.user.id, time: 120_000 })
                  .catch(() => null);
                if (!submitted) return;

                const xp = Number.parseInt(submitted.fields.getTextInputValue('xp'), 10);
                if (!Number.isFinite(xp) || xp < 0) {
                  await replyUserError(submitted, { type: ErrorTypes.VALIDATION, message: 'Total XP harus berupa angka 0 atau lebih.' });
                  return;
                }

                const saved = await setUserXp(client, guildId, target.id, xp);
                await submitted.reply({
                  embeds: [successEmbed('XP Diperbarui', `${target} sekarang memiliki **${formatNumber(saved.xp)} XP** (Level ${saved.level}).`)],
                  flags: MessageFlags.Ephemeral,
                });
              },
            });
          } else if (value === 'add_xp') {
            await withUserTarget({
              sel,
              rootInteraction: interaction,
              guildId,
              title: '➕ Tambah / Kurangi XP',
              description: 'Pilih pengguna yang XP-nya ingin ditambah atau dikurangi.',
              onUser: async (userInteraction) => {
                const target = userInteraction.users.first();
                const modal = buildNumberModal('level_mg_add_xp', 'Tambah / Kurangi XP', 'amount', 'Jumlah XP (boleh negatif)', '100');
                await userInteraction.showModal(modal);
                const submitted = await userInteraction
                  .awaitModalSubmit({ filter: (i) => i.customId === 'level_mg_add_xp' && i.user.id === userInteraction.user.id, time: 120_000 })
                  .catch(() => null);
                if (!submitted) return;

                const amount = Number.parseInt(submitted.fields.getTextInputValue('amount'), 10);
                if (!Number.isFinite(amount) || amount === 0) {
                  await replyUserError(submitted, { type: ErrorTypes.VALIDATION, message: 'Masukkan angka XP yang valid (tidak boleh 0).' });
                  return;
                }

                const result = await applyXpGain(client, guildId, target.id, amount, { countMessage: false });
                await submitted.reply({
                  embeds: [
                    successEmbed(
                      'XP Disesuaikan',
                      `${target}: ${result.gain >= 0 ? '+' : ''}${formatNumber(result.gain)} XP → total **${formatNumber(result.xp)} XP** (Level ${result.newLevel}).${result.leveledUp ? ' 🎉 Naik level!' : ''}`,
                    ),
                  ],
                  flags: MessageFlags.Ephemeral,
                });
              },
            });
          } else if (value === 'set_level') {
            await withUserTarget({
              sel,
              rootInteraction: interaction,
              guildId,
              title: '🏅 Set Level',
              description: 'Pilih pengguna yang levelnya ingin ditetapkan.',
              onUser: async (userInteraction) => {
                const target = userInteraction.users.first();
                const data = await getUserLevelingData(client, guildId, target.id);
                const modal = buildNumberModal('level_mg_set_level', 'Set Level', 'level', `Level (1 - ${MAX_LEVEL})`, data.level);
                await userInteraction.showModal(modal);
                const submitted = await userInteraction
                  .awaitModalSubmit({ filter: (i) => i.customId === 'level_mg_set_level' && i.user.id === userInteraction.user.id, time: 120_000 })
                  .catch(() => null);
                if (!submitted) return;

                const level = Number.parseInt(submitted.fields.getTextInputValue('level'), 10);
                if (!Number.isFinite(level) || level < 1 || level > MAX_LEVEL) {
                  await replyUserError(submitted, { type: ErrorTypes.VALIDATION, message: `Level harus antara 1 – ${MAX_LEVEL}.` });
                  return;
                }

                const saved = await setUserLevel(client, guildId, target.id, level);
                await submitted.reply({
                  embeds: [successEmbed('Level Diperbarui', `Level ${target} diset ke **${saved.level}** (${formatNumber(saved.xp)} XP).`)],
                  flags: MessageFlags.Ephemeral,
                });
              },
            });
          } else if (value === 'reset') {
            await withUserTarget({
              sel,
              rootInteraction: interaction,
              guildId,
              title: '🗑️ Reset Data Level',
              description: 'Pilih pengguna yang data levelnya ingin dihapus.',
              onUser: async (userInteraction) => {
                const target = userInteraction.users.first();
                const modal = new ModalBuilder()
                  .setCustomId('level_mg_reset_confirm')
                  .setTitle('Reset Data Level')
                  .addComponents(
                    new ActionRowBuilder().addComponents(
                      new TextInputBuilder()
                        .setCustomId('confirm')
                        .setLabel('Ketik "RESET" untuk konfirmasi')
                        .setStyle(TextInputStyle.Short)
                        .setRequired(true)
                        .setMaxLength(10),
                    ),
                  );

                await userInteraction.showModal(modal);
                const submitted = await userInteraction
                  .awaitModalSubmit({ filter: (i) => i.customId === 'level_mg_reset_confirm' && i.user.id === userInteraction.user.id, time: 120_000 })
                  .catch(() => null);
                if (!submitted) return;

                if (submitted.fields.getTextInputValue('confirm').trim().toUpperCase() !== 'RESET') {
                  await replyUserError(submitted, { type: ErrorTypes.VALIDATION, message: 'Konfirmasi gagal. Ketik "RESET" untuk menghapus data level.' });
                  return;
                }

                await resetUserLeveling(client, guildId, target.id);
                await submitted.reply({
                  embeds: [successEmbed('Data Direset', `Seluruh XP dan level ${target} telah dihapus.`)],
                  flags: MessageFlags.Ephemeral,
                });
              },
            });
          }
        },
      });
    } catch (error) {
      logger.error('level-manage command error:', error);
      await replyUserError(interaction, {
        type: ErrorTypes.UNKNOWN,
        message: 'Gagal membuka manajemen level.',
      });
    }
  },
};
