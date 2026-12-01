// /setup — Advanced Server Setup
//
// Alur: pilih kategori server (String Select Menu) -> preview struktur ->
// tombol Confirm Setup -> bot membuat roles/categories/channels sesuai
// template. Hanya administrator. Tidak menghapus apa pun dan melewati
// channel/role yang sudah ada (lihat modules/provisioner.js).

import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  ButtonBuilder,
  ButtonStyle,
} from 'discord.js';

import { InteractionHelper } from '../../utils/interactionHelper.js';
import {
  createEmbed,
  infoEmbed,
  buildUserErrorEmbed,
  formatProgressBar,
} from '../../utils/embeds.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { logger } from '../../utils/logger.js';

import { serverTemplates, getTemplate, listTemplateChannels } from './modules/templates.js';
import { provisionTemplate, countTemplateItems } from './modules/provisioner.js';

const SELECT_ID = 'setup_select';
const CONFIRM_ID = 'setup_confirm';
const CANCEL_ID = 'setup_cancel';
const BACK_ID = 'setup_back';

const COLLECTOR_TIME_MS = 600_000;
const PROGRESS_THROTTLE_MS = 1200;

function truncateFieldValue(value, max = 1024) {
  const text = String(value || '');
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

function buildSelectionEmbed() {
  return createEmbed({
    title: 'Advanced Server Setup',
    description:
      'Choose a server type below. I will show a **preview** of the structure first — nothing is created until you press **Confirm Setup**.',
    color: 'info',
    fields: serverTemplates.map((template) => ({
      name: template.label,
      value: template.summary,
      inline: true,
    })),
    footer: 'Dashboard closes after 10 minutes of inactivity',
  });
}

function formatChannelLabel(channel) {
  if (channel.type === 'voice') {
    return `${channel.name} (voice)`;
  }
  if (channel.type === 'announcement') {
    return `${channel.name} (announcement)`;
  }
  if (channel.type === 'forum') {
    return `${channel.name} (forum)`;
  }
  return `#${channel.name}`;
}

function buildPreviewEmbed(template) {
  const channels = listTemplateChannels(template);
  const highlights = ['welcome', 'rules', 'announcements', 'general'].map((needed) => {
    const found = channels.some((channel) => channel.name.toLowerCase() === needed);
    return `${found ? '✓' : '✗'} ${needed}`;
  });

  const fields = [
    {
      name: 'Overview',
      value: `${template.roles.length} roles · ${template.categories.length} categories · ${channels.length} channels`,
    },
    {
      name: 'Roles',
      value: truncateFieldValue(template.roles.map((role) => role.name).join(' · ')),
    },
  ];

  for (const category of template.categories) {
    fields.push({
      name: category.name,
      value: truncateFieldValue(category.channels.map(formatChannelLabel).join('\n')),
    });
  }

  fields.push({
    name: 'Includes',
    value: highlights.join(' · '),
  });

  return createEmbed({
    title: `Preview: ${template.label}`,
    description: `${template.summary}\n\nReview the structure below, then confirm to build it. Existing items are reused, never duplicated.`,
    color: 'primary',
    fields,
  });
}

function buildProgressEmbed(label, done, total) {
  return createEmbed({
    title: 'Building Server Structure',
    description: label,
    color: 'info',
    fields: [
      { name: 'Progress', value: `${formatProgressBar(done, total)} (${done}/${total})` },
    ],
  });
}

function buildResultEmbed(result, template, guild) {
  const hasErrors = result.errors.length > 0;
  const created = result.roles.length + result.categories.length + result.channels.length;

  const fields = [
    {
      name: 'Created',
      value: [
        `Roles: ${result.roles.length}`,
        `Categories: ${result.categories.length}`,
        `Channels: ${result.channels.length}`,
      ].join('\n'),
      inline: true,
    },
    {
      name: 'Skipped',
      value: [
        `Roles: ${result.skippedRoles.length}`,
        `Categories: ${result.skippedCategories.length}`,
        `Channels: ${result.skippedChannels.length}`,
      ].join('\n'),
      inline: true,
    },
  ];

  if (result.channels.length > 0) {
    fields.push({
      name: 'New Channels',
      value: truncateFieldValue(result.channels.map((name) => `#${name}`).join(' · ')),
    });
  }

  if (hasErrors) {
    fields.push({
      name: 'Issues',
      value: truncateFieldValue(result.errors.map((error) => `• ${error}`).join('\n')),
    });
  }

  return createEmbed({
    title: hasErrors ? 'Server Setup Completed with Issues' : 'Server Setup Complete',
    description: `Applied the **${template.label}** structure to **${guild.name}** — ${created} item(s) created.`,
    color: hasErrors ? 'warning' : 'success',
    fields,
  });
}

function buildSelectRow(guildId) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`${SELECT_ID}:${guildId}`)
    .setPlaceholder('Select a server type to preview...')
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
    .setEmoji('✅');

  const back = new ButtonBuilder()
    .setCustomId(`${BACK_ID}:${guildId}`)
    .setLabel('Back')
    .setStyle(ButtonStyle.Secondary)
    .setEmoji('↩️');

  const cancel = new ButtonBuilder()
    .setCustomId(`${CANCEL_ID}:${guildId}`)
    .setLabel('Cancel')
    .setStyle(ButtonStyle.Danger)
    .setEmoji('✖️');

  return new ActionRowBuilder().addComponents(back, confirm, cancel);
}

async function showSelection(interaction) {
  await InteractionHelper.safeEditReply(interaction, {
    embeds: [buildSelectionEmbed()],
    components: [buildSelectRow(interaction.guildId)],
  });
}

async function runProvisioning(interaction, template) {
  const guild = interaction.guild;
  const total = countTemplateItems(template);

  await InteractionHelper.safeEditReply(interaction, {
    embeds: [buildProgressEmbed('Preparing the structure...', 0, total)],
    components: [],
  });

  let lastUpdate = 0;
  const onProgress = ({ done, total: totalItems, label }) => {
    const now = Date.now();
    if (now - lastUpdate < PROGRESS_THROTTLE_MS && done < totalItems) {
      return;
    }
    lastUpdate = now;
    InteractionHelper.safeEditReply(interaction, {
      embeds: [buildProgressEmbed(label, done, totalItems)],
      components: [],
    }).catch(() => {});
  };

  const result = await provisionTemplate(guild, template, { onProgress });

  logger.info('Server setup provisioning finished', {
    guildId: guild.id,
    template: template.id,
    userId: interaction.user.id,
    createdRoles: result.roles.length,
    createdCategories: result.categories.length,
    createdChannels: result.channels.length,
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
    .setDescription('Build a ready-to-use server structure from a categorized template')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false),
  category: 'Setup',

  async execute(interaction) {
    try {
      const deferSuccess = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferSuccess) {
        return;
      }

      if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        return replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message: 'You need the **Administrator** permission to use `/setup`.',
        });
      }

      const me = interaction.guild?.members?.me;
      const requiredBotPermissions = [PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles];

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
              embeds: [infoEmbed('Setup Cancelled', 'Nothing was created. Your server is unchanged.')],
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
          await InteractionHelper.safeEditReply(interaction, { components: [] }).catch(() => {});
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
