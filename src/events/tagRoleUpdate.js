// tagRoleUpdate.js
//
// Bereaksi terhadap perubahan Discord Server Tag (Primary Guild Tag) yang
// dikirim gateway lewat GUILD_MEMBER_UPDATE. discord.js mem-parse perubahan ini
// pada objek User sehingga di-emit sebagai event `userUpdate` (bukan
// `guildMemberUpdate`). Fitur ini memberi/mencabut role secara otomatis.

import { Events } from 'discord.js';
import { logger } from '../utils/logger.js';
import { handlePrimaryGuildUpdate } from '../services/tagRoleService.js';

export default {
    name: Events.UserUpdate,
    once: false,
    async execute(oldUser, newUser, client) {
        try {
            await handlePrimaryGuildUpdate(oldUser, newUser, client);
        } catch (error) {
            logger.error(`tagRoleUpdate error for user ${newUser?.id}:`, error);
        }
    },
};
