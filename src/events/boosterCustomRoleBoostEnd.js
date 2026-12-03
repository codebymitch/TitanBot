import { Events } from 'discord.js';
import { logger } from '../utils/logger.js';
import { removeBoosterRoleForMember } from '../services/boosterCustomRoleService.js';

export default {
    name: Events.GuildMemberUpdate,
    once: false,

    async execute(oldMember, newMember) {
        if (!oldMember?.premiumSince || newMember?.premiumSince) return;

        const removed = await removeBoosterRoleForMember(
            newMember.client,
            newMember.guild,
            newMember.id,
            'Automatically remove custom role after Server Boost ended',
        );
        if (removed) {
            logger.info(`Removed booster custom role for ${newMember.id} after their boost ended in ${newMember.guild.id}.`);
        }
    },
};
