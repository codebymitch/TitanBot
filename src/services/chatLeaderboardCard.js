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
const FONT = 'Chat Board Sans';
const FONT_BOLD = 'Chat Board Sans Bold';
const FONT_DISPLAY = 'Chat Board Display';
const FONT_OSWALD = 'Chat Leaderboard Oswald';
const FONT_ANTON = 'Chat Leaderboard Anton';
const FONT_MONTSERRAT = 'Chat Leaderboard Montserrat';
let fontsRegistered = false;
let crownImagePromise;

function registerFonts() {
  if (fontsRegistered) return;
  GlobalFonts.registerFromPath(FONT_REGULAR_PATH, FONT);
  GlobalFonts.registerFromPath(FONT_BOLD_PATH, FONT_BOLD);
  GlobalFonts.registerFromPath(DISPLAY_FONT_PATH, FONT_DISPLAY);
  GlobalFonts.registerFromPath(OSWALD_BOLD_PATH, FONT_OSWALD);
  GlobalFonts.registerFromPath(ANTON_PATH, FONT_ANTON);
  GlobalFonts.registerFromPath(MONTSERRAT_EXTRA_BOLD_PATH, FONT_MONTSERRAT);
  fontsRegistered = true;
}

function oswaldFontString(size) {
  return `${size}px "${FONT_OSWALD}"`;
}

function antonFontString(size) {
  return `${size}px "${FONT_ANTON}"`;
}

function montserratFontString(size) {
  return `${size}px "${FONT_MONTSERRAT}"`;
}

function roundedRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
}

