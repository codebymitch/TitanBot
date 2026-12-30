import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { createGameEmbed } from '../Fun/modules/gameUtils.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import { isBotOwner } from '../../config/bot.js';

export const EMOJI_PAGE_SIZE = 15;

export async function getApplicationEmojiList(client, { forceFetch = false } = {}) {
  const manager = client?.application?.emojis;
  if (!manager) return [];

  if (forceFetch || manager.cache.size === 0) {
    await manager.fetch().catch(() => null);
  }

  return [...manager.cache.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function formatApplicationEmojiTag(emoji) {
  if (!emoji?.id || !emoji?.name) return '';
  return emoji.animated ? `<a:${emoji.name}:${emoji.id}>` : `<:${emoji.name}:${emoji.id}>`;
}

export function getGuildEmojiLimit(guild) {
  const tier = guild?.premiumTier ?? 0;
  if (tier >= 3) return 250;
  if (tier === 2) return 150;
  if (tier === 1) return 100;
  return 50;
}

export function buildEmojiGalleryPayload(emojis, page = 0, ownerUserId = null, canInstall = false) {
  const total = emojis.length;
  const totalPages = Math.max(1, Math.ceil(total / EMOJI_PAGE_SIZE));
  const safePage = Math.min(Math.max(Number(page) || 0, 0), totalPages - 1);
  const start = safePage * EMOJI_PAGE_SIZE;
  const slice = emojis.slice(start, start + EMOJI_PAGE_SIZE);

  const lines = slice.length > 0
    ? slice.map((emoji) => {
        const tag = formatApplicationEmojiTag(emoji);
        const typeLabel = emoji.animated ? 'Animated' : 'Static';
        return `${tag}  **\`:${emoji.name}:\`** · *${typeLabel}*`;
      })
    : ['*No Application Emojis have been uploaded yet.*'];

  const embed = createGameEmbed({
    title: `✨ Fallen Angel Emoji Pack (${total})`,
    description: [
      'Use `/emojis send` to post any emoji in chat (no Nitro required), or install a page directly into your server!',
      '',
      ...lines,
    ].join('\n'),
    color: 0x8B5CF6,
    footer: `Page ${safePage + 1} / ${totalPages} • ${total} Application Emoji(s)`,
  });

  const uid = ownerUserId || '0';
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`emojis_prev:${uid}:${safePage}`)
      .setLabel('◀')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(safePage <= 0),
    new ButtonBuilder()
      .setCustomId(`emojis_next:${uid}:${safePage}`)
      .setLabel('▶')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(safePage >= totalPages - 1),
    new ButtonBuilder()
      .setCustomId(`emojis_install:${uid}:${safePage}`)
      .setLabel('Add Page Emojis to Server')
      .setEmoji('📥')
      .setStyle(ButtonStyle.Success)
      .setDisabled(!canInstall || slice.length === 0),
  );

  return { embeds: [embed], components: [row], safePage, totalPages };
}

