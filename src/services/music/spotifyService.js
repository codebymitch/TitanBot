import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { deleteFromDb, getFromDb, setInDb } from '../../utils/database.js';

const SPOTIFY_API = 'https://api.spotify.com/v1';
const SPOTIFY_AUTH = 'https://accounts.spotify.com';
const tokenKey = (userId) => `temp:music:spotify:${userId}`;
const pendingLinks = new Map();
const SCOPES = [
    'user-read-private',
    'user-read-playback-state',
    'user-modify-playback-state',
    'user-library-modify',
    'user-top-read',
].join(' ');

function getSpotifyConfig() {
    const { SPOTIFY_CLIENT_ID: clientId, SPOTIFY_CLIENT_SECRET: clientSecret, SPOTIFY_REDIRECT_URI: redirectUri } = process.env;
    if (!clientId || !clientSecret || !redirectUri) {
        throw new Error('Spotify is not configured. Set SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, and SPOTIFY_REDIRECT_URI in Railway.');
    }
    return { clientId, clientSecret, redirectUri };
}

function encryptionKey() {
    return createHash('sha256').update(getSpotifyConfig().clientSecret).digest();
}

function encryptToken(token) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(token), 'utf8'), cipher.final()]);
    return { version: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), value: encrypted.toString('base64') };
}

function decryptToken(payload) {
    try {
        const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(payload.iv, 'base64'));
        decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));
        const decrypted = Buffer.concat([decipher.update(Buffer.from(payload.value, 'base64')), decipher.final()]);
        return JSON.parse(decrypted.toString('utf8'));
    } catch {
        throw new Error('Your Spotify link needs to be refreshed. Run /music spotify login again.');
    }
}

async function saveToken(userId, token) {
    const stored = await setInDb(tokenKey(userId), encryptToken(token));
    if (!stored) {
        throw new Error('Could not save the Spotify link. Check that the bot database is available, then try again.');
    }
}

function tokenRequest(body, clientId, clientSecret) {
    return fetch(`${SPOTIFY_AUTH}/api/token`, {
        method: 'POST',
        headers: {
            Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams(body),
    });
}

export function beginSpotifyLink(userId) {
    const { clientId, redirectUri } = getSpotifyConfig();
    const state = randomBytes(24).toString('hex');
    pendingLinks.set(state, { userId, expiresAt: Date.now() + 10 * 60 * 1000 });

    const url = new URL(`${SPOTIFY_AUTH}/authorize`);
    url.search = new URLSearchParams({
        client_id: clientId,
        response_type: 'code',
        redirect_uri: redirectUri,
        scope: SCOPES,
        state,
        show_dialog: 'true',
    }).toString();
    return url.toString();
}

export async function handleSpotifyCallback(req, res) {
    try {
        const { clientId, clientSecret, redirectUri } = getSpotifyConfig();
        const state = String(req.query.state || '');
        const pending = pendingLinks.get(state);
        pendingLinks.delete(state);
        if (!pending || pending.expiresAt < Date.now()) {
            return res.status(400).send('That Spotify linking request expired. Return to Discord and run /music spotify login again.');
        }
        if (req.query.error || !req.query.code) {
            return res.status(400).send('Spotify did not complete the account link. Return to Discord and try again.');
        }

        const response = await tokenRequest({
            grant_type: 'authorization_code',
            code: String(req.query.code),
            redirect_uri: redirectUri,
        }, clientId, clientSecret);
        const body = await response.json();
        if (!response.ok) {
            return res.status(502).send('Spotify could not finish linking this account. Run /music spotify login again.');
        }

        await saveToken(pending.userId, {
            accessToken: body.access_token,
            refreshToken: body.refresh_token,
            expiresAt: Date.now() + Number(body.expires_in || 3600) * 1000,
        });
        return res.status(200).send('Spotify is linked to your Moni Mod account. You can close this page and return to Discord.');
    } catch (error) {
        return res.status(503).send(error.message || 'Spotify linking is temporarily unavailable.');
    }
}

async function getToken(userId) {
    const stored = await getFromDb(tokenKey(userId), null);
    if (!stored) {
        throw new Error('Link Spotify first with /music spotify login.');
    }

    const token = decryptToken(stored);
    if (token.expiresAt > Date.now() + 60_000) {
        return token;
    }

    if (!token.refreshToken) {
        throw new Error('Your Spotify link expired. Run /music spotify login again.');
    }
    const { clientId, clientSecret } = getSpotifyConfig();
    const response = await tokenRequest({ grant_type: 'refresh_token', refresh_token: token.refreshToken }, clientId, clientSecret);
    const body = await response.json();
    if (!response.ok) {
        throw new Error('Spotify link expired. Run /music spotify login again.');
    }
    const refreshed = {
        accessToken: body.access_token,
        refreshToken: body.refresh_token || token.refreshToken,
        expiresAt: Date.now() + Number(body.expires_in || 3600) * 1000,
    };
    await saveToken(userId, refreshed);
    return refreshed;
}

export async function spotifyRequest(userId, method, path, body) {
    const token = await getToken(userId);
    const response = await fetch(`${SPOTIFY_API}${path}`, {
        method,
        headers: {
            Authorization: `Bearer ${token.accessToken}`,
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status === 204) {
        return null;
    }
    const text = await response.text();
    let payload = null;
    try {
        payload = text ? JSON.parse(text) : null;
    } catch {
        payload = null;
    }
    if (!response.ok) {
        const detail = payload?.error?.message || (response.status === 403
            ? 'Spotify denied this action. Playback controls need a Spotify Premium account and an active device.'
            : `Spotify returned an error (${response.status}).`);
        throw new Error(detail);
    }
    return payload;
}

export async function unlinkSpotify(userId) {
    await deleteFromDb(tokenKey(userId));
}

export async function searchSpotifyTracks(userId, query) {
    const data = await spotifyRequest(userId, 'GET', `/search?type=track&limit=5&q=${encodeURIComponent(query)}`);
    return data?.tracks?.items || [];
}

async function findSpotifyTrack(userId, query) {
    const uriMatch = String(query).match(/(?:spotify:track:|open\.spotify\.com\/track\/)([A-Za-z0-9]+)/i);
    if (uriMatch) {
        return { uri: `spotify:track:${uriMatch[1]}` };
    }
    const tracks = await searchSpotifyTracks(userId, query);
    if (!tracks.length) {
        throw new Error('No Spotify tracks matched that search.');
    }
    return tracks[0];
}

export async function spotifyDeviceList(userId) {
    return spotifyRequest(userId, 'GET', '/me/player/devices');
}

export async function spotifyTransferDevice(userId, deviceId) {
    return spotifyRequest(userId, 'PUT', '/me/player', { device_ids: [deviceId], play: false });
}

export async function spotifyPlaybackAction(userId, action, value) {
    if (action === 'next') return spotifyRequest(userId, 'POST', '/me/player/next');
    if (action === 'previous') return spotifyRequest(userId, 'POST', '/me/player/previous');
    if (action === 'pause') return spotifyRequest(userId, 'PUT', '/me/player/pause');
    if (action === 'resume') return spotifyRequest(userId, 'PUT', '/me/player/play');
    if (action === 'repeat') return spotifyRequest(userId, 'PUT', `/me/player/repeat?state=${value || 'track'}`);
    if (action === 'shuffle') return spotifyRequest(userId, 'PUT', `/me/player/shuffle?state=${value ? 'true' : 'false'}`);
    if (action === 'seek') return spotifyRequest(userId, 'PUT', `/me/player/seek?position_ms=${Math.max(0, Number(value) * 1000)}`);
    if (action === 'volume') return spotifyRequest(userId, 'PUT', `/me/player/volume?volume_percent=${Math.max(0, Math.min(100, Number(value)))}`);
    if (action === 'queue' || action === 'play') {
        const track = await findSpotifyTrack(userId, value);
        if (action === 'queue') {
            return spotifyRequest(userId, 'POST', `/me/player/queue?uri=${encodeURIComponent(track.uri)}`);
        }
        return spotifyRequest(userId, 'PUT', '/me/player/play', { uris: [track.uri] });
    }
    throw new Error('Unknown Spotify action.');
}

export async function spotifyLikeCurrent(userId, shouldLike) {
    const current = await spotifyRequest(userId, 'GET', '/me/player/currently-playing');
    const trackId = current?.item?.id;
    if (!trackId) throw new Error('Spotify is not playing a track right now.');
    return spotifyRequest(userId, shouldLike ? 'PUT' : 'DELETE', `/me/tracks?ids=${encodeURIComponent(trackId)}`);
}

export async function spotifyCurrentTrack(userId) {
    return spotifyRequest(userId, 'GET', '/me/player/currently-playing');
}

export async function spotifyTopList(userId, type, range = 'medium_term') {
    const endpoint = type === 'artists' ? 'artists' : 'tracks';
    return spotifyRequest(userId, 'GET', `/me/top/${endpoint}?time_range=${encodeURIComponent(range)}&limit=5`);
}
