// /setupserver — Advanced Server Setup (V2)
//
// Alur: /setupserver -> pilih template (String Select Menu) -> preview struktur ->
// tombol Confirm Setup -> bot membuat roles/categories/channels + permission
// sesuai template, sambil menampilkan progress per tahap.
//
// Hanya administrator. Tidak menghapus apa pun dan melewati item yang sudah ada
// (lihat modules/provisioner.js).

import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  ChannelType,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  ButtonBuilder,
  ButtonStyle,
} from 'discord.js';

import pkg from '../../../package.json' with { type: 'json' };

import { botConfig } from '../../config/bot.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { buildUserErrorEmbed, formatProgressBar, createRichEmbed } from '../../utils/embeds.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';

import {
  serverTemplates,
  getTemplate,
  listTemplateChannels,
  channelDisplayName,
  categoryDisplayName,
  countTemplate,
  summarizePermissions,
} from './modules/templates.js';
import { provisionTemplate, normalizeName } from './modules/provisioner.js';
import { createJoinToCreatePanel } from '../../utils/joinToCreatePanel.js';
import {
  initializeJoinToCreate,
  getConfiguration,
  removeTriggerChannel,
  getPanelImage,
} from '../../services/joinToCreateService.js';

const SELECT_ID = 'setup_select';
const CONFIRM_ID = 'setup_confirm';
const CANCEL_ID = 'setup_cancel';
const BACK_ID = 'setup_back';

const COLLECTOR_TIME_MS = 600_000;
const PROGRESS_THROTTLE_MS = 1200;

// Warna embed mengikuti tema bot (primary). Hanya halaman error yang menyimpang.
const SETUP_COLOR = 'primary';

const BOT_NAME = botConfig.embeds?.footer?.text || 'Manay';
const BOT_VERSION = pkg?.version || '1.0.0';
const SETUP_FOOTER = `${BOT_NAME} v${BOT_VERSION} • Expires after 10 minutes of inactivity`;

// Integrasi Join to Create otomatis: setelah provisioning selesai, panel kontrol
// dipasang di channel "interface" dan channel "create-voice" dijadikan trigger
// pembuatan temporary room.
const JTC_PANEL_CHANNEL_SPEC = 'interface';
const JTC_TRIGGER_CHANNEL_SPEC = 'create-voice';
const JTC_ROOM_NAME_TEMPLATE = '➕  {voiceDisplay}';
const JTC_PANEL_COMPONENT_PREFIX = 'jtc-control:';
const JTC_PANEL_SCAN_LIMIT = 50;

function truncate(value, max = 1024) {
  const text = String(value ?? '');
  if (text.length <= max) return text;
  return `${text.slice(0, max - 3)}...`;
}

// Konten /setupserver sepenuhnya dibuat bot (statis), jadi emoji dipertahankan lewat
// createRichEmbed — berbeda dari createEmbed yang membuang emoji.
function setupEmbed(options = {}) {
  return createRichEmbed({ color: SETUP_COLOR, footer: SETUP_FOOTER, ...options });
}

function buildSelectionEmbed() {
  return setupEmbed({
    title: '✨ Advanced Server Setup ✨',
    description: [
      'Build a complete, production-ready server in seconds. 🚀',
      'Pick a template below and I will create the **categories**, **text & voice channels**, **roles** and **permissions** for you.',
      '',
      '**▸ How it works**',
      '`1` Choose a template from the menu',
      '`2` Review the generated preview',
      '`3` Press **Confirm Setup** to build it',
      '',
      '🛡️ Administrator only  ·  🔒 Nothing is ever deleted  ·  ♻️ Existing items are reused',
    ].join('\n'),
    fields: serverTemplates.map((template) => ({
      name: `${template.emoji} ${template.label}`,
      value: template.summary,
      inline: true,
    })),
    footer: SETUP_FOOTER,
  });
}

function formatChannelLabel(channel, index, total) {
  const name = channelDisplayName(channel, index, total);
  if (channel.type === 'voice') return `🔊 ${name}`;
  if (channel.type === 'announcement') return `#${name}`;
  if (channel.type === 'forum') return `💬 ${name}`;
  return `#${name}`;
}