export default {
  category: 'Utility',
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('emojis')
    .setDescription('Browse, send, or install Fallen Angel Application Emojis')
    .addSubcommand((sub) =>
      sub
        .setName('browse')
        .setDescription('Browse Fallen Angel custom Application Emojis and install them to your server')
        .addIntegerOption((opt) =>
          opt
            .setName('page')
            .setDescription('Starting page number')
            .setMinValue(1)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('send')
        .setDescription('Send any Fallen Angel static or animated emoji in chat (no Nitro required!)')
        .addStringOption((opt) =>
          opt
            .setName('emoji')
            .setDescription('Search and pick an emoji')
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('add-app')
        .setDescription('Bot Owner ONLY — Upload a new emoji to Fallen Angel Application Emojis')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Emoji name (2-32 chars, letters/numbers/_)')
            .setRequired(true)
            .setMinLength(2)
            .setMaxLength(32),
        )
        .addAttachmentOption((opt) =>
          opt
            .setName('image')
            .setDescription('Image or GIF file to upload')
            .setRequired(false),
        )
        .addStringOption((opt) =>
          opt
            .setName('url')
            .setDescription('Direct image/GIF URL (if not attaching a file)')
            .setRequired(false),
        ),
    ),

  async autocomplete(interaction, client) {
    const focused = String(interaction.options.getFocused() || '').trim().toLowerCase();
    const emojis = await getApplicationEmojiList(client);
    const filtered = emojis
      .filter((e) => !focused || e.name.toLowerCase().includes(focused))
      .slice(0, 25)
      .map((e) => ({
        name: `${e.animated ? '🎞️' : '✨'} :${e.name}:`.slice(0, 100),
        value: e.id,
      }));
    await interaction.respond(filtered).catch(() => {});
  },

  async execute(interaction, _config, client) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'browse') {
      const pageArg = (interaction.options.getInteger('page') || 1) - 1;
      const emojis = await getApplicationEmojiList(client, { forceFetch: true });
      const canInstall = Boolean(
        interaction.guild &&
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuildExpressions),
      );

      const payload = buildEmojiGalleryPayload(emojis, pageArg, interaction.user.id, canInstall);
      return await InteractionHelper.safeEditReply(interaction, {
        embeds: payload.embeds,
        components: payload.components,
      });
    }

    if (sub === 'send') {
      const query = String(interaction.options.getString('emoji', true)).trim();
      const emojis = await getApplicationEmojiList(client);
      const match =
        emojis.find((e) => e.id === query) ||
        emojis.find((e) => e.name.toLowerCase() === query.toLowerCase()) ||
        emojis.find((e) => e.name.toLowerCase().includes(query.toLowerCase()));

      if (!match) {
        return await replyUserError(interaction, {
          type: ErrorTypes.USER_INPUT,
          message: `Could not find an Application Emoji matching \`${query}\`. Pick one from autocomplete or run \`/emojis browse\`.`,
        });
      }

      const tag = formatApplicationEmojiTag(match);
      return await InteractionHelper.safeEditReply(interaction, {
        content: tag,
      });
    }

    if (sub === 'add-app') {
      if (!isBotOwner(interaction.user.id)) {
        return await replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message: 'Only Bot Owners configured in `OWNER_IDS` can upload new Application Emojis.',
        });
      }

      const rawName = interaction.options.getString('name', true).trim();
      const cleanName = rawName.replace(/[^a-zA-Z0-9_]/g, '_');
      if (!/^[a-zA-Z0-9_]{2,32}$/.test(cleanName)) {
        return await replyUserError(interaction, {
          type: ErrorTypes.VALIDATION,
          message: 'Emoji name must be 2–32 characters using only letters, numbers, and underscores (`_`).',
        });
      }

      const attachment = interaction.options.getAttachment('image');
      const urlInput = interaction.options.getString('url')?.trim();
      const sourceUrl = attachment?.url || urlInput;

      if (!sourceUrl) {
        return await replyUserError(interaction, {
          type: ErrorTypes.VALIDATION,
          message: 'Please attach an `image` file or provide a direct `url` to upload.',
        });
      }

      try {
        const parsed = new URL(sourceUrl);
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          throw new Error('Invalid protocol');
        }
      } catch {
        return await replyUserError(interaction, {
          type: ErrorTypes.VALIDATION,
          message: 'Image URL must start with `http://` or `https://`.',
        });
      }

      const created = await client.application.emojis.create({
        attachment: sourceUrl,
        name: cleanName,
      });

      const allEmojis = await getApplicationEmojiList(client, { forceFetch: true });
      const tag = formatApplicationEmojiTag(created);
      const embed = createGameEmbed({
        title: '✅ Application Emoji Uploaded',
        description: [
          `Uploaded ${tag} (\`:${created.name}:\`) to **Fallen Angel**'s Application Emojis!`,
          '',
          `• **Total Application Emojis:** **${allEmojis.length} / 2,000**`,
          '• Available immediately across all servers via `/emojis send` and `/emojis browse`.',
        ].join('\n'),
        color: 0x10B981,
      });

      return await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    }

    return await InteractionHelper.safeEditReply(interaction, {
      content: 'Unknown subcommand.',
      flags: MessageFlags.Ephemeral,
    });
  },
};
