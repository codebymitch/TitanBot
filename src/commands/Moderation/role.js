import { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, MessageFlags } from 'discord.js';
import { getColor } from '../../config/bot.js';

const STAFF_PERMISSIONS = [
    PermissionFlagsBits.Administrator, PermissionFlagsBits.ManageGuild, PermissionFlagsBits.ManageRoles,
    PermissionFlagsBits.ManageChannels, PermissionFlagsBits.BanMembers, PermissionFlagsBits.KickMembers,
    PermissionFlagsBits.ModerateMembers, PermissionFlagsBits.ManageMessages,
];
const restoreKey = (guildId, userId) => 'temp:role-restore:' + guildId + ':' + userId;
const tempRoleKey = (guildId, userId, roleId) => 'temp:role-duration:' + guildId + ':' + userId + ':' + roleId;

function colorValue(value) {
    const normalized = String(value || '').trim().replace(/^#/, '');
    if (!/^[0-9a-f]{6}$/i.test(normalized)) throw new Error('Use a six digit hex color, such as #e53935.');
    return parseInt(normalized, 16);
}
function assertManage(interaction) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) throw new Error('You need the Manage Roles permission to use /role.');
    if (!interaction.guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles)) throw new Error('I need the Manage Roles permission.');
}
function assertAssignable(interaction, role, target = null) {
    if (!role || role.id === interaction.guild.id || role.managed) throw new Error('That role cannot be managed by this command.');
    const botHighest = interaction.guild.members.me?.roles.highest;
    if (!botHighest || role.position >= botHighest.position) throw new Error('That role must be below my highest role.');
    const actorHighest = interaction.member?.roles?.highest;
    if (actorHighest && interaction.user.id !== interaction.guild.ownerId && role.position >= actorHighest.position) throw new Error('That role must be below your highest role.');
    if (target && target.id !== interaction.guild.ownerId && actorHighest && target.roles.highest.position >= actorHighest.position && interaction.user.id !== interaction.guild.ownerId) throw new Error('You can only manage members below your highest role.');
}
function assertTargetManage(interaction, target) {
    const actorHighest = interaction.member?.roles?.highest;
    if (target.id !== interaction.guild.ownerId && interaction.user.id !== interaction.guild.ownerId
        && actorHighest && target.roles.highest.position >= actorHighest.position) {
        throw new Error('You can only manage members below your highest role.');
    }
}
function makeEmbed(title, description, color = 'info') {
    return new EmbedBuilder().setColor(getColor(color)).setTitle(title).setDescription(description).setTimestamp();
}
function buildCommand() {
    const command = new SlashCommandBuilder().setName('role').setDescription('Manage server roles and member role assignments')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles).setDMPermission(false);

    command.addSubcommandGroup(group => group.setName('has').setDescription('Manage a role when a member has another role')
        .addSubcommand(sub => sub.setName('add').setDescription('Add a role if a member has a prerequisite role')
            .addUserOption(o => o.setName('user').setDescription('Member to update').setRequired(true))
            .addRoleOption(o => o.setName('role').setDescription('Role to add').setRequired(true))
            .addRoleOption(o => o.setName('required_role').setDescription('Prerequisite role').setRequired(true)))
        .addSubcommand(sub => sub.setName('remove').setDescription('Remove a role if a member has a prerequisite role')
            .addUserOption(o => o.setName('user').setDescription('Member to update').setRequired(true))
            .addRoleOption(o => o.setName('role').setDescription('Role to remove').setRequired(true))
            .addRoleOption(o => o.setName('required_role').setDescription('Prerequisite role').setRequired(true))));

    for (const kind of ['humans', 'bots']) {
        command.addSubcommandGroup(group => group.setName(kind).setDescription('Bulk manage roles for ' + kind)
            .addSubcommand(sub => sub.setName('add').setDescription('Add a role to ' + kind + ' after reviewing the count')
                .addRoleOption(o => o.setName('role').setDescription('Role to add').setRequired(true))
                .addBooleanOption(o => o.setName('confirm').setDescription('Confirm the bulk change').setRequired(true)))
            .addSubcommand(sub => sub.setName('remove').setDescription('Remove a role from ' + kind + ' after reviewing the count')
                .addRoleOption(o => o.setName('role').setDescription('Role to remove').setRequired(true))
                .addBooleanOption(o => o.setName('confirm').setDescription('Confirm the bulk change').setRequired(true))));
    }
    command.addSubcommandGroup(group => group.setName('color').setDescription('Set role colors')
        .addSubcommand(sub => sub.setName('set').setDescription('Set one solid role color')
            .addRoleOption(o => o.setName('role').setDescription('Role to update').setRequired(true))
            .addStringOption(o => o.setName('color').setDescription('Hex color, for example #e53935').setRequired(true)))
        .addSubcommand(sub => sub.setName('gradient').setDescription('Set primary and secondary role colors')
            .addRoleOption(o => o.setName('role').setDescription('Role to update').setRequired(true))
            .addStringOption(o => o.setName('start_color').setDescription('First hex color').setRequired(true))
            .addStringOption(o => o.setName('end_color').setDescription('Second hex color').setRequired(true))));

    command
        .addSubcommand(sub => sub.setName('user').setDescription('Show a member’s roles')
            .addUserOption(o => o.setName('member').setDescription('Member to inspect').setRequired(true)))
        .addSubcommand(sub => sub.setName('clear').setDescription('Remove manageable roles and save a restore point')
            .addUserOption(o => o.setName('member').setDescription('Member to clear').setRequired(true)))
        .addSubcommand(sub => sub.setName('stripstaff').setDescription('Remove staff-permission roles from a member')
            .addUserOption(o => o.setName('member').setDescription('Member to update').setRequired(true)))
        .addSubcommand(sub => sub.setName('temproles').setDescription('List timed role assignments')
            .addUserOption(o => o.setName('member').setDescription('Member to inspect').setRequired(false)))
        .addSubcommand(sub => sub.setName('icon').setDescription('Set a role icon using a Unicode emoji')
            .addRoleOption(o => o.setName('role').setDescription('Role to update').setRequired(true))
            .addStringOption(o => o.setName('emoji').setDescription('Unicode emoji').setRequired(true)))
        .addSubcommand(sub => sub.setName('restore').setDescription('Restore roles saved by clear or stripstaff')
            .addUserOption(o => o.setName('member').setDescription('Member to restore').setRequired(true)))
        .addSubcommand(sub => sub.setName('cancel').setDescription('Cancel a member’s timed role removal')
            .addUserOption(o => o.setName('member').setDescription('Member to update').setRequired(true))
            .addRoleOption(o => o.setName('role').setDescription('Timed role').setRequired(true)))
        .addSubcommand(sub => sub.setName('hoist').setDescription('Show or hide a role separately in the member list')
            .addRoleOption(o => o.setName('role').setDescription('Role to update').setRequired(true))
            .addBooleanOption(o => o.setName('enabled').setDescription('Enable role hoisting').setRequired(true)))
        .addSubcommand(sub => sub.setName('mentionable').setDescription('Allow or prevent a role from being mentioned')
            .addRoleOption(o => o.setName('role').setDescription('Role to update').setRequired(true))
            .addBooleanOption(o => o.setName('enabled').setDescription('Allow role mentions').setRequired(true)))
        .addSubcommand(sub => sub.setName('edit').setDescription('Edit a role’s name, color, hoist, or mention setting')
            .addRoleOption(o => o.setName('role').setDescription('Role to edit').setRequired(true))
            .addStringOption(o => o.setName('name').setDescription('New role name').setRequired(false))
            .addStringOption(o => o.setName('color').setDescription('New hex color').setRequired(false))
            .addBooleanOption(o => o.setName('hoist').setDescription('Show role separately').setRequired(false))
            .addBooleanOption(o => o.setName('mentionable').setDescription('Allow role mentions').setRequired(false)))
        .addSubcommand(sub => sub.setName('add').setDescription('Add a role; optionally set an expiry in minutes')
            .addUserOption(o => o.setName('member').setDescription('Member to update').setRequired(true))
            .addRoleOption(o => o.setName('role').setDescription('Role to add').setRequired(true))
            .addIntegerOption(o => o.setName('duration').setDescription('Remove after this many minutes (max 30 days)').setMinValue(1).setMaxValue(43200).setRequired(false)))
        .addSubcommand(sub => sub.setName('remove').setDescription('Remove a role from a member')
            .addUserOption(o => o.setName('member').setDescription('Member to update').setRequired(true))
            .addRoleOption(o => o.setName('role').setDescription('Role to remove').setRequired(true)))
        .addSubcommand(sub => sub.setName('delete').setDescription('Delete a role')
            .addRoleOption(o => o.setName('role').setDescription('Role to delete').setRequired(true)))
        .addSubcommand(sub => sub.setName('create').setDescription('Create a server role')
            .addStringOption(o => o.setName('name').setDescription('Role name').setMaxLength(100).setRequired(true))
            .addStringOption(o => o.setName('color').setDescription('Hex color').setRequired(false))
            .addBooleanOption(o => o.setName('hoist').setDescription('Show role separately').setRequired(false))
            .addBooleanOption(o => o.setName('mentionable').setDescription('Allow role mentions').setRequired(false)))
        .addSubcommand(sub => sub.setName('topcolor').setDescription('Change a role’s color')
            .addRoleOption(o => o.setName('role').setDescription('Role to update').setRequired(true))
            .addStringOption(o => o.setName('color').setDescription('Hex color').setRequired(true)));
    return command;
}

