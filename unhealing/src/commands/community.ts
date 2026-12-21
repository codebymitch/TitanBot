import { ChannelType, type GuildTextBasedChannel } from 'discord.js';
import { embed, fmt } from '../theme.js';
import { getSettings, updateSection } from '../config/settings.js';
import * as gw from '../services/giveaway.js';
import * as lv from '../services/leveling.js';
import * as cm from '../services/community.js';
import { UserError } from '../utils/errors.js';
import { type Module, requirePerm, P, ephemeral } from './util.js';

const textChannel = (c: any) => { if (!c?.isTextBased() || c.isDMBased()) throw new UserError('Choose a text channel.'); return c as GuildTextBasedChannel; };

export const welcome: Module = {
  name: 'welcome',
  build: (g) => g.setName('welcome').setDescription('Welcome, goodbye, autorole and verification')
    .addSubcommand((c) => c.setName('setup').setDescription('Configure the welcome message')
      .addChannelOption((o) => o.setName('channel').setDescription('Welcome channel').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addStringOption((o) => o.setName('title').setDescription('Title. Variables: {user} {username} {server} {count}').setMaxLength(200))
      .addStringOption((o) => o.setName('message').setDescription('Body. Variables: {user} {username} {server} {count}').setMaxLength(1500)))
    .addSubcommand((c) => c.setName('goodbye').setDescription('Configure goodbye messages')
      .addBooleanOption((o) => o.setName('enabled').setDescription('Enable').setRequired(true))
      .addChannelOption((o) => o.setName('channel').setDescription('Goodbye channel').addChannelTypes(ChannelType.GuildText))
      .addStringOption((o) => o.setName('message').setDescription('Message').setMaxLength(1500)))
    .addSubcommand((c) => c.setName('disable').setDescription('Disable welcome messages'))
    .addSubcommand((c) => c.setName('autorole').setDescription('Role given to new members')
      .addRoleOption((o) => o.setName('role').setDescription('Role (omit to clear)')))
    .addSubcommand((c) => c.setName('verification').setDescription('Post a verification button')
      .addRoleOption((o) => o.setName('role').setDescription('Role granted on verify').setRequired(true))
      .addChannelOption((o) => o.setName('channel').setDescription('Where to post').addChannelTypes(ChannelType.GuildText)))
    .addSubcommand((c) => c.setName('announce').setDescription('Post a community announcement')
      .addStringOption((o) => o.setName('title').setDescription('Title').setRequired(true).setMaxLength(200))
      .addStringOption((o) => o.setName('text').setDescription('Text').setRequired(true).setMaxLength(1800))
      .addChannelOption((o) => o.setName('channel').setDescription('Channel (default: configured or current)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
    .addSubcommand((c) => c.setName('preview').setDescription('Preview the welcome message')),
  handlers: {
    async setup(i) {
      requirePerm(i, P.ManageGuild);
      const ch = textChannel(i.options.getChannel('channel', true));
      const patch: Record<string, unknown> = { enabled: true, channelId: ch.id };
      const t = i.options.getString('title'), m = i.options.getString('message');
      if (t) patch.title = t; if (m) patch.message = m;
      await updateSection(i.guildId, 'welcome', patch);
      await i.reply({ embeds: [embed('Welcome', `Welcome messages enabled in ${ch}.`)], flags: ephemeral });
    },
    async goodbye(i) {
      requirePerm(i, P.ManageGuild);
      const ch = i.options.getChannel('channel'), m = i.options.getString('message');
      await updateSection(i.guildId, 'welcome', { goodbyeEnabled: i.options.getBoolean('enabled', true), ...(ch ? { goodbyeChannelId: ch.id } : {}), ...(m ? { goodbyeMessage: m } : {}) });
      await i.reply({ embeds: [embed('Goodbye', 'Updated.')], flags: ephemeral });
    },
    async disable(i) { requirePerm(i, P.ManageGuild); await updateSection(i.guildId, 'welcome', { enabled: false }); await i.reply({ embeds: [embed('Welcome', 'Disabled.')], flags: ephemeral }); },
    async autorole(i) {
      requirePerm(i, P.ManageGuild);
      const role = i.options.getRole('role');
      if (role && (role.managed || role.position >= i.guild.members.me!.roles.highest.position)) throw new UserError('I cannot assign that role (managed or above my highest role).');
      await updateSection(i.guildId, 'welcome', { autoroleId: role?.id ?? null });
      await i.reply({ embeds: [embed('Autorole', role ? `New members receive ${role}.` : 'Autorole cleared.')], flags: ephemeral, allowedMentions: { parse: [] } });
    },
    async verification(i) {
      requirePerm(i, P.ManageGuild);
      const role = i.options.getRole('role', true);
      if (role.managed || role.position >= i.guild.members.me!.roles.highest.position) throw new UserError('I cannot assign that role.');
      const ch = i.options.getChannel('channel') ? textChannel(i.options.getChannel('channel')) : (i.channel as GuildTextBasedChannel);
      await updateSection(i.guildId, 'welcome', { verificationRoleId: role.id });
      await ch.send({ embeds: [embed('Verification', 'Press the button to verify and gain access.')], components: [cm.verifyRow()] });
      await i.reply({ embeds: [embed('Verification', `Panel posted in ${ch}.`)], flags: ephemeral });
    },
    async announce(i) {
      requirePerm(i, P.ManageGuild);
      const s = (await getSettings(i.guildId)).welcome;
      const opt = i.options.getChannel('channel');
      const ch = textChannel(opt ?? (s.announcementChannelId ? i.guild.channels.cache.get(s.announcementChannelId) : i.channel));
      await ch.send({ embeds: [embed(i.options.getString('title', true), i.options.getString('text', true))], allowedMentions: { parse: [] } });
      await i.reply({ embeds: [embed('Announcement', `Posted in ${ch}.`)], flags: ephemeral });
    },
    async preview(i) {
      requirePerm(i, P.ManageGuild);
      const s = (await getSettings(i.guildId)).welcome;
      const v = { user: `${i.user}`, username: i.user.username, server: i.guild.name, count: i.guild.memberCount };
      await i.reply({ embeds: [embed(cm.renderTemplate(s.title, v), cm.renderTemplate(s.message, v)).setThumbnail(i.user.displayAvatarURL({ size: 256 }))], flags: ephemeral });
    },
  },
};

export const giveaway: Module = {
  name: 'giveaway',
  build: (g) => g.setName('giveaway').setDescription('Giveaways')
    .addSubcommand((c) => c.setName('create').setDescription('Start a giveaway')
      .addStringOption((o) => o.setName('prize').setDescription('Prize').setRequired(true).setMaxLength(200))
      .addStringOption((o) => o.setName('duration').setDescription('e.g. 30m, 2h, 1d').setRequired(true))
      .addIntegerOption((o) => o.setName('winners').setDescription('Winner count').setMinValue(1).setMaxValue(20))
      .addRoleOption((o) => o.setName('required_role').setDescription('Role required to enter'))
      .addIntegerOption((o) => o.setName('min_level').setDescription('Minimum level').setMinValue(1).setMaxValue(1000)))
    .addSubcommand((c) => c.setName('end').setDescription('End a giveaway now').addStringOption((o) => o.setName('id').setDescription('Giveaway ID').setRequired(true)))
    .addSubcommand((c) => c.setName('reroll').setDescription('Pick a new winner').addStringOption((o) => o.setName('id').setDescription('Giveaway ID').setRequired(true)))
    .addSubcommand((c) => c.setName('cancel').setDescription('Cancel an active giveaway').addStringOption((o) => o.setName('id').setDescription('Giveaway ID').setRequired(true)))
    .addSubcommand((c) => c.setName('list').setDescription('Active giveaways')),
  handlers: {
    async create(i) {
      requirePerm(i, P.ManageGuild);
      const ms = gw.parseDuration(i.options.getString('duration', true));
      const g = await gw.createGiveaway(i.channel as GuildTextBasedChannel, i.member, { prize: i.options.getString('prize', true), durationMs: ms, winners: i.options.getInteger('winners') ?? 1, requiredRoleId: i.options.getRole('required_role')?.id, minLevel: i.options.getInteger('min_level') ?? 0 });
      await i.reply({ embeds: [embed('Giveaway started', `ID \`${g.id}\``)], flags: ephemeral });
    },
    async end(i) {
      requirePerm(i, P.ManageGuild);
      const id = i.options.getString('id', true);
      const g = await (await import('../db.js')).prisma.giveaway.findFirst({ where: { id, guildId: i.guildId } });
      if (!g) throw new UserError('Giveaway not found.');
      const w = await gw.endGiveaway(i.client, id);
      if (!w) throw new UserError('That giveaway has already ended or was cancelled.');
      await i.reply({ embeds: [embed('Giveaway ended', w.length ? w.map((x) => `<@${x}>`).join(', ') : 'No valid entries.')], flags: ephemeral, allowedMentions: { parse: [] } });
    },
    async reroll(i) {
      requirePerm(i, P.ManageGuild);
      const w = await gw.rerollGiveaway(i.client, i.options.getString('id', true), i.guildId);
      await i.reply({ embeds: [embed('Reroll', w.map((x) => `<@${x}>`).join(', '))], flags: ephemeral, allowedMentions: { parse: [] } });
    },
    async cancel(i) { requirePerm(i, P.ManageGuild); await gw.cancelGiveaway(i.client, i.options.getString('id', true), i.guildId); await i.reply({ embeds: [embed('Giveaway', 'Cancelled.')], flags: ephemeral }); },
    async list(i) {
      const rows = await gw.listGiveaways(i.guildId);
      await i.reply({ embeds: [embed('Active giveaways', rows.length ? rows.map((r) => `**${r.prize}** · ends <t:${Math.floor(r.endsAt.getTime() / 1000)}:R> · <#${r.channelId}>\n\`${r.id}\``).join('\n\n') : 'None.')], flags: ephemeral });
    },
  },
};

export const level: Module = {
  name: 'level',
  build: (g) => g.setName('level').setDescription('Levels and ranks')
    .addSubcommand((c) => c.setName('rank').setDescription('Show a rank card').addUserOption((o) => o.setName('user').setDescription('Member')))
    .addSubcommand((c) => c.setName('leaderboard').setDescription('Top members by XP'))
    .addSubcommand((c) => c.setName('reward').setDescription('Add a level role reward')
      .addIntegerOption((o) => o.setName('level').setDescription('Level').setRequired(true).setMinValue(1).setMaxValue(1000))
      .addRoleOption((o) => o.setName('role').setDescription('Role').setRequired(true))),
  handlers: {
    async rank(i) {
      const u = i.options.getUser('user') ?? i.user;
      const r = await lv.getRank(i.guildId, u.id);
      const pct = Math.min(10, Math.floor((r.into / r.needed) * 10));
      await i.reply({ embeds: [embed(`${u.username}`, `Level **${r.level}** · Rank **${r.rank ? '#' + r.rank : 'unranked'}**\n\`${'█'.repeat(pct)}${'░'.repeat(10 - pct)}\` ${fmt(r.into)} / ${fmt(r.needed)} XP\nTotal XP: ${fmt(r.xp)}`).setThumbnail(u.displayAvatarURL({ size: 128 }))] });
    },
    async leaderboard(i) {
      const rows = await lv.levelBoard(i.guildId);
      await i.reply({ embeds: [embed('Leaderboard', rows.length ? rows.map((r, n) => `**${n + 1}.** <@${r.userId}> — level ${r.level} · ${fmt(r.xp)} XP`).join('\n') : 'No activity yet.')], allowedMentions: { parse: [] } });
    },
    async reward(i) {
      requirePerm(i, P.ManageGuild);
      const role = i.options.getRole('role', true);
      if (role.managed || role.position >= i.guild.members.me!.roles.highest.position) throw new UserError('I cannot assign that role.');
      const cur = (await getSettings(i.guildId)).leveling.roleRewards.filter((r) => r.level !== i.options.getInteger('level', true));
      await updateSection(i.guildId, 'leveling', { roleRewards: [...cur, { level: i.options.getInteger('level', true), roleId: role.id }] });
      await i.reply({ embeds: [embed('Level reward', `${role} at level ${i.options.getInteger('level', true)}.`)], flags: ephemeral, allowedMentions: { parse: [] } });
    },
  },
};

export const ticket: Module = {
  name: 'ticket',
  build: (g) => g.setName('ticket').setDescription('Support tickets')
    .addSubcommand((c) => c.setName('panel').setDescription('Post a ticket panel here'))
    .addSubcommand((c) => c.setName('setup').setDescription('Configure tickets')
      .addRoleOption((o) => o.setName('staff_role').setDescription('Staff role').setRequired(true))
      .addChannelOption((o) => o.setName('category').setDescription('Category for ticket channels').addChannelTypes(ChannelType.GuildCategory))
      .addBooleanOption((o) => o.setName('transcripts').setDescription('Save transcripts on close')))
    .addSubcommand((c) => c.setName('history').setDescription('Recent tickets').addUserOption((o) => o.setName('user').setDescription('Filter by opener'))),
  handlers: {
    async panel(i) {
      requirePerm(i, P.ManageGuild);
      await (i.channel as GuildTextBasedChannel).send({ embeds: [embed('Support', 'Press the button to open a private ticket with staff.')], components: [cm.ticketPanelRow()] });
      await i.reply({ embeds: [embed('Tickets', 'Panel posted.')], flags: ephemeral });
    },
    async setup(i) {
      requirePerm(i, P.ManageGuild);
      const cat = i.options.getChannel('category'), tr = i.options.getBoolean('transcripts');
      await updateSection(i.guildId, 'tickets', { staffRoleId: i.options.getRole('staff_role', true).id, ...(cat ? { categoryId: cat.id } : {}), ...(tr !== null ? { transcripts: tr } : {}) });
      await i.reply({ embeds: [embed('Tickets', 'Configuration saved.')], flags: ephemeral });
    },
    async history(i) {
      if (!(await cm.isTicketStaff(i.member))) throw new UserError('Staff only.');
      const rows = await cm.ticketHistory(i.guildId, i.options.getUser('user')?.id);
      await i.reply({ embeds: [embed('Tickets', rows.length ? rows.map((t) => `#${t.number} · <@${t.openerId}> · ${t.status}${t.assigneeId ? ` · <@${t.assigneeId}>` : ''}`).join('\n') : 'None.')], flags: ephemeral, allowedMentions: { parse: [] } });
    },
  },
};
