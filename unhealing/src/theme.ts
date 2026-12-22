import { EmbedBuilder } from 'discord.js';

export const BRAND = 'UNHEALING';
export const TAGLINE = 'YOUR SERVER. OUR PROTECTION.';
export const COLORS = { base: 0x0b0b0c, ok: 0x2b2d31, warn: 0x8a6d1f, danger: 0x7a1f1f } as const;
export const CURRENCY = 'Shards';

export function embed(title: string, description?: string, tone: keyof typeof COLORS = 'base') {
  const e = new EmbedBuilder().setColor(COLORS[tone]).setTitle(title.toUpperCase()).setFooter({ text: `${BRAND} · ${TAGLINE}` });
  if (description) e.setDescription(description);
  return e;
}
export const fmt = (n: bigint | number) => BigInt(n).toLocaleString('en-US');
