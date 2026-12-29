import { ActionRowBuilder, ButtonBuilder, EmbedBuilder } from 'discord.js';
import { getColor } from '../../../config/bot.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { logger } from '../../../utils/logger.js';

/**
 * Build an EmbedBuilder that matches botConfig colors while preserving game emojis
 * (e.g. board discs, Wordle tiles, card suits) by bypassing EmbedBuilder prototype text sanitization.
 */
export function createGameEmbed({
  title = '',
  description = '',
  color = 'primary',
  fields = [],
  footer = null,
  thumbnail = null,
  image = null,
} = {}) {
  const data = {
    color: typeof color === 'number' ? color : (getColor(color) ?? 0x336699),
  };

  if (title) {
    data.title = String(title).slice(0, 256);
  }
  if (description) {
    data.description = String(description).slice(0, 4096);
  }
  if (Array.isArray(fields) && fields.length > 0) {
    data.fields = fields
      .filter((field) => field && field.name && field.value)
      .slice(0, 25)
      .map((field) => ({
        name: String(field.name).slice(0, 256),
        value: String(field.value).slice(0, 1024),
        inline: Boolean(field.inline),
      }));
  }
  if (footer) {
    const footerText = typeof footer === 'string' ? footer : footer.text;
    if (footerText) {
      data.footer = { text: String(footerText).slice(0, 2048) };
    }
  }
  if (thumbnail) {
    data.thumbnail = typeof thumbnail === 'string' ? { url: thumbnail } : thumbnail;
  }
  if (image) {
    data.image = typeof image === 'string' ? { url: image } : image;
  }

  const embed = new EmbedBuilder();
  embed.data = data;
  return embed;
}

/**
 * Return cloned ActionRowBuilders with every button component disabled.
 */
export function disableRows(rows = []) {
  return rows.map((row) => {
    const builder = ActionRowBuilder.from(row);
    const disabled = builder.components.map((component) =>
      ButtonBuilder.from(component).setDisabled(true),
    );
    return new ActionRowBuilder().addComponents(disabled);
  });
}

/**
 * Reply (or editReply if already deferred) with the initial game message,
 * returning the sent Message instance for component collectors.
 */
export async function sendInitialGameMessage(interaction, payload) {
  try {
    let message;
    if (interaction.deferred || interaction.replied) {
      message = await interaction.editReply(payload);
    } else {
      message = await interaction.reply({ ...payload, fetchReply: true });
    }

    if (message?.createMessageComponentCollector) {
      return message;
    }
    if (typeof interaction.fetchReply === 'function') {
      return await interaction.fetchReply().catch(() => null);
    }
    return message || null;
  } catch (error) {
    logger.warn('Failed to send initial game message:', error?.message || error);
    return null;
  }
}

/**
 * Safely edit the game message on timeout/cleanup without throwing on expired tokens or deleted messages.
 */
export async function safeCleanupEdit(message, interaction, payload) {
  try {
    if (message?.editable) {
      await message.edit(payload);
      return;
    }
    if (InteractionHelper.isInteractionValid(interaction)) {
      await InteractionHelper.safeEditReply(interaction, payload);
    }
  } catch (error) {
    logger.debug('Game cleanup edit skipped:', error?.message || error);
  }
}
