import { readdir } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { logger } from '../../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export default async function loadEvents(client) {
    const eventsPath = join(__dirname, '../../events');
    const entries = await readdir(eventsPath, { withFileTypes: true });
    const eventFiles = entries
        .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
        .map((entry) => entry.name);

    logger.info(`Found ${eventFiles.length} event files to load`);

    for (const file of eventFiles) {
        const filePath = join(eventsPath, file);
        try {
            const moduleUrl = pathToFileURL(filePath).href;
            const imported = await import(moduleUrl);
            const event = imported?.default;

            if (!event || typeof event !== 'object') {
                logger.warn(`Event file ${file} does not export a default object.`);
                continue;
            }

            if (!event.name || typeof event.execute !== 'function') {
                logger.warn(`Event ${file} is missing required "name" or "execute" properties.`);
                continue;
            }

            const safeExecute = async (...args) => {
                try {
                    await event.execute(...args, client);
                } catch (error) {
                    logger.error(`Error executing event ${event.name} (${file}):`, error);
                }
            };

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