function drawBackground(context) {
  const background = context.createLinearGradient(0, 0, WIDTH, HEIGHT);
  background.addColorStop(0, '#10091F');
  background.addColorStop(0.52, '#321044');
  background.addColorStop(1, '#170B2A');
  context.fillStyle = background;
  context.fillRect(0, 0, WIDTH, HEIGHT);

  const glow = context.createRadialGradient(WIDTH / 2, 350, 60, WIDTH / 2, 350, 610);
  glow.addColorStop(0, 'rgba(143, 36, 168, 0.34)');
  glow.addColorStop(1, 'rgba(143, 36, 168, 0)');
  context.fillStyle = glow;
  context.fillRect(0, 0, WIDTH, HEIGHT);

  context.strokeStyle = 'rgba(205, 153, 255, 0.13)';
  context.lineWidth = 2;
  context.save();
  for (const [centerX, centerY] of [[40, 170], [1160, 360]]) {
    for (let radius = 45; radius <= 210; radius += 35) {
      context.beginPath();
      context.arc(centerX, centerY, radius, 0, Math.PI * 2);
      context.stroke();
    }
  }

  context.fillStyle = 'rgba(218, 160, 255, 0.06)';
  for (let index = 0; index < 26; index += 1) {
    const x = (index * 173 + 47) % WIDTH;
    const y = (index * 97 + 33) % HEIGHT;
    context.beginPath();
    context.arc(x, y, (index % 3) + 1, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();

  const bars = 78;
  const gap = WIDTH / bars;
  for (let index = 0; index < bars; index += 1) {
    const wave = Math.abs(Math.sin(index * 0.47) * Math.cos(index * 0.13));
    const height = 18 + wave * 82;
    roundedRect(context, index * gap + 3, HEIGHT - height - 12, gap - 6, height, 6);
    context.fillStyle = `rgba(202, 119, 235, ${0.10 + wave * 0.12})`;
    context.fill();
  }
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

async function drawCrown(context, x, y) {
  crownImagePromise ||= loadImage(CROWN_PATH);
  const crown = await crownImagePromise;
  context.drawImage(crown, x - 80, y - 22, 160, 97);
}

function drawMessageIcon(context, x, y, size = 26) {
  const half = size / 2;
  context.save();
  context.strokeStyle = '#FFC928';
  context.lineWidth = 2.5;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  context.roundRect(x - half, y - size * 0.36, size, size * 0.68, 5);
  context.moveTo(x - size * 0.2, y + size * 0.32);
  context.lineTo(x - size * 0.34, y + size * 0.52);
  context.lineTo(x + size * 0.02, y + size * 0.32);
  context.stroke();
  for (const dotX of [-size * 0.2, 0, size * 0.2]) {
    context.beginPath();
    context.arc(x + dotX, y, 1.25, 0, Math.PI * 2);
    context.fillStyle = '#FFC928';
    context.fill();
  }
  context.restore();
}

function drawPodiumEntry(context, entry, avatar, slot) {
  const { x, y, radius, rank, accent, nameY, valueY, detailY } = slot;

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
    context.font = `54px "${FONT_BOLD}"`;
    context.textAlign = 'center';
    context.fillText((entry.displayName || '?').slice(0, 1).toUpperCase(), x, y + 18);
  }
  context.restore();

  const badgeY = y + radius - 2;
  context.beginPath();
  context.arc(x, badgeY, rank === 1 ? 30 : 27, 0, Math.PI * 2);
  context.fillStyle = accent;
  context.fill();
  context.textAlign = 'center';
  context.fillStyle = '#21172B';
  context.font = `36px "${FONT_DISPLAY}"`;
  context.fillText(String(rank), x, badgeY + 12);

  const name = String(entry.displayName || 'Unknown').toUpperCase();
  const nameSize = rank === 1 ? 46 : 42;
  const nameMaxWidth = 380;
  context.font = oswaldFontString(nameSize);
  let visibleName = name;
  if (context.measureText(visibleName).width > nameMaxWidth) {
    while (
      visibleName
      && context.measureText(`${visibleName.trimEnd()}...`).width > nameMaxWidth
    ) {
      visibleName = visibleName.slice(0, -1);
    }
    const lastSpace = visibleName.lastIndexOf(' ');
    if (lastSpace > 0) visibleName = visibleName.slice(0, lastSpace);
    visibleName = `${visibleName.trimEnd()}...`;
  }
  context.fillStyle = '#FFFFFF';
  context.save();
  context.strokeStyle = 'rgba(23, 9, 34, 0.9)';
  context.lineWidth = 3;
  context.lineJoin = 'round';
  context.strokeText(visibleName, x, nameY);
  context.fillText(visibleName, x, nameY);
  context.restore();

  const messageCount = Number(entry.totalMessages || 0).toLocaleString('id-ID');
  let countSize = rank === 1 ? 58 : 52;
  const countMaxWidth = rank === 1 ? 420 : 330;
  context.font = antonFontString(countSize);
  while (context.measureText(messageCount).width > countMaxWidth && countSize > 42) {
    countSize -= 2;
    context.font = antonFontString(countSize);
  }
  context.save();
  context.shadowColor = 'rgba(186, 91, 255, 0.5)';
  context.shadowBlur = 14;
  const countGradient = context.createLinearGradient(x - 100, valueY - 58, x + 100, valueY);
  countGradient.addColorStop(0, '#E8A2FF');
  countGradient.addColorStop(0.5, '#C875FF');
  countGradient.addColorStop(1, '#F06ACB');
  context.fillStyle = countGradient;
  context.font = antonFontString(countSize);
  context.textAlign = 'center';
  context.fillText(messageCount, x, valueY);
  context.restore();
  context.fillStyle = '#E9DDF1';
  context.font = montserratFontString(22);
  context.fillText('PESAN', x, detailY);
  context.textAlign = 'start';
}

export async function renderChatLeaderboardCard({ entries }) {
  registerFonts();
  const canvas = createCanvas(WIDTH, HEIGHT);
  const context = canvas.getContext('2d');
  drawBackground(context);

  roundedRect(context, 8, 8, WIDTH - 16, HEIGHT - 16, 34);
  context.lineWidth = 4;
  context.strokeStyle = '#A753D2';
  context.stroke();

  const title = context.createLinearGradient(52, 0, 490, 0);
  title.addColorStop(0, '#C77DFF');
  title.addColorStop(1, '#E64BB5');
  context.fillStyle = title;
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  context.font = `91px "${FONT_DISPLAY}"`;
  context.fillText('TOP CHAT', 48, 102);
  context.letterSpacing = '0px';
  drawMessageIcon(context, 48 + context.measureText('TOP CHAT').width + 28, 66);
  context.textAlign = 'right';
  context.fillStyle = '#C7B4D8';
  context.font = montserratFontString(17);
  context.fillText('UPDATE OTOMATIS TIAP 5 MENIT', WIDTH - 48, 52);
  context.textAlign = 'start';

  const podium = [
    { rank: 2, x: 210, y: 320, radius: 78, accent: '#E5E8F2', nameY: 470, valueY: 522, detailY: 566 },
    { rank: 1, x: 600, y: 300, radius: 96, accent: '#FFC928', nameY: 468, valueY: 528, detailY: 576 },
    { rank: 3, x: 990, y: 320, radius: 78, accent: '#F1A113', nameY: 470, valueY: 522, detailY: 566 },
  ];
  const avatars = await Promise.all(entries.slice(0, 3).map((entry) => loadAvatar(entry.member)));
  if (entries[0]) await drawCrown(context, 600, 137);

  for (let index = 0; index < Math.min(entries.length, 3); index += 1) {
    const slot = podium.find((entry) => entry.rank === index + 1);
    drawPodiumEntry(context, entries[index], avatars[index], slot);
  }

  return canvas.toBuffer('image/png');
}
