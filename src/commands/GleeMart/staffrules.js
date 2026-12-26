import { ChannelType, PermissionFlagsBits, SlashCommandBuilder, MessageFlags, EmbedBuilder } from 'discord.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';

const RULES_TEXT = [
'# 🚨 GLEEMART STAFF RULES',
'',
'**These rules are mandatory for ALL staff. Failure to follow them may result in removal from staff.**',
'',
'### 🎟️ TICKET PROCEDURE',
'- **Claim the ticket** before handling the order. Do not have multiple staff members jumping into the same ticket. This is unprofessional and creates confusion for the customer.',
'- Staff may have a maximum of **3 active tickets at a time**.',
'- Once you claim a ticket, you are responsible for properly handling that customer.',
'- **Confirm the customer\'s order** before proceeding.',
'- Make sure the customer follows **ALL required steps** in the ticket.',
'- Customers must use the required **buttons** in the ticket when instructed. Do not skip the ticket process.',
'',
'### 💰 PAYMENT POLICY',
'🚨 **STRICT NO PAY ON PLACEMENT POLICY**',
'',
'**Customers MUST pay BEFORE the order is placed.**',
'',
'Never place an order first and expect the customer to pay afterward. If payment has not been received, **DO NOT place the order.**',
'',
'### ⭐ VOUCHES',
'Once an order is successfully completed, the customer **must be instructed to leave a vouch**.',
'',
'Make sure the customer completes the vouch process before closing the ticket whenever applicable.',
'',
'### 💵 COMMISSION FEE',
'Use the original total before discounts for each completed order or ride.',
'**Uber Eats** · Minimum $30',
'- $30–$50 inclusive → $5',
'- Over $50 → $8',
'**Lyft** · Minimum $15',
'- $15–$24.99 → $1.50',
'- $25–$39.99 → $3',
'- $40 and above → $5',
'',
'All completed orders are tracked by the owner to ensure the required commission is compensated for every order.',
'',
'Commission must be paid through:',
'- 💰 **Crypto**',
'- 💳 **Zelle**',
'- 💵 **Chime**',
'',
'**This commission fee is NOT final.** It may be lowered in the future, but **until further notice, the rates above apply.**',
'',
'### 🚫 FREE ORDERS',
'If a customer asks for a service **for free**, **DO NOT reply or negotiate.**',
'',
'**Close the ticket.**',
'',
'### ⛔ BYPASSING COMMISSION = BAN',
'- Trying to go behind the owner\'s back to make a personal order with customers from GleeMart in order to **avoid the commission fee is strictly prohibited.**',
'',
'This includes taking customers from the server and completing personal orders with them outside of the proper GleeMart process to avoid paying commission.',
'',
'**Attempting to bypass the commission system will result in a BAN.**',
'',
'### 📋 IMPORTANT',
'The owner tracks completed orders and commissions. Staff are expected to follow the proper process on **every single order**.',
'',
'**Do not skip steps. Do not bypass the system. Do not place unpaid orders. Do not interfere with another staff member\'s claimed ticket.**',
'',
'📢 **New staff rules and updates will be posted soon.**',
].join('\n');

export default {
  data: new SlashCommandBuilder()
    .setName('staffrules')
    .setDescription('Create or refresh the GleeMart staff rules channel.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addSubcommand((sub) => sub.setName('setup').setDescription('Create or refresh the staff rules channel.')),

  async execute(interaction, config, client) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
      return interaction.reply({ content: 'You need Manage Channels to use this command.', flags: MessageFlags.Ephemeral });
    }

    const guildConfig = await getGuildConfig(client, interaction.guildId);
    const staffRoleId = guildConfig.ticketStaffRoleId || null;

    let staffCategory = interaction.guild.channels.cache.find(
      (channel) => channel.type === ChannelType.GuildCategory && channel.name.trim().toLowerCase() === 'staff'
    );

    if (!staffCategory) {
      staffCategory = await interaction.guild.channels.create({
        name: 'Staff', type: ChannelType.GuildCategory, reason: 'GleeMart staff rules category',
      });
    }

    const overwrites = [
      { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ReadMessageHistory] },
    ];

    if (staffRoleId) {
      overwrites.push({ id: staffRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] });
    } else {
      overwrites.push({ id: interaction.guild.ownerId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] });
    }

    let rulesChannel = interaction.guild.channels.cache.find(
      (channel) => channel.type === ChannelType.GuildText && channel.name === '📜・staff-rules'
    );

    if (!rulesChannel) {
      rulesChannel = await interaction.guild.channels.create({
        name: '📜・staff-rules', type: ChannelType.GuildText, parent: staffCategory.id, permissionOverwrites: overwrites, reason: 'GleeMart staff rules channel',
      });
    } else {
      if (rulesChannel.parentId !== staffCategory.id) await rulesChannel.setParent(staffCategory.id, { lockPermissions: false });
      await rulesChannel.permissionOverwrites.set(overwrites);
    }

    const rulesEmbed = new EmbedBuilder()
      .setTitle('🚨 GleeMart Staff Rules')
      .setDescription(RULES_TEXT)
      .setFooter({ text: 'GleeMart Staff • Follow all rules on every order' });

    let rulesMessage = (await rulesChannel.messages.fetch({ limit: 20 }))
      .filter((message) => message.author.id === client.user.id)
      .first();

    if (rulesMessage) {
      await rulesMessage.edit({ content: '', embeds: [rulesEmbed], allowedMentions: { parse: [] } });
    } else {
      rulesMessage = await rulesChannel.send({ content: '', embeds: [rulesEmbed], allowedMentions: { parse: [] } });
    }

    return interaction.reply({
      content: `✅ Staff rules are ready.\n\n📜 Rules: <#${rulesChannel.id}>\n📁 Category: <#${staffCategory.id}>\n\nThe bot created/refreshed the channel and posted the staff rules.`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
