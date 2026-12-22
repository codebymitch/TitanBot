import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, type ButtonInteraction, type StringSelectMenuInteraction } from 'discord.js';
import { ZodError } from 'zod';
import { embed } from '../theme.js';
import { getSettings, schemas, setChannels, updateSection, type SectionName } from '../config/settings.js';
import { UserError } from '../utils/errors.js';
import { type Module, requireAdmin, requirePerm, P, ephemeral } from './util.js';

const SECTIONS = Object.keys(schemas) as SectionName[];
const sectionOpt = (o: any) => o.setName('section').setDescription('Settings section').setRequired(true).addChoices(...SECTIONS.map((s) => ({ name: s, value: s })));

/** Convert a text option to a typed value: JSON literals, mentions to IDs, "none" to null. */
export function coerce(raw: string): unknown {
  const t = raw.trim();
  const mention = /^<[#@&!]*(\d{15,25})>$/.exec(t);
  if (mention) return mention[1];
  if (/^(none|null)$/i.test(t)) return null;
  try { return JSON.parse(t); } catch { return t; }
}

async function sectionEmbed(guildId: string, section: SectionName) {
  const s = await getSettings(guildId);
  const body = Object.entries(s[section] as Record<string, unknown>).map(([k, v]) => `\`${k}\` = ${JSON.stringify(v)}`).join('\n').slice(0, 3800);
  return embed(`Dashboard · ${section}`, body);
}
const components = (section: SectionName, hasEnabled: boolean) => {
  const rows: ActionRowBuilder<any>[] = [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder().setCustomId('dash:section').setPlaceholder('Choose a section').addOptions(SECTIONS.map((s) => ({ label: s, value: s, default: s === section })))) ];
  if (hasEnabled) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`dash:toggle:${section}`).setLabel('Toggle enabled').setStyle(ButtonStyle.Secondary)));
  return rows;
};
const hasEnabled = (s: SectionName) => 'enabled' in (schemas[s] as any).shape;

export async function handleDashSelect(i: StringSelectMenuInteraction<'cached'>) {
  requireAdmin(i);
  const section = i.values[0] as SectionName;
  if (!SECTIONS.includes(section)) throw new UserError('Unknown section.');
  await i.update({ embeds: [await sectionEmbed(i.guildId, section)], components: components(section, hasEnabled(section)) });
}
export async function handleDashButton(i: ButtonInteraction<'cached'>) {
  requireAdmin(i);
  const section = i.customId.split(':')[2] as SectionName;
  if (!SECTIONS.includes(section) || !hasEnabled(section)) throw new UserError('Nothing to toggle.');
  const cur = (await getSettings(i.guildId))[section] as { enabled: boolean };
  await updateSection(i.guildId, section, { enabled: !cur.enabled });
  await i.update({ embeds: [await sectionEmbed(i.guildId, section)], components: components(section, true) });
}

export const admin: Module = {
  name: 'admin',
  build: (g) => g.setName('admin').setDescription('Administrator dashboard')
    .addSubcommand((c) => c.setName('dashboard').setDescription('Interactive settings dashboard'))
    .addSubcommand((c) => c.setName('set').setDescription('Change a setting (validated)').addStringOption(sectionOpt)
      .addStringOption((o) => o.setName('key').setDescription('Setting name, see dashboard').setRequired(true).setMaxLength(40))
      .addStringOption((o) => o.setName('value').setDescription('Value: number, true/false, text, #channel, @role, none').setRequired(true).setMaxLength(1500)))
    .addSubcommand((c) => c.setName('logs').setDescription('Set a log channel')
      .addStringOption((o) => o.setName('type').setDescription('Log type').setRequired(true).addChoices({ name: 'moderation', value: 'modLogChannel' }, { name: 'security', value: 'secLogChannel' }, { name: 'general (tickets)', value: 'logChannel' }))
      .addChannelOption((o) => o.setName('channel').setDescription('Text channel').setRequired(true))),
  handlers: {
    async dashboard(i) {
      requireAdmin(i);
      if ('isPrefix' in i) throw new UserError('The dashboard uses private buttons and menus: run /unhealing admin dashboard.');
      await i.reply({ embeds: [await sectionEmbed(i.guildId, 'security')], components: components('security', true), flags: ephemeral });
    },
    async set(i) {
      requireAdmin(i);
      const section = i.options.getString('section', true) as SectionName;
      const key = i.options.getString('key', true);
      if (!(key in (schemas[section] as any).shape)) throw new UserError(`Unknown key \`${key}\` for ${section}. Keys: ${Object.keys((schemas[section] as any).shape).join(', ')}`);
      try {
        const next = await updateSection(i.guildId, section, { [key]: coerce(i.options.getString('value', true)) });
        await i.reply({ embeds: [embed('Setting saved', `\`${section}.${key}\` = ${JSON.stringify((next as any)[key])}`)], flags: ephemeral });
      } catch (e) {
        if (e instanceof ZodError) throw new UserError(`Invalid value: ${e.issues.map((x) => x.message).join('; ')}`);
        throw e;
      }
    },
    async logs(i) {
      requirePerm(i, P.ManageGuild);
      const ch = i.options.getChannel('channel', true);
      if (!ch.isTextBased()) throw new UserError('Choose a text channel.');
      await setChannels(i.guildId, { [i.options.getString('type', true)]: ch.id });
      await i.reply({ embeds: [embed('Log channel', `Set to <#${ch.id}>.`)], flags: ephemeral });
    },
  },
};
