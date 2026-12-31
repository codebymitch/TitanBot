import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const hierarchy = new Set(['1492225496107450468','1507927781923749910','1492219451054096554','1507929401310842954','1495568844515966996','1507929465198743673','1492217600879624353','1507928604154003456','1492224262810112010','1495576457617870969']);
const targetOption = o => o.setName('member').setDescription('Server member').setRequired(true);
const roleOption = o => o.setName('role').setDescription('Role to manage').setRequired(true);
const dangerous = PermissionFlagsBits.Administrator | PermissionFlagsBits.ManageRoles | PermissionFlagsBits.ManageGuild | PermissionFlagsBits.ManageChannels | PermissionFlagsBits.BanMembers | PermissionFlagsBits.KickMembers | PermissionFlagsBits.ManageWebhooks | PermissionFlagsBits.ModerateMembers;
export default {
 data: new SlashCommandBuilder().setName('role').setDescription('Manage ordinary Dragon Sect roles').setDMPermission(false).setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
 .addSubcommand(s=>s.setName('add').setDescription('Assign a role').addUserOption(targetOption).addRoleOption(roleOption))
 .addSubcommand(s=>s.setName('remove').setDescription('Remove a role').addUserOption(targetOption).addRoleOption(roleOption))
 .addSubcommand(s=>s.setName('info').setDescription('Show member roles').addUserOption(targetOption)),
 category:'moderation',
 async execute(interaction) {
  const reply = content => InteractionHelper.universalReply(interaction,{content,flags:MessageFlags.Ephemeral,allowedMentions:{parse:[]}});
  const guild=interaction.guild;
  if (!guild || guild.id !== process.env.DRAGON_TENURE_GUILD_ID?.trim()) return reply('This command is restricted to Dragon Sect.');
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) return reply('Manage Roles permission is required.');
  try {
   const actor=await guild.members.fetch(interaction.user.id);
   const member=await guild.members.fetch(interaction.options.getUser('member',true).id);
   const action=interaction.options.getSubcommand();
   if(action==='info') return reply(`Roles for ${member.user.tag}: ${member.roles.cache.filter(r=>r.id!==guild.id).map(r=>r.name).join(', ').slice(0,1700)||'None'}`);
   const selectedRole = await interaction.options.getRole('role',true);
   if (!selectedRole) return reply('That role could not be found.');
   const role=await guild.roles.fetch(selectedRole.id);
   const me=await guild.members.fetchMe();
   if(!role || role.id===guild.id || role.managed || !role.editable || !me.permissions.has(PermissionFlagsBits.ManageRoles)) return reply('That role cannot be managed by the bot.');
   if(hierarchy.has(role.id) || (role.permissions.bitfield & dangerous)!==0n) return reply('Hierarchy and privileged roles are protected. Manage them directly through authorized Discord leadership.');
   if(member.id===actor.id || member.user.bot || member.id===guild.ownerId || !member.manageable || member.permissions.has(PermissionFlagsBits.Administrator) || member.roles.cache.has('1492225496107450468')) return reply('That member is protected or cannot be managed.');
   if(actor.id!==guild.ownerId && (actor.roles.highest.comparePositionTo(role)<=0 || actor.roles.highest.comparePositionTo(member.roles.highest)<=0)) return reply('Your highest role must be above the target member and role.');
   if(action==='add' && member.roles.cache.has(role.id)) return reply('Member already has that role.');
   if(action==='remove' && !member.roles.cache.has(role.id)) return reply('Member does not have that role.');
   const reason=`Manual ${interaction._isPrefixCommand ? 'text role' : '/role'} ${action} by ${actor.user.tag} (${actor.id})`;
   if(action==='add') await member.roles.add(role,reason); else await member.roles.remove(role,reason);
   console.log(`[DragonRole] ${action} member=${member.id} role=${role.id} actor=${actor.id}`);
   return reply(`${interaction._isPrefixCommand ? 'Your will has been carried out. ' : ''}${action==='add'?'Assigned':'Removed'} ${role.name} ${action==='add'?'to':'from'} ${member.user.tag}.`);
  } catch(error) { console.error('[DragonRole]',error.message); return reply('Role operation failed. Check bot permissions and Railway logs.'); }
 }
};