function buildPreviewEmbed(template) {
  const counts = countTemplate(template);
  const channels = listTemplateChannels(template);
  const highlights = ['welcome', 'rules', 'announcements', 'general'].map((needed) => {
    const found = channels.some((channel) => channel.name.toLowerCase() === needed);
    return `${found ? '✅' : '⬜'} ${needed}`;
  });

  const fields = [
    {
      name: '📊 Structure Overview',
      value: [
        `📁 Categories: **${counts.categories}**`,
        `💬 Text channels: **${counts.textChannels}**`,
        `🔊 Voice channels: **${counts.voiceChannels}**`,
        `🎭 Roles: **${counts.roles}**`,
      ].join('\n'),
      inline: true,
    },
    {
      name: '🛡️ Permissions',
      value: summarizePermissions(template),
      inline: true,
    },
    {
      name: '🎭 Roles',
      value: truncate(template.roles.map((role) => `${role.emoji} ${role.name}`).join(' · ')),
    },
  ];

  for (const category of template.categories) {
    fields.push({
      name: `▸ ${categoryDisplayName(category)}${category.staff ? '  🔒' : ''}`,
      value: truncate(
        category.channels
          .map((channel, index, arr) => formatChannelLabel(channel, index, arr.length))
          .join('\n'),
      ),
    });
  }

  fields.push({
    name: '✅ Essentials included',
    value: highlights.join('  ·  '),
  });

  return setupEmbed({
    title: `🔍 Preview · ${template.emoji} ${template.label}`,
    description: [
      template.summary,
      '',
      'Review the structure below, then press **🟢 Confirm Setup** to build it. Existing categories, channels and roles are reused — never duplicated. 🔒',
    ].join('\n'),
    fields,
    footer: SETUP_FOOTER,
  });
}

function buildProgressEmbed(template, done, label) {
  const counts = countTemplate(template);
  const total =
    counts.roles + counts.categories + counts.textChannels + counts.voiceChannels;

  const stages = [
    { text: 'Preparing server structure', threshold: 0, minProgress: 1 },
    { text: 'Creating roles', threshold: counts.roles },
    { text: 'Creating categories', threshold: counts.roles + counts.categories },
    {
      text: 'Creating text channels',
      threshold: counts.roles + counts.categories + counts.textChannels,
    },
    { text: 'Creating voice channels', threshold: total },
    { text: 'Configuring permissions', threshold: Infinity },
  ];

  const isComplete = (stage) => done >= (stage.minProgress ?? stage.threshold);

  let current = stages.length;
  for (let i = 0; i < stages.length; i += 1) {
    if (!isComplete(stages[i])) {
      current = i;
      break;
    }
  }

  const lines = stages.map((stage, index) => {
    if (isComplete(stage)) return `✅ ${stage.text}...`;
    if (index === current) return `⏳ ${stage.text}...`;
    return `▫️ ${stage.text}...`;
  });

  return setupEmbed({
    title: '⏳ Building Server Structure',
    description: lines.join('\n'),
    fields: [
      {
        name: '📈 Progress',
        value: `${formatProgressBar(done, total)}  (${done}/${total})`,
      },
      { name: '🔧 Current step', value: truncate(label || 'Working...', 256) },
    ],
    footer: SETUP_FOOTER,
  });
}

function buildResultEmbed(result, template, guild, jtcSummary = null) {
  const hasErrors = result.errors.length > 0;
  const created =
    result.roles.length +
    result.categories.length +
    result.textChannels.length +
    result.voiceChannels.length;
  const skipped =
    result.skippedRoles.length +
    result.skippedCategories.length +
    result.skippedTextChannels.length +
    result.skippedVoiceChannels.length;

  const fields = [
    {
      name: '🧩 Template',
      value: `${template.emoji} ${template.label}`,
      inline: true,
    },
    {
      name: '⚙️ Status',
      value: hasErrors ? '⚠️ Completed with issues' : '✅ Completed',
      inline: true,
    },
    {
      name: '📦 Created',
      value: [
        `📁 Categories: **${result.categories.length}**`,
        `💬 Text channels: **${result.textChannels.length}**`,
        `🔊 Voice channels: **${result.voiceChannels.length}**`,
        `🎭 Roles: **${result.roles.length}**`,
      ].join('\n'),
      inline: true,
    },
    {
      name: '♻️ Reused existing',
      value: [
        `📁 Categories: **${result.skippedCategories.length}**`,
        `💬 Text channels: **${result.skippedTextChannels.length}**`,
        `🔊 Voice channels: **${result.skippedVoiceChannels.length}**`,
        `🎭 Roles: **${result.skippedRoles.length}**`,
      ].join('\n'),
      inline: true,
    },
  ];

  if (result.voiceChannels.length > 0) {
    fields.push({
      name: '🔊 New voice channels',
      value: truncate(result.voiceChannels.join(' · ')),
    });
  }

  if (jtcSummary && (jtcSummary.triggerChannel || jtcSummary.panelChannel)) {
    const lines = [];
    if (jtcSummary.triggerChannel) {
      lines.push(`➕ Trigger: ${jtcSummary.triggerChannel}`);
    }
    if (jtcSummary.panelChannel) {
      lines.push(
        `🎛️ Control panel: ${jtcSummary.panelChannel}${jtcSummary.panelReused ? ' (already posted)' : ''}`,
      );
    }
    fields.push({ name: '🎧 Join to Create', value: lines.join('\n') });
  }

  if (hasErrors) {
    fields.push({
      name: '⚠️ Issues',
      value: truncate(result.errors.slice(0, 8).map((error) => `• ${error}`).join('\n')),
    });
  }

  const description = [
    `Applied the **${template.label}** structure to **${guild.name}**.`,
    `**${created}** item(s) created${skipped > 0 ? ` · **${skipped}** reused` : ''}.`,
    '',
    '🔒 Existing channels and roles were left untouched.',
  ].join('\n');

  return setupEmbed({
    title: hasErrors ? '🎉 Server Setup Completed with Issues' : '🎉 Server Setup Completed!',
    description,
    fields,
    footer: SETUP_FOOTER,
  });
}

