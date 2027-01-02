import { SlashCommandBuilder } from 'discord.js';
import { successEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { TitanBotError, ErrorTypes } from '../../utils/errorHandler.js';

import { InteractionHelper } from '../../utils/interactionHelper.js';
export default {
    data: new SlashCommandBuilder()
    .setName("roll")
    .setDescription("Rolls dice using standard notation (e.g., 2d20, 1d6 + 5).")
    .addStringOption((option) =>
      option
        .setName("notation")
        .setDescription("Choose dice notation (e.g. 2d6, 1d20, 1d100)")
        .setRequired(true)
        .setMaxLength(50)
        .setAutocomplete(true),
    ),
  category: 'Fun',

  async autocomplete(interaction) {
    const focused = String(interaction.options.getFocused() || '').trim().toLowerCase();
    const presets = [
      { name: '🎲 1d6 — Classic 6-sided die', value: '1d6' },
      { name: '🎲 2d6 — Two 6-sided dice', value: '2d6' },
      { name: '⚔️ 1d20 — D20 check', value: '1d20' },
      { name: '⚔️ 2d20 — Advantage / Disadvantage', value: '2d20' },
      { name: '💯 1d100 — Percentile roll', value: '1d100' },
      { name: '🧙 3d6+2 — Stat roll with +2 modifier', value: '3d6+2' },
      { name: '🔥 4d6 — Four 6-sided dice', value: '4d6' },
      { name: '🪙 1d2 — Coin flip roll', value: '1d2' },
    ];
    const filtered = presets.filter(
      (p) => !focused || p.name.toLowerCase().includes(focused) || p.value.includes(focused),
    );
    if (focused && !filtered.some((p) => p.value === focused)) {
      filtered.unshift({ name: `🎲 Custom: ${focused}`.slice(0, 100), value: focused });
    }
    await interaction.respond(filtered.slice(0, 25)).catch(() => {});
  },

  async execute(interaction, config, client) {
    await InteractionHelper.safeDefer(interaction);

    const notation = interaction.options
      .getString("notation")
      .toLowerCase()
      .replace(/\s/g, "");

    const match = notation.match(/^(\d*)d(\d+)([\+\-]\d+)?$/);

    if (!match) {
      throw new TitanBotError(
        `Invalid dice notation: ${notation}`,
        ErrorTypes.USER_INPUT,
        'Invalid notation. Use format like `1d20` or `3d6+5`.'
      );
    }

    const numDice = parseInt(match[1] || "1", 10);
    const numSides = parseInt(match[2], 10);
    const modifier = parseInt(match[3] || "0", 10);

    if (numDice < 1 || numDice > 20) {
      throw new TitanBotError(
        `Too many dice requested: ${numDice}`,
        ErrorTypes.VALIDATION,
        'Please keep the number of dice between 1 and 20.'
      );
    }

    if (numSides < 1 || numSides > 1000) {
      throw new TitanBotError(
        `Invalid number of sides: ${numSides}`,
        ErrorTypes.VALIDATION,
        'Please keep the number of sides between 1 and 1000.'
      );
    }

    let rolls = [];
    let totalRoll = 0;

    for (let i = 0; i < numDice; i++) {
      const roll = Math.floor(Math.random() * numSides) + 1;
      rolls.push(roll);
      totalRoll += roll;
    }

    const finalTotal = totalRoll + modifier;

    const resultsDetail =
      numDice > 1 ? `**Rolls:** ${rolls.join(" + ")}\n` : "";
    const modifierText = modifier !== 0 ? `+ (${modifier})` : "";

    const embed = successEmbed(
      `🎲 Rolling ${numDice}d${numSides}${modifier !== 0 ? match[3] : ""}`,
      `${resultsDetail}**Total Roll:** ${totalRoll}${modifierText} = **${finalTotal}**`,
    );

    await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    logger.debug(`Roll command executed by user ${interaction.user.id} with notation ${notation} in guild ${interaction.guildId}`);
  },
};