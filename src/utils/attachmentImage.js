/**
 * Helpers for turning an uploaded Discord attachment into an image we can embed.
 */

// Discord's default upload limit for bots is 20 MB.
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

function extensionFromType(contentType) {
    if (!contentType) return null;
    const map = {
        'image/png': 'png',
        'image/jpeg': 'jpg',
        'image/jpg': 'jpg',
        'image/gif': 'gif',
        'image/webp': 'webp',
    };
    return map[contentType.toLowerCase()] || null;
}

function extensionFromName(name) {
    const match = /\.[a-z0-9]+$/i.exec(String(name || ''));
    return match ? match[0].slice(1).toLowerCase() : null;
}

function isImageAttachment(attachment) {
    if (!attachment) return false;
    const type = attachment.contentType || '';
    if (type.startsWith('image/')) return true;
    return /\.(png|jpe?g|gif|webp)$/i.test(attachment.name || '');
}

function safeImageName(name, contentType) {
    const ext = extensionFromType(contentType) || extensionFromName(name) || 'png';
    const base = String(name || 'image')
        .replace(/\.[^.]+$/, '')
        .replace(/[^a-z0-9-_]/gi, '_')
        .slice(0, 40) || 'image';
    return `${base}.${ext}`;
}

/**
 * Validate and download an uploaded image attachment.
 * @returns {Promise<{ buffer: Buffer, name: string } | null>} null when the attachment is not a usable image.
 */
export async function fetchAttachmentImage(attachment) {
    if (!isImageAttachment(attachment)) return null;
    if (attachment.size && attachment.size > MAX_IMAGE_BYTES) return null;

    try {
        const response = await fetch(attachment.url);
        if (!response.ok) return null;

        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) return null;

        return { buffer, name: safeImageName(attachment.name, attachment.contentType) };
    } catch {
        return null;
    }
}

export default fetchAttachmentImage;
