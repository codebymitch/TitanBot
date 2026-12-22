import { EmbedBuilder } from 'discord.js';
import { embed, fmt } from '../theme.js';
import { prisma } from '../db.js';
import { getSettings, setChannels } from '../config/settings.js';
import { addTrusted, removeTrusted, lockdown, unlock, createBackup, restoreMissing } from '../services/security.js';
import { UserError } from '../utils/errors.js';
import { type Module, requireAdmin, requireOwner, requirePerm, P, ephemeral } from './util.js';

const yn = (b: boolean) => (b ? 'on' : 'off');

export const security: Module = {
  name: 'security',
  build: (g) => g.setName('security').setDescription('Anti-raid and anti-nuke protection')
    .addSubcommand((c) => c.setName('status').setDescription('Show protection status and thresholds'))
    .addSubcommand((c) => c.setName('lockdown').setDescription('Lock text channels now')
      .addIntegerOption((o) => o.setName('minutes').setDescription('Duration').setMinValue(1).setMaxValue(1440))
      .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(200)))
    .addSubcommand((c) => c.setName('unlock').setDescription('End lockdown and restore channel permissions'))
    .addSubcommand((c) => c.setName('trust').setDescription('Manage trusted users (owner only)')
      .addStringOption((o) => o.setName('action').setDescription('Action').setRequired(true).addChoices({ name: 'add', value: 'add' }, { name: 'remove', value: 'remove' }, { name: 'list', value: 'list' }))
      .addUserOption((o) => o.setName('user').setDescription('User (for add/remove)')))
    .addSubcommand((c) => c.setName('incidents').setDescription('Recent security incidents')
      .addIntegerOption((o) => o.setName('limit').setDescription('How many (default 8)').setMinValue(1).setMaxValue(15)))
    .addSubcommand((c) => c.setName('logchannel').setDescription('Set the security log channel')
      .addChannelOption((o) => o.setName('channel').setDescription('Text channel').setRequired(true)))
    .addSubcommand((c) => c.setName('backup').setDescription('Snapshot roles and channels (owner only)'))
    .addSubcommand((c) => c.setName('restore').setDescription('Recreate roles/channels missing since a backup (owner only)')
      .addStringOption((o) => o.setName('backup_id').setDescription('Backup ID (default latest)'))),
  handlers: {
    async status(i) {
      requirePerm(i, P.ManageGuild);
      const s = await getSettings(i.guildId);
      const x = s.security;
      const e = embed('Security status', `Protection **${yn(x.enabled)}** · Lockdown **${s.lockdownUntil ? `until <t:${Math.floor(s.lockdownUntil.getTime() / 1000)}:R>` : 'off'}**`).addFields(
        { name: 'Raid', value: `${x.raidJoinCount} joins / ${x.raidJoinWindowSec}s\nAuto-lockdown ${yn(x.autoLockdown)} (${x.lockdownMinutes}m)`, inline: true },
        { name: 'Messages', value: `Mentions are never punished\nSpam ${x.spamCount}/${x.spamWindowSec}s\nRepeats ${x.repeatCount}\nLinks ${yn(x.blockLinks)}`, inline: true },
        { name: 'Anti-nuke', value: `Channels ${x.nukeChannelDeletes} · Roles ${x.nukeRoleDeletes}\nBans ${x.nukeBans} · Webhooks ${x.nukeWebhooks}\nper ${x.nukeWindowSec}s · response **${x.punishNukers}**`, inline: true },
        { name: 'Log channel', value: s.secLogChannel ? `<#${s.secLogChannel}>` : 'not set', inline: true },
      ).setDescription(`Protection **${yn(x.enabled)}**. Change values with \`/unhealing admin set\`.`);
      await i.reply({ embeds: [e], flags: ephemeral });
    },
    async lockdown(i) {
      requireAdmin(i);
      await i.deferReply({ flags: ephemeral });
      const res = await lockdown(i.guild, i.options.getString('reason') ?? `Manual by ${i.user.tag}`, i.options.getInteger('minutes') ?? (await getSettings(i.guildId)).security.lockdownMinutes);
      await i.editReply({ embeds: [embed('Lockdown', res, 'warn')] });
    },
    async unlock(i) {
      requireAdmin(i);
      await i.deferReply({ flags: ephemeral });
      const n = await unlock(i.guild, `unlock by ${i.user.tag}`);
      await i.editReply({ embeds: [embed('Unlock', n < 0 ? 'No lockdown is active.' : `Restored ${n} channels.`)] });
    },
    async trust(i) {
      requireOwner(i);
      const action = i.options.getString('action', true);
      if (action === 'list') {
        const rows = await prisma.trustedUser.findMany({ where: { guildId: i.guildId } });
        await i.reply({ embeds: [embed('Trusted users', rows.length ? rows.map((r) => `<@${r.userId}>`).join('\n') : 'None (the owner and this bot are always trusted).')], flags: ephemeral });
        return;
      }
      const user = i.options.getUser('user');
      if (!user) throw new UserError('Choose a user.');
      if (action === 'add') await addTrusted(i.guildId, user.id, i.user.id);
      else if (!(await removeTrusted(i.guildId, user.id))) throw new UserError('That user was not trusted.');
      await i.reply({ embeds: [embed('Trusted users', `${user} ${action === 'add' ? 'is now trusted' : 'is no longer trusted'}.`)], flags: ephemeral });
    },
    async incidents(i) {
      requirePerm(i, P.ManageGuild);
      const rows = await prisma.securityIncident.findMany({ where: { guildId: i.guildId }, orderBy: { createdAt: 'desc' }, take: i.options.getInteger('limit') ?? 8 });
      const e: EmbedBuilder = embed('Security incidents', rows.length ? undefined : 'No incidents recorded.');
      for (const r of rows) e.addFields({ name: `${r.kind} · ${r.severity}`, value: `<t:${Math.floor(r.createdAt.getTime() / 1000)}:R> · ${r.actorId ? `<@${r.actorId}>${r.attributed ? '' : ' (unverified)'}` : 'unattributed'}\n${r.response.slice(0, 200) || 'logged'}` });
      await i.reply({ embeds: [e], flags: ephemeral });
    },
    async logchannel(i) {
      requirePerm(i, P.ManageGuild);
      const ch = i.options.getChannel('channel', true);
      if (!ch.isTextBased()) throw new UserError('Choose a text channel.');
      await setChannels(i.guildId, { secLogChannel: ch.id });
      await i.reply({ embeds: [embed('Security log', `Incidents will be posted in <#${ch.id}>.`)], flags: ephemeral });
    },
    async backup(i) {
      requireOwner(i);
      await i.deferReply({ flags: ephemeral });
      const b = await createBackup(i.guild, `manual by ${i.user.id}`);
      await i.editReply({ embeds: [embed('Backup created', `${fmt(b.roles)} roles and ${fmt(b.channels)} channels saved.\nID \`${b.id}\``)] });
    },
    async restore(i) {
      requireOwner(i);
      await i.deferReply({ flags: ephemeral });
      const r = await restoreMissing(i.guild, i.options.getString('backup_id') ?? undefined);
      if (!r) throw new UserError('No backup found.');
      await i.editReply({ embeds: [embed('Restore', `From backup \`${r.backupId}\`: recreated ${r.rolesMade} roles and ${r.channelsMade} channels (${r.failed} failed).\nRecreated objects have **new IDs**; message history and member role assignments are not restored.`, 'warn')] });
    },
  },
};