export default {
    data: buildCommand(),
    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            assertManage(interaction);
            const guild = interaction.guild;
            const client = interaction.client;
            const group = interaction.options.getSubcommandGroup(false);
            const sub = interaction.options.getSubcommand();

            if (group === 'humans' || group === 'bots') {
                const role = interaction.options.getRole('role');
                assertAssignable(interaction, role);
                const members = await guild.members.fetch();
                const eligible = [...members.values()].filter(member => member.user.bot === (group === 'bots'));
                if (!interaction.options.getBoolean('confirm')) return interaction.editReply('Preview: this affects ' + eligible.length + ' ' + group + '. Enable confirm to apply it.');
                if (eligible.length > 500) return interaction.editReply('There are ' + eligible.length + ' matching members. Bulk changes are capped at 500 per run.');
                let changed = 0;
                for (const member of eligible) {
                    try {
                        if (member.id !== guild.ownerId && member.roles.highest.position >= interaction.member.roles.highest.position) continue;
                        if (sub === 'add' && !member.roles.cache.has(role.id)) { await member.roles.add(role); changed++; }
                        if (sub === 'remove' && member.roles.cache.has(role.id)) { await member.roles.remove(role); changed++; }
                    } catch {}
                }
                return interaction.editReply('Finished ' + sub + ' for ' + changed + '/' + eligible.length + ' ' + group + '.');
            }

            if (group === 'has') {
                const member = await guild.members.fetch(interaction.options.getUser('user').id);
                const role = interaction.options.getRole('role');
                const required = interaction.options.getRole('required_role');
                assertAssignable(interaction, role, member);
                if (!member.roles.cache.has(required.id)) return interaction.editReply(member + ' does not have ' + required + '; no change was made.');
                if (sub === 'add') await member.roles.add(role);
                else await member.roles.remove(role);
                return interaction.editReply('Done: ' + sub + ' ' + role + ' for ' + member + '.');
            }

            if (group === 'color') {
                const role = interaction.options.getRole('role');
                assertAssignable(interaction, role);
                if (sub === 'set') {
                    await role.edit({ color: colorValue(interaction.options.getString('color')) });
                    return interaction.editReply('Updated ' + role + ' color.');
                }
                try {
                    await role.edit({
                        colors: {
                            primaryColor: colorValue(interaction.options.getString('start_color')),
                            secondaryColor: colorValue(interaction.options.getString('end_color')),
                        },
                    });
                    return interaction.editReply('Updated ' + role + ' gradient colors.');
                } catch {
                    return interaction.editReply('This server or role does not support gradient colors. No change was made.');
                }
            }

            if (sub === 'user') {
                const member = await guild.members.fetch(interaction.options.getUser('member').id);
                const roles = member.roles.cache.filter(role => role.id !== guild.id).sort((a, b) => b.position - a.position);
                return interaction.editReply({ embeds: [makeEmbed('Roles for ' + member.user.tag, roles.size ? roles.map(role => role.toString()).join(', ') : 'No roles.')] });
            }

            if (sub === 'temproles') {
                const user = interaction.options.getUser('member');
                const keys = await client.db.list('temp:role-duration:' + guild.id + ':');
                const entries = [];
                for (const key of Array.isArray(keys) ? keys : []) {
                    const data = await client.db.get(key);
                    if (!data || (user && data.userId !== user.id)) continue;
                    const role = guild.roles.cache.get(data.roleId);
                    entries.push('<@' + data.userId + '> → ' + (role ? role.toString() : 'deleted role') + ' · <t:' + Math.floor(data.expiresAt / 1000) + ':R>');
                }
                return interaction.editReply({ embeds: [makeEmbed('Timed roles', entries.length ? entries.slice(0, 25).join('\\n') : 'No timed roles are active.')] });
            }

            if (sub === 'cancel') {
                const user = interaction.options.getUser('member');
                const role = interaction.options.getRole('role');
                await client.db.delete(tempRoleKey(guild.id, user.id, role.id));
                return interaction.editReply('Cancelled the timed removal for ' + role + ' on <@' + user.id + '>. The role remains assigned.');
            }

            if (sub === 'restore' || sub === 'clear' || sub === 'stripstaff') {
                const user = interaction.options.getUser('member');
                const member = await guild.members.fetch(user.id);
                assertTargetManage(interaction, member);
                const key = restoreKey(guild.id, user.id);
                if (sub === 'restore') {
                    const saved = await client.db.get(key, []);
                    if (!saved.length) return interaction.editReply('There is no saved role restore point for ' + member + '.');
                    const restored = [];
                    for (const id of saved) {
                        const role = guild.roles.cache.get(id);
                        if (!role) continue;
                        try { assertAssignable(interaction, role, member); await member.roles.add(role); restored.push(role.toString()); } catch {}
                    }
                    await client.db.delete(key);
                    return interaction.editReply('Restored ' + (restored.length ? restored.join(', ') : 'no manageable roles') + ' for ' + member + '.');
                }
                const candidates = member.roles.cache.filter(role => role.id !== guild.id && !role.managed && role.position < guild.members.me.roles.highest.position);
                const selected = sub === 'clear' ? [...candidates.values()] : [...candidates.values()].filter(role => STAFF_PERMISSIONS.some(permission => role.permissions.has(permission)));
                if (!selected.length) return interaction.editReply('No manageable roles matched.');
                await client.db.set(key, selected.map(role => role.id));
                for (const role of selected) await member.roles.remove(role).catch(() => {});
                return interaction.editReply('Removed ' + selected.length + ' role(s) from ' + member + ' and saved a restore point.');
            }

            if (sub === 'create') {
                const name = interaction.options.getString('name');
                const color = interaction.options.getString('color');
                const role = await guild.roles.create({
                    name,
                    color: color ? colorValue(color) : undefined,
                    hoist: interaction.options.getBoolean('hoist') ?? false,
                    mentionable: interaction.options.getBoolean('mentionable') ?? false,
                    reason: 'Created by /role create',
                });
                return interaction.editReply('Created ' + role + '.');
            }

            const role = interaction.options.getRole('role');
            if (sub === 'delete') {
                assertAssignable(interaction, role);
                await role.delete('Deleted by /role delete');
                return interaction.editReply('Deleted the role.');
            }
            assertAssignable(interaction, role);

            if (sub === 'add' || sub === 'remove') {
                const member = await guild.members.fetch(interaction.options.getUser('member').id);
                assertTargetManage(interaction, member);
                assertAssignable(interaction, role, member);
                if (sub === 'add') {
                    await member.roles.add(role);
                    const minutes = interaction.options.getInteger('duration');
                    if (minutes) await client.db.set(tempRoleKey(guild.id, member.id, role.id), {
                        guildId: guild.id, userId: member.id, roleId: role.id, expiresAt: Date.now() + minutes * 60000,
                    });
                } else {
                    await member.roles.remove(role);
                    await client.db.delete(tempRoleKey(guild.id, member.id, role.id));
                }
                return interaction.editReply(sub === 'add'
                    ? 'Added ' + role + ' to ' + member + (interaction.options.getInteger('duration') ? ' for ' + interaction.options.getInteger('duration') + ' minutes.' : '.')
                    : 'Removed ' + role + ' from ' + member + '.');
            }
            if (sub === 'hoist') {
                await role.edit({ hoist: interaction.options.getBoolean('enabled') });
                return interaction.editReply('Updated role hoisting for ' + role + '.');
            }
            if (sub === 'mentionable') {
                await role.edit({ mentionable: interaction.options.getBoolean('enabled') });
                return interaction.editReply('Updated mentionability for ' + role + '.');
            }
            if (sub === 'icon') {
                await role.edit({ unicodeEmoji: interaction.options.getString('emoji') });
                return interaction.editReply('Updated the icon for ' + role + '.');
            }
            if (sub === 'topcolor') {
                await role.edit({ color: colorValue(interaction.options.getString('color')) });
                return interaction.editReply('Updated ' + role + ' color.');
            }
            if (sub === 'edit') {
                const changes = {};
                const name = interaction.options.getString('name');
                const color = interaction.options.getString('color');
                const hoist = interaction.options.getBoolean('hoist');
                const mentionable = interaction.options.getBoolean('mentionable');
                if (name !== null) changes.name = name;
                if (color !== null) changes.color = colorValue(color);
                if (hoist !== null) changes.hoist = hoist;
                if (mentionable !== null) changes.mentionable = mentionable;
                if (!Object.keys(changes).length) return interaction.editReply('Choose at least one field to change.');
                await role.edit(changes);
                return interaction.editReply('Updated ' + role + '.');
            }
        } catch (error) {
            return interaction.editReply({ embeds: [makeEmbed('Role command failed', error.message || 'The role update failed.', 'error')] });
        }
    },
};
