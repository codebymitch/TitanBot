import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { fileURLToPath } from 'node:url';

const WIDTH = 1200;
const HEIGHT = 700;
const FONT_REGULAR_PATH = fileURLToPath(new URL('../assets/fonts/DejaVuSans.ttf', import.meta.url));
const FONT_BOLD_PATH = fileURLToPath(new URL('../assets/fonts/DejaVuSans-Bold.ttf', import.meta.url));
const DISPLAY_FONT_PATH = fileURLToPath(new URL('../assets/fonts/BebasNeue-Regular.ttf', import.meta.url));
const OSWALD_BOLD_PATH = fileURLToPath(new URL('../assets/fonts/leaderboard/Oswald-Bold.ttf', import.meta.url));
const ANTON_PATH = fileURLToPath(new URL('../assets/fonts/leaderboard/Anton-Regular.ttf', import.meta.url));
const MONTSERRAT_EXTRA_BOLD_PATH = fileURLToPath(new URL('../assets/fonts/leaderboard/Montserrat-ExtraBold.ttf', import.meta.url));
const CROWN_PATH = fileURLToPath(new URL('../assets/leaderboard-crown.svg', import.meta.url));
const FONT_FAMILY = 'Manay Sans';
const FONT_BOLD_FAMILY = 'Manay Sans Bold';
const DISPLAY_FONT_FAMILY = 'Manay Display';
const OSWALD_FAMILY = 'Manay Leaderboard Oswald';
const ANTON_FAMILY = 'Manay Leaderboard Anton';
const MONTSERRAT_FAMILY = 'Manay Leaderboard Montserrat';
let fontsRegistered = false;
let crownImagePromise;

function ensureFonts() {
  if (fontsRegistered) return;
  GlobalFonts.registerFromPath(FONT_REGULAR_PATH, FONT_FAMILY);
  GlobalFonts.registerFromPath(FONT_BOLD_PATH, FONT_BOLD_FAMILY);
  GlobalFonts.registerFromPath(DISPLAY_FONT_PATH, DISPLAY_FONT_FAMILY);
  GlobalFonts.registerFromPath(OSWALD_BOLD_PATH, OSWALD_FAMILY);
  GlobalFonts.registerFromPath(ANTON_PATH, ANTON_FAMILY);
  GlobalFonts.registerFromPath(MONTSERRAT_EXTRA_BOLD_PATH, MONTSERRAT_FAMILY);
  fontsRegistered = true;
}

function fontString(size, bold = true) {
  return `${size}px "${bold ? FONT_BOLD_FAMILY : FONT_FAMILY}"`;
}

function displayFontString(size) {
  return `${size}px "${DISPLAY_FONT_FAMILY}"`;
}

function oswaldFontString(size) {
  return `${size}px "${OSWALD_FAMILY}"`;
}

function antonFontString(size) {
  return `${size}px "${ANTON_FAMILY}"`;
}

function montserratFontString(size) {
  return `${size}px "${MONTSERRAT_FAMILY}"`;
}

async function loadAvatar(member) {
  const url = member?.user?.displayAvatarURL?.({ extension: 'png', size: 256 });
  if (!url) return null;

  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    return await loadImage(Buffer.from(await response.arrayBuffer()));
  } catch {
    return null;
  }
}

function formatDuration(ms) {
  const minutes = Math.floor(Math.max(0, ms) / 60000);
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours) return `${hours}j ${remainder}m`;
  if (ms > 0 && remainder === 0) return '<1m';
  return `${remainder}m`;
}

function formatTotalMinutes(ms) {
  return Math.floor(Math.max(0, Number(ms) || 0) / 60000).toLocaleString('id-ID');
}

function roundRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
}

