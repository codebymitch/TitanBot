import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  ChannelSelectMenuBuilder,
  ChannelType,
  ComponentType,
  MessageFlags,
  EmbedBuilder,
} from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';
import { successEmbed, warningEmbed } from '../../utils/embeds.js';
import { startDashboardSession } from '../../utils/dashboardSession.js';
import { getLevelingConfig, updateLevelingConfig } from '../../services/levelingService.js';
import { buildConfigEmbed, buildConfigSelect } from './modules/levelingUi.js';

async function refresh(rootInteraction, config, guild) {
  await InteractionHelper.safeEditReply(rootInteraction, {
    embeds: [buildConfigEmbed(config, guild)],
    components: [new ActionRowBuilder().addComponents(buildConfigSelect(guild.id))],
  }).catch(() => {});
}

async function openChannelSelect({ sel, rootInteraction, guildId, client, field, title, description, single = false }) {
  const channelSelect = new ChannelSelectMenuBuilder()
    .setCustomId(`level_cfg_channels_${field}`)
    .setPlaceholder('Pilih channel...')
    .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    .setMinValues(0)
    .setMaxValues(single ? 1 : 25);

  // Select menu harus di-acknowledge dulu; followUp akan melempar
  // InteractionNotReplied bila interaction belum di-defer/reply.
  await sel.deferUpdate();

  await sel.followUp({
    embeds: [new EmbedBuilder().setColor(0x8B5CF6).setTitle(title).setDescription(description)],
    components: [new ActionRowBuilder().addComponents(channelSelect)],
    flags: MessageFlags.Ephemeral,
  });

  const collector = rootInteraction.channel.createMessageComponentCollector({
    componentType: ComponentType.ChannelSelect,
    filter: (i) => i.user.id === sel.user.id && i.customId === `level_cfg_channels_${field}`,
    time: 60_000,
    max: 1,
  });

  collector.on('collect', async (channelInteraction) => {
    await channelInteraction.deferUpdate();
    const ids = [...channelInteraction.channels.keys()];
    const patch = field === 'notifyChannelId'
      ? { notifyChannelId: ids[0] || null }
      : { [field]: ids };

    const updated = await updateLevelingConfig(client, guildId, patch);
    const summary = field === 'notifyChannelId'
      ? (ids[0] ? `Channel notifikasi diset ke <#${ids[0]}>.` : 'Channel notifikasi dikosongkan.')
      : (ids.length ? ids.map((id) => `<#${id}>`).join(', ') : 'Daftar dikosongkan.');

    await channelInteraction.followUp({
      embeds: [successEmbed('Pengaturan Disimpan', summary)],
      flags: MessageFlags.Ephemeral,
    });
    await refresh(rootInteraction, updated, rootInteraction.guild);
  });

  collector.on('end', (collected, reason) => {
    if (reason === 'time' && collected.size === 0) {
      sel.followUp({
        embeds: [warningEmbed('Dibatalkan', 'Tidak ada channel dipilih.')],
        flags: MessageFlags.Ephemeral,
      }).catch(() => {});
    }
  });
}

async function handleNumberModal({ sel, rootInteraction, guildId, client, modalId, title, fields, apply, guild }) {
  const modal = new ModalBuilder().setCustomId(modalId).setTitle(title);
  for (const field of fields) {
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId(field.id)
          .setLabel(field.label)
          .setStyle(TextInputStyle.Short)
          .setValue(String(field.value ?? ''))
          .setRequired(true)
          .setMaxLength(6),
      ),
    );
  }

  await sel.showModal(modal);
  const submitted = await sel
    .awaitModalSubmit({ filter: (i) => i.customId === modalId && i.user.id === sel.user.id, time: 120_000 })
    .catch(() => null);
  if (!submitted) return;

  const values = Object.fromEntries(
    fields.map((field) => [field.id, Number.parseInt(submitted.fields.getTextInputValue(field.id), 10)]),
  );

  const error = apply.validate?.(values);
  if (error) {
    await replyUserError(submitted, { type: ErrorTypes.VALIDATION, message: error });
    return;
  }

  const updated = await updateLevelingConfig(client, guildId, apply.build(values));
  await submitted.reply({
    embeds: [successEmbed('Pengaturan Disimpan', apply.success(values))],
    flags: MessageFlags.Ephemeral,
  });
  await refresh(rootInteraction, updated, guild);
}

async function handleMessageModal({ sel, rootInteraction, guildId, client, config, guild }) {
  const modal = new ModalBuilder().setCustomId('level_cfg_message').setTitle('Pesan Level Up')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('message')
          .setLabel('Gunakan {user} {level} {server} {xp}')
          .setStyle(TextInputStyle.Paragraph)
          .setValue(config.levelUpMessage)
          .setRequired(true)
          .setMaxLength(500),
      ),
    );

  await sel.showModal(modal);
  const submitted = await sel
    .awaitModalSubmit({ filter: (i) => i.customId === 'level_cfg_message' && i.user.id === sel.user.id, time: 120_000 })
    .catch(() => null);
  if (!submitted) return;

  const message = submitted.fields.getTextInputValue('message').trim();
  if (!message) {
    await replyUserError(submitted, { type: ErrorTypes.VALIDATION, message: 'Pesan tidak boleh kosong.' });
    return;
  }

  const updated = await updateLevelingConfig(client, guildId, { levelUpMessage: message });
  await submitted.reply({
    embeds: [successEmbed('Pesan Diperbarui', `Pesan level up sekarang:\n${message}`)],
    flags: MessageFlags.Ephemeral,
  });
  await refresh(rootInteraction, updated, guild);
}

