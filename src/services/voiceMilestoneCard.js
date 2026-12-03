import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const CARD_WIDTH = 1200;
const CARD_HEIGHT = 420;
const HOUR_MS = 60 * 60 * 1000;
const BACKGROUND_PATH = fileURLToPath(new URL('../assets/voice-milestone-background.jpg', import.meta.url));
const FONT_REGULAR_PATH = fileURLToPath(new URL('../assets/fonts/DejaVuSans.ttf', import.meta.url));
const FONT_BOLD_PATH = fileURLToPath(new URL('../assets/fonts/DejaVuSans-Bold.ttf', import.meta.url));

const BADGE_DIR = fileURLToPath(new URL('../assets/badges/', import.meta.url));

// Badge per tier. Picked by the highest threshold <= the milestone's hours,
// so custom ladders (different hours/labels) still get a sensible badge.
const BADGE_TIERS = Object.freeze([
  { hours: 5, file: 'tier-01.png' },    // New Face
  { hours: 10, file: 'tier-02.png' },   // Familiar Face
  { hours: 25, file: 'tier-03.png' },   // Lounge Regular
  { hours: 50, file: 'tier-04.png' },   // Society Socialite
  { hours: 100, file: 'tier-05.png' },  // Manay Insider
  { hours: 200, file: 'tier-06.png' },  // Inner Circle
  { hours: 350, file: 'tier-07.png' },  // Society Pillar
  { hours: 500, file: 'tier-08.png' },  // Manay Icon
  { hours: 750, file: 'tier-09.png' },  // Society Legend
  { hours: 1000, file: 'tier-10.png' }, // Hall of Fame
]);

const badgeCache = new Map();

const FONT_FAMILY = 'Manay Sans';
const FONT_BOLD_FAMILY = 'Manay Sans Bold';

let backgroundPromise;
let fontsRegistered = false;

function ensureFonts() {
  if (fontsRegistered) return;
  GlobalFonts.registerFromPath(FONT_REGULAR_PATH, FONT_FAMILY);
  GlobalFonts.registerFromPath(FONT_BOLD_PATH, FONT_BOLD_FAMILY);
  fontsRegistered = true;
}

function fontString(size, bold = true) {
  return `${bold ? '' : ''}${size}px "${bold ? FONT_BOLD_FAMILY : FONT_FAMILY}"`;
}

function roundedRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.lineTo(x + width - radius, y);
  context.quadraticCurveTo(x + width, y, x + width, y + radius);
  context.lineTo(x + width, y + height - radius);
  context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  context.lineTo(x + radius, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - radius);
  context.lineTo(x, y + radius);
  context.quadraticCurveTo(x, y, x + radius, y);
  context.closePath();
}

function fitText(context, text, x, y, maxWidth, fontSize, minFontSize = 20) {
  let size = fontSize;
  context.font = fontString(size);

  while (context.measureText(text).width > maxWidth && size > minFontSize) {
    size -= 2;
    context.font = fontString(size);
  }

  context.fillText(text, x, y);
}

function toHexColor(color) {
  if (typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)) return color;
  if (Number.isFinite(Number(color)) && Number(color) > 0) {
    return `#${Number(color).toString(16).padStart(6, '0').slice(-6)}`;
  }
  return '#D6B15E';
}

function drawShield(context, x, y, size, color) {
  const points = [
    [x + size * 0.12, y],
    [x + size * 0.88, y],
    [x + size * 0.84, y + size * 0.55],
    [x + size * 0.5, y + size],
    [x + size * 0.16, y + size * 0.55],
  ];

  context.beginPath();
  context.moveTo(...points[0]);
  for (const point of points.slice(1)) context.lineTo(...point);
  context.closePath();
  context.fillStyle = color;
  context.fill();
  context.lineWidth = 9;
  context.strokeStyle = 'rgba(12, 17, 19, 0.9)';
  context.stroke();

  context.beginPath();
  context.moveTo(x + size * 0.25, y + size * 0.13);
  context.lineTo(x + size * 0.75, y + size * 0.13);
  context.lineTo(x + size * 0.72, y + size * 0.52);
  context.lineTo(x + size * 0.5, y + size * 0.81);
  context.lineTo(x + size * 0.28, y + size * 0.52);
  context.closePath();
  context.lineWidth = 3;
  context.strokeStyle = 'rgba(255, 255, 255, 0.6)';
  context.stroke();
}

function pickBadgeFile(hours) {
  const value = Number(hours) || 0;
  let chosen = BADGE_TIERS[0];
  for (const tier of BADGE_TIERS) {
    if (value >= tier.hours) chosen = tier;
  }
  return chosen.file;
}

async function getBadge(hours) {
  try {
    const file = pickBadgeFile(hours);
    if (!badgeCache.has(file)) {
      badgeCache.set(file, readFile(BADGE_DIR + file).then(loadImage));
    }
    return await badgeCache.get(file);
  } catch {
    return null;
  }
}

async function getBackground() {
  try {
    backgroundPromise ??= readFile(BACKGROUND_PATH).then(loadImage);
    return await backgroundPromise;
  } catch {
    return null;
  }
}

async function getAvatar(member) {
  try {
    const avatarUrl = member?.user?.displayAvatarURL?.({ extension: 'png', size: 256 });
    if (!avatarUrl) return null;

    const response = await fetch(avatarUrl);
    if (!response.ok) return null;
    return await loadImage(Buffer.from(await response.arrayBuffer()));
  } catch {
    return null;
  }
}

function formatHours(ms) {
  const hours = Math.floor(Math.max(0, ms) / HOUR_MS);
  const minutes = Math.floor((Math.max(0, ms) % HOUR_MS) / 60000);
  if (hours && minutes) return `${hours}h ${minutes}m`;
  return hours ? `${hours}h` : `${minutes}m`;
}

export async function renderVoiceMilestoneCard({
  guildName = 'Manay Society',
  member,
  milestone,
  displayTierLabel,
  next,
  totalMs,
  roleColor,
  isTest = false,
  rank = null,
}) {
  const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT);
  const context = canvas.getContext('2d');
  ensureFonts();
  const background = await getBackground();
  if (background) {
    const scale = Math.max(CARD_WIDTH / background.width, CARD_HEIGHT / background.height);
    const backgroundWidth = background.width * scale;
    const backgroundHeight = background.height * scale;
    context.drawImage(
      background,
      (CARD_WIDTH - backgroundWidth) / 2,
      (CARD_HEIGHT - backgroundHeight) / 2,
      backgroundWidth,
      backgroundHeight,
    );
  } else {
    const fallbackBackground = context.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
    fallbackBackground.addColorStop(0, '#10191D');
    fallbackBackground.addColorStop(1, '#283B3D');
    context.fillStyle = fallbackBackground;
    context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  }

  context.fillStyle = 'rgba(9, 14, 17, 0.58)';
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  roundedRect(context, 28, 24, CARD_WIDTH - 56, CARD_HEIGHT - 48, 28);
  context.fillStyle = 'rgba(12, 18, 20, 0.45)';
  context.fill();
  context.lineWidth = 2;
  context.strokeStyle = `${toHexColor(roleColor)}B8`;
  context.stroke();

  const accent = toHexColor(roleColor);
  const displayName = member?.displayName
    || member?.user?.globalName
    || member?.user?.username
    || 'Manay Member';
  const avatar = await getAvatar(member);

  // ---- Avatar (left) ----
  const avatarX = 170;
  const avatarY = 210;
  const avatarRadius = 82;
  context.beginPath();
  context.arc(avatarX, avatarY, avatarRadius + 8, 0, Math.PI * 2);
  context.fillStyle = 'rgba(8, 12, 14, 0.92)';
  context.fill();
  context.lineWidth = 5;
  context.strokeStyle = accent;
  context.stroke();

  context.save();
  context.beginPath();
  context.arc(avatarX, avatarY, avatarRadius, 0, Math.PI * 2);
  context.clip();
  if (avatar) {
    context.drawImage(avatar, avatarX - avatarRadius, avatarY - avatarRadius, avatarRadius * 2, avatarRadius * 2);
  } else {
    context.fillStyle = '#33413D';
    context.fillRect(avatarX - avatarRadius, avatarY - avatarRadius, avatarRadius * 2, avatarRadius * 2);
    context.fillStyle = '#F5F5F5';
    context.font = fontString(58);
    context.textAlign = 'center';
    context.fillText(displayName.slice(0, 1).toUpperCase(), avatarX, avatarY + 20);
    context.textAlign = 'start';
  }
  context.restore();

  // ---- Shield badge (right) ----
  const badge = await getBadge(milestone.hours);
  if (badge) {
    const badgeSize = 180;
    context.drawImage(badge, 1052 - badgeSize / 2, 158 - badgeSize / 2, badgeSize, badgeSize);
  } else {
    drawShield(context, 990, 70, 170, accent);
  }

  // ---- Top label + username + tier (center area) ----
  const contentX = 310;

  context.textBaseline = 'alphabetic';
  context.fillStyle = accent;
  context.font = fontString(17);
  context.letterSpacing = '4px';
  const serverLabel = String(guildName || 'Server').toUpperCase();
  fitText(
    context,
    isTest ? `${serverLabel}  ·  TEST PREVIEW` : `${serverLabel}  ·  VOICE MILESTONE`,
    contentX,
    76,
    850,
    17,
    12,
  );
  context.letterSpacing = '0px';

  context.fillStyle = '#F5F6F6';
  fitText(context, displayName, contentX, 132, 600, 38, 22);

  context.fillStyle = '#AAB3B6';
  context.font = fontString(14);
  context.letterSpacing = '3px';
  context.fillText(isTest ? 'PREVIEW TIER' : 'TIER BARU', contentX, 166);
  context.letterSpacing = '0px';

  context.fillStyle = accent;
  fitText(context, String(displayTierLabel || milestone.label).toUpperCase(), contentX, 232, 620, 68, 36);

  // ---- Progress bar ----
  const currentHours = milestone.hours * HOUR_MS;
  const nextHours = next ? next.hours * HOUR_MS : currentHours;
  const progress = next
    ? Math.max(0, Math.min(1, (totalMs - currentHours) / (nextHours - currentHours)))
    : 1;
  const progressX = 310;
  const progressY = 262;
  const progressWidth = 660;
  roundedRect(context, progressX, progressY, progressWidth, 10, 5);
  context.fillStyle = 'rgba(229, 236, 235, 0.22)';
  context.fill();
  if (progress > 0) {
    roundedRect(context, progressX, progressY, Math.max(10, progressWidth * progress), 10, 5);
    context.fillStyle = accent;
    context.fill();
  }
  context.fillStyle = '#D8DEDF';
  context.font = fontString(14);
  context.textAlign = 'right';
  context.fillText(`${Math.round(progress * 100)}%`, 976, 256);
  context.textAlign = 'start';

  // ---- Bottom 3 columns: TOTAL VOICE / GLOBAL RANK / BERIKUTNYA ----
  const colY = 318;
  const col1X = 310;
  const col2X = 560;
  const col3X = 810;

  context.fillStyle = '#AAB3B6';
  context.font = fontString(14);
  context.letterSpacing = '2px';
  context.fillText('TOTAL VOICE', col1X, colY);
  context.fillText('GLOBAL RANK', col2X, colY);
  context.fillText(next ? `BERIKUTNYA  ·  ${next.hours} JAM` : 'TIER MAKSIMAL', col3X, colY);
  context.letterSpacing = '0px';

  context.fillStyle = '#F5F6F6';
  context.font = fontString(30);
  context.fillText(formatHours(totalMs), col1X, colY + 42);
  context.fillText(rank ? `#${rank}` : '#—', col2X, colY + 42);
  fitText(context, next ? next.label.toUpperCase() : 'HALL OF FAME', col3X, colY + 42, 300, 26, 18);

  return canvas.toBuffer('image/png');
}

