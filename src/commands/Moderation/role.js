import {
  MessageFlags,
  PermissionFlagsBits,
  PermissionsBitField,
  SlashCommandBuilder,
} from 'discord.js';
import { createGameEmbed } from '../Fun/modules/gameUtils.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import { getWelcomeConfig, updateWelcomeConfig } from '../../utils/database.js';
import { logger } from '../../utils/logger.js';

const PERMISSION_PRESETS = {
  administrator: {
    label: 'Administrator',
    perms: [PermissionFlagsBits.Administrator],
  },
  moderator: {
    label: 'Moderator (Kick, Ban, Manage Messages, Timeout)',
    perms: [
      PermissionFlagsBits.KickMembers,
      PermissionFlagsBits.BanMembers,
      PermissionFlagsBits.ManageMessages,
      PermissionFlagsBits.ModerateMembers,
    ],
  },
  event_host: {
    label: 'Event Host (Manage Events, Manage Messages)',
    perms: [
      PermissionFlagsBits.ManageEvents,
      PermissionFlagsBits.ManageMessages,
    ],
  },
  member: {
    label: 'Member (Send Messages, Connect, Speak)',
    perms: [
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.Connect,
      PermissionFlagsBits.Speak,
    ],
  },
  none: {
    label: 'None (Inherit Server Defaults)',
    perms: [],
  },
};

const PERMISSION_CHOICES = [
  { name: 'Administrator', value: 'Administrator' },
  { name: 'Manage Server', value: 'ManageGuild' },
  { name: 'Manage Channels', value: 'ManageChannels' },
  { name: 'Manage Roles', value: 'ManageRoles' },
  { name: 'Kick Members', value: 'KickMembers' },
  { name: 'Ban Members', value: 'BanMembers' },
  { name: 'Timeout Members', value: 'ModerateMembers' },
  { name: 'Manage Messages', value: 'ManageMessages' },
  { name: 'Manage Events', value: 'ManageEvents' },
  { name: 'Send Messages', value: 'SendMessages' },
  { name: 'Connect (Voice)', value: 'Connect' },
  { name: 'Speak (Voice)', value: 'Speak' },
];

function checkRoleHierarchy(guild, executorMember, role) {
  const botMember = guild.members.me;
  if (!botMember) {
    return 'Could not resolve bot member in this server.';
  }
  if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return 'I need the **Manage Roles** permission to manage roles.';
  }
  if (role.managed) {
    return `**${role.name}** is managed by an integration/bot and cannot be edited or assigned manually.`;
  }
  if (role.id === guild.roles.everyone.id) {
    return 'You cannot assign or remove `@everyone`.';
  }
  if (role.position >= botMember.roles.highest.position) {
    return `I cannot modify **${role.name}** because it is equal to or higher than my highest role (**${botMember.roles.highest.name}**). Move my role above it in Server Settings -> Roles.`;
  }
  if (
    executorMember &&
    guild.ownerId !== executorMember.id &&
    role.position >= executorMember.roles.highest.position
  ) {
    return `You cannot modify **${role.name}** because it is equal to or higher than your highest role.`;
  }
  return null;
}