function buildSelectRow(guildId) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`${SELECT_ID}:${guildId}`)
    .setPlaceholder('✨ Select a server template to preview...')
    .addOptions(
      serverTemplates.map((template) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(template.label)
          .setDescription(template.summary.slice(0, 100))
          .setValue(template.id)
          .setEmoji(template.emoji),
      ),
    );

  return new ActionRowBuilder().addComponents(menu);
}

function buildPreviewRows(guildId, templateId) {
  const confirm = new ButtonBuilder()
    .setCustomId(`${CONFIRM_ID}:${guildId}:${templateId}`)
    .setLabel('Confirm Setup')
    .setStyle(ButtonStyle.Success)
    .setEmoji('🟢');

  const back = new ButtonBuilder()
    .setCustomId(`${BACK_ID}:${guildId}`)
    .setLabel('Back')
    .setStyle(ButtonStyle.Secondary)
    .setEmoji('↩️');

  const cancel = new ButtonBuilder()
    .setCustomId(`${CANCEL_ID}:${guildId}`)
    .setLabel('Cancel Setup')
    .setStyle(ButtonStyle.Danger)
    .setEmoji('🔴');

  return new ActionRowBuilder().addComponents(back, confirm, cancel);
}

function buildCancelledEmbed() {
  return setupEmbed({
    title: '🔴 Setup Cancelled',
    description: 'Nothing was created — your server is unchanged. Run `/setupserver` again whenever you are ready. ✅',
    footer: SETUP_FOOTER,
  });
}

function buildExpiredEmbed() {
  return setupEmbed({
    title: '⌛ Setup Expired',
    description: 'This setup session timed out. Run `/setupserver` again to start a new one.',
    footer: SETUP_FOOTER,
  });
}

async function showSelection(interaction) {
  await InteractionHelper.safeEditReply(interaction, {
    embeds: [buildSelectionEmbed()],
    components: [buildSelectRow(interaction.guildId)],
  });
}

/** Cari spec channel template berdasarkan nama & tipe (mis. interface / create-voice). */
function findTemplateChannel(template, specName, type) {
  for (const category of template.categories) {
    const total = category.channels.length;
    for (let index = 0; index < total; index += 1) {
      const channel = category.channels[index];
      if (channel.name === specName && channel.type === type) {
        return { channel, index, total };
      }
    }
  }
  return null;
}

/** Cari channel guild berdasarkan display name (termasuk prefix ╭／│／╰ + emoji). */
function findGuildChannelByName(guild, displayName) {
  const key = normalizeName(displayName);
  return guild.channels.cache.find((candidate) => normalizeName(candidate.name) === key) || null;
}

/** Cek apakah panel kontrol JTC dari bot sudah ada di channel (cegah duplikat). */
async function hasExistingJoinToCreatePanel(channel, client) {
  if (typeof channel.messages?.fetch !== 'function') {
    return false;
  }

  try {
    const messages = await channel.messages.fetch({ limit: JTC_PANEL_SCAN_LIMIT });
    return messages.some(
      (message) =>
        message.author?.id === client.user?.id &&
        message.components?.some((row) =>
          row.components?.some((component) =>
            component.customId?.startsWith(JTC_PANEL_COMPONENT_PREFIX),
          ),
        ),
    );
  } catch (error) {
    // Kalau tidak bisa dipastikan, anggap belum ada supaya panel tetap terpasang.
    logger.debug('Join to Create panel duplicate check skipped', {
      channelId: channel.id,
      error: error.message,
    });
    return false;
  }
}

/**
 * Pasang Join to Create otomatis setelah server selesai dibuat:
 * - channel "create-voice" dijadikan trigger pembuatan temporary room;
 * - panel kontrol dikirim ke channel "interface".
 * Kegagalan di sini tidak membatalkan setup — hanya dilaporkan sebagai issue.
 * @returns {Promise<{ panelChannel: object|null, triggerChannel: object|null, panelReused: boolean, errors: string[] }>}
 */
async function setupJoinToCreate(guild, client, template) {
  const summary = { panelChannel: null, triggerChannel: null, panelReused: false, errors: [] };

  if (!client) {
    summary.errors.push('Join to Create skipped: bot client unavailable');
    return summary;
  }

  // 1) Trigger channel untuk temporary room.
  const triggerSpec = findTemplateChannel(template, JTC_TRIGGER_CHANNEL_SPEC, 'voice');
  if (triggerSpec) {
    const triggerName = channelDisplayName(triggerSpec.channel, triggerSpec.index, triggerSpec.total);
    const triggerChannel = findGuildChannelByName(guild, triggerName);

    if (!triggerChannel || triggerChannel.type !== ChannelType.GuildVoice) {
      summary.errors.push(`Join to Create trigger channel "${triggerName}" was not found`);
    } else {
      try {
        const config = await getConfiguration(client, guild.id);
        for (const existingId of [...(config.triggerChannels || [])]) {
          await removeTriggerChannel(client, guild.id, existingId);
        }
        await initializeJoinToCreate(client, guild.id, triggerChannel.id, {
          nameTemplate: JTC_ROOM_NAME_TEMPLATE,
          categoryId: triggerChannel.parentId || null,
        });
        summary.triggerChannel = triggerChannel;
      } catch (error) {
        summary.errors.push(`Join to Create setup failed: ${error.message}`);
      }
    }
  }

  // 2) Panel kontrol di channel interface.
  const panelSpec = findTemplateChannel(template, JTC_PANEL_CHANNEL_SPEC, 'text');
  if (panelSpec) {
    const panelName = channelDisplayName(panelSpec.channel, panelSpec.index, panelSpec.total);
    const panelChannel = findGuildChannelByName(guild, panelName);

    if (!panelChannel || typeof panelChannel.send !== 'function') {
      summary.errors.push(`Join to Create panel channel "${panelName}" was not found`);
    } else {
      try {
        if (await hasExistingJoinToCreatePanel(panelChannel, client)) {
          summary.panelChannel = panelChannel;
          summary.panelReused = true;
        } else {
          const imageUrl = await getPanelImage(client, guild.id).catch(() => null);
          await panelChannel.send(createJoinToCreatePanel(imageUrl));
          summary.panelChannel = panelChannel;
        }
      } catch (error) {
        summary.errors.push(`Join to Create panel failed: ${error.message}`);
      }
    }
  }

  return summary;
}

async function runProvisioning(interaction, template, client) {
  const guild = interaction.guild;

  await InteractionHelper.safeEditReply(interaction, {
    embeds: [buildProgressEmbed(template, 0, 'Preparing the structure...')],
    components: [],
  });

  let lastUpdate = 0;
  const onProgress = ({ done, total, label }) => {
    const now = Date.now();
    if (now - lastUpdate < PROGRESS_THROTTLE_MS && done < total) {
      return;
    }
    lastUpdate = now;
    InteractionHelper.safeEditReply(interaction, {
      embeds: [buildProgressEmbed(template, done, label)],
      components: [],
    }).catch(() => {});
  };

  let result;
  try {
    result = await provisionTemplate(guild, template, { onProgress });
  } catch (error) {
    logger.error('Server setup provisioning failed', {
      guildId: guild.id,
      template: template.id,
      userId: interaction.user.id,
      error: error.message,
    });

    await InteractionHelper.safeEditReply(interaction, {
      embeds: [
        buildUserErrorEmbed(
          ErrorTypes.UNKNOWN,
          'The setup could not be completed. Some items may have been created — please review your server and try again.',
        ),
      ],
      components: [],
    });
    return;
  }

  logger.info('Server setup provisioning finished', {
    guildId: guild.id,
    template: template.id,
    userId: interaction.user.id,
    createdRoles: result.roles.length,
    createdCategories: result.categories.length,
    createdTextChannels: result.textChannels.length,
    createdVoiceChannels: result.voiceChannels.length,
    errors: result.errors.length,
  });

  // 5) Integrasi Join to Create (panel + trigger channel) secara otomatis.
  let jtcSummary = { panelChannel: null, triggerChannel: null, panelReused: false, errors: [] };
  try {
    jtcSummary = await setupJoinToCreate(guild, client, template);
    if (jtcSummary.errors.length > 0) {
      result.errors.push(...jtcSummary.errors);
    }
  } catch (error) {
    logger.error('Server setup Join to Create integration failed', {
      guildId: guild.id,
      template: template.id,
      error: error.message,
    });
    result.errors.push(`Join to Create integration failed: ${error.message}`);
  }

  await InteractionHelper.safeEditReply(interaction, {
    embeds: [buildResultEmbed(result, template, guild, jtcSummary)],
    components: [],
  });
}

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('setupserver')
    .setDescription('Build a complete server structure from a premium template')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false),
  category: 'Setup',

  async execute(interaction, config, client) {
    try {
      const deferSuccess = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferSuccess) {
        return;
      }

      if (!interaction.guild) {
        return replyUserError(interaction, {
          type: ErrorTypes.CONFIGURATION,
          message: 'This command can only be used inside a server.',
        });
      }

      if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        return replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message: 'You need the **Administrator** permission to use `/setupserver`.',
        });
      }

      const me = interaction.guild.members?.me;
      const requiredBotPermissions = [
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.ManageRoles,
      ];

      if (!me?.permissions?.has(requiredBotPermissions)) {
        return replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message:
            'I need the **Manage Channels** and **Manage Roles** permissions to build the server structure. Please grant them and try again.',
        });
      }

      await showSelection(interaction);

      const replyMessage = await interaction.fetchReply().catch(() => null);
      if (!replyMessage) {
        return;
      }

      const collectorFilter = (componentInteraction) =>
        componentInteraction.user.id === interaction.user.id &&
        componentInteraction.customId.includes(`:${interaction.guildId}`);

      const componentCollector = replyMessage.createMessageComponentCollector({
        filter: collectorFilter,
        time: COLLECTOR_TIME_MS,
      });

      componentCollector.on('collect', async (componentInteraction) => {
        try {
          if (componentInteraction.isStringSelectMenu() && componentInteraction.customId.startsWith(`${SELECT_ID}:`)) {
            await componentInteraction.deferUpdate();

            const template = getTemplate(componentInteraction.values[0]);
            if (!template) {
              await InteractionHelper.safeEditReply(interaction, {
                embeds: [buildUserErrorEmbed(ErrorTypes.CONFIGURATION, 'That template is no longer available. Please run `/setupserver` again.')],
                components: [],
              });
              return;
            }

            await InteractionHelper.safeEditReply(interaction, {
              embeds: [buildPreviewEmbed(template)],
              components: [buildPreviewRows(interaction.guildId, template.id)],
            });
            return;
          }

          if (!componentInteraction.isButton()) {
            return;
          }

          if (componentInteraction.customId.startsWith(`${BACK_ID}:`)) {
            await componentInteraction.deferUpdate();
            await showSelection(interaction);
            return;
          }

          if (componentInteraction.customId.startsWith(`${CANCEL_ID}:`)) {
            await componentInteraction.deferUpdate();
            await InteractionHelper.safeEditReply(interaction, {
              embeds: [buildCancelledEmbed()],
              components: [],
            });
            componentCollector.stop('cancelled');
            return;
          }

          if (componentInteraction.customId.startsWith(`${CONFIRM_ID}:`)) {
            await componentInteraction.deferUpdate();

            const templateId = componentInteraction.customId.split(':')[2];
            const template = getTemplate(templateId);

            if (!template) {
              await InteractionHelper.safeEditReply(interaction, {
                embeds: [buildUserErrorEmbed(ErrorTypes.CONFIGURATION, 'That template is no longer available. Please run `/setupserver` again.')],
                components: [],
              });
              componentCollector.stop('invalid');
              return;
            }

            componentCollector.stop('completed');
            await runProvisioning(interaction, template, client);
          }
        } catch (error) {
          logger.error('Setup interaction error:', error);
          await replyUserError(componentInteraction, {
            type: ErrorTypes.UNKNOWN,
            message: 'Failed to process your selection. Please try again.',
          }).catch(() => {});
        }
      });

      componentCollector.on('end', async (_collected, reason) => {
        if (reason === 'time') {
          await InteractionHelper.safeEditReply(interaction, {
            embeds: [buildExpiredEmbed()],
            components: [],
          }).catch(() => {});
        }
      });
    } catch (error) {
      logger.error('Setup command error:', error);
      await replyUserError(interaction, {
        type: ErrorTypes.CONFIGURATION,
        message: 'Failed to open the setup wizard. Please try again.',
      });
    }
  },
};
