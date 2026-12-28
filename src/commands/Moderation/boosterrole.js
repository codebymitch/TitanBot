import { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, MessageFlags } from 'discord.js';
import { getColor } from '../../config/bot.js';

const personalKey = (guildId, userId) => 'temp:boosterrole:personal:' + guildId + ':' + userId;
const sharedKey = (guildId, userId) => 'temp:boosterrole:shared:' + guildId + ':' + userId;
const configKey = guildId => 'temp:boosterrole:config:' + guildId;

function parseColor(value) {
    const text = String(value || '').replace(/^#/, '').trim();
    if (!/^[0-9a-f]{6}$/i.test(text)) throw new Error('Use a six digit hex color, such as #e53935.');
    return parseInt(text, 16);
}
function makeEmbed(title, description, color = 'info') {
    return new EmbedBuilder().setColor(getColor(color)).setTitle(title).setDescription(description).setTimestamp();
}
function randomColor() {
    return Math.floor(Math.random() * 0xffffff);
}
function commandData() {
    return new SlashCommandBuilder()
        .setName('boosterrole')
        .setDescription('Create and customize a personal server booster role')
        .setDMPermission(false)
        .addSubcommandGroup(group => group.setName('share').setDescription('Manage who can use your booster role')
            .addSubcommand(sub => sub.setName('set').setDescription('Let another member use your booster role')
                .addUserOption(o => o.setName('member').setDescription('Member to share with').setRequired(true)))
            .addSubcommand(sub => sub.setName('remove').setDescription('Remove a member’s access to your booster role')
                .addUserOption(o => o.setName('member').setDescription('Member to remove').setRequired(true)))
            .addSubcommand(sub => sub.setName('list').setDescription('List members with access to your booster role')))
        .addSubcommandGroup(group => group.setName('filter').setDescription('Manage roles blocked from booster-role linking')
            .addSubcommand(sub => sub.setName('add').setDescription('Block a role from being linked')
                .addRoleOption(o => o.setName('role').setDescription('Role to block').setRequired(true)))
            .addSubcommand(sub => sub.setName('remove').setDescription('Unblock a role from being linked')
                .addRoleOption(o => o.setName('role').setDescription('Role to unblock').setRequired(true))))
        .addSubcommand(sub => sub.setName('color').setDescription('Set your personal booster role color')
            .addStringOption(o => o.setName('color').setDescription('Hex color').setRequired(true)))
        .addSubcommand(sub => sub.setName('dominant').setDescription('Use your Discord profile accent color'))
        .addSubcommand(sub => sub.setName('random').setDescription('Choose a random color for your role'))
        .addSubcommand(sub => sub.setName('remove').setDescription('Delete your personal booster role'))
        .addSubcommand(sub => sub.setName('rename').setDescription('Rename your personal booster role')
            .addStringOption(o => o.setName('name').setDescription('New role name').setMaxLength(90).setRequired(true)))
        .addSubcommand(sub => sub.setName('icon').setDescription('Set a Unicode emoji role icon')
            .addStringOption(o => o.setName('emoji').setDescription('Unicode emoji').setRequired(true)))
        .addSubcommand(sub => sub.setName('clear').setDescription('Reset your role name and color'))
        .addSubcommand(sub => sub.setName('link').setDescription('Link an existing role as your booster role')
            .addRoleOption(o => o.setName('role').setDescription('Role to link').setRequired(true)))
        .addSubcommand(sub => sub.setName('menu').setDescription('Show booster role controls'));
}
async function getOrCreateRole(interaction) {
    const { guild, user, client } = interaction;
    const key = personalKey(guild.id, user.id);
    const roleId = await client.db.get(key);
    let role = roleId ? guild.roles.cache.get(roleId) : null;
    if (!role && roleId) await client.db.delete(key);
    if (!role) {
        role = await guild.roles.create({
            name: user.username + '’s Booster Role',
            color: user.accentColor || 0xe53935,
            reason: 'Personal role for a server booster',
        });
        await client.db.set(key, role.id);
    }
    if (role.position >= guild.members.me.roles.highest.position) throw new Error('Move my bot role above the booster role before editing it.');
    const member = await guild.members.fetch(user.id);
    if (!member.roles.cache.has(role.id)) await member.roles.add(role, 'Personal server booster role');
    return role;
}

export default {
    data: commandData(),
    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            const group = interaction.options.getSubcommandGroup(false);
            const sub = interaction.options.getSubcommand();
            const guild = interaction.guild;
            const client = interaction.client;
            const isManager = interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles);

            if (group === 'filter') {
                if (!isManager) return interaction.editReply('You need Manage Roles to edit the booster-role filter.');
                const role = interaction.options.getRole('role');
                const config = await client.db.get(configKey(guild.id), { blockedRoles: [] });
                const blocked = new Set(config.blockedRoles || []);
                if (sub === 'add') blocked.add(role.id);
                else blocked.delete(role.id);
                await client.db.set(configKey(guild.id), { ...config, blockedRoles: [...blocked] });
                return interaction.editReply((sub === 'add' ? 'Blocked ' : 'Unblocked ') + role + ' for personal-role linking.');
            }

            if (group === 'share') {
                const roleId = await client.db.get(personalKey(guild.id, interaction.user.id));
                if (!roleId) return interaction.editReply('Create a booster role first with /boosterrole color or /boosterrole menu.');
                const shares = new Set(await client.db.get(sharedKey(guild.id, interaction.user.id), []));
                if (sub === 'set') {
                    const user = interaction.options.getUser('member');
                    if (user.id === interaction.user.id) return interaction.editReply('Your role is already yours.');
                    const member = await guild.members.fetch(user.id);
                    const role = guild.roles.cache.get(roleId);
                    if (!role || role.position >= guild.members.me.roles.highest.position) return interaction.editReply('I cannot assign the linked booster role. Check my role position.');
                    await member.roles.add(role, 'Booster role shared by its owner');
                    shares.add(user.id);
                    await client.db.set(sharedKey(guild.id, interaction.user.id), [...shares]);
                    return interaction.editReply('Shared your booster role with <@' + user.id + '>.');
                }
                if (sub === 'remove') {
                    const user = interaction.options.getUser('member');
                    const member = await guild.members.fetch(user.id).catch(() => null);
                    const role = guild.roles.cache.get(roleId);
                    if (member && role && role.position < guild.members.me.roles.highest.position) await member.roles.remove(role, 'Booster role share removed').catch(() => {});
                    shares.delete(user.id);
                    await client.db.set(sharedKey(guild.id, interaction.user.id), [...shares]);
                    return interaction.editReply('Removed <@' + user.id + '> from your booster-role shares.');
                }
                return interaction.editReply(shares.size ? [...shares].map(id => '<@' + id + '>').join(', ') : 'You have not shared your booster role.');
            }

            if (sub === 'menu') {
                return interaction.editReply({ embeds: [makeEmbed('Booster role', 'Use /boosterrole color, rename, icon, share, clear, or remove. A personal role is created when you first customize it.')] });
            }

            if (sub === 'link') {
                if (!isManager) return interaction.editReply('You need Manage Roles to link an existing role.');
                const role = interaction.options.getRole('role');
                const config = await client.db.get(configKey(guild.id), { blockedRoles: [] });
                if (role.managed || role.id === guild.id || role.position >= guild.members.me.roles.highest.position || (config.blockedRoles || []).includes(role.id)) {
                    return interaction.editReply('That role is managed, too high, or blocked by the server filter.');
                }
                await client.db.set(personalKey(guild.id, interaction.user.id), role.id);
                return interaction.editReply('Linked ' + role + ' as your booster role.');
            }

            if (sub === 'remove') {
                const roleId = await client.db.get(personalKey(guild.id, interaction.user.id));
                if (!roleId) return interaction.editReply('You do not have a personal booster role.');
                const role = guild.roles.cache.get(roleId);
                if (role && role.position < guild.members.me.roles.highest.position) await role.delete('Removed personal booster role');
                await client.db.delete(personalKey(guild.id, interaction.user.id));
                return interaction.editReply('Removed your personal booster role.');
            }

            if (!interaction.member?.premiumSince && !isManager) {
                return interaction.editReply('Boost this server or ask a server manager to use these personal role controls.');
            }

            const role = await getOrCreateRole(interaction);
            if (sub === 'color') await role.edit({ color: parseColor(interaction.options.getString('color')) });
            else if (sub === 'dominant') await role.edit({ color: interaction.user.accentColor || 0xe53935 });
            else if (sub === 'random') await role.edit({ color: randomColor() });
            else if (sub === 'rename') await role.edit({ name: interaction.options.getString('name') });
            else if (sub === 'icon') await role.edit({ unicodeEmoji: interaction.options.getString('emoji') });
            else if (sub === 'clear') await role.edit({ name: interaction.user.username + '’s Booster Role', color: 0 });
            return interaction.editReply('Updated ' + role + '.');
        } catch (error) {
            return interaction.editReply({ embeds: [makeEmbed('Booster role failed', error.message || 'The role could not be updated.', 'error')] });
        }
    },
};
