import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type ButtonInteraction } from 'discord.js';
import { embed, fmt, CURRENCY } from '../theme.js';
import * as eco from '../services/economy.js';
import * as casino from '../services/casino.js';
import { ODDS_TEXT, SLOT_SYMBOLS, cardLabel, handValue, type BjState, type RouletteBet } from '../casino/logic.js';
import { getSettings } from '../config/settings.js';
import { prisma } from '../db.js';
import { UserError } from '../utils/errors.js';
import { type Module, type Ctx, requireAdmin, ephemeral } from './util.js';

const amountOpt = (o: any, name = 'amount') => o.setName(name).setDescription('Amount in Shards').setRequired(true).setMinValue(1).setMaxValue(1_000_000_000);

export const economy: Module = {
  name: 'economy',
  build: (g) => g.setName('economy').setDescription('UNHEALING SHARDS economy (virtual, no cash value)')
    .addSubcommand((c) => c.setName('balance').setDescription('Show a balance').addUserOption((o) => o.setName('user').setDescription('Member')))
    .addSubcommand((c) => c.setName('daily').setDescription('Claim your daily reward'))
    .addSubcommand((c) => c.setName('work').setDescription('Work for Shards'))
    .addSubcommand((c) => c.setName('pay').setDescription('Send Shards to a member').addUserOption((o) => o.setName('user').setDescription('Recipient').setRequired(true)).addIntegerOption((o) => amountOpt(o)))
    .addSubcommand((c) => c.setName('leaderboard').setDescription('Richest members'))
    .addSubcommand((c) => c.setName('history').setDescription('Your recent transactions'))
    .addSubcommand((c) => c.setName('admin').setDescription('Adjust a balance (administrators)')
      .addStringOption((o) => o.setName('action').setDescription('Action').setRequired(true).addChoices({ name: 'grant', value: 'grant' }, { name: 'remove', value: 'remove' }, { name: 'set', value: 'set' }))
      .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
      .addIntegerOption((o) => o.setName('amount').setDescription('Amount').setRequired(true).setMinValue(0).setMaxValue(1_000_000_000))),
  handlers: {
    async balance(i) {
      const u = i.options.getUser('user') ?? i.user;
      if (u.bot) throw new UserError('Bots have no wallet.');
      const w = await eco.getWallet(i.guildId, u.id);
      await i.reply({ embeds: [embed('Wallet', `${u}\n**${fmt(w.balance)}** ${CURRENCY}`)], flags: ephemeral });
    },
    async daily(i) { const r = await eco.claimDaily(i.guildId, i.user.id); await i.reply({ embeds: [embed('Daily reward', `+**${fmt(r.amount)}** ${CURRENCY}\nBalance: **${fmt(r.balance)}**`)] }); },
    async work(i) { const r = await eco.claimWork(i.guildId, i.user.id); await i.reply({ embeds: [embed('Work', `You earned **${fmt(r.amount)}** ${CURRENCY}.\nBalance: **${fmt(r.balance)}**`)] }); },
    async pay(i) {
      const to = i.options.getUser('user', true);
      if (to.bot) throw new UserError('You cannot pay bots.');
      const r = await eco.transfer(i.guildId, i.user.id, to.id, i.options.getInteger('amount', true));
      await i.reply({ embeds: [embed('Transfer', `${i.user} paid ${to} **${fmt(r.amount)}** ${CURRENCY}.`)], allowedMentions: { users: [to.id] } });
    },
    async leaderboard(i) {
      const rows = await eco.leaderboard(i.guildId);
      await i.reply({ embeds: [embed(`${CURRENCY} leaderboard`, rows.length ? rows.map((r, n) => `**${n + 1}.** <@${r.userId}> — ${fmt(r.balance)}`).join('\n') : 'Nobody yet.')], allowedMentions: { parse: [] } });
    },
    async history(i) {
      const rows = await eco.history(i.guildId, i.user.id);
      await i.reply({ embeds: [embed('Transactions', rows.length ? rows.map((r) => `<t:${Math.floor(r.createdAt.getTime() / 1000)}:R> ${r.type} **${r.amount >= 0n ? '+' : ''}${fmt(r.amount)}** → ${fmt(r.balance)}`).join('\n') : 'None yet.')], flags: ephemeral });
    },
    async admin(i) {
      requireAdmin(i);
      const u = i.options.getUser('user', true);
      if (u.bot) throw new UserError('Bots have no wallet.');
      const bal = await eco.adminAdjust(i.guildId, u.id, i.options.getString('action', true) as 'grant', i.options.getInteger('amount', true), i.user.id);
      await i.reply({ embeds: [embed('Economy admin', `${u} now has **${fmt(bal)}** ${CURRENCY}.`)], flags: ephemeral });
    },
  },
};