function fitCenteredText(context, text, x, y, maxWidth, size, fontFactory = fontString) {
  const original = String(text);
  let visible = original;
  context.font = fontFactory(size);
  if (context.measureText(visible).width > maxWidth) {
    while (visible && context.measureText(`${visible.trimEnd()}...`).width > maxWidth) {
      visible = visible.slice(0, -1);
    }
    const lastSpace = visible.lastIndexOf(' ');
    if (lastSpace > 0) visible = visible.slice(0, lastSpace);
    visible = `${visible.trimEnd()}...`;
  }
  context.save();
  context.strokeStyle = 'rgba(23, 9, 34, 0.9)';
  context.lineWidth = 3;
  context.lineJoin = 'round';
  context.strokeText(visible, x, y);
  context.fillText(visible, x, y);
  context.restore();
}

function drawAvatar(context, avatar, member, x, y, radius, accent) {
  context.beginPath();
  context.arc(x, y, radius + 7, 0, Math.PI * 2);
  context.fillStyle = accent;
  context.fill();

  context.save();
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.clip();
  if (avatar) {
    context.drawImage(avatar, x - radius, y - radius, radius * 2, radius * 2);
  } else {
    context.fillStyle = '#33413D';
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    context.fillStyle = '#FFFFFF';
    context.font = fontString(54);
    context.textAlign = 'center';
    context.fillText((member.displayName || '?').slice(0, 1).toUpperCase(), x, y + 18);
    context.textAlign = 'start';
  }
  context.restore();
}

async function drawCrown(context, x, y) {
  crownImagePromise ||= loadImage(CROWN_PATH);
  const crown = await crownImagePromise;
  context.drawImage(crown, x - 80, y - 22, 160, 97);
}

function drawMicrophoneIcon(context, x, y, size = 26) {
  const half = size / 2;
  context.save();
  context.strokeStyle = '#FFC928';
  context.lineWidth = 2.5;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  context.roundRect(x - size * 0.16, y - half, size * 0.32, size * 0.58, size * 0.16);
  context.stroke();
  context.beginPath();
  context.moveTo(x - size * 0.38, y - size * 0.04);
  context.lineTo(x - size * 0.38, y + size * 0.12);
  context.quadraticCurveTo(x - size * 0.38, y + size * 0.42, x, y + size * 0.42);
  context.quadraticCurveTo(x + size * 0.38, y + size * 0.42, x + size * 0.38, y + size * 0.12);
  context.lineTo(x + size * 0.38, y - size * 0.04);
  context.stroke();
  context.beginPath();
  context.moveTo(x, y + size * 0.42);
  context.lineTo(x, y + size * 0.62);
  context.moveTo(x - size * 0.2, y + size * 0.62);
  context.lineTo(x + size * 0.2, y + size * 0.62);
  context.stroke();
  context.restore();
}

