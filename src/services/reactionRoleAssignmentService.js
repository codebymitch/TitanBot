import { hasDangerousPermissions, normalizeReactionRolePanel } from './reactionRoleService.js';

function getMemberPanelRoleIds(member, roleIds) {
    return roleIds.filter((roleId) => member.roles.cache.has(roleId));
}

async function getBotMember(guild) {
    return guild.members.me ?? guild.members.fetchMe().catch(() => null);
}

export async function applyReactionRoleSelection({ guild, member, panelData, selectedRoleIds }) {
    const panel = normalizeReactionRolePanel(panelData);
    const availableRoleIds = new Set(panel.roles);
    const selected = [...new Set(selectedRoleIds || [])];

    if (selected.some((roleId) => !availableRoleIds.has(roleId))) {
        throw new Error('The selected role is not part of this reaction role panel.');
    }
    if (panel.selectionMode === 'single' && selected.length > 1) {
        throw new Error('This panel only allows one role at a time.');
    }

    const botMember = await getBotMember(guild);
    if (!botMember?.permissions.has('ManageRoles')) {
        throw new Error('The bot is missing the Manage Roles permission.');
    }

    const botHighestPosition = botMember.roles.highest.position;
    const added = [];
    const removed = [];
    const skipped = [];

    for (const roleId of panel.roles) {
        const shouldHaveRole = selected.includes(roleId);
        const role = guild.roles.cache.get(roleId);
        if (!role) {
            if (shouldHaveRole) skipped.push(roleId);
            continue;
        }

        const currentlyHasRole = member.roles.cache.has(roleId);
        if (shouldHaveRole === currentlyHasRole) continue;

        if (role.managed || role.id === guild.id || role.position >= botHighestPosition) {
            skipped.push(role.name);
            continue;
        }

        if (shouldHaveRole && hasDangerousPermissions(role)) {
            skipped.push(role.name);
            continue;
        }

        try {
            if (shouldHaveRole) {
                await member.roles.add(role);
                added.push(role.name);
            } else {
                await member.roles.remove(role);
                removed.push(role.name);
            }
        } catch {
            skipped.push(role.name);
        }
    }

    return { added, removed, skipped };
}

export async function toggleReactionRole({ guild, member, panelData, roleId }) {
    const panel = normalizeReactionRolePanel(panelData);
    if (!panel.roles.includes(roleId)) {
        throw new Error('This role is not part of the reaction role panel.');
    }

    const heldRoleIds = getMemberPanelRoleIds(member, panel.roles);
    if (panel.selectionMode === 'single') {
        const selectedRoleIds = heldRoleIds.includes(roleId) ? [] : [roleId];
        return applyReactionRoleSelection({ guild, member, panelData: panel, selectedRoleIds });
    }

    const selectedRoleIds = heldRoleIds.includes(roleId)
        ? heldRoleIds.filter((id) => id !== roleId)
        : [...heldRoleIds, roleId];
    return applyReactionRoleSelection({ guild, member, panelData: panel, selectedRoleIds });
}