export default {
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('role')
    .setDescription('Create roles, update permissions, assign roles, and configure auto-roles')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .setDMPermission(false)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('create')
        .setDescription('Create a new role with optional color, hoist, and permission preset')
        .addStringOption((option) =>
          option
            .setName('name')
            .setDescription('Name of the new role')
            .setRequired(true)
            .setMaxLength(100),
        )
        .addStringOption((option) =>
          option
            .setName('color')
            .setDescription('Choose a preset hex color or enter custom #RRGGBB')
            .setRequired(false)
            .setMaxLength(7)
            .setAutocomplete(true),
        )
        .addBooleanOption((option) =>
          option
            .setName('hoist')
            .setDescription('Display role members separately in the member list (default: false)')
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName('permission_preset')
            .setDescription('Optional permission preset to apply')
            .setRequired(false)
            .addChoices(
              { name: 'Administrator', value: 'administrator' },
              { name: 'Moderator (Kick/Ban/ManageMessages/Timeout)', value: 'moderator' },
              { name: 'Event Host (ManageEvents/ManageMessages)', value: 'event_host' },
              { name: 'Member (SendMessages/Connect/Speak)', value: 'member' },
              { name: 'None', value: 'none' },
            ),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('permissions')
        .setDescription('Grant or revoke a permission on an existing role')
        .addRoleOption((option) =>
          option.setName('role').setDescription('The role to update').setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName('action')
            .setDescription('Whether to grant or revoke the permission')
            .setRequired(true)
            .addChoices(
              { name: 'Grant', value: 'grant' },
              { name: 'Revoke', value: 'revoke' },
            ),
        )
        .addStringOption((option) =>
          option
            .setName('permission')
            .setDescription('The permission to grant or revoke')
            .setRequired(true)
            .addChoices(...PERMISSION_CHOICES),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('give')
        .setDescription('Assign a role to a server member')
        .addUserOption((option) =>
          option.setName('member').setDescription('Member to give the role to').setRequired(true),
        )
        .addRoleOption((option) =>
          option.setName('role').setDescription('Role to assign').setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('remove')
        .setDescription('Remove a role from a server member')
        .addUserOption((option) =>
          option.setName('member').setDescription('Member to remove the role from').setRequired(true),
        )
        .addRoleOption((option) =>
          option.setName('role').setDescription('Role to remove').setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('autorole')
        .setDescription('Set or clear the automatic starter role assigned when members or bots join')
        .addStringOption((option) =>
          option
            .setName('target')
            .setDescription('Apply to new human members or bots')
            .setRequired(true)
            .addChoices(
              { name: 'Members (Humans)', value: 'human' },
              { name: 'Bots', value: 'bot' },
            ),
        )
        .addRoleOption((option) =>
          option
            .setName('role')
            .setDescription('Role to auto-assign on join (omit to clear current auto-role)')
            .setRequired(false),
        ),
    ),
  category: 'Moderation',

  async autocomplete(interaction) {
    const focused = String(interaction.options.getFocused() || '').trim().toLowerCase();
    const presets = [
      { name: '❤️ Crimson Red (#EF4444)', value: '#EF4444' },
      { name: '💚 Emerald Green (#10B981)', value: '#10B981' },
      { name: '💛 Royal Gold (#F59E0B)', value: '#F59E0B' },
      { name: '💜 Electric Violet (#8B5CF6)', value: '#8B5CF6' },
      { name: '🩵 Neon Cyan (#06B6D4)', value: '#06B6D4' },
      { name: '🩷 Coral Magenta (#FF2E93)', value: '#FF2E93' },
      { name: '💙 Sky Blue (#38BDF8)', value: '#38BDF8' },
      { name: '🛡️ Admin Red (#E74C3C)', value: '#E74C3C' },
      { name: '🔮 Moderator Purple (#9B59B6)', value: '#9B59B6' },
      { name: '🤍 Crisp White (#FFFFFF)', value: '#FFFFFF' },
    ];
    const filtered = presets.filter(
      (p) => !focused || p.name.toLowerCase().includes(focused) || p.value.toLowerCase().includes(focused),
    );
    if (/^#?[0-9a-f]{6}$/i.test(focused)) {
      const hex = focused.startsWith('#') ? focused.toUpperCase() : `#${focused.toUpperCase()}`;
      if (!filtered.some((p) => p.value === hex)) {
        filtered.unshift({ name: `🎨 Custom Color (${hex})`, value: hex });
      }
    }
    await interaction.respond(filtered.slice(0, 25)).catch(() => {});
  },

  async execute(interaction, guildConfig, client) {
    const deferred = await InteractionHelper.safeDefer(interaction, {
      flags: MessageFlags.Ephemeral,
    });
    if (!deferred) return;

    if (!interaction.guild) {
      return await replyUserError(interaction, {
        type: ErrorTypes.VALIDATION,
        message: 'This command can only be used inside a server.',
      });
    }

    const guild = interaction.guild;
    const isOwner = guild.ownerId === interaction.user.id;
    const hasPerm =
      isOwner ||
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles);

    if (!hasPerm) {
      return await replyUserError(interaction, {
        type: ErrorTypes.PERMISSION,
        message: 'You need **Manage Roles** or **Administrator** permission to use `/role`.',
      });
    }

    const botMember = guild.members.me;
    if (!botMember?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
      return await replyUserError(interaction, {
        type: ErrorTypes.PERMISSION,
        message: 'I need the **Manage Roles** permission to execute `/role` commands.',
      });
    }

    const subcommand = interaction.options.getSubcommand();

    if (subcommand === 'create') {
      const name = interaction.options.getString('name', true).trim();
      const rawColor = interaction.options.getString('color')?.trim() || null;
      const hoist = interaction.options.getBoolean('hoist') || false;
      const presetKey = interaction.options.getString('permission_preset') || 'none';
      const preset = PERMISSION_PRESETS[presetKey] || PERMISSION_PRESETS.none;

      if (
        presetKey === 'administrator' &&
        !isOwner &&
        !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
      ) {
        return await replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message: 'Only server administrators can create a role with the **Administrator** preset.',
        });
      }

      let colorInt = null;
      if (rawColor) {
        const cleaned = rawColor.startsWith('#') ? rawColor.slice(1) : rawColor;
        if (!/^[0-9A-Fa-f]{6}$/.test(cleaned)) {
          return await replyUserError(interaction, {
            type: ErrorTypes.VALIDATION,
            message: 'Invalid hex color. Use a 6-digit hex code like `#1ABC9C`.',
          });
        }
        colorInt = Number.parseInt(cleaned, 16);
      }

      try {
        const createdRole = await guild.roles.create({
          name,
          colors: colorInt !== null ? { primaryColor: colorInt } : undefined,
          hoist,
          permissions: preset.perms,
          reason: `Created via /role create by ${interaction.user.tag}`,
        });

        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: '✅ Role Created',
              description: `Successfully created role ${createdRole} (**${createdRole.name}**).`,
              color: 'success',
              fields: [
                { name: 'Color', value: rawColor ? `#${rawColor.replace('#', '').toUpperCase()}` : 'Default', inline: true },
                { name: 'Hoisted', value: hoist ? 'Yes' : 'No', inline: true },
                { name: 'Preset', value: preset.label, inline: false },
              ],
            }),
          ],
        });
      } catch (error) {
        logger.error('Failed to create role:', error);
        return await replyUserError(interaction, {
          type: ErrorTypes.DISCORD_API,
          message: 'Could not create that role. Verify my role permissions and try again.',
        });
      }
    }

    if (subcommand === 'permissions') {
      const role = interaction.options.getRole('role', true);
      const action = interaction.options.getString('action', true);
      const permName = interaction.options.getString('permission', true);

      const hierarchyError = checkRoleHierarchy(guild, interaction.member, role);
      if (hierarchyError) {
        return await replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message: hierarchyError,
        });
      }

      const permFlag = PermissionFlagsBits[permName];
      if (!permFlag) {
        return await replyUserError(interaction, {
          type: ErrorTypes.VALIDATION,
          message: 'Invalid permission selected.',
        });
      }

      if (
        permName === 'Administrator' &&
        !isOwner &&
        !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
      ) {
        return await replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message: 'Only server administrators can grant or revoke **Administrator**.',
        });
      }

      const nextPerms = new PermissionsBitField(role.permissions);
      if (action === 'grant') {
        nextPerms.add(permFlag);
      } else {
        nextPerms.remove(permFlag);
      }

      try {
        await role.setPermissions(
          nextPerms,
          `Updated via /role permissions (${action} ${permName}) by ${interaction.user.tag}`,
        );

        const label = PERMISSION_CHOICES.find((c) => c.value === permName)?.name || permName;
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: '🛡️ Role Permissions Updated',
              description: `${action === 'grant' ? 'Granted' : 'Revoked'} **${label}** on ${role}.`,
              color: 'success',
            }),
          ],
        });
      } catch (error) {
        logger.error('Failed to update role permissions:', error);
        return await replyUserError(interaction, {
          type: ErrorTypes.DISCORD_API,
          message: 'Failed to update role permissions. Ensure I hold that permission myself.',
        });
      }
    }

    if (subcommand === 'give' || subcommand === 'remove') {
      const targetUser = interaction.options.getUser('member', true);
      const role = interaction.options.getRole('role', true);

      const hierarchyError = checkRoleHierarchy(guild, interaction.member, role);
      if (hierarchyError) {
        return await replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message: hierarchyError,
        });
      }

      const targetMember = await guild.members.fetch(targetUser.id).catch(() => null);
      if (!targetMember) {
        return await replyUserError(interaction, {
          type: ErrorTypes.USER_INPUT,
          message: 'That user is not a member of this server.',
        });
      }

      if (subcommand === 'give') {
        if (targetMember.roles.cache.has(role.id)) {
          return await InteractionHelper.safeEditReply(interaction, {
            embeds: [
              createGameEmbed({
                title: 'ℹ️ Role Already Assigned',
                description: `${targetMember} already has the ${role} role.`,
                color: 'info',
              }),
            ],
          });
        }

        await targetMember.roles.add(role, `Assigned via /role give by ${interaction.user.tag}`);
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: '✅ Role Assigned',
              description: `Gave ${role} to ${targetMember}.`,
              color: 'success',
            }),
          ],
        });
      }

      if (!targetMember.roles.cache.has(role.id)) {
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: 'ℹ️ Role Not Present',
              description: `${targetMember} does not have the ${role} role.`,
              color: 'info',
            }),
          ],
        });
      }

      await targetMember.roles.remove(role, `Removed via /role remove by ${interaction.user.tag}`);
      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: '✅ Role Removed',
            description: `Removed ${role} from ${targetMember}.`,
            color: 'success',
          }),
        ],
      });
    }

    if (subcommand === 'autorole') {
      const target = interaction.options.getString('target', true);
      const role = interaction.options.getRole('role');
      const field = target === 'bot' ? 'botRoleIds' : 'roleIds';
      const targetLabel = target === 'bot' ? 'new bots' : 'new members';

      if (!role) {
        await updateWelcomeConfig(client, guild.id, { [field]: [] });
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createGameEmbed({
              title: '🧹 Auto-Role Cleared',
              description: `Cleared the automatic starter role for **${targetLabel}** in PostgreSQL.`,
              color: 'info',
            }),
          ],
        });
      }

      const hierarchyError = checkRoleHierarchy(guild, interaction.member, role);
      if (hierarchyError) {
        return await replyUserError(interaction, {
          type: ErrorTypes.PERMISSION,
          message: hierarchyError,
        });
      }

      await updateWelcomeConfig(client, guild.id, { [field]: [role.id] });
      const currentConfig = await getWelcomeConfig(client, guild.id);

      return await InteractionHelper.safeEditReply(interaction, {
        embeds: [
          createGameEmbed({
            title: '✅ Auto-Role Saved',
            description: `Fallen Angel will automatically assign ${role} to **${targetLabel}** when they join.`,
            color: 'success',
            fields: [
              {
                name: 'Member Auto-Role',
                value: currentConfig.roleIds?.[0] ? `<@&${currentConfig.roleIds[0]}>` : 'None',
                inline: true,
              },
              {
                name: 'Bot Auto-Role',
                value: currentConfig.botRoleIds?.[0] ? `<@&${currentConfig.botRoleIds[0]}>` : 'None',
                inline: true,
              },
            ],
          }),
        ],
      });
    }
  },
};