export default {
  data: new SlashCommandBuilder()
    .setName('level-config')
    .setDescription('Buka dashboard pengaturan sistem leveling')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),

  category: 'Leveling',

  async execute(interaction, guildConfig, client) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await replyUserError(interaction, {
        type: ErrorTypes.PERMISSION,
        message: 'Kamu perlu izin **Manage Server** untuk mengatur leveling.',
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
        embeds: [buildConfigEmbed(config, guild)],
        components: [new ActionRowBuilder().addComponents(buildConfigSelect(guildId))],
        selectMenuId: `level_cfg_${guildId}`,
        onSelect: async (sel) => {
          const value = sel.values[0];
          const fresh = await getLevelingConfig(client, guildId);

          switch (value) {
            case 'toggle': {
              await sel.deferUpdate();
              const updated = await updateLevelingConfig(client, guildId, { enabled: !fresh.enabled });
              await sel.followUp({
                embeds: [successEmbed('Status Diperbarui', `Sistem leveling sekarang **${updated.enabled ? 'AKTIF' : 'NONAKTIF'}**.`)],
                flags: MessageFlags.Ephemeral,
              });
              await refresh(interaction, updated, guild);
              break;
            }
            case 'notify_toggle': {
              await sel.deferUpdate();
              const updated = await updateLevelingConfig(client, guildId, { notifyEnabled: !fresh.notifyEnabled });
              await sel.followUp({
                embeds: [successEmbed('Notifikasi Diperbarui', `Notifikasi level up sekarang **${updated.notifyEnabled ? 'AKTIF' : 'NONAKTIF'}**.`)],
                flags: MessageFlags.Ephemeral,
              });
              await refresh(interaction, updated, guild);
              break;
            }
            case 'xp_range':
              await handleNumberModal({
                sel,
                rootInteraction: interaction,
                guildId,
                client,
                guild,
                modalId: 'level_cfg_xp_range',
                title: 'Rentang XP per Pesan',
                fields: [
                  { id: 'min', label: 'XP Minimum', value: fresh.minXp },
                  { id: 'max', label: 'XP Maksimum', value: fresh.maxXp },
                ],
                apply: {
                  validate: ({ min, max }) => {
                    if (!Number.isFinite(min) || !Number.isFinite(max)) return 'XP harus berupa angka.';
                    if (min < 1 || max < 1) return 'XP minimal 1.';
                    if (max < min) return 'XP maksimum tidak boleh lebih kecil dari minimum.';
                    if (max > 1000) return 'XP maksimum tidak boleh lebih dari 1000.';
                    return null;
                  },
                  build: ({ min, max }) => ({ minXp: min, maxXp: max }),
                  success: ({ min, max }) => `Setiap pesan sekarang memberi **${min} – ${max} XP**.`,
                },
              });
              break;
            case 'cooldown':
              await handleNumberModal({
                sel,
                rootInteraction: interaction,
                guildId,
                client,
                guild,
                modalId: 'level_cfg_cooldown',
                title: 'Cooldown XP',
                fields: [{ id: 'cooldown', label: 'Cooldown (detik)', value: fresh.cooldownSeconds }],
                apply: {
                  validate: ({ cooldown }) => {
                    if (!Number.isFinite(cooldown)) return 'Cooldown harus berupa angka.';
                    if (cooldown < 0 || cooldown > 3600) return 'Cooldown harus antara 0 – 3600 detik.';
                    return null;
                  },
                  build: ({ cooldown }) => ({ cooldownSeconds: cooldown }),
                  success: ({ cooldown }) => `Cooldown XP sekarang **${cooldown} detik**.`,
                },
              });
              break;
            case 'xp_channels':
              await openChannelSelect({
                sel,
                rootInteraction: interaction,
                guildId,
                client,
                field: 'xpChannels',
                title: '✅ Channel Pemberi XP',
                description: 'Pilih channel yang memberi XP. Kosongkan untuk mengizinkan semua channel.',
              });
              break;
            case 'ignore_channels':
              await openChannelSelect({
                sel,
                rootInteraction: interaction,
                guildId,
                client,
                field: 'ignoredChannels',
                title: '🚫 Channel Dikecualikan',
                description: 'Pilih channel yang tidak memberi XP sama sekali.',
              });
              break;
            case 'notify_channel':
              await openChannelSelect({
                sel,
                rootInteraction: interaction,
                guildId,
                client,
                field: 'notifyChannelId',
                title: '📢 Channel Notifikasi Level Up',
                description: 'Pilih channel untuk pengumuman naik level. Kosongkan untuk memakai channel tempat naik level.',
                single: true,
              });
              break;
            case 'levelup_message':
              await handleMessageModal({ sel, rootInteraction: interaction, guildId, client, config: fresh, guild });
              break;
          }
        },
      });
    } catch (error) {
      logger.error('level-config command error:', error);
      await replyUserError(interaction, {
        type: ErrorTypes.UNKNOWN,
        message: 'Gagal membuka dashboard leveling.',
      });
    }
  },
};
