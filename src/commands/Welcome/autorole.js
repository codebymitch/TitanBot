import {
    SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder, MessageFlags,
    ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
} from 'discord.js';
import { getColor } from '../../config/bot.js';
import { getWelcomeConfig, updateWelcomeConfig } from '../../utils/database.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';
import { addReactionRole, removeReactionRole, getAllReactionRoleMessages } from '../../services/reactionRoleService.js';

const stickyKey = guildId => 'temp:autorole:sticky:' + guildId;
const buttonKey = (guildId, messageId) => 'temp:autorole:button:' + guildId + ':' + messageId;
const dropdownKey = (guildId, messageId) => 'temp:autorole:dropdown:' + guildId + ':' + messageId;

function makeEmbed(title, description, color = 'info') {
    return new EmbedBuilder().setColor(getColor(color)).setTitle(title).setDescription(description).setTimestamp();
}
function roleIsSafe(interaction, role) {
    const botHighest = interaction.guild.members.me?.roles?.highest;
    return role && role.id !== interaction.guild.id && !role.managed
        && botHighest && role.position < botHighest.position;
}
function normalizeEmoji(value) {
    const custom = String(value || '').match(/^<a?:[^:]+:(\d+)>$/);
    return custom ? custom[1] : String(value || '').trim();
}
function canManage(interaction) {
    return interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
        || interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles);
}
function addChannelOption(sub, required = false) {
    return sub.addChannelOption(option => option.setName('channel').setDescription('Channel for the role panel')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(required));
}
function addMessageIdOption(sub, description = 'Role panel message ID') {
    return sub.addStringOption(option => option.setName('message_id').setDescription(description).setRequired(true));
}

function buildCommand() {
    const command = new SlashCommandBuilder()
        .setName('autorole')
        .setDescription('Manage join roles and self-serve role panels')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
        .setDMPermission(false);

    command.addSubcommandGroup(group => group.setName('reactionrole').setDescription('Manage reaction role panels')
        .addSubcommand(sub => addChannelOption(sub.setName('add').setDescription('Create a reaction role panel')
            .addRoleOption(o => o.setName('role').setDescription('Role to assign').setRequired(true))
            .addStringOption(o => o.setName('emoji').setDescription('Unicode or custom emoji').setRequired(true)), false))
        .addSubcommand(sub => addMessageIdOption(sub.setName('remove').setDescription('Remove a reaction role mapping'))
            .addStringOption(o => o.setName('emoji').setDescription('Emoji mapping to remove').setRequired(true)))
        .addSubcommand(sub => sub.setName('menu').setDescription('List reaction role panels')));

    command.addSubcommandGroup(group => group.setName('buttonrole').setDescription('Manage button role panels')
        .addSubcommand(sub => addChannelOption(sub.setName('add').setDescription('Create a button role panel')
            .addRoleOption(o => o.setName('role').setDescription('Role to assign').setRequired(true))
            .addStringOption(o => o.setName('label').setDescription('Button text').setMaxLength(80).setRequired(false)), false))
        .addSubcommand(sub => addMessageIdOption(sub.setName('remove').setDescription('Remove a button role panel')))
        .addSubcommand(sub => sub.setName('menu').setDescription('List button role panels')));

    command.addSubcommandGroup(group => group.setName('dropdownrole').setDescription('Manage dropdown role panels')
        .addSubcommand(sub => addChannelOption(sub.setName('create').setDescription('Create an empty dropdown role panel'), false)
            .addStringOption(o => o.setName('title').setDescription('Panel title').setMaxLength(100).setRequired(false)))
        .addSubcommand(sub => addMessageIdOption(sub.setName('add').setDescription('Add a role to a dropdown panel'))
            .addRoleOption(o => o.setName('role').setDescription('Role to add').setRequired(true)))
        .addSubcommand(sub => addMessageIdOption(sub.setName('remove').setDescription('Remove a role from a dropdown panel'))
            .addRoleOption(o => o.setName('role').setDescription('Role to remove').setRequired(true)))
        .addSubcommand(sub => sub.setName('menu').setDescription('List dropdown role panels')));

    command.addSubcommandGroup(group => group.setName('stickyrole').setDescription('Reapply selected roles when members rejoin')
        .addSubcommand(sub => sub.setName('add').setDescription('Save a role for rejoining members')
            .addRoleOption(o => o.setName('role').setDescription('Role to make sticky').setRequired(true)))
        .addSubcommand(sub => sub.setName('remove').setDescription('Stop restoring a role when members rejoin')
            .addRoleOption(o => o.setName('role').setDescription('Role to remove').setRequired(true)))
        .addSubcommand(sub => sub.setName('menu').setDescription('List sticky roles')));

    command
        .addSubcommand(sub => sub.setName('add').setDescription('Assign one join role to new members')
            .addRoleOption(o => o.setName('role').setDescription('Role to assign').setRequired(true)))
        .addSubcommand(sub => sub.setName('remove').setDescription('Remove the configured join role')
            .addRoleOption(o => o.setName('role').setDescription('Role to remove').setRequired(true)))
        .addSubcommand(sub => sub.setName('list').setDescription('List configured join roles'))
        .addSubcommand(sub => sub.setName('menu').setDescription('Show join, sticky, reaction, button, and dropdown roles'));
    return command;
}

