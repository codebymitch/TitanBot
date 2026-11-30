// emojis.js
//
// Single source of truth for the custom Discord emoji used by the notification
// system. Never hardcode emoji strings elsewhere — always import from here so the
// IDs stay consistent and easy to rotate.
//
// IMPORTANT: These are CUSTOM Discord emoji. They must be uploaded to a server the
// bot is in (or registered as application emoji) for Discord to render them. If a
// guild cannot use an emoji, Discord falls back to showing the raw `:name:` text —
// use `areEmojisAvailable()` (or `/notify status`) to detect missing emoji.

/** Status: creator started a live stream. */
export const LIVE_STARTED = '<a:open:1573216908667523182>';
/** Status: live stream ended. */
export const LIVE_ENDED = '<a:close:1573216813238591518>';
/** Platform: TikTok. */
export const TIKTOK = '<:tiktok:1575835210279424092>';
/** Platform: YouTube. */
export const YOUTUBE = '<:youtube:1575835150024048791>';

/** Raw emoji IDs (used for availability checks). */
export const EMOJI_IDS = Object.freeze({
  liveStarted: '1573216908667523182',
  liveEnded: '1573216813238591518',
  tiktok: '1575835210279424092',
  youtube: '1575835150024048791',
});

export const emojis = {
  liveStarted: LIVE_STARTED,
  liveEnded: LIVE_ENDED,
  tiktok: TIKTOK,
  youtube: YOUTUBE,
};

/** Emoji by platform key. */
export function platformEmoji(platform) {
  return platform === 'youtube' ? YOUTUBE : platform === 'tiktok' ? TIKTOK : '';
}

/** Emoji by event type. */
export function statusEmoji(type) {
  if (type === 'live_start' || type === 'liveStart') return LIVE_STARTED;
  if (type === 'live_end' || type === 'liveEnd') return LIVE_ENDED;
  return '';
}

/**
 * Check which of the configured custom emoji the bot can actually render.
 *
 * A custom emoji is usable when the bot can see it in at least one guild it is a
 * member of (guild emoji) — application emoji are checked when the discord.js
 * version exposes `client.application.emojis`.
 *
 * @param {import('discord.js').Client} client
 * @returns {{ available: boolean, missing: string[], names: string[] }}
 */
export function areEmojisAvailable(client) {
  const known = new Map([
    ['liveStarted', EMOJI_IDS.liveStarted],
    ['liveEnded', EMOJI_IDS.liveEnded],
    ['tiktok', EMOJI_IDS.tiktok],
    ['youtube', EMOJI_IDS.youtube],
  ]);

  const found = new Set();

  try {
    if (client?.application?.emojis?.cache) {
      for (const emoji of client.application.emojis.cache.values()) {
        if (emoji?.id) found.add(emoji.id);
      }
    }
  } catch {
    // application emoji cache not available on this discord.js build
  }

  for (const guild of client?.guilds?.cache?.values?.() ?? []) {
    for (const emoji of guild.emojis?.cache?.values?.() ?? []) {
      if (emoji?.id) found.add(emoji.id);
    }
  }

  const missing = [];
  for (const [name, id] of known.entries()) {
    if (!found.has(id)) missing.push(name);
  }

  return {
    available: missing.length === 0,
    missing,
    names: [...known.keys()],
  };
}

export default emojis;
