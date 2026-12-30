// src/utils/timeFormatter.js — Automatic viewer-localized Discord Unix timestamp converter (<t:UNIX:F>)

const MONTH_MAP = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

const TZ_ALIASES = {
  UTC: 'UTC',
  GMT: 'UTC',
  Z: 'UTC',
  IST: 'Asia/Kolkata',
  INDIA: 'Asia/Kolkata',
  EST: 'America/New_York',
  EDT: 'America/New_York',
  ET: 'America/New_York',
  CST: 'America/Chicago',
  CDT: 'America/Chicago',
  CT: 'America/Chicago',
  MST: 'America/Denver',
  MDT: 'America/Denver',
  MT: 'America/Denver',
  PST: 'America/Los_Angeles',
  PDT: 'America/Los_Angeles',
  PT: 'America/Los_Angeles',
  BST: 'Europe/London',
  CET: 'Europe/Berlin',
  CEST: 'Europe/Berlin',
  EET: 'Europe/Athens',
  JST: 'Asia/Tokyo',
  KST: 'Asia/Seoul',
  SGT: 'Asia/Singapore',
  HKT: 'Asia/Hong_Kong',
  GST: 'Asia/Dubai',
  AEST: 'Australia/Sydney',
  AEDT: 'Australia/Sydney',
  NZST: 'Pacific/Auckland',
};

const FIXED_ABBR_OFFSETS = {
  EST: -300,
  EDT: -240,
  CST: -360,
  CDT: -300,
  MST: -420,
  MDT: -360,
  PST: -480,
  PDT: -420,
  IST: 330,
  JST: 540,
  KST: 540,
  SGT: 480,
  HKT: 480,
  GST: 240,
  CET: 60,
  CEST: 120,
  BST: 60,
  AEST: 600,
  AEDT: 660,
  UTC: 0,
  GMT: 0,
  Z: 0,
};

export const TIMEZONE_CHOICES = [
  { name: 'UTC (Coordinated Universal Time)', value: 'UTC' },
  { name: 'Asia/Kolkata (IST, UTC+05:30)', value: 'Asia/Kolkata' },
  { name: 'America/New_York (EST/EDT)', value: 'America/New_York' },
  { name: 'America/Chicago (CST/CDT)', value: 'America/Chicago' },
  { name: 'America/Denver (MST/MDT)', value: 'America/Denver' },
  { name: 'America/Los_Angeles (PST/PDT)', value: 'America/Los_Angeles' },
  { name: 'Europe/London (GMT/BST)', value: 'Europe/London' },
  { name: 'Europe/Berlin (CET/CEST)', value: 'Europe/Berlin' },
  { name: 'Asia/Dubai (GST, UTC+04:00)', value: 'Asia/Dubai' },
  { name: 'Asia/Singapore (SGT, UTC+08:00)', value: 'Asia/Singapore' },
  { name: 'Asia/Tokyo (JST, UTC+09:00)', value: 'Asia/Tokyo' },
  { name: 'Australia/Sydney (AEST/AEDT)', value: 'Australia/Sydney' },
];

export function resolveTimezoneOffsetMinutes(timezone = 'UTC', referenceDate = new Date()) {
  const raw = String(timezone || 'UTC').trim();
  if (!raw) return 0;

  const upper = raw.toUpperCase();
  if (Object.prototype.hasOwnProperty.call(FIXED_ABBR_OFFSETS, upper)) {
    return FIXED_ABBR_OFFSETS[upper];
  }

  // Match explicit numeric offsets: +05:30, -04:00, UTC+5:30, GMT-5, +0530
  const offsetMatch = raw.match(/^(?:UTC|GMT)?\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/i);
  if (offsetMatch) {
    const sign = offsetMatch[1] === '-' ? -1 : 1;
    const hrs = Number(offsetMatch[2]);
    const mins = Number(offsetMatch[3] || 0);
    if (hrs <= 14 && mins < 60) {
      return sign * (hrs * 60 + mins);
    }
  }

  const iana = TZ_ALIASES[upper] || raw;
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: iana,
      timeZoneName: 'shortOffset',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = dtf.formatToParts(referenceDate);
    const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT';
    if (tzPart === 'GMT' || tzPart === 'UTC') return 0;
    const m = tzPart.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/i);
    if (m) {
      const sign = m[1] === '-' ? -1 : 1;
      return sign * (Number(m[2]) * 60 + Number(m[3] || 0));
    }
  } catch {
    // Invalid timezone falls back to UTC (0)
  }
  return 0;
}

