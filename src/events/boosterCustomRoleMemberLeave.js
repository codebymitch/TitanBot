import { Events } from 'discord.js';
import { removeBoosterRoleForMember } from '../services/boosterCustomRoleService.js';

export default {
    name: Events.GuildMemberRemove,
    once: false,

    async execute(member) {
        await removeBoosterRoleForMember(
            member.client,
            member.guild,
            member.id,
            'Automatically remove custom role after its owner left the server',
        );
    },
};
