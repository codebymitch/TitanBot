// levelCard.js — Rank card untuk Leveling & Manay Activity Rank.
//
// Merender gambar PNG berisi avatar, username, level, total XP, progress bar
// menuju level berikutnya, dan posisi rank di server. Semua nilai dihitung dari
// total XP (lihat levelingService.computeLevelInfo) supaya konsisten.

import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { fileURLToPath } from 'node:url';
import { logger } from '../utils/logger.js';

const WIDTH = 1000;
const HEIGHT = 320;
const FONT_REGULAR_PATH = fileURLToPath(new URL('../assets/fonts/DejaVuSans.ttf', import.meta.url));
const FONT_BOLD_PATH = fileURLToPath(new URL('../assets/fonts/DejaVuSans-Bold.ttf', import.meta.url));
const DISPLAY_FONT_PATH = fileURLToPath(new URL('../assets/fonts/BebasNeue-Regular.ttf', import.meta.url));
const FONT = 'Level Card Sans';
const FONT_BOLD = 'Level Card Sans Bold';
const FONT_DISPLAY = 'Level Card Display';
let fontsRegistered = false;

function registerFonts() {
  if (fontsRegistered) return;
  GlobalFonts.registerFromPath(FONT_REGULAR_PATH, FONT);
  GlobalFonts.registerFromPath(FONT_BOLD_PATH, FONT_BOLD);
  GlobalFonts.registerFromPath(DISPLAY_FONT_PATH, FONT_DISPLAY);
  fontsRegistered = true;
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString('en-US');
}

function roundedRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
}

function truncate(context, text, maxWidth) {
  let value = String(text ?? '');
  if (context.measureText(value).width <= maxWidth) return value;
  while (value.length > 0 && context.measureText(`${value}…`).width > maxWidth) {
    value = value.slice(0, -1);
  }
  return `${value}…`;
}

function drawBackground(context) {
  const background = context.createLinearGradient(0, 0, WIDTH, HEIGHT);
  background.addColorStop(0, '#0B1020');
  background.addColorStop(0.5, '#1B1035');
  background.addColorStop(1, '#2A1150');
  context.fillStyle = background;
  context.fillRect(0, 0, WIDTH, HEIGHT);

  const glow = context.createRadialGradient(190, 150, 40, 190, 150, 520);
  glow.addColorStop(0, 'rgba(124, 58, 237, 0.35)');
  glow.addColorStop(1, 'rgba(124, 58, 237, 0)');
  context.fillStyle = glow;
  context.fillRect(0, 0, WIDTH, HEIGHT);

  const glowRight = context.createRadialGradient(WIDTH - 120, HEIGHT, 30, WIDTH - 120, HEIGHT, 460);
  glowRight.addColorStop(0, 'rgba(236, 72, 153, 0.22)');
  glowRight.addColorStop(1, 'rgba(236, 72, 153, 0)');
  context.fillStyle = glowRight;
  context.fillRect(0, 0, WIDTH, HEIGHT);

  context.fillStyle = 'rgba(216, 180, 254, 0.06)';
  for (let index = 0; index < 22; index += 1) {
    const x = (index * 137 + 53) % WIDTH;
    const y = (index * 91 + 29) % HEIGHT;
    context.beginPath();
    context.arc(x, y, (index % 3) + 1, 0, Math.PI * 2);
    context.fill();
  }
}

async function loadAvatar(user) {
  const url = user?.displayAvatarURL?.({ extension: 'png', size: 256 });
  if (!url) return null;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    return await loadImage(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    logger.debug(`levelCard: gagal memuat avatar: ${error.message}`);
    return null;
  }
}

function drawAvatar(context, avatar, x, y, radius, displayName) {
  // Ring
  const ring = context.createLinearGradient(x - radius, y - radius, x + radius, y + radius);
  ring.addColorStop(0, '#8B5CF6');
  ring.addColorStop(1, '#EC4899');
  context.beginPath();
  context.arc(x, y, radius + 6, 0, Math.PI * 2);
  context.fillStyle = ring;
  context.fill();

  context.save();
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.clip();
  if (avatar) {
    context.drawImage(avatar, x - radius, y - radius, radius * 2, radius * 2);
  } else {
    context.fillStyle = '#2A2140';
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    context.fillStyle = '#E9D5FF';
    context.font = `76px "${FONT_DISPLAY}"`;
    context.textAlign = 'center';
    context.fillText(String(displayName || '?').slice(0, 1).toUpperCase(), x, y + 26);
  }
  context.restore();
}

function drawLevelBadge(context, level, x, y) {
  const badge = context.createLinearGradient(x - 34, y - 34, x + 34, y + 34);
  badge.addColorStop(0, '#A855F7');
  badge.addColorStop(1, '#EC4899');
  context.beginPath();
  context.arc(x, y, 34, 0, Math.PI * 2);
  context.fillStyle = badge;
  context.fill();
  context.lineWidth = 4;
  context.strokeStyle = '#0B1020';
  context.stroke();

  context.textAlign = 'center';
  context.fillStyle = 'rgba(255, 255, 255, 0.85)';
  context.font = `16px "${FONT_BOLD}"`;
  context.fillText('LEVEL', x, y - 8);
  context.fillStyle = '#FFFFFF';
  context.font = `32px "${FONT_DISPLAY}"`;
  context.fillText(String(level), x, y + 22);
}

