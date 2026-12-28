import { PermissionFlagsBits, MessageFlags } from 'discord.js';

export default {
    name: 'autorole_role',
    async execute(interaction, client, args) {
        const messageId = args[0];
        const data = await client.db.get('temp:autorole:button:' + interaction.guildId + ':' + messageId);
        if (!data) return interaction.reply({ content: 'This role button is no longer configured.', flags: MessageFlags.Ephemeral });
        const role = interaction.guild.roles.cache.get(data.roleId);
        const member = await interaction.guild.members.fetch(interaction.user.id);
        const bot = interaction.guild.members.me;
        if (!role || !bot?.permissions.has(PermissionFlagsBits.ManageRoles) || role.position >= bot.roles.highest.position) {
            return interaction.reply({ content: 'I cannot assign that role. Ask a server manager to check my role position and permissions.', flags: MessageFlags.Ephemeral });
        }
        if (member.roles.cache.has(role.id)) {
            await member.roles.remove(role, 'Self-serve role button');
            return interaction.reply({ content: 'Removed ' + role + '.', flags: MessageFlags.Ephemeral });
        }
        await member.roles.add(role, 'Self-serve role button');
        return interaction.reply({ content: 'Added ' + role + '.', flags: MessageFlags.Ephemeral });
    },
};
