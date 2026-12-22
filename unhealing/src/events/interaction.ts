import { MessageFlags, type Interaction } from 'discord.js';
import { runCommand, errorEmbed } from '../commands/run.js';
import { claimEvent } from '../services/dedupe.js';
import { handleBlackjackButton } from '../commands/economy.js';
import { handleDashButton, handleDashSelect } from '../commands/admin.js';
import { musicButton } from '../services/music/player.js';
import { UserError } from '../utils/errors.js';
import { allow } from '../utils/rateLimit.js';
import { embed } from '../theme.js';
import * as gw from '../services/giveaway.js';
import * as cm from '../services/community.js';

async function fail(i: Interaction, e: unknown) {
  if (!i.isRepliable()) return;
  const payload = { embeds: [errorEmbed(e)], components: [] as never[] };
  try {
    if (i.deferred || i.replied) await i.editReply(payload);
    else await i.reply({ ...payload, flags: MessageFlags.Ephemeral });
  } catch { /* interaction expired */ }
}

export async function onInteraction(i: Interaction) {
  try {
    if (!i.inCachedGuild()) {
      if (i.isRepliable()) await i.reply({ content: 'UNHEALING works inside servers only.', flags: MessageFlags.Ephemeral });
      return;
    }
    if (!i.isChatInputCommand() && !allow(i.user.id)) throw new UserError('You are sending commands too quickly. Slow down.');

    if (i.isChatInputCommand()) {
      if (i.commandName !== 'unhealing' && i.commandName !== 'lowkey') return;
      if (!(await claimEvent(`ix:${i.id}`))) return; // another instance already handles this interaction
      await runCommand(i, i.commandName === 'lowkey' ? 'music' : i.options.getSubcommandGroup(false), i.options.getSubcommand());
    } else if (i.isButton()) {
      const [ns, action, ref] = i.customId.split(':');
      if (ns === 'music') await musicButton(i);
      else if (ns === 'bj') await handleBlackjackButton(i);
      else if (ns === 'dash') await handleDashButton(i);
      else if (ns === 'gw' && action === 'enter' && ref) {
        const r = await gw.enter(ref, i.member);
        await i.reply({ content: r.duplicate ? 'You are already entered.' : `You are in. ${r.entries} entries so far.`, flags: MessageFlags.Ephemeral });
      } else if (ns === 'verify') { await cm.verify(i.member); await i.reply({ content: 'You are verified.', flags: MessageFlags.Ephemeral }); }
      else if (ns === 'tk') {
        if (action === 'open') {
          await i.deferReply({ flags: MessageFlags.Ephemeral });
          const { channel } = await cm.openTicket(i.member, '');
          await i.editReply({ content: `Your ticket: ${channel}` });
        } else if (action === 'claim') {
          await cm.claimTicket(i.channelId, i.member);
          await i.reply({ embeds: [embed('Ticket claimed', `${i.member} will assist you.`)] });
        } else if (action === 'close') {
          await i.reply({ embeds: [embed('Closing ticket', 'This channel will be deleted in 5 seconds.')] });
          await cm.closeTicket(i.channel as never, i.member);
        }
      }
    } else if (i.isStringSelectMenu() && i.customId === 'dash:section') {
      await handleDashSelect(i);
    }
  } catch (e) {
    await fail(i, e);
  }
}