// ------------------------------ casino ------------------------------

const wagerOpt = (o: any) => o.setName('wager').setDescription('Shards to wager').setRequired(true).setMinValue(1).setMaxValue(1_000_000_000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const result = (title: string, body: string, net: bigint) => embed(title, body, net > 0n ? 'ok' : net === 0n ? 'base' : 'danger');
const netLine = (net: bigint, balance: bigint) => `${net > 0n ? 'Won' : net === 0n ? 'Push' : 'Lost'} **${fmt(net < 0n ? -net : net)}** ${CURRENCY} · Balance **${fmt(balance)}**`;

export function bjEmbed(state: BjState, wager: bigint, finished?: { result: string; payout: bigint }) {
  const p = handValue(state.player).total, d = handValue(state.dealer).total;
  const dealerShown = finished ? state.dealer.map(cardLabel).join(' ') + ` (${d})` : `${cardLabel(state.dealer[0]!)} ??`;
  const e = embed('Blackjack', undefined, finished ? (finished.payout > wager ? 'ok' : finished.payout === wager ? 'base' : 'danger') : 'base')
    .addFields({ name: `You (${p})`, value: state.player.map(cardLabel).join(' ') }, { name: 'Dealer', value: dealerShown }, { name: 'Wager', value: `${fmt(wager)} ${CURRENCY}`, inline: true });
  if (finished) e.addFields({ name: 'Result', value: `${finished.result.toUpperCase()} · returned ${fmt(finished.payout)}`, inline: true });
  else e.setDescription('Hit or stand. Dealer stands on 17. Game expires in 3 minutes (auto-stand).');
  return e;
}
export const bjRow = (id: string, disabled = false) => new ActionRowBuilder<ButtonBuilder>().addComponents(
  new ButtonBuilder().setCustomId(`bj:hit:${id}`).setLabel('Hit').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
  new ButtonBuilder().setCustomId(`bj:stand:${id}`).setLabel('Stand').setStyle(ButtonStyle.Secondary).setDisabled(disabled));

export async function handleBlackjackButton(i: ButtonInteraction) {
  const [, action, id] = i.customId.split(':') as [string, 'hit' | 'stand', string];
  const v = await casino.blackjackAct(id, i.user.id, action);
  const fin = v.status === 'SETTLED' ? { result: v.result!, payout: v.payout! } : undefined;
  await i.update({ embeds: [bjEmbed(v.state, v.wager, fin)], components: [bjRow(id, !!fin)] });
}

export const casinoModule: Module = {
  name: 'casino',
  build: (g) => g.setName('casino').setDescription('Virtual casino (entertainment only, free Shards)')
    .addSubcommand((c) => c.setName('coinflip').setDescription('Flip a coin').addIntegerOption(wagerOpt)
      .addStringOption((o) => o.setName('side').setDescription('Your call').setRequired(true).addChoices({ name: 'heads', value: 'heads' }, { name: 'tails', value: 'tails' })))
    .addSubcommand((c) => c.setName('slots').setDescription('Spin the slot machine').addIntegerOption(wagerOpt))
    .addSubcommand((c) => c.setName('roulette').setDescription('European roulette').addIntegerOption(wagerOpt)
      .addStringOption((o) => o.setName('bet').setDescription('red, black, odd, even or a number 0-36').setRequired(true).setMaxLength(5)))
    .addSubcommand((c) => c.setName('blackjack').setDescription('Play blackjack against the dealer').addIntegerOption(wagerOpt))
    .addSubcommand((c) => c.setName('odds').setDescription('Published odds and payouts'))
    .addSubcommand((c) => c.setName('history').setDescription('Your recent games'))
    .addSubcommand((c) => c.setName('break').setDescription('Take a voluntary gambling break')
      .addIntegerOption((o) => o.setName('hours').setDescription('Hours (1-720)').setRequired(true).setMinValue(1).setMaxValue(720))),
  handlers: {
    async coinflip(i) {
      await i.deferReply();
      const r = await casino.playCoinflip(i.guildId, i.user.id, BigInt(i.options.getInteger('wager', true)), i.options.getString('side', true) as 'heads');
      await i.editReply({ embeds: [result('Coinflip', `The coin landed on **${r.result}**.\n${netLine(r.net, r.balance)}`, r.net)] });
    },
    async slots(i) {
      await i.deferReply();
      const r = await casino.playSlots(i.guildId, i.user.id, BigInt(i.options.getInteger('wager', true))); // outcome is committed before the animation
      const spin = () => SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];
      for (let f = 0; f < 3; f++) {
        const shown = [f >= 1 ? r.symbols[0] : spin(), f >= 2 ? r.symbols[1] : spin(), spin()];
        await i.editReply({ embeds: [embed('Slots', `\`[ ${shown.join(' | ')} ]\`\nSpinning...`)] });
        await sleep(700);
      }
      await i.editReply({ embeds: [result('Slots', `\`[ ${r.symbols.join(' | ')} ]\`\n${netLine(r.net, r.balance)}`, r.net)] });
    },
    async roulette(i) {
      const raw = i.options.getString('bet', true).trim().toLowerCase();
      let bet: RouletteBet;
      if (['red', 'black', 'odd', 'even'].includes(raw)) bet = { kind: raw as 'red' };
      else if (/^\d{1,2}$/.test(raw) && Number(raw) <= 36) bet = { kind: 'number', number: Number(raw) };
      else throw new UserError('Bet must be red, black, odd, even or a number from 0 to 36.');
      await i.deferReply();
      const r = await casino.playRoulette(i.guildId, i.user.id, BigInt(i.options.getInteger('wager', true)), bet);
      await i.editReply({ embeds: [result('Roulette', `The ball landed on **${r.number} ${r.color}**.\n${netLine(r.net, r.balance)}`, r.net)] });
    },
    async blackjack(i) {
      await i.deferReply();
      const v = await casino.startBlackjack(i.guildId, i.user.id, BigInt(i.options.getInteger('wager', true)));
      const fin = v.status === 'SETTLED' ? { result: v.result!, payout: v.payout! } : undefined;
      const msg = await i.editReply({ embeds: [bjEmbed(v.state, v.wager, fin)], components: fin ? [] : [bjRow(v.id)] });
      await prisma.casinoGame.update({ where: { id: v.id }, data: { channelId: msg.channelId, messageId: msg.id } });
    },
    async odds(i) {
      const c = (await getSettings(i.guildId)).casino;
      await i.reply({ embeds: [embed('Casino odds', `${ODDS_TEXT}\n\nBets: ${c.minBet}-${c.maxBet} ${CURRENCY} · daily wager limit ${fmt(c.dailyWagerLimit)} · ${c.cooldownSec}s cooldown.\nNeed a pause? \`/unhealing casino break\`.`)], flags: ephemeral });
    },
    async history(i) {
      const rows = await casino.casinoHistory(i.guildId, i.user.id);
      await i.reply({ embeds: [embed('Game history', rows.length ? rows.map((r) => `<t:${Math.floor(r.createdAt.getTime() / 1000)}:R> ${r.game} · wager ${fmt(r.wager)} · returned ${fmt(r.payout)}${r.status === 'ACTIVE' ? ' (in progress)' : ''}`).join('\n') : 'No games yet.')], flags: ephemeral });
    },
    async break(i) {
      const until = await casino.takeBreak(i.guildId, i.user.id, i.options.getInteger('hours', true));
      await i.reply({ embeds: [embed('Gambling break', `Casino games are disabled for you until <t:${Math.floor(until.getTime() / 1000)}:f>. This cannot be shortened.`)], flags: ephemeral });
    },
  },
};
