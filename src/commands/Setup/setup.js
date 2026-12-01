// /setup — Advanced Server Setup (V2)
//
// Alur: /setup -> pilih template (String Select Menu) -> preview struktur ->
// tombol Confirm Setup -> bot membuat roles/categories/channels + permission
// sesuai template, sambil menampilkan progress per tahap.
//
// Hanya administrator. Tidak menghapus apa pun dan melewati item yang sudah ada
// (lihat modules/provisioner.js).

import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  ButtonBuilder,
  ButtonStyle,
} from 'discord.js';

import pkg from '../../../package.json' with { type: 'json' };

import { botConfig, getColor } from '../../config/bot.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { buildUserErrorEmbed, formatProgressBar } from '../../utils/embeds.js';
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
import { provisionTemplate } from './modules/provisioner.js';

const SELECT_ID = 'setup_select';
const CONFIRM_ID = 'setup_confirm';
const CANCEL_ID = 'setup_cancel';
const BACK_ID = 'setup_back';

const COLLECTOR_TIME_MS = 600_000;
const PROGRESS_THROTTLE_MS = 1200;

// Warna embed mengikuti tema bot (primary). Hanya halaman error yang menyimpang.
const SETUP_COLOR = 'primary';

const BOT_NAME = botConfig.embeds?.footer?.text || 'MannNayla';
const BOT_VERSION = pkg?.version || '1.0.0';
const SETUP_FOOTER = `${BOT_NAME} v${BOT_VERSION} • Expires after 10 minutes of inactivity`;

function truncate(value, max = 1024) {
  const text = String(value ?? '');
  if (text.length <= max) return text;
  return `${text.slice(0, max - 3)}...`;
}

/**
 * Embed khusus alur setup.
 *
 * utils/embeds.js sengaja membuang emoji dari title/field untuk konten buatan
 * user. Semua teks di sini dibuat oleh bot (statis), jadi kita menyusun data
 * embed langsung agar emoji tetap tampil — sesuai desain premium /setup.
 */
function setupEmbed({ title, description, fields = [], color = SETUP_COLOR, footer = SETUP_FOOTER } = {}) {
  const embed = new EmbedBuilder();
  embed.data.color = getColor(color) ?? getColor('primary');

  if (title) embed.data.title = String(title).slice(0, 256);
  if (description) embed.data.description = String(description).slice(0, 4096);

  if (Array.isArray(fields) && fields.length > 0) {
    embed.data.fields = fields
      .filter((field) => field && field.name && field.value)
      .slice(0, 25)
      .map((field) => ({
        name: String(field.name).slice(0, 256),
        value: String(field.value).slice(0, 1024),
        inline: Boolean(field.inline),
      }));
  }

  if (footer) embed.data.footer = { text: String(footer).slice(0, 2048) };

  const author = botConfig.embeds?.author;
  if (author?.name) {
    embed.data.author = {
      name: author.name,
      ...(author.icon ? { icon_url: author.icon } : {}),
    };
  }

  if (botConfig.embeds?.thumbnail) {
    embed.data.thumbnail = { url: botConfig.embeds.thumbnail };
  }

  return embed;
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

function formatChannelLabel(channel) {
  const name = channelDisplayName(channel);
  if (channel.type === 'voice') return `🔊 ${name}`;
  if (channel.type === 'announcement') return `📢 ${name}`;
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
      value: truncate(category.channels.map(formatChannelLabel).join('\n')),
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

function buildResultEmbed(result, template, guild) {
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
    description: 'Nothing was created — your server is unchanged. Run `/setup` again whenever you are ready. ✅',
    footer: SETUP_FOOTER,
  });
}

function buildExpiredEmbed() {
  return setupEmbed({
    title: '⌛ Setup Expired',
    description: 'This setup session timed out. Run `/setup` again to start a new one.',
    footer: SETUP_FOOTER,
  });
}

async function showSelection(interaction) {
  await InteractionHelper.safeEditReply(interaction, {
    embeds: [buildSelectionEmbed()],
    components: [buildSelectRow(interaction.guildId)],
  });
}

async function runProvisioning(interaction, template) {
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

  await InteractionHelper.safeEditReply(interaction, {
    embeds: [buildResultEmbed(result, template, guild)],
    components: [],
  });
}

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Build a complete server structure from a premium template')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false),
  category: 'Setup',

  async execute(interaction) {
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
          message: 'You need the **Administrator** permission to use `/setup`.',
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
                embeds: [buildUserErrorEmbed(ErrorTypes.CONFIGURATION, 'That template is no longer available. Please run `/setup` again.')],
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
                embeds: [buildUserErrorEmbed(ErrorTypes.CONFIGURATION, 'That template is no longer available. Please run `/setup` again.')],
                components: [],
              });
              componentCollector.stop('invalid');
              return;
            }

            componentCollector.stop('completed');
            await runProvisioning(interaction, template);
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
