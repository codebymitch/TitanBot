import type { GuildTextBasedChannel } from 'discord.js';
import { embed } from '../theme.js';
import { prisma } from '../db.js';
import * as m from '../services/moderation.js';
import { UserError } from '../utils/errors.js';
import { type Module, type Ctx, requirePerm, requireBotPerm, P, ephemeral } from './util.js';

const reasonOpt = (o: any) => o.setName('reason').setDescription('Reason').setMaxLength(400);
const target = async (i: Ctx) => {
  const u = i.options.getUser('user', true);
  const mem = await i.guild.members.fetch(u.id).catch(() => null);
  if (!mem) throw new UserError('That user is not in this server.');
  return mem;
};
const done = (i: Ctx, c: { caseNumber: number }, text: string) =>
  i.reply({ embeds: [embed(`Case #${c.caseNumber}`, text)], flags: ephemeral });

export const mod: Module = {
  name: 'mod',
  build: (g) => g.setName('mod').setDescription('Moderation')
    .addSubcommand((c) => c.setName('ban').setDescription('Ban a user').addUserOption((o) => o.setName('user').setDescription('User').setRequired(true)).addStringOption(reasonOpt)
      .addIntegerOption((o) => o.setName('delete_days').setDescription('Days of messages to delete').setMinValue(0).setMaxValue(7)))
    .addSubcommand((c) => c.setName('unban').setDescription('Unban a user ID').addStringOption((o) => o.setName('user_id').setDescription('User ID').setRequired(true)).addStringOption(reasonOpt))
    .addSubcommand((c) => c.setName('kick').setDescription('Kick a member').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)).addStringOption(reasonOpt))
    .addSubcommand((c) => c.setName('timeout').setDescription('Timeout a member').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
      .addIntegerOption((o) => o.setName('minutes').setDescription('Minutes').setRequired(true).setMinValue(1).setMaxValue(40320)).addStringOption(reasonOpt))
    .addSubcommand((c) => c.setName('untimeout').setDescription('Remove a timeout').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)).addStringOption(reasonOpt))
    .addSubcommand((c) => c.setName('warn').setDescription('Warn a member').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)).addStringOption(reasonOpt))
    .addSubcommand((c) => c.setName('warnings').setDescription('Warning history').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)))
    .addSubcommand((c) => c.setName('clearwarnings').setDescription('Clear active warnings').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)))
    .addSubcommand((c) => c.setName('purge').setDescription('Delete recent messages').addIntegerOption((o) => o.setName('amount').setDescription('1-100').setRequired(true).setMinValue(1).setMaxValue(100)).addUserOption((o) => o.setName('user').setDescription('Only this user')))
    .addSubcommand((c) => c.setName('slowmode').setDescription('Set channel slowmode').addIntegerOption((o) => o.setName('seconds').setDescription('0 disables').setRequired(true).setMinValue(0).setMaxValue(21600)))
    .addSubcommand((c) => c.setName('cases').setDescription('Moderation log for a user').addUserOption((o) => o.setName('user').setDescription('User').setRequired(true))),
  handlers: {
    async ban(i) {
      requirePerm(i, P.BanMembers); requireBotPerm(i, P.BanMembers, 'ban members');
      await i.deferReply({ flags: ephemeral });
      const c = await m.ban(i.guild, i.member, i.options.getUser('user', true), i.options.getString('reason'), i.options.getInteger('delete_days') ?? 0);
      await i.editReply({ embeds: [embed(`Case #${c.caseNumber}`, 'User banned.')] });
    },
    async unban(i) {
      requirePerm(i, P.BanMembers); requireBotPerm(i, P.BanMembers, 'unban members');
      const id = i.options.getString('user_id', true).trim();
      if (!/^\d{15,25}$/.test(id)) throw new UserError('That is not a valid user ID.');
      await done(i, await m.unban(i.guild, i.member, id, i.options.getString('reason')), `<@${id}> unbanned.`);
    },
    async kick(i) { requirePerm(i, P.KickMembers); requireBotPerm(i, P.KickMembers, 'kick members'); await done(i, await m.kick(i.guild, i.member, await target(i), i.options.getString('reason')), 'Member kicked.'); },
    async timeout(i) { requirePerm(i, P.ModerateMembers); requireBotPerm(i, P.ModerateMembers, 'timeout members'); await done(i, await m.timeout(i.guild, i.member, await target(i), i.options.getInteger('minutes', true), i.options.getString('reason')), 'Member timed out.'); },
    async untimeout(i) { requirePerm(i, P.ModerateMembers); requireBotPerm(i, P.ModerateMembers, 'timeout members'); await done(i, await m.untimeout(i.guild, i.member, await target(i), i.options.getString('reason')), 'Timeout removed.'); },
    async warn(i) {
      requirePerm(i, P.ModerateMembers);
      const r = await m.warn(i.guild, i.member, await target(i), i.options.getString('reason'));
      await done(i, r.case, `Warned. Active warnings: **${r.count}**${r.penalty ? `\nAutomatic penalty applied: **${r.penalty}**` : ''}`);
    },
    async warnings(i) {
      requirePerm(i, P.ModerateMembers);
      const u = i.options.getUser('user', true);
      const rows = await m.warningHistory(i.guildId, u.id);
      const e = embed(`Warnings · ${u.username}`, rows.length ? undefined : 'No warnings.');
      for (const r of rows) e.addFields({ name: `#${r.caseNumber}${r.active ? '' : ' (cleared)'}`, value: `${r.reason}\nby <@${r.moderatorId}> · <t:${Math.floor(r.createdAt.getTime() / 1000)}:R>` });
      await i.reply({ embeds: [e], flags: ephemeral });
    },
    async clearwarnings(i) {
      requirePerm(i, P.ModerateMembers);
      const u = i.options.getUser('user', true);
      const r = await m.clearWarnings(i.guildId, u.id);
      await i.reply({ embeds: [embed('Warnings', `Cleared ${r.count} warnings for ${u}.`)], flags: ephemeral });
    },
    async purge(i) {
      requirePerm(i, P.ManageMessages); requireBotPerm(i, P.ManageMessages, 'manage messages');
      await i.deferReply({ flags: ephemeral });
      const n = await m.purge(i.guild, i.member, i.channel as GuildTextBasedChannel, i.options.getInteger('amount', true), i.options.getUser('user'));
      await i.editReply({ embeds: [embed('Purge', `Deleted ${n} messages. (Messages older than 14 days cannot be bulk deleted.)`)] });
    },
    async slowmode(i) {
      requirePerm(i, P.ManageChannels); requireBotPerm(i, P.ManageChannels, 'manage channels');
      const c = await m.slowmode(i.guild, i.member, i.channel as GuildTextBasedChannel, i.options.getInteger('seconds', true));
      await done(i, c, 'Slowmode updated.');
    },
    async cases(i) {
      requirePerm(i, P.ModerateMembers);
      const u = i.options.getUser('user', true);
      const rows = await prisma.modCase.findMany({ where: { guildId: i.guildId, targetId: u.id }, orderBy: { caseNumber: 'desc' }, take: 12 });
      const e = embed(`Cases · ${u.username}`, rows.length ? undefined : 'No cases.');
      for (const r of rows) e.addFields({ name: `#${r.caseNumber} ${r.type}`, value: `${r.reason}\nby <@${r.moderatorId}> · <t:${Math.floor(r.createdAt.getTime() / 1000)}:R>` });
      await i.reply({ embeds: [e], flags: ephemeral });
    },
  },
};