function drawProgressBar(context, progress, x, y, width, height) {
  const clamped = Math.min(1, Math.max(0, Number(progress) || 0));
  roundedRect(context, x, y, width, height, height / 2);
  context.fillStyle = 'rgba(255, 255, 255, 0.08)';
  context.fill();

  const fillWidth = Math.max(height, width * clamped);
  context.save();
  roundedRect(context, x, y, fillWidth, height, height / 2);
  context.clip();
  const fill = context.createLinearGradient(x, y, x + width, y);
  fill.addColorStop(0, '#7C3AED');
  fill.addColorStop(0.5, '#A855F7');
  fill.addColorStop(1, '#EC4899');
  context.fillStyle = fill;
  context.fillRect(x, y, fillWidth, height);
  // Highlight
  context.fillStyle = 'rgba(255, 255, 255, 0.22)';
  context.fillRect(x, y, fillWidth, height / 2);
  context.restore();

  // Shine dot di ujung progress
  const dotX = x + fillWidth;
  const dotY = y + height / 2;
  context.beginPath();
  context.arc(dotX, dotY, height / 2 + 1, 0, Math.PI * 2);
  context.fillStyle = '#F9A8D4';
  context.fill();
}

/**
 * Render rank card.
 *
 * @param {object} options
 * @param {import('discord.js').User} options.user
 * @param {string} [options.displayName]
 * @param {{ level:number, xpIntoLevel:number, xpToNext:number, progress:number }} options.info
 * @param {number} options.totalXp
 * @param {number} [options.rank]
 * @param {boolean} [options.ranked]
 * @param {number} [options.totalMessages]
 * @returns {Promise<Buffer>}
 */
export async function renderLevelCard({
  user,
  displayName,
  info,
  totalXp = 0,
  rank = null,
  ranked = true,
  totalMessages = 0,
}) {
  registerFonts();

  const canvas = createCanvas(WIDTH, HEIGHT);
  const context = canvas.getContext('2d');
  drawBackground(context);

  // Kartu utama
  roundedRect(context, 12, 12, WIDTH - 24, HEIGHT - 24, 30);
  context.lineWidth = 3;
  context.strokeStyle = 'rgba(168, 85, 247, 0.55)';
  context.stroke();

  const name = displayName || user?.username || 'Unknown';
  const avatar = await loadAvatar(user);

  const avatarX = 150;
  const avatarY = 150;
  const avatarRadius = 80;
  drawAvatar(context, avatar, avatarX, avatarY, avatarRadius, name);
  drawLevelBadge(context, info?.level ?? 1, avatarX + 62, avatarY + 62);

  // Username
  context.textAlign = 'start';
  context.fillStyle = '#FFFFFF';
  context.font = `46px "${FONT_BOLD}"`;
  const nameText = truncate(context, name, 470);
  context.fillText(nameText, 278, 118);

  // Total pesan
  context.fillStyle = 'rgba(216, 180, 254, 0.85)';
  context.font = `20px "${FONT}"`;
  context.fillText(`${formatNumber(totalMessages)} pesan terkirim`, 280, 152);

  // Rank (kanan atas)
  context.textAlign = 'right';
  context.fillStyle = 'rgba(216, 180, 254, 0.8)';
  context.font = `20px "${FONT_BOLD}"`;
  context.fillText('SERVER RANK', WIDTH - 48, 88);
  const rankText = ranked && rank ? `#${rank}` : 'Unranked';
  context.fillStyle = '#FFFFFF';
  context.font = `66px "${FONT_DISPLAY}"`;
  context.fillText(rankText, WIDTH - 48, 148);
  context.textAlign = 'start';

  // Progress bar
  const barX = 278;
  const barY = 205;
  const barWidth = WIDTH - barX - 48;
  const barHeight = 30;
  drawProgressBar(context, info?.progress ?? 0, barX, barY, barWidth, barHeight);

  // Teks XP kiri & persen kanan
  const xpInto = info?.xpIntoLevel ?? 0;
  const xpToNext = info?.xpToNext ?? 0;
  context.fillStyle = '#E9D5FF';
  context.font = `22px "${FONT_BOLD}"`;
  context.fillText(`${formatNumber(xpInto)} / ${formatNumber(xpToNext)} XP`, barX, barY + barHeight + 34);

  const percent = Math.round((info?.progress ?? 0) * 100);
  context.textAlign = 'right';
  context.fillStyle = '#F9A8D4';
  context.font = `24px "${FONT_DISPLAY}"`;
  context.fillText(`${percent}%`, barX + barWidth, barY + barHeight + 35);
  context.fillStyle = 'rgba(216, 180, 254, 0.8)';
  context.font = `18px "${FONT}"`;
  context.fillText(`${formatNumber(totalXp)} XP total`, barX + barWidth, barY + barHeight + 62);
  context.textAlign = 'start';

  return canvas.toBuffer('image/png');
}

export default renderLevelCard;
