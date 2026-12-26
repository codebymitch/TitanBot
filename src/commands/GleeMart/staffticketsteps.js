import { ChannelType, PermissionFlagsBits as P, SlashCommandBuilder, MessageFlags, EmbedBuilder } from 'discord.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';
import { getState } from '../../services/gleemart/state.js';

const CATEGORY = '1576785001943531695';
const NAME = 'staff-ticket-steps';
const TITLE = 'GleeMart | Staff Ticket Steps';
const sections = [
  ['Before handling a ticket', 'Claim the ticket where available. Follow the three-active-ticket limit. Do not interfere with another staff member’s ticket. Keep customer information private and use only authorized payment methods.'],
  ['Uber Eats — customer setup', 'The customer selects Pickup or Delivery, enters their details, presses Continue — Add Group Link, submits the group link and checkout total screenshot, then presses I Unlocked My Group Order when prompted. Staff should guide the customer rather than skip their steps.'],
  ['Uber Eats — staff review', 'Check the restaurant, order details and checkout total. Use Staff: Verify Cart Details only when correct; otherwise use Staff: Request New Screenshot or Staff: Decline Cart as appropriate. Check the bot’s quoted price against the applicable authorized discount.'],
  ['Payment and fulfillment', 'Confirm the amount and payment method with the customer. Only mark payment confirmed after independently verifying receipt. Place orders only with authorized funds and merchant-approved discounts. Use the order placed control and provide the tracking link when prompted. Never mark an order complete prematurely.'],
  ['Lyft tickets', 'Customer opens a ticket, presses I Agree, enters pickup and drop-off addresses and chooses a ride type. Staff uses Provide Total (staff) to enter the pre-discount ride price and confirms the final quote. After verified payment, use Payment Confirmed (staff), then Mark Booked (staff) once actually booked. Use Close when resolved.'],
  ['Delays and completion', 'If the one-hour delay options appear, let the customer choose whether to wait or save credit. Escalate payment disputes and failed orders to management. Request an honest vouch after successful completion and follow the current staff rules for commission and closing.'],
  ['If a button fails', 'Do not bypass the workflow or repeatedly charge the customer. Record the ticket ID, step, error and time, then contact management. Never share customer addresses or payment information publicly.'],
];

export default {
  data: new SlashCommandBuilder().setName('staffticketsteps')
    .setDescription('Create or refresh the staff ticket guide.')
    .setDefaultMemberPermissions(P.ManageChannels)
    .addSubcommand(s => s.setName('setup').setDescription('Publish the staff ticket guide.')),
  async execute(interaction, config, client) {
    if (!interaction.guild || !interaction.memberPermissions?.has(P.ManageChannels)) {
      return interaction.reply({ content: 'Manage Channels is required.', flags: MessageFlags.Ephemeral });
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const guild = interaction.guild;
    const category = await guild.channels.fetch(CATEGORY).catch(() => null);
    if (!category || category.type !== ChannelType.GuildCategory) return interaction.editReply('The configured staff category was not found.');
    const cfg = await getGuildConfig(client, guild.id);
    const state = await getState(client, guild.id);
    const ids = [...new Set([cfg.ticketStaffRoleId, state.staffRoleId].filter(id => id && id !== guild.id))];
    const roles = (await Promise.all(ids.map(id => guild.roles.fetch(id).catch(() => null)))).filter(Boolean);
    if (!roles.length) return interaction.editReply('No configured staff role was found. No channel was changed.');
    const overwrites = [
      { id: guild.id, deny: [P.ViewChannel, P.SendMessages] },
      { id: client.user.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.EmbedLinks] },
      ...roles.map(role => ({ id: role.id, allow: [P.ViewChannel, P.ReadMessageHistory], deny: [P.SendMessages, P.CreatePublicThreads, P.CreatePrivateThreads, P.SendMessagesInThreads] })),
    ];
    const channels = await guild.channels.fetch();
    let channel = channels.find(c => c?.parentId === CATEGORY && c.type === ChannelType.GuildText && c.name === NAME);
    if (!channel) channel = await guild.channels.create({ name: NAME, type: ChannelType.GuildText, parent: CATEGORY, permissionOverwrites: overwrites, reason: 'Staff ticket guide' });
    else await channel.permissionOverwrites.set(overwrites);
    const embed = new EmbedBuilder().setTitle(TITLE).setColor(0x2ecc71)
      .addFields(sections.map(([name, value]) => ({ name, value })))
      .setFooter({ text: 'Follow the live ticket prompts and current staff rules.' });
    const messages = await channel.messages.fetch({ limit: 50 });
    const existing = messages.find(m => m.author.id === client.user.id && m.embeds.some(e => e.title === TITLE));
    const payload = { embeds: [embed], allowedMentions: { parse: [] } };
    if (existing) await existing.edit(payload);
    else await channel.send(payload);
    return interaction.editReply('Staff ticket guide ready: <#' + channel.id + '>');
  },
};
