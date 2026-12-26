const URL_PATTERN = /(?:https?:\/\/|www\.)[^\s<>()]+|(?<![@\w])(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>()]*)?/gi;

function cleanUrl(candidate) {
  return candidate.replace(/[|*~]+$/g, '').replace(/[.,!?;:]+$/g, '').replace(/[)\]}]+$/g, '');
}

// Match provider pages and media paths, never a whole host or a filename in a query.
function isAllowedGifUrl(candidate, embeds) {
  try {
    const url = new URL(/^https?:\/\//i.test(candidate) ? candidate : 'https://' + candidate);
    if (url.username || url.password || url.port || candidate.includes('\\')) return false;
    const host = url.hostname;
    const path = url.pathname;
    // Accept a provider's short share URL only when Discord resolved that exact link to a GIF.
    if (/^(?:www\.)?(?:tenor|giphy|klipy)\.com$/.test(host) &&
        embeds.some(e => e.type === 'gifv' && e.url === url.href)) return true;
    const gif = /\.gif$/i.test(path);
    const animation = /\.(?:gif|webp|mp4|webm)$/i.test(path);

    if (/^(?:www\.)?tenor\.com$/.test(host)) {
      return gif || /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?view\/[^/]+\/?$/i.test(path);
    }
    if (/^(?:www\.)?(?:giphy|klipy)\.com$/.test(host)) {
      return gif || /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?gifs\/[^/]+\/?$/i.test(path);
    }
    if (/^(?:media\d*|i)\.giphy\.com$/.test(host) ||
        /^(?:media\d*|c)\.tenor\.com$/.test(host) ||
        /^(?:media\d*|static)\.klipy\.com$/.test(host)) {
      return animation;
    }
    if (host === 'cdn.discordapp.com' || host === 'media.discordapp.net') {
      return gif || (/^\/attachments\/\d+\/\d+\/[^/]+\.webp$/i.test(path) &&
        url.searchParams.get('animated') === 'true');
    }
    return false;
  } catch {
    return false;
  }
}

export function findNonGifLinks(content = '', embeds = []) {
  const matches = content.replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[,;|](?=https?:\/\/)/gi, ' ').match(URL_PATTERN) || [];
  return matches.map(cleanUrl).filter(url => url && !isAllowedGifUrl(url, embeds));
}

// Keep tokens, filenames, paths and arbitrary hostnames out of Railway diagnostics.
export function blockedFormat(candidate) {
  try {
    const url = new URL(/^https?:\/\//i.test(candidate) ? candidate : 'https://' + candidate);
    const provider = url.hostname.match(/(?:^|\.)(tenor\.com|giphy\.com|klipy\.com|discordapp\.(?:net|com))$/i);
    if (!provider) return 'other';
    const type = url.pathname.match(/\.(gif|webp|webm|mp4|png|jpg)$/i)?.[1] ||
      url.pathname.match(/^\/(view|gifs|attachments|external)\//i)?.[1] || 'other';
    return provider[1] + '/' + type.toLowerCase();
  } catch {
    return 'invalid';
  }
}
