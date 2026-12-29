import { SlashCommandBuilder } from 'discord.js';
import { successEmbed, warningEmbed } from '../../utils/embeds.js';
import { getEconomyData, incrementEconomyStat, setEconomyData } from '../../utils/economy.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const EMBED_DESCRIPTION_LIMIT = 4096;

export default {
  data: new SlashCommandBuilder()
    .setName('fight')
    .setDescription('Starts a simulated 1v1 text-based battle.')
    .addUserOption((option) =>
      option.setName('opponent').setDescription('The user to fight.').setRequired(true),
    ),
  category: 'Fun',

  async execute(interaction, config, client) {
    await InteractionHelper.safeDefer(interaction);

    const challenger = interaction.user;
    const opponent = interaction.options.getUser('opponent');

    if (challenger.id === opponent.id) {
      const embed = warningEmbed(
        'Invalid Challenge',
        `**${challenger.username}**, you can't fight yourself! That's a draw before it even starts.`,
      );
      return await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    }

    if (opponent.bot) {
      const embed = warningEmbed(
        'Invalid Opponent',
        "You can't fight bots! Challenge a real person instead.",
      );
      return await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    }

    const winner = rand(0, 1) === 0 ? challenger : opponent;
    const loser = winner.id === challenger.id ? opponent : challenger;
    const rounds = rand(3, 7);
    const damage = rand(10, 50);

    const log = [
      `**${challenger.username}** challenges **${opponent.username}** to a duel! (Best of ${rounds} rounds)`,
    ];

    for (let i = 1; i <= rounds; i++) {
      const attacker = rand(0, 1) === 0 ? challenger : opponent;
      const target = attacker.id === challenger.id ? opponent : challenger;
      const action = [
        'throws a wild punch',
        'lands a critical hit',
        'uses a weak spell',
        'parries and counterattacks',
      ][rand(0, 3)];
      log.push(`\n**Round ${i}:** ${attacker.username} ${action} on ${target.username} for ${rand(1, damage)} damage!`);
    }

    let winnerRecordText = '';
    if (interaction.guildId && client?.db) {
      try {
        const [winnerData, loserData] = await Promise.all([
          getEconomyData(client, interaction.guildId, winner.id),
          getEconomyData(client, interaction.guildId, loser.id),
        ]);
        incrementEconomyStat(winnerData, 'duelWins', 1);
        incrementEconomyStat(loserData, 'duelLosses', 1);
        await Promise.all([
          setEconomyData(client, interaction.guildId, winner.id, winnerData),
          setEconomyData(client, interaction.guildId, loser.id, loserData),
        ]);
        winnerRecordText = `\n**${winner.username}'s Duel Record:** ${winnerData.stats?.duelWins || 1}W / ${winnerData.stats?.duelLosses || 0}L`;
      } catch (err) {
        logger.debug('Could not persist duel stats:', err?.message || err);
      }
    }

    const outcomeText = log.join('\n');
    const winnerText = `**${winner.username}** has defeated ${loser.username} and claims the victory!${winnerRecordText}`;
    const fullDescription = `${outcomeText}\n\n${winnerText}`;

    const description =
      fullDescription.length <= EMBED_DESCRIPTION_LIMIT
        ? fullDescription
        : `${fullDescription.slice(0, EMBED_DESCRIPTION_LIMIT - 15)}\n\n...`;

    const embed = successEmbed('Duel Complete', description);

    await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    logger.debug(`Fight command executed between ${challenger.id} and ${opponent.id} in guild ${interaction.guildId}`);
  },
};