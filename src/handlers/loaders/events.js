import { readdir } from 'fs/promises';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { logger } from '../../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export default async function loadEvents(client) {
    const eventsPath = join(__dirname, '../../events');
    const eventFiles = await readdir(eventsPath).then(files => files.filter(file => file.endsWith('.js')));

    logger.info(`Found ${eventFiles.length} event files to load`);

    // Beberapa file event memang mendengarkan event Discord yang sama, mis.
    // boosterGreet.js, boosterCustomRoleBoostEnd.js dan guildMemberUpdate.js
    // semuanya handle guildMemberUpdate. Jadi index di sini memakai PATH FILE
    // sebagai kunci, bukan nama event. Dengan begitu setiap file tetap punya
    // listener sendiri, tapi tetap idempoten: kalau loadEvents dipanggil ulang
    // (hot-reload), hanya listener dari file yang sama yang diganti, sehingga
    // tidak ada handler yang tertimpa dan tidak ada listener yang menumpuk.
    if (!client.__titanEventHandlers) {
        client.__titanEventHandlers = new Map();
    }
    const registeredHandlers = client.__titanEventHandlers;

    for (const file of eventFiles) {
        const filePath = join(eventsPath, file);
        try {
            const { default: event } = await import(`file://${filePath}`);

            if (!event?.name || typeof event.execute !== 'function') {
                logger.warn(`Event ${file} is missing required "name" or "execute" properties.`);
                continue;
            }

            const safeExecute = async (...args) => {
                try {
                    await event.execute(...args, client);
                } catch (error) {
                    logger.error(`Error executing event ${event.name}:`, error);
                }
            };

            const previous = registeredHandlers.get(filePath);
            if (previous) {
                client.off(previous.eventName, previous.handler);
                logger.debug(`Reloaded listener for event ${event.name} from ${file}`);
            }
            registeredHandlers.set(filePath, { eventName: event.name, handler: safeExecute });

            if (event.once) {
                client.once(event.name, safeExecute);
                logger.info(`✅ Registered once event: ${event.name} (${file})`);
            } else {
                client.on(event.name, safeExecute);
                logger.info(`✅ Registered event: ${event.name} (${file})`);
            }
        } catch (error) {
            logger.error(`Error loading event ${file}:`, error);
        }
    }
}