import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { createGameEmbed } from '../Fun/modules/gameUtils.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import { localizeDatesInText } from '../../utils/timeFormatter.js';
import {
  createCustomCommand,
  deleteCustomCommand,
  getCustomCommand,
  listCustomCommands,
  normalizeCustomCommandName,
  recordCustomCommandUse,
} from '../../services/customCommandService.js';

function renderCustomResponse(text, interaction) {
  const guild = interaction.guild;
  const user = interaction.user;
  const replaced = String(text || '')
    .replace(/\{user\}/gi, `<@${user.id}>`)
    .replace(/\{username\}/gi, user.username)
    .replace(/\{server\}/gi, guild?.name || 'this server')
    .replace(/\{memberCount\}/gi, String(guild?.memberCount || 0));

  return localizeDatesInText(replaced, 'UTC').slice(0, 4000);
}

export default {
  category: 'Tools',
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('customcmd')
    .setDescription('Create, run, list, or delete server custom tag commands')
    .setDMPermission(false)
    .addSubcommand((sub) =>
      sub
        .setName('create')
        .setDescription('Create or update a server custom command / tag')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Short trigger name (letters, numbers, -, _)')
            .setRequired(true)
            .setMaxLength(32),
        )
        .addStringOption((opt) =>
          opt
            .setName('response')
            .setDescription('Response text (supports {user}, {server}, {memberCount}, and auto-dates)')
            .setRequired(true)
            .setMaxLength(3500),
        )
        .addStringOption((opt) =>
          opt
            .setName('title')
            .setDescription('Optional custom embed title')
            .setRequired(false)
            .setMaxLength(200),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('run')
        .setDescription('Trigger a server custom command / tag')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Custom command name to trigger')
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('delete')
        .setDescription('Delete an existing server custom command')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Custom command name to delete')
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('list')
        .setDescription('List all custom commands / tags configured in this server'),
    ),

  async autocomplete(interaction, client) {
    const focused = String(interaction.options.getFocused() || '').trim().toLowerCase();
    const cmds = await listCustomCommands(client, interaction.guildId).catch(() => []);
    const choices = cmds
      .filter((c) => !focused || c.name.includes(focused) || (c.title && c.title.toLowerCase().includes(focused)))
      .slice(0, 25)
      .map((c) => ({
        name: `${c.name}${c.title ? ` — ${c.title}` : ''}`.slice(0, 100),
        value: c.name,
      }));
    await interaction.respond(choices).catch(() => {});
  },

  async execute(interaction, _config, client) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;

    if (sub === 'create') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return await replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message: 'You need **Manage Server** permission to create custom commands.',
        });
      }

      const rawName = interaction.options.getString('name', true);
      const response = interaction.options.getString('response', true);
      const title = interaction.options.getString('title');

      const created = await createCustomCommand(client, guildId, {
        name: rawName,
        response,
        title,
        createdBy: interaction.user.id,
      });

      const embed = createGameEmbed({
        title: '✅ Custom Command Saved',
        description: [
          `Saved **/${created.name}** — trigger anytime with \`/customcmd run name:${created.name}\`!`,
          '',
          created.title ? `**Title:** ${created.title}` : null,
          `**Preview:**\n${created.response.slice(0, 600)}`,
        ].filter(Boolean).join('\n'),
        color: 0x10B981,
        footer: `${interaction.guild.name} • Custom Commands`,
      });

      return await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    }

    if (sub === 'delete') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return await replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message: 'You need **Manage Server** permission to delete custom commands.',
        });
      }

      const rawName = interaction.options.getString('name', true);
      const normalized = normalizeCustomCommandName(rawName);
      const deleted = await deleteCustomCommand(client, guildId, normalized);

      if (!deleted) {
        return await replyUserError(interaction, {
          type: ErrorTypes.USER_INPUT,
          message: `No custom command named \`${normalized || rawName}\` exists in this server.`,
        });
      }

      const embed = createGameEmbed({
        title: '🗑️ Custom Command Deleted',
        description: `Removed \`${normalized}\` from **${interaction.guild.name}**.`,
        color: 0xEF4444,
      });
      return await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    }

    if (sub === 'list') {
      const cmds = await listCustomCommands(client, guildId);
      if (cmds.length === 0) {
        const emptyEmbed = createGameEmbed({
          title: `🏷️ Custom Commands — ${interaction.guild.name}`,
          description: 'No custom commands have been created yet.\n\nAdmins can create one anytime with `/customcmd create`!',
          color: 0x06B6D4,
        });
        return await InteractionHelper.safeEditReply(interaction, { embeds: [emptyEmbed] });
      }

      const lines = cmds.slice(0, 25).map((c) => {
        const preview = c.response.replace(/\s+/g, ' ').slice(0, 55);
        return `• **\`${c.name}\`** *(${Number(c.uses || 0)} uses)* — ${preview}${c.response.length > 55 ? '…' : ''}`;
      });

      const listEmbed = createGameEmbed({
        title: `🏷️ Custom Commands (${cmds.length}) — ${interaction.guild.name}`,
        description: [
          'Trigger any tag with `/customcmd run name:<tag>`:',
          '',
          ...lines,
        ].join('\n'),
        color: 0x06B6D4,
        footer: cmds.length > 25 ? `Showing first 25 of ${cmds.length} commands` : 'Fallen Angel • Custom Commands',
      });
      return await InteractionHelper.safeEditReply(interaction, { embeds: [listEmbed] });
    }

    if (sub === 'run') {
      const rawName = interaction.options.getString('name', true);
      const cmd = await getCustomCommand(client, guildId, rawName);

      if (!cmd) {
        return await replyUserError(interaction, {
          type: ErrorTypes.USER_INPUT,
          message: `Could not find a custom command named \`${rawName}\`. Run \`/customcmd list\` to see available tags.`,
        });
      }

      await recordCustomCommandUse(client, guildId, cmd.name);

      const embed = createGameEmbed({
        title: cmd.title || `🏷️ ${cmd.name}`,
        description: renderCustomResponse(cmd.response, interaction),
        color: 0x8B5CF6,
        footer: `Requested by ${interaction.user.username} • Tag: ${cmd.name}`,
      });

      return await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    }

    return await InteractionHelper.safeEditReply(interaction, {
      content: 'Unknown subcommand.',
      flags: MessageFlags.Ephemeral,
    });
  },
};