async function refreshDropdown(interaction, message, data) {
    const roles = (data.roles || []).map(id => interaction.guild.roles.cache.get(id)).filter(Boolean);
    const components = roles.length ? [new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId('autorole_dropdown:' + message.id)
            .setPlaceholder('Choose your roles').setMinValues(0).setMaxValues(roles.length)
            .addOptions(roles.map(role => ({ label: role.name.slice(0, 100), value: role.id, description: ('Add or remove ' + role.name).slice(0, 100) }))),
    )] : [];
    await message.edit({ content: data.title || 'Choose the roles you want:', components });
}

export default {
    data: buildCommand(),
    async execute(interaction) {
        if (!canManage(interaction)) return interaction.reply({ content: 'You need Manage Server or Manage Roles to configure autoroles.', flags: MessageFlags.Ephemeral });
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const { guild, client } = interaction;
        const group = interaction.options.getSubcommandGroup(false);
        const sub = interaction.options.getSubcommand();

        try {
            if (!group && (sub === 'add' || sub === 'remove')) {
                const role = interaction.options.getRole('role');
                if (!roleIsSafe(interaction, role)) return interaction.editReply('The role must be below my highest role and must not be managed or @everyone.');
                const config = await getWelcomeConfig(client, guild.id);
                const existing = Array.isArray(config.roleIds) ? config.roleIds : [];
                if (sub === 'add') {
                    const guildConfig = await getGuildConfig(client, guild.id);
                    if (guildConfig.verification?.enabled || guildConfig.verification?.autoVerify?.enabled) {
                        return interaction.editReply('Disable verification and AutoVerify before enabling a join role.');
                    }
                    await updateWelcomeConfig(client, guild.id, { roleIds: [role.id] });
                    return interaction.editReply('New members will receive ' + role + '.');
                }
                if (!existing.includes(role.id)) return interaction.editReply(role + ' is not the configured join role.');
                await updateWelcomeConfig(client, guild.id, { roleIds: existing.filter(id => id !== role.id) });
                return interaction.editReply('Removed ' + role + ' from join-role assignment.');
            }

            if (!group && (sub === 'list' || sub === 'menu')) {
                const config = await getWelcomeConfig(client, guild.id);
                const joinRoles = (config.roleIds || []).map(id => guild.roles.cache.get(id)).filter(Boolean);
                const sticky = await client.db.get(stickyKey(guild.id), []);
                const description = [
                    '**Join role:** ' + (joinRoles[0] ? joinRoles[0].toString() : 'None'),
                    '**Sticky roles:** ' + (sticky.length ? sticky.map(id => '<@&' + id + '>').join(', ') : 'None'),
                    '',
                    'Use reactionrole, buttonrole, dropdownrole, and stickyrole subcommands to manage role panels.',
                ].join('\\n');
                return interaction.editReply({ embeds: [makeEmbed('Autorole settings', description)] });
            }

            if (group === 'stickyrole') {
                const role = interaction.options.getRole('role');
                if (sub !== 'menu' && !roleIsSafe(interaction, role)) return interaction.editReply('The role must be below my highest role and must not be managed or @everyone.');
                const current = new Set(await client.db.get(stickyKey(guild.id), []));
                if (sub === 'add') current.add(role.id);
                if (sub === 'remove') current.delete(role.id);
                await client.db.set(stickyKey(guild.id), [...current]);
                return interaction.editReply(sub === 'menu'
                    ? (current.size ? [...current].map(id => '<@&' + id + '>').join(', ') : 'No sticky roles are configured.')
                    : (sub === 'add' ? 'Added ' : 'Removed ') + role + (sub === 'add' ? ' to sticky roles.' : ' from sticky roles.'));
            }

            if (group === 'reactionrole') {
                if (sub === 'add') {
                    const role = interaction.options.getRole('role');
                    if (!roleIsSafe(interaction, role)) return interaction.editReply('That role is above my role or cannot be assigned.');
                    const channel = interaction.options.getChannel('channel') || interaction.channel;
                    const emojiText = interaction.options.getString('emoji');
                    const emojiKey = normalizeEmoji(emojiText);
                    const message = await channel.send({ embeds: [makeEmbed('Choose a role', 'React with ' + emojiText + ' to toggle ' + role + '.') ] });
                    await addReactionRole(client, guild.id, message.id, emojiKey, role.id);
                    await message.react(emojiText).catch(() => {});
                    return interaction.editReply('Created reaction role panel: ' + message.url);
                }
                if (sub === 'remove') {
                    const messageId = interaction.options.getString('message_id');
                    const emoji = normalizeEmoji(interaction.options.getString('emoji'));
                    const existing = await getAllReactionRoleMessages(client, guild.id);
                    const panel = existing?.find(item => item.messageId === messageId);
                    const removed = await removeReactionRole(client, guild.id, messageId, emoji);
                    if (!removed) return interaction.editReply('That message and emoji mapping was not found.');
                    const channel = panel?.channelId ? await guild.channels.fetch(panel.channelId).catch(() => null) : null;
                    const message = channel ? await channel.messages.fetch(messageId).catch(() => null) : null;
                    if (message) {
                        const reaction = message.reactions.cache.find(item => (item.emoji.id || item.emoji.name) === emoji);
                        if (reaction) await reaction.remove().catch(() => {});
                    }
                    return interaction.editReply('Removed the reaction role mapping.');
                }
                const panels = await getAllReactionRoleMessages(client, guild.id);
                const lines = (panels || []).filter(panel => panel.roles && !Array.isArray(panel.roles))
                    .map(panel => '<#' + panel.channelId + '> · message ' + panel.messageId + ' · ' + Object.keys(panel.roles).length + ' reaction role(s)');
                return interaction.editReply({ embeds: [makeEmbed('Reaction role panels', lines.length ? lines.join('\\n') : 'No reaction role panels are configured.')] });
            }

            if (group === 'buttonrole') {
                if (sub === 'add') {
                    const role = interaction.options.getRole('role');
                    if (!roleIsSafe(interaction, role)) return interaction.editReply('That role is above my role or cannot be assigned.');
                    const channel = interaction.options.getChannel('channel') || interaction.channel;
                    const label = interaction.options.getString('label') || ('Toggle ' + role.name);
                    const message = await channel.send({ content: 'Press the button to toggle ' + role + '.' });
                    await message.edit({ components: [new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('autorole_role:' + message.id).setLabel(label).setStyle(ButtonStyle.Primary),
                    )] });
                    await client.db.set(buttonKey(guild.id, message.id), { guildId: guild.id, channelId: channel.id, roleId: role.id });
                    return interaction.editReply('Created button role panel: ' + message.url);
                }
                if (sub === 'remove') {
                    const messageId = interaction.options.getString('message_id');
                    const key = buttonKey(guild.id, messageId);
                    const data = await client.db.get(key);
                    if (!data) return interaction.editReply('That button role panel was not found.');
                    await client.db.delete(key);
                    const channel = await guild.channels.fetch(data.channelId).catch(() => null);
                    if (channel) await channel.messages.fetch(messageId).then(message => message.edit({ components: [] })).catch(() => {});
                    return interaction.editReply('Removed the button role panel configuration.');
                }
                const keys = await client.db.list('temp:autorole:button:' + guild.id + ':');
                return interaction.editReply('Button role panels: ' + (Array.isArray(keys) && keys.length ? keys.map(key => key.split(':').pop()).join(', ') : 'none'));
            }

            if (group === 'dropdownrole') {
                if (sub === 'create') {
                    const channel = interaction.options.getChannel('channel') || interaction.channel;
                    const title = interaction.options.getString('title') || 'Choose your roles';
                    const message = await channel.send({ content: title });
                    const data = { guildId: guild.id, channelId: channel.id, title, roles: [] };
                    await client.db.set(dropdownKey(guild.id, message.id), data);
                    return interaction.editReply('Created dropdown role panel: ' + message.url + '. Add roles with /autorole dropdownrole add.');
                }
                const messageId = interaction.options.getString('message_id');
                const key = dropdownKey(guild.id, messageId);
                const data = await client.db.get(key);
                if (sub === 'menu') {
                    const keys = await client.db.list('temp:autorole:dropdown:' + guild.id + ':');
                    return interaction.editReply('Dropdown role panels: ' + (Array.isArray(keys) && keys.length ? keys.map(item => item.split(':').pop()).join(', ') : 'none'));
                }
                if (!data) return interaction.editReply('That dropdown role panel was not found.');
                const role = interaction.options.getRole('role');
                if (!roleIsSafe(interaction, role)) return interaction.editReply('That role is above my role or cannot be assigned.');
                const roles = new Set(data.roles || []);
                if (sub === 'add') {
                    if (roles.size >= 25 && !roles.has(role.id)) return interaction.editReply('A Discord dropdown can contain up to 25 roles.');
                    roles.add(role.id);
                } else {
                    roles.delete(role.id);
                }
                data.roles = [...roles];
                await client.db.set(key, data);
                const channel = await guild.channels.fetch(data.channelId).catch(() => null);
                const message = channel ? await channel.messages.fetch(messageId).catch(() => null) : null;
                if (message) await refreshDropdown(interaction, message, data);
                return interaction.editReply((sub === 'add' ? 'Added ' : 'Removed ') + role + ' ' + (sub === 'add' ? 'to' : 'from') + ' the dropdown panel.');
            }
        } catch (error) {
            return interaction.editReply({ embeds: [makeEmbed('Autorole failed', error.message || 'The command could not be completed.', 'error')] });
        }
    },
};