function getDatePartsInTimezone(referenceDate, timezone = 'UTC') {
  const offsetMinutes = resolveTimezoneOffsetMinutes(timezone, referenceDate);
  const shifted = new Date(referenceDate.getTime() + offsetMinutes * 60_000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    offsetMinutes,
  };
}

function toUtcUnixSeconds({ year, month, day, hour = 0, minute = 0, second = 0 }, timezone = 'UTC') {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) || month < 1 || month > 12 ||
    !Number.isInteger(day) || day < 1 || day > 31 ||
    !Number.isInteger(hour) || hour < 0 || hour > 23 ||
    !Number.isInteger(minute) || minute < 0 || minute > 59 ||
    !Number.isInteger(second) || second < 0 || second > 59
  ) {
    return null;
  }

  // Validate calendar day (reject Feb 30, Apr 31, etc.)
  const probe = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    Number.isNaN(probe.getTime()) ||
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }

  // Two-pass offset refinement handles DST transitions accurately
  const offset1 = resolveTimezoneOffsetMinutes(timezone, probe);
  const approxUtc = new Date(probe.getTime() - offset1 * 60_000);
  const offset2 = resolveTimezoneOffsetMinutes(timezone, approxUtc);
  const finalUtcMs = probe.getTime() - offset2 * 60_000;
  return Math.floor(finalUtcMs / 1000);
}

function parseTimeTokens(hourRaw, minRaw = '0', secRaw = '0', ampmRaw = '') {
  let hour = Number(hourRaw);
  const minute = Number(minRaw || 0);
  const second = Number(secRaw || 0);
  const ampm = String(ampmRaw || '').toUpperCase();

  if (!Number.isInteger(hour) || !Number.isInteger(minute) || !Number.isInteger(second)) {
    return null;
  }
  if (minute < 0 || minute > 59 || second < 0 || second > 59) return null;

  if (ampm === 'AM' || ampm === 'PM') {
    if (hour < 1 || hour > 12) return null;
    if (ampm === 'PM' && hour < 12) hour += 12;
    if (ampm === 'AM' && hour === 12) hour = 0;
  } else if (hour < 0 || hour > 23) {
    return null;
  }

  return { hour, minute, second };
}

const TZ_TOKEN_PATTERN = '(?:UTC|GMT|[A-Z]{2,5}(?:[+-]\\d{1,2}(?::?\\d{2})?)?|[+-]\\d{2}:?\\d{2}|[A-Za-z]+\\/[A-Za-z_]+)';

export function parseHumanDateTime(input, defaultTimezone = 'UTC', now = new Date()) {
  const raw = String(input || '').trim();
  if (!raw) return null;

  // Strip optional [time: ...] wrapper
  const unwrapped = raw.replace(/^\[time:\s*(.+?)\]$/i, '$1').trim();

  // 1. ISO-like: 2026-12-31 20:00(:00)? (AM/PM)? (TZ)?
  const isoRegex = new RegExp(
    `^(\\d{4})-(\\d{1,2})-(\\d{1,2})(?:[T\\s,]+(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?(?::(\\d{2}))?\\s*(AM|PM)?)?(?:\\s+(${TZ_TOKEN_PATTERN}))?$`,
    'i',
  );
  const isoMatch = unwrapped.match(isoRegex);
  if (isoMatch && isoMatch[4] !== undefined) {
    const t = parseTimeTokens(isoMatch[4], isoMatch[5] || '0', isoMatch[6] || '0', isoMatch[7] || '');
    if (t) {
      const tz = isoMatch[8] || defaultTimezone;
      const unix = toUtcUnixSeconds(
        { year: Number(isoMatch[1]), month: Number(isoMatch[2]), day: Number(isoMatch[3]), ...t },
        tz,
      );
      if (unix !== null) return { unix, timezone: tz };
    }
  }

  // 2. Named Month First: Dec 31(, 2026)? (at)? 8(:00)? PM (TZ)?
  const monthNames = Object.keys(MONTH_MAP).join('|');
  const mdyRegex = new RegExp(
    `^(${monthNames})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(\\d{4}))?(?:,?\\s*(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?(?::(\\d{2}))?\\s*(AM|PM)?)(?:\\s+(${TZ_TOKEN_PATTERN}))?$`,
    'i',
  );
  const mdyMatch = unwrapped.match(mdyRegex);
  if (mdyMatch) {
    const month = MONTH_MAP[mdyMatch[1].toLowerCase()];
    const day = Number(mdyMatch[2]);
    const tz = mdyMatch[8] || defaultTimezone;
    const baseParts = getDatePartsInTimezone(now, tz);
    const year = mdyMatch[3] ? Number(mdyMatch[3]) : baseParts.year;
    const t = parseTimeTokens(mdyMatch[4], mdyMatch[5] || '0', mdyMatch[6] || '0', mdyMatch[7] || '');
    if (t && (mdyMatch[5] !== undefined || mdyMatch[7])) {
      const unix = toUtcUnixSeconds({ year, month, day, ...t }, tz);
      if (unix !== null) return { unix, timezone: tz };
    }
  }

  // 3. Day First: 31 Dec( 2026)? (at)? 8(:00)? PM (TZ)?
  const dmyRegex = new RegExp(
    `^(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNames})(?:,?\\s*(\\d{4}))?(?:,?\\s*(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?(?::(\\d{2}))?\\s*(AM|PM)?)(?:\\s+(${TZ_TOKEN_PATTERN}))?$`,
    'i',
  );
  const dmyMatch = unwrapped.match(dmyRegex);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = MONTH_MAP[dmyMatch[2].toLowerCase()];
    const tz = dmyMatch[8] || defaultTimezone;
    const baseParts = getDatePartsInTimezone(now, tz);
    const year = dmyMatch[3] ? Number(dmyMatch[3]) : baseParts.year;
    const t = parseTimeTokens(dmyMatch[4], dmyMatch[5] || '0', dmyMatch[6] || '0', dmyMatch[7] || '');
    if (t && (dmyMatch[5] !== undefined || dmyMatch[7])) {
      const unix = toUtcUnixSeconds({ year, month, day, ...t }, tz);
      if (unix !== null) return { unix, timezone: tz };
    }
  }

  // 4. Relative day: today / tomorrow / tonight (at)? 6:30 PM (TZ)?
  const relRegex = new RegExp(
    `^(today|tomorrow|tonight)\\s+(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?(?::(\\d{2}))?\\s*(AM|PM)?(?:\\s+(${TZ_TOKEN_PATTERN}))?$`,
    'i',
  );
  const relMatch = unwrapped.match(relRegex);
  if (relMatch) {
    const keyword = relMatch[1].toLowerCase();
    const tz = relMatch[6] || defaultTimezone;
    let ampm = relMatch[5] || '';
    let hourRaw = Number(relMatch[2]);
    if (keyword === 'tonight' && !ampm && hourRaw >= 1 && hourRaw <= 11) {
      ampm = 'PM';
    }
    const t = parseTimeTokens(hourRaw, relMatch[3] || '0', relMatch[4] || '0', ampm);
    if (t && (relMatch[3] !== undefined || ampm)) {
      const addDays = keyword === 'tomorrow' ? 1 : 0;
      const targetRef = new Date(now.getTime() + addDays * 86_400_000);
      const parts = getDatePartsInTimezone(targetRef, tz);
      const unix = toUtcUnixSeconds({ year: parts.year, month: parts.month, day: parts.day, ...t }, tz);
      if (unix !== null) return { unix, timezone: tz };
    }
  }

  return null;
}

export function formatDiscordTimestamp(unixSeconds, { style = 'F', includeRelative = true } = {}) {
  const safeUnix = Math.floor(Number(unixSeconds));
  if (!Number.isFinite(safeUnix)) return null;
  const primary = `<t:${safeUnix}:${style}>`;
  return includeRelative && style !== 'R' ? `${primary} (<t:${safeUnix}:R>)` : primary;
}

export function localizeDatesInText(
  text,
  defaultTimezone = 'UTC',
  { style = 'F', includeRelative = true, now = new Date() } = {},
) {
  if (!text || typeof text !== 'string') return text;

  // Preserve Discord timestamp tags, URLs, and code blocks/spans untouched
  const protectedTokens = [];
  const stash = (match) => {
    const token = `\u0000PROT_${protectedTokens.length}\u0000`;
    protectedTokens.push(match);
    return token;
  };

  let working = text
    .replace(/```[\s\S]*?```/g, stash)
    .replace(/`[^`\n]+`/g, stash)
    .replace(/<t:\d+(?::[tTdDfFR])?>/g, stash)
    .replace(/https?:\/\/[^\s<>]+/gi, stash);

  // 1. Explicit [time: ...] directives first
  working = working.replace(/\[time:\s*([^\]]+)\]/gi, (full, inner) => {
    const parsed = parseHumanDateTime(inner, defaultTimezone, now);
    if (!parsed) return full;
    return formatDiscordTimestamp(parsed.unix, { style, includeRelative }) || full;
  });

  // 2. ISO date + time
  const isoInline = new RegExp(
    `\\b(\\d{4}-\\d{1,2}-\\d{1,2}(?:[T\\s]+(?:at\\s+)?\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\s*(?:AM|PM))?|\\s+(?:at\\s+)?\\d{1,2}\\s*(?:AM|PM))(?:\\s+${TZ_TOKEN_PATTERN})?)\\b`,
    'gi',
  );
  working = working.replace(isoInline, (full, expr) => {
    const parsed = parseHumanDateTime(expr, defaultTimezone, now);
    if (!parsed) return full;
    return formatDiscordTimestamp(parsed.unix, { style, includeRelative }) || full;
  });

  // 3. Month-first dates with explicit time (e.g. "Dec 31 at 8:00 PM", "Dec 31, 2026 8 PM IST")
  const monthNames = Object.keys(MONTH_MAP).join('|');
  const mdyInline = new RegExp(
    `\\b((?:${monthNames})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*\\d{4})?(?:,?\\s*(?:at\\s+)?(?:\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\s*(?:AM|PM))?|\\d{1,2}\\s*(?:AM|PM)))(?:\\s+${TZ_TOKEN_PATTERN})?)\\b`,
    'gi',
  );
  working = working.replace(mdyInline, (full, expr) => {
    const parsed = parseHumanDateTime(expr, defaultTimezone, now);
    if (!parsed) return full;
    return formatDiscordTimestamp(parsed.unix, { style, includeRelative }) || full;
  });

  // 4. Day-first dates with explicit time (e.g. "31 Dec 8:30pm IST")
  const dmyInline = new RegExp(
    `\\b(\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${monthNames})(?:,?\\s*\\d{4})?(?:,?\\s*(?:at\\s+)?(?:\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\s*(?:AM|PM))?|\\d{1,2}\\s*(?:AM|PM)))(?:\\s+${TZ_TOKEN_PATTERN})?)\\b`,
    'gi',
  );
  working = working.replace(dmyInline, (full, expr) => {
    const parsed = parseHumanDateTime(expr, defaultTimezone, now);
    if (!parsed) return full;
    return formatDiscordTimestamp(parsed.unix, { style, includeRelative }) || full;
  });

  // 5. Relative day + time (e.g. "tomorrow 6:30 PM", "today at 20:00", "tonight at 9 PM")
  const relInline = new RegExp(
    `\\b((?:today|tomorrow|tonight)\\s+(?:at\\s+)?(?:\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\s*(?:AM|PM))?|\\d{1,2}\\s*(?:AM|PM))(?:\\s+${TZ_TOKEN_PATTERN})?)\\b`,
    'gi',
  );
  working = working.replace(relInline, (full, expr) => {
    const parsed = parseHumanDateTime(expr, defaultTimezone, now);
    if (!parsed) return full;
    return formatDiscordTimestamp(parsed.unix, { style, includeRelative }) || full;
  });

  // Restore protected tokens
  return working.replace(/\u0000PROT_(\d+)\u0000/g, (_m, idx) => protectedTokens[Number(idx)] ?? '');
}

export async function handleTimezoneAutocomplete(interaction) {
  const focused = String(interaction.options.getFocused() || '').trim().toLowerCase();
  const filtered = TIMEZONE_CHOICES.filter(
    (c) => !focused || c.name.toLowerCase().includes(focused) || c.value.toLowerCase().includes(focused),
  );
  await interaction.respond(filtered.slice(0, 25)).catch(() => {});
}
