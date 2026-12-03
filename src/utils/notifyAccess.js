// notifyAccess.js
//
// Access control for the /notify management commands.
//
// Allowed: bot owners, the server owner, members with Administrator or
// Manage Server, and any role listed in the guild's notify config
// (`managerRoleIds`) so servers can delegate control without full admin.

import { PermissionFlagsBits } from 'discord.js';
import { isBotOwner } from '../config/bot.js';
import { replyUserError, ErrorTypes } from './errorHandler.js';
import { getNotifyConfig } from '../database/database.js';

/** Pure check — no side effects. */
export function memberCanManageNotify(interaction, config = null) {
  if (!interaction?.inGuild?.()) return false;

  if (isBotOwner(interaction.user?.id)) return true;
  if (interaction.guild?.ownerId === interaction.user?.id) return true;

  const member = interaction.member;
  if (!member?.permissions) return false;
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  if (member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;

  const managerRoles = config?.managerRoleIds ?? [];
  if (managerRoles.length > 0 && member.roles?.cache) {
    if (managerRoles.some((roleId) => member.roles.cache.has(roleId))) return true;
  }

  return false;
}

/**
 * Enforce access for a /notify subcommand. Replies with a clear error and
 * returns false when the member is not allowed to manage notifications.
 *
 * @returns {Promise<boolean>}
 */
export async function ensureNotifyManager(interaction, client) {
  if (!interaction.inGuild()) {
    await replyUserError(interaction, {
      type: ErrorTypes.VALIDATION,
      message: 'This command can only be used in a server.',
      context: { source: 'notifyAccess.ensureNotifyManager' },
    });
    return false;
  }

  let config = null;
  try {
    config = await getNotifyConfig(client, interaction.guildId);
  } catch {
    config = null;
  }

  if (memberCanManageNotify(interaction, config)) {
    return true;
  }

  await replyUserError(interaction, {
    type: ErrorTypes.PERMISSION,
    message:
      'You need **Administrator** or **Manage Server** (or a configured notify manager role) to manage notifications.',
    context: { source: 'notifyAccess.ensureNotifyManager', commandName: interaction.commandName },
  });
  return false;
}

export default { memberCanManageNotify, ensureNotifyManager };