export function renderVoiceMilestoneFallbackCard({
  guildName = 'Manay Society',
  member,
  milestone,
  displayTierLabel,
  totalMs,
  roleColor,
  rank = null,
}) {
  const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT);
  const context = canvas.getContext('2d');
  const accent = toHexColor(roleColor);
  const displayName = member?.displayName
    || member?.user?.globalName
    || member?.user?.username
    || 'Manay Member';

  const background = context.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
  background.addColorStop(0, '#10191D');
  background.addColorStop(1, '#283B3D');
  context.fillStyle = background;
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  roundedRect(context, 28, 24, CARD_WIDTH - 56, CARD_HEIGHT - 48, 28);
  context.fillStyle = 'rgba(12, 18, 20, 0.72)';
  context.fill();
  context.lineWidth = 3;
  context.strokeStyle = accent;
  context.stroke();

  context.fillStyle = accent;
  context.font = 'bold 22px sans-serif';
  context.fillText(`${String(guildName).toUpperCase()}  ·  VOICE MILESTONE`, 72, 82);
  context.fillStyle = '#F5F6F6';
  context.font = 'bold 42px sans-serif';
  context.fillText(displayName, 72, 158);
  context.fillStyle = accent;
  context.font = 'bold 58px sans-serif';
  context.fillText(String(displayTierLabel || milestone?.label || 'MILESTONE').toUpperCase(), 72, 242);
  context.fillStyle = '#D8DEDF';
  context.font = 'bold 22px sans-serif';
  context.fillText(`TOTAL VOICE  ${formatHours(totalMs)}    GLOBAL RANK  #${rank ?? '—'}`, 72, 326);
  context.font = '20px sans-serif';
  context.fillText('Kartu milestone berhasil dibuat dengan mode cadangan', 72, 372);

  return canvas.toBuffer('image/png');
}
