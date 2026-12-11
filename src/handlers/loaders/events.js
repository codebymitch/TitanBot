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

    // Simpan handler yang sudah terpasang per event supaya kalau loadEvents
    // terpanggil lagi pada client yang sama (mis. reload/hot-reload tanpa
    // restart penuh), listener tidak menumpuk. Listener menumpuk membuat bot
    // memproses setiap interaksi/pesan lebih dari sekali, sehingga balasannya
    // muncul dua kali persis (bubble duplikat) pada semua command.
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

            const existingHandler = registeredHandlers.get(event.name);
            if (existingHandler) {
                client.off(event.name, existingHandler);
                logger.warn(`Replacing existing listener for event ${event.name} to prevent duplicate handling`);
            }
            registeredHandlers.set(event.name, safeExecute);

            if (event.once) {
                client.once(event.name, safeExecute);
                logger.info(`✅ Registered once event: ${event.name}`);
            } else {
                client.on(event.name, safeExecute);
                logger.info(`✅ Registered event: ${event.name}`);
            }
        } catch (error) {
            logger.error(`Error loading event ${file}:`, error);
        }
    }
}