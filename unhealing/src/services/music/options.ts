// Pure configuration and compatibility helpers, independent of Discord or Lavalink.
export interface MusicNode { host: string; port: number; password: string; secure: boolean; name: string }
export const musicActions = ['play','join','leave','pause','resume','skip','stop','queue','nowplaying','volume','loop','shuffle','seek','remove','move','clear','247','autoplay'] as const;
export type MusicAction = typeof musicActions[number];
export function musicShortcut(input: string): string {
  const m = /^([^\s]+)([\s\S]*)$/.exec(input.trim());
  if (!m) return input;
  const first = m[1].toLowerCase();
  const aliases: Record<string,string> = { np: 'nowplaying', disconnect: 'leave' };
  const action = aliases[first] ?? first;
  return (musicActions as readonly string[]).includes(action) ? `music ${action}${m[2]}` : input;
}
function flag(v: unknown) { return v === true || (typeof v === 'string' && /^(true|1|yes)$/i.test(v)); }
export function parseNodes(input: unknown): MusicNode[] {
  const list = Array.isArray(input) ? input : (input && typeof input === 'object' && 'nodes' in input ? (input as {nodes:unknown}).nodes : []);
  if (!Array.isArray(list)) return [];
  const names = new Set<string>();
  return list.flatMap((n: unknown, i: number) => {
    if (!n || typeof n !== 'object') return [];
    const x = n as Record<string, unknown>;
    const host = String(x.host ?? '').trim(), port = Number(x.port ?? 2333), name = String(x.name || `Node-${i+1}`);
    if (!/^[a-zA-Z0-9._-]+$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535 || typeof x.password !== 'string' || !x.password || names.has(name)) return [];
    names.add(name);
    return [{host, port, password: x.password, secure: flag(x.secure), name}];
  });
}
export function configuredNodes(env: Record<string,string|undefined>, fallback: unknown = []): MusicNode[] {
  if (env.LAVALINK_NODES?.trim()) return parseNodes(JSON.parse(env.LAVALINK_NODES));
  if (env.LAVALINK_HOST?.trim()) return parseNodes([{host:env.LAVALINK_HOST, port:env.LAVALINK_PORT ?? 2333,password:env.LAVALINK_PASSWORD,secure:env.LAVALINK_SECURE,name:env.LAVALINK_NAME ?? 'Main'}]);
  if (env.LAVALINK_USE_LEGACY_NODES === 'false') return [];
  return parseNodes(fallback);
}
export function normalizeQuery(raw: string): string {
  const q = raw.trim();
  if (!q || q.length > 300) throw new Error('Enter a song name or supported link (1–300 characters).');
  // Match the legacy bot's restriction on YouTube URLs. Do not forward arbitrary URLs to a node.
  if (/youtube\.com|youtu\.be/i.test(q)) throw new Error('YouTube links are not supported. Search by song name instead.');
  if (/^[a-z][a-z0-9+.-]*:/i.test(q)) {
    let u: URL;
    try { u = new URL(q); } catch { throw new Error('Invalid link. Search by song name instead.'); }
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !['soundcloud.com','www.soundcloud.com','on.soundcloud.com','open.spotify.com'].includes(u.hostname.toLowerCase())) throw new Error('Only supported SoundCloud or Spotify links are allowed; try a song name instead.');
  } else if (/^\/\/|:\/\/|\b(?:localhost|127\.0\.0\.1)\b/i.test(q)) throw new Error('Search by song name instead.');
  return q;
}
export function duration(ms: number): string {
  const s = Math.max(0,Math.floor((Number.isFinite(ms)?ms:0)/1000));
  const h = Math.floor(s/3600), m = Math.floor(s/60)%60, sec = String(s%60).padStart(2,'0');
  return h ? `${h}:${String(m).padStart(2,'0')}:${sec}` : `${m}:${sec}`;
}
export function queueRoom(current: number, requested: number, limit = 100) { return Math.max(0, Math.min(requested, limit-current)); }