function drawBackground(context) {
  const gradient = context.createLinearGradient(0, 0, WIDTH, HEIGHT);
  gradient.addColorStop(0, '#10091F');
  gradient.addColorStop(0.52, '#321044');
  gradient.addColorStop(1, '#170B2A');
  context.fillStyle = gradient;
  context.fillRect(0, 0, WIDTH, HEIGHT);

  const glow = context.createRadialGradient(WIDTH / 2, 340, 70, WIDTH / 2, 340, 600);
  glow.addColorStop(0, 'rgba(143, 36, 168, 0.30)');
  glow.addColorStop(1, 'rgba(143, 36, 168, 0)');
  context.fillStyle = glow;
  context.fillRect(0, 0, WIDTH, HEIGHT);

  context.save();
  context.strokeStyle = 'rgba(205, 153, 255, 0.13)';
  context.lineWidth = 2;
  for (const [cx, cy] of [[38, 170], [1160, 360]]) {
    for (let radius = 45; radius <= 210; radius += 35) {
      context.beginPath();
      context.arc(cx, cy, radius, 0, Math.PI * 2);
      context.stroke();
    }
  }

  context.fillStyle = 'rgba(218, 160, 255, 0.06)';
  for (let i = 0; i < 26; i += 1) {
    const x = (i * 173 + 47) % WIDTH;
    const y = (i * 97 + 33) % HEIGHT;
    context.beginPath();
    context.arc(x, y, (i % 3) + 1, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();

  const bars = 78;
  const gap = WIDTH / bars;
  for (let i = 0; i < bars; i += 1) {
    const wave = Math.abs(Math.sin(i * 0.47) * Math.cos(i * 0.13));
    const barHeight = 18 + wave * 82;
    roundRect(context, i * gap + 3, HEIGHT - barHeight - 12, gap - 6, barHeight, 6);
    context.fillStyle = `rgba(202, 119, 235, ${0.10 + wave * 0.12})`;
    context.fill();
  }
}

function drawPodiumEntry(context, entry, avatar, config) {
  const { x, y, radius, rank, accent, nameY, durationY, minutesY } = config;
  drawAvatar(context, avatar, entry.member, x, y, radius, accent);

  const badgeY = y + radius - 2;
  context.beginPath();
  context.arc(x, badgeY, rank === 1 ? 30 : 27, 0, Math.PI * 2);
  context.fillStyle = accent;
  context.fill();
  context.textAlign = 'center';
  context.fillStyle = '#21172B';
  context.font = displayFontString(rank === 1 ? 40 : 36);
  context.fillText(String(rank), x, badgeY + 12);

  const displayName = String(entry.displayName || 'Unknown').toUpperCase();
  context.fillStyle = '#FFFFFF';
  fitCenteredText(
    context,
    displayName,
    x,
    nameY,
    380,
    rank === 1 ? 46 : 42,
    oswaldFontString,
  );
  context.fillStyle = '#D487FF';
  context.font = antonFontString(rank === 1 ? 58 : 52);
  context.fillText(formatDuration(entry.totalMs), x, durationY);
  context.fillStyle = '#E9DDF1';
  context.font = montserratFontString(22);
  context.fillText(`${formatTotalMinutes(entry.totalMs)} MENIT`, x, minutesY);
  context.textAlign = 'start';
}

export async function renderVoiceLeaderboardCard({ entries }) {
  const canvas = createCanvas(WIDTH, HEIGHT);
  const context = canvas.getContext('2d');
  ensureFonts();
  drawBackground(context);

  roundRect(context, 8, 8, WIDTH - 16, HEIGHT - 16, 34);
  context.lineWidth = 4;
  context.strokeStyle = '#A753D2';
  context.stroke();

  const titleGradient = context.createLinearGradient(52, 0, 490, 0);
  titleGradient.addColorStop(0, '#C77DFF');
  titleGradient.addColorStop(1, '#E64BB5');
  context.fillStyle = titleGradient;
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  context.font = displayFontString(91);
  context.letterSpacing = '2px';
  context.fillText('TOP VOICE', 48, 102);
  context.letterSpacing = '0px';
  drawMicrophoneIcon(context, 48 + context.measureText('TOP VOICE').width + 28, 66);
  context.textAlign = 'right';
  context.fillStyle = '#C7B4D8';
  context.font = montserratFontString(17);
  context.fillText('UPDATE OTOMATIS TIAP 5 MENIT', WIDTH - 48, 52);
  context.textAlign = 'start';

  const podium = [
    { rank: 2, x: 210, y: 320, radius: 78, accent: '#E5E8F2', nameY: 470, durationY: 522, minutesY: 566 },
    { rank: 1, x: 600, y: 300, radius: 96, accent: '#FFC928', nameY: 468, durationY: 528, minutesY: 576 },
    { rank: 3, x: 990, y: 320, radius: 78, accent: '#F1A113', nameY: 470, durationY: 522, minutesY: 566 },
  ];
  const avatarPromises = entries.slice(0, 3).map((entry) => loadAvatar(entry.member));
  const avatars = await Promise.all(avatarPromises);
  if (entries[0]) await drawCrown(context, 600, 137);

  for (let index = 0; index < Math.min(entries.length, 3); index += 1) {
    const rank = index + 1;
    const config = podium.find((slot) => slot.rank === rank);
    drawPodiumEntry(context, entries[index], avatars[index], config);
  }

  return canvas.toBuffer('image/png');
}
