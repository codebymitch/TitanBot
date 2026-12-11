import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  MessageFlags,
  EmbedBuilder,
} from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';
import { successEmbed, infoEmbed, warningEmbed } from '../../utils/embeds.js';
import { startDashboardSession } from '../../utils/dashboardSession.js';
import {
  getLevelingConfig,
  addRoleReward,
  removeRoleReward,
  clearRoleRewards,
  MAX_LEVEL,
} from '../../services/levelingService.js';
import { buildRewardEmbed, buildRewardSelect } from './modules/levelingUi.js';

function buildComponents(guildId) {
  const selectRow = new ActionRowBuilder().addComponents(buildRewardSelect(guildId));
  const buttonRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`level_rw_clear_${guildId}`)
      .setLabel('Hapus Semua Reward')
      .setEmoji('🗑️')
      .setStyle(ButtonStyle.Danger),
  );
  return [selectRow, buttonRow];
}

async function refresh(rootInteraction, config, guild) {
  await InteractionHelper.safeEditReply(rootInteraction, {
    embeds: [buildRewardEmbed(config)],
    components: buildComponents(guild.id),
  }).catch(() => {});
}

async function handleAdd({ sel, rootInteraction, guildId, client, guild }) {
  await sel.deferUpdate();

  const roleSelect = new RoleSelectMenuBuilder()
    .setCustomId('level_rw_add_role')
    .setPlaceholder('Pilih role...')
    .setMaxValues(1);

  await sel.followUp({
    embeds: [
      new EmbedBuilder()
        .setColor(0x8B5CF6)
        .setTitle('➕ Tambah Role Reward')
        .setDescription('Pilih role yang akan diberikan otomatis, lalu tentukan level pemicunya.'),
    ],
    components: [new ActionRowBuilder().addComponents(roleSelect)],
    flags: MessageFlags.Ephemeral,
  });

  const collector = rootInteraction.channel.createMessageComponentCollector({
    componentType: ComponentType.RoleSelect,
    filter: (i) => i.user.id === sel.user.id && i.customId === 'level_rw_add_role',
    time: 60_000,
    max: 1,
  });

  collector.on('collect', async (roleInteraction) => {
    const role = roleInteraction.roles.first();
    const modal = new ModalBuilder()
      .setCustomId('level_rw_add_level')
      .setTitle('Level untuk Role')
      .addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('level')
            .setLabel(`Level (1 - ${MAX_LEVEL})`)
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(3),
        ),
      );

    await roleInteraction.showModal(modal);
    const submitted = await roleInteraction
      .awaitModalSubmit({ filter: (i) => i.customId === 'level_rw_add_level' && i.user.id === roleInteraction.user.id, time: 120_000 })
      .catch(() => null);
    if (!submitted) return;

    const level = Number.parseInt(submitted.fields.getTextInputValue('level'), 10);
    if (!Number.isFinite(level) || level < 1 || level > MAX_LEVEL) {
      await replyUserError(submitted, { type: ErrorTypes.VALIDATION, message: `Level harus antara 1 – ${MAX_LEVEL}.` });
      return;
    }

    const { config, created } = await addRoleReward(client, guildId, { level, roleId: role.id });
    await submitted.reply({
      embeds: [
        successEmbed(
          created ? 'Reward Ditambahkan' : 'Sudah Terdaftar',
          created
            ? `Role ${role} akan diberikan saat pengguna mencapai **Level ${level}**.`
            : `Reward untuk ${role} di Level ${level} sudah ada.`,
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    await refresh(rootInteraction, config, guild);
  });

  collector.on('end', (collected, reason) => {
    if (reason === 'time' && collected.size === 0) {
      sel.followUp({ embeds: [warningEmbed('Dibatalkan', 'Tidak ada role dipilih.')], flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  });
}

async function handleRemove({ sel, rootInteraction, guildId, client, guild, config }) {
  await sel.deferUpdate();

  if (!config.rewards.length) {
    await sel.followUp({ embeds: [infoEmbed('Tidak Ada Reward', 'Belum ada role reward untuk dihapus.')], flags: MessageFlags.Ephemeral });
    return;
  }

  const menu = new StringSelectMenuBuilder()
    .setCustomId('level_rw_remove')
    .setPlaceholder('Pilih reward untuk dihapus...')
    .addOptions(
      config.rewards.map((reward) => {
        const roleName = guild.roles?.cache?.get(reward.roleId)?.name || 'Role tidak ditemukan';
        return new StringSelectMenuOptionBuilder()
          .setLabel(`Level ${reward.level}`)
          .setDescription(`Role: ${roleName}`.slice(0, 100))
          .setValue(`${reward.level}:${reward.roleId}`);
      }),
    );

  await sel.followUp({
    embeds: [
      new EmbedBuilder()
        .setColor(0x8B5CF6)
        .setTitle('➖ Hapus Role Reward')
        .setDescription('Pilih reward yang ingin dihapus.'),
    ],
    components: [new ActionRowBuilder().addComponents(menu)],
    flags: MessageFlags.Ephemeral,
  });

  const collector = rootInteraction.channel.createMessageComponentCollector({
    componentType: ComponentType.StringSelect,
    filter: (i) => i.user.id === sel.user.id && i.customId === 'level_rw_remove',
    time: 60_000,
    max: 1,
  });

  collector.on('collect', async (pickInteraction) => {
    await pickInteraction.deferUpdate();
    const [levelStr, roleId] = pickInteraction.values[0].split(':');
    const { config: updated, removed } = await removeRoleReward(client, guildId, {
      level: Number(levelStr),
      roleId,
    });

    await pickInteraction.followUp({
      embeds: [
        successEmbed(
          'Reward Dihapus',
          removed ? `Reward Level ${levelStr} untuk <@&${roleId}> telah dihapus.` : 'Reward tidak ditemukan.',
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    await refresh(rootInteraction, updated, guild);
  });

  collector.on('end', (collected, reason) => {
    if (reason === 'time' && collected.size === 0) {
      sel.followUp({ embeds: [warningEmbed('Dibatalkan', 'Tidak ada reward dipilih.')], flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  });
}

async function handleClear({ btnInteraction, rootInteraction, guildId, client, guild }) {
  const modal = new ModalBuilder()
    .setCustomId('level_rw_clear_confirm')
    .setTitle('Hapus Semua Role Reward')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('confirm')
          .setLabel('Ketik "CLEAR" untuk konfirmasi')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(10),
      ),
    );

  await btnInteraction.showModal(modal);
  const submitted = await btnInteraction
    .awaitModalSubmit({ filter: (i) => i.customId === 'level_rw_clear_confirm' && i.user.id === btnInteraction.user.id, time: 120_000 })
    .catch(() => null);
  if (!submitted) return;

  if (submitted.fields.getTextInputValue('confirm').trim().toUpperCase() !== 'CLEAR') {
    await replyUserError(submitted, { type: ErrorTypes.VALIDATION, message: 'Konfirmasi gagal. Ketik "CLEAR" untuk menghapus semua reward.' });
    return;
  }

  const config = await clearRoleRewards(client, guildId);
  await submitted.reply({
    embeds: [successEmbed('Semua Reward Dihapus', 'Seluruh role reward telah dihapus.')],
    flags: MessageFlags.Ephemeral,
  });
  await refresh(rootInteraction, config, guild);
}

export default {
  data: new SlashCommandBuilder()
    .setName('level-reward')
    .setDescription('Kelola role reward berdasarkan level')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),

  category: 'Leveling',

  async execute(interaction, guildConfig, client) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await replyUserError(interaction, {
        type: ErrorTypes.PERMISSION,
        message: 'Kamu perlu izin **Manage Server** untuk mengatur role reward.',
      });
      return;
    }

    await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });

    try {
      const guildId = interaction.guild.id;
      const guild = interaction.guild;
      const config = await getLevelingConfig(client, guildId);

      await startDashboardSession({
        interaction,
        embeds: [buildRewardEmbed(config)],
        components: buildComponents(guildId),
        selectMenuId: `level_rw_${guildId}`,
        buttonMatcher: (customId) => customId === `level_rw_clear_${guildId}`,
        onSelect: async (sel) => {
          const value = sel.values[0];
          const fresh = await getLevelingConfig(client, guildId);

          if (value === 'add') {
            await handleAdd({ sel, rootInteraction: interaction, guildId, client, guild });
          } else if (value === 'remove') {
            await handleRemove({ sel, rootInteraction: interaction, guildId, client, guild, config: fresh });
          }
        },
        onButton: async (btnInteraction) => {
          await handleClear({ btnInteraction, rootInteraction: interaction, guildId, client, guild });
        },
      });
    } catch (error) {
      logger.error('level-reward command error:', error);
      await replyUserError(interaction, {
        type: ErrorTypes.UNKNOWN,
        message: 'Gagal membuka pengaturan role reward.',
      });
    }
  },
};
