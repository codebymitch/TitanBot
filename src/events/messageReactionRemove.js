import { Events } from 'discord.js';
import { handleReactionRoleEvent } from './messageReactionAdd.js';

export default {
    name: Events.MessageReactionRemove,
    async execute(reaction, user, client) {
        await handleReactionRoleEvent(reaction, user, client, false);
    },
};
