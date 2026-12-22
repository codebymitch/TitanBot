import { PermissionFlagsBits, MessageFlags, type ChatInputCommandInteraction, type PermissionResolvable, type SlashCommandSubcommandGroupBuilder } from 'discord.js';
import { UserError } from '../utils/errors.js';
import { embed } from '../theme.js';

export type Ctx = ChatInputCommandInteraction<'cached'>;
export type Handler = (i: Ctx) => Promise<void>;
export interface Module { name: string; build: (g: SlashCommandSubcommandGroupBuilder) => SlashCommandSubcommandGroupBuilder; handlers: Record<string, Handler> }

export const P = PermissionFlagsBits;

export function requirePerm(i: { memberPermissions: Readonly<import('discord.js').PermissionsBitField> | null }, perm: PermissionResolvable) {
  if (!i.memberPermissions?.has(perm)) throw new UserError('You lack the permission required for this action.');
}
export function requireOwner(i: Ctx) {
  if (i.user.id !== i.guild.ownerId) throw new UserError('Only the server owner can do this.');
}
export function requireAdmin(i: { memberPermissions: Readonly<import('discord.js').PermissionsBitField> | null }) {
  requirePerm(i, P.Administrator);
}
export const ephemeral = MessageFlags.Ephemeral;

export const ok = (i: Ctx, title: string, text?: string, ephem = true) =>
  i.reply({ embeds: [embed(title, text)], flags: ephem ? ephemeral : undefined });

/** Bot permission precheck so failures are clear instead of obscure API errors. */
export function requireBotPerm(i: Ctx, perm: PermissionResolvable, what: string) {
  if (!i.guild.members.me?.permissions.has(perm)) throw new UserError(`I need the permission to ${what}.`);
}
