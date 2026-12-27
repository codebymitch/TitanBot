import { handleApiRequest } from '../lib/router.js';
import { sendJson } from '../lib/security.js';

export default async function handler(req, res) {
  try {
    const parsed = new URL(req.url, 'https://local.invalid');
    const route = parsed.searchParams.get('route');
    if (!route) {
      return sendJson(req, res, 404, { error: 'Not found.' });
    }

    const pathname = route.startsWith('/') ? route : `/${route}`;
    const url = new URL(`https://local.invalid${pathname}`);
    for (const [key, value] of parsed.searchParams.entries()) {
      if (key !== 'route') url.searchParams.append(key, value);
    }

    return await handleApiRequest(req, res, pathname, url);
  } catch (error) {
    console.error('FallenAngel Vercel API error:', error);
    if (!res.headersSent) {
      return sendJson(req, res, 500, { error: 'Internal server error.' });
    }
    res.end();
  }
}
