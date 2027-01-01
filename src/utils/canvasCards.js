import { logger } from './logger.js';

let cachedCanvasModule = null;
let canvasLoadAttempted = false;

async function getCanvasModule() {
  if (canvasLoadAttempted) {
    return cachedCanvasModule;
  }
  canvasLoadAttempted = true;
  try {
    cachedCanvasModule = await import('@napi-rs/canvas');
    return cachedCanvasModule;
  } catch (error) {
    logger.warn('@napi-rs/canvas could not be loaded; falling back to text/embed cards:', error?.message);
    cachedCanvasModule = null;
    return null;
  }
}

function drawRoundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function fitText(ctx, text, maxWidth, initialSize, weight = '700', minSize = 18) {
  let fontSize = initialSize;
  const safeText = String(text || '').trim();
  while (fontSize > minSize) {
    ctx.font = `${weight} ${fontSize}px sans-serif`;
    if (ctx.measureText(safeText).width <= maxWidth) {
      return { fontSize, text: safeText };
    }
    fontSize -= 2;
  }
  ctx.font = `${weight} ${minSize}px sans-serif`;
  let truncated = safeText;
  while (truncated.length > 3 && ctx.measureText(`${truncated}...`).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return {
    fontSize: minSize,
    text: truncated === safeText ? safeText : `${truncated}...`,
  };
}

function isSafeExternalImageUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host === '0.0.0.0' ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host === '[::1]'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function loadAvatarImage(loadImage, avatarUrl) {
  if (!avatarUrl || typeof loadImage !== 'function') return null;
  try {
    return await loadImage(avatarUrl);
  } catch {
    return null;
  }
}

function resolveCardFontFamily(cardFont) {
  switch (String(cardFont || '').trim()) {
    case 'JetBrains Mono':
      return '"JetBrains Mono", monospace';
    case 'Georgia':
      return 'Georgia, serif';
    case 'Inter':
      return 'Inter, sans-serif';
    case 'Outfit':
      return 'Outfit, sans-serif';
    case 'Space Grotesk':
    default:
      return '"Space Grotesk", sans-serif';
  }
}

export async function renderWelcomeCard({
  username = 'Member',
  guildName = 'Fallen Angel Server',
  memberCount = 1,
  avatarUrl = null,
  customArt = null,
} = {}) {
  try {
    const canvasMod = await getCanvasModule();
    if (!canvasMod?.createCanvas) return null;

    const { createCanvas, loadImage } = canvasMod;
    const width = 800;
    const height = 420;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    const rawPrimary = customArt?.welcomeAccent || customArt?.accentColor || '';
    const primaryAccent = /^#[0-9a-fA-F]{6}$/.test(rawPrimary)
      ? rawPrimary
      : '#FF2E93';
    const secondaryAccent = /^#[0-9a-fA-F]{6}$/.test(customArt?.secondaryAccent || '')
      ? customArt.secondaryAccent
      : '#38BDF8';
    const rawBgUrl = customArt?.welcomeCardArtUrl || customArt?.welcomeBgUrl || '';
    const bgUrl = isSafeExternalImageUrl(rawBgUrl) ? rawBgUrl.trim() : null;
    const customBgImg = bgUrl ? await loadAvatarImage(loadImage, bgUrl) : null;
    const fontFam = resolveCardFontFamily(customArt?.cardFont);

    // Outer subtle transparent margin with clipped dark rounded card
    ctx.clearRect(0, 0, width, height);

    ctx.save();
    drawRoundedRect(ctx, 12, 12, width - 24, height - 24, 28);
    ctx.clip();

    // Base dark card background or Pro custom background art
    ctx.fillStyle = '#232428';
    ctx.fillRect(12, 12, width - 24, height - 24);
    if (customBgImg) {
      ctx.save();
      ctx.globalAlpha = 0.42;
      ctx.drawImage(customBgImg, 12, 12, width - 24, height - 24);
      ctx.restore();
      const overlay = ctx.createLinearGradient(0, 0, 0, height);
      overlay.addColorStop(0, 'rgba(9, 9, 11, 0.35)');
      overlay.addColorStop(1, 'rgba(9, 9, 11, 0.78)');
      ctx.fillStyle = overlay;
      ctx.fillRect(12, 12, width - 24, height - 24);
    }

    // Subtle radial depth glow
    const glowGrad = ctx.createRadialGradient(width / 2, 150, 20, width / 2, 200, 380);
    glowGrad.addColorStop(0, 'rgba(56, 189, 248, 0.10)');
    glowGrad.addColorStop(0.5, 'rgba(255, 46, 147, 0.06)');
    glowGrad.addColorStop(1, 'rgba(35, 36, 40, 0)');
    ctx.fillStyle = glowGrad;
    ctx.fillRect(12, 12, width - 24, height - 24);

    // Offset accent corners
    ctx.fillStyle = primaryAccent;
    ctx.beginPath();
    ctx.moveTo(12, 12);
    ctx.lineTo(156, 12);
    ctx.lineTo(12, 140);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = `${primaryAccent}59`;
    ctx.beginPath();
    ctx.moveTo(12, 12);
    ctx.lineTo(192, 12);
    ctx.lineTo(12, 172);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = secondaryAccent;
    ctx.beginPath();
    ctx.moveTo(width - 12, height - 12);
    ctx.lineTo(width - 156, height - 12);
    ctx.lineTo(width - 12, height - 140);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = `${secondaryAccent}59`;
    ctx.beginPath();
    ctx.moveTo(width - 12, height - 12);
    ctx.lineTo(width - 192, height - 12);
    ctx.lineTo(width - 12, height - 172);
    ctx.closePath();
    ctx.fill();

    ctx.restore();

    // Subtle outer border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, 12, 12, width - 24, height - 24, 28);
    ctx.stroke();

    // Top pill badge: Member #N
    const badgeText = `Member #${Number(memberCount) || 1}`;
    ctx.font = '700 18px sans-serif';
    const badgeTextWidth = ctx.measureText(badgeText).width;
    const badgeW = Math.max(150, badgeTextWidth + 44);
    const badgeH = 36;
    const badgeX = (width - badgeW) / 2;
    const badgeY = 34;

    ctx.fillStyle = 'rgba(17, 18, 22, 0.78)';
    drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 18);
    ctx.fill();
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 18);
    ctx.stroke();

    ctx.fillStyle = '#E2E8F0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, width / 2, badgeY + badgeH / 2 + 1);

    // Center circular avatar with crisp white ring border
    const avatarRadius = 74;
    const avatarX = width / 2;
    const avatarY = 172;

    const avatarImg = await loadAvatarImage(loadImage, avatarUrl);

    ctx.save();
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarRadius, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    if (avatarImg) {
      ctx.drawImage(
        avatarImg,
        avatarX - avatarRadius,
        avatarY - avatarRadius,
        avatarRadius * 2,
        avatarRadius * 2
      );
    } else {
      ctx.fillStyle = '#334155';
      ctx.fillRect(
        avatarX - avatarRadius,
        avatarY - avatarRadius,
        avatarRadius * 2,
        avatarRadius * 2
      );
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 54px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(username || 'U').charAt(0).toUpperCase(), avatarX, avatarY + 2);
    }
    ctx.restore();

    // Crisp white ring border
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarRadius + 3, 0, Math.PI * 2);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Bold title: Welcome <username>
    const titleFitted = fitText(ctx, `Welcome ${username}`, width - 110, 42, '700', 22);
    ctx.font = `700 ${titleFitted.fontSize}px ${fontFam}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(titleFitted.text, width / 2, 304);

    // Subtitle: to <guildName>
    const subtitleLine = customArt?.welcomeSubtitle
      ? String(customArt.welcomeSubtitle).slice(0, 80)
      : `to ${guildName}`;
    const subFitted = fitText(ctx, subtitleLine, width - 130, 26, '500', 16);
    ctx.font = `500 ${subFitted.fontSize}px ${fontFam}`;
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(subFitted.text, width / 2, 344);

    return canvas.toBuffer('image/png');
  } catch (error) {
    logger.warn('Failed to render welcome card:', error?.message);
    return null;
  }
}

export async function renderLevelUpCard({
  username = 'Member',
  oldLevel = 0,
  newLevel = 1,
  avatarUrl = null,
  tierName = null,
  customArt = null,
} = {}) {
  try {
    const canvasMod = await getCanvasModule();
    if (!canvasMod?.createCanvas) return null;

    const { createCanvas, loadImage } = canvasMod;
    const width = 520;
    const height = 160;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    const rawLvlAccent = customArt?.levelUpAccent || customArt?.accentColor || '';
    const primaryAccent = /^#[0-9a-fA-F]{6}$/.test(rawLvlAccent)
      ? rawLvlAccent
      : '#FF2E93';
    const secondaryAccent = /^#[0-9a-fA-F]{6}$/.test(customArt?.secondaryAccent || '')
      ? customArt.secondaryAccent
      : '#38BDF8';
    const rawLvlBg = customArt?.levelUpCardArtUrl || customArt?.levelUpBgUrl || '';
    const bgUrl = isSafeExternalImageUrl(rawLvlBg) ? rawLvlBg.trim() : null;
    const customBgImg = bgUrl ? await loadAvatarImage(loadImage, bgUrl) : null;

    ctx.clearRect(0, 0, width, height);

    ctx.save();
    drawRoundedRect(ctx, 6, 6, width - 12, height - 12, 22);
    ctx.clip();

    ctx.fillStyle = '#232428';
    ctx.fillRect(6, 6, width - 12, height - 12);

    if (customBgImg) {
      ctx.save();
      ctx.globalAlpha = 0.38;
      ctx.drawImage(customBgImg, 6, 6, width - 12, height - 12);
      ctx.restore();
      ctx.fillStyle = 'rgba(9, 9, 11, 0.55)';
      ctx.fillRect(6, 6, width - 12, height - 12);
    }

    // Accent diagonal strip on left + right edge
    const edgeGrad = ctx.createLinearGradient(0, 0, 14, height);
    edgeGrad.addColorStop(0, primaryAccent);
    edgeGrad.addColorStop(1, secondaryAccent);
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(6, 6, 8, height - 12);

    const glowGrad = ctx.createLinearGradient(0, 0, width, height);
    glowGrad.addColorStop(0, `${primaryAccent}14`);
    glowGrad.addColorStop(1, `${secondaryAccent}1F`);
    ctx.fillStyle = glowGrad;
    ctx.fillRect(6, 6, width - 12, height - 12);

    ctx.restore();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, 6, 6, width - 12, height - 12, 22);
    ctx.stroke();

    // Left rounded avatar
    const avatarRadius = 46;
    const avatarX = 82;
    const avatarY = height / 2;
    const avatarImg = await loadAvatarImage(loadImage, avatarUrl);

    ctx.save();
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarRadius, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    if (avatarImg) {
      ctx.drawImage(
        avatarImg,
        avatarX - avatarRadius,
        avatarY - avatarRadius,
        avatarRadius * 2,
        avatarRadius * 2
      );
    } else {
      ctx.fillStyle = '#334155';
      ctx.fillRect(
        avatarX - avatarRadius,
        avatarY - avatarRadius,
        avatarRadius * 2,
        avatarRadius * 2
      );
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(username || 'U').charAt(0).toUpperCase(), avatarX, avatarY + 2);
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarRadius + 2.5, 0, Math.PI * 2);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Right side: bold "Level-up!" and "<oldLevel> • <newLevel>"
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    const nameFitted = fitText(ctx, username, width - 180, 16, '600', 12);
    ctx.font = `600 ${nameFitted.fontSize}px sans-serif`;
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(nameFitted.text, 156, 46);

    ctx.font = '800 34px sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('Level-up!', 156, 86);

    // Level transition pill: oldLevel • newLevel
    ctx.font = '700 24px sans-serif';
    ctx.fillStyle = '#38BDF8';
    const levelLabel = `${Number(oldLevel) || 0}  •  ${Number(newLevel) || 1}`;
    ctx.fillText(levelLabel, 156, 122);

    if (tierName) {
      const cleanTier = String(tierName).replace(/^[^\p{L}\p{N}]+/u, '').trim() || String(tierName);
      ctx.font = '600 14px sans-serif';
      ctx.fillStyle = '#FBBF24';
      const tierFitted = fitText(ctx, `Tier: ${cleanTier}`, width - 180, 14, '600', 11);
      ctx.fillText(tierFitted.text, 156, 144);
    }

    return canvas.toBuffer('image/png');
  } catch (error) {
    logger.warn('Failed to render level-up card:', error?.message);
    return null;
  }
}

export async function renderSectionBanner({
  title = 'FALLEN ANGEL',
  subtitle = 'Community Information',
  badge = 'GUIDE',
  accentColor = '#06B6D4',
  secondaryColor = '#8B5CF6',
} = {}) {
  try {
    const canvasMod = await getCanvasModule();
    if (!canvasMod?.createCanvas) return null;

    const { createCanvas } = canvasMod;
    const width = 800;
    const height = 160;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    ctx.clearRect(0, 0, width, height);

    ctx.save();
    drawRoundedRect(ctx, 8, 8, width - 16, height - 16, 22);
    ctx.clip();

    // Rich dark background
    ctx.fillStyle = '#181A20';
    ctx.fillRect(8, 8, width - 16, height - 16);

    // Subtle ambient gradient
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, `${accentColor}26`);
    bgGrad.addColorStop(0.55, 'rgba(24, 26, 32, 0)');
    bgGrad.addColorStop(1, `${secondaryColor}26`);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(8, 8, width - 16, height - 16);

    // Sleek left accent bar
    const barGrad = ctx.createLinearGradient(0, 12, 0, height - 12);
    barGrad.addColorStop(0, accentColor);
    barGrad.addColorStop(1, secondaryColor);
    ctx.fillStyle = barGrad;
    ctx.fillRect(8, 8, 10, height - 16);

    // Minimal geometric accents on right
    ctx.fillStyle = `${accentColor}1E`;
    ctx.beginPath();
    ctx.arc(width - 42, 40, 56, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `${secondaryColor}1C`;
    ctx.beginPath();
    ctx.arc(width - 108, height - 18, 42, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Subtle outer border
    ctx.strokeStyle = `${accentColor}55`;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, 8, 8, width - 16, height - 16, 22);
    ctx.stroke();

    // Top badge pill
    const safeBadge = String(badge || 'GUIDE').toUpperCase().slice(0, 28);
    ctx.font = '700 13px sans-serif';
    const badgeW = Math.max(82, ctx.measureText(safeBadge).width + 26);
    const badgeH = 26;
    const badgeX = 40;
    const badgeY = 28;

    ctx.fillStyle = `${accentColor}29`;
    drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 13);
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.25;
    drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 13);
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(safeBadge, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5);

    // Title
    const titleFitted = fitText(ctx, title, width - 90, 34, '800', 20);
    ctx.font = `800 ${titleFitted.fontSize}px sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(titleFitted.text, 40, 100);

    // Subtitle
    const subFitted = fitText(ctx, subtitle, width - 90, 17, '500', 12);
    ctx.font = `500 ${subFitted.fontSize}px sans-serif`;
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(subFitted.text, 40, 130);

    return canvas.toBuffer('image/png');
  } catch (error) {
    logger.warn('Failed to render section banner:', error?.message);
    return null;
  }
}

export async function renderGoodbyeCard({
  username = 'Member',
  guildName = 'Fallen Angel Server',
  memberCount = 0,
  avatarUrl = null,
  customArt = null,
} = {}) {
  try {
    const canvasMod = await getCanvasModule();
    if (!canvasMod?.createCanvas) return null;

    const { createCanvas, loadImage } = canvasMod;
    const width = 800;
    const height = 360;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    const rawPrimary = customArt?.accentColor || customArt?.welcomeAccent || '';
    const primaryAccent = /^#[0-9a-fA-F]{6}$/.test(rawPrimary) ? rawPrimary : '#F87171';
    const rawBgUrl = customArt?.goodbyeCardArtUrl || customArt?.goodbyeBgUrl || '';
    const bgUrl = isSafeExternalImageUrl(rawBgUrl) ? rawBgUrl.trim() : null;
    const customBgImg = bgUrl ? await loadAvatarImage(loadImage, bgUrl) : null;
    const fontFam = resolveCardFontFamily(customArt?.cardFont);

    ctx.clearRect(0, 0, width, height);
    ctx.save();
    drawRoundedRect(ctx, 12, 12, width - 24, height - 24, 26);
    ctx.clip();

    ctx.fillStyle = '#181A20';
    ctx.fillRect(12, 12, width - 24, height - 24);
    if (customBgImg) {
      ctx.save();
      ctx.globalAlpha = 0.42;
      ctx.drawImage(customBgImg, 12, 12, width - 24, height - 24);
      ctx.restore();
      ctx.fillStyle = 'rgba(9, 9, 11, 0.62)';
      ctx.fillRect(12, 12, width - 24, height - 24);
    }
    ctx.restore();

    ctx.strokeStyle = `${primaryAccent}77`;
    ctx.lineWidth = 2.5;
    drawRoundedRect(ctx, 12, 12, width - 24, height - 24, 26);
    ctx.stroke();

    const avatarRadius = 60;
    const avatarX = width / 2;
    const avatarY = 128;
    const avatarImg = await loadAvatarImage(loadImage, avatarUrl);
    ctx.save();
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarRadius, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    if (avatarImg) {
      ctx.drawImage(avatarImg, avatarX - avatarRadius, avatarY - avatarRadius, avatarRadius * 2, avatarRadius * 2);
    } else {
      ctx.fillStyle = '#334155';
      ctx.fillRect(avatarX - avatarRadius, avatarY - avatarRadius, avatarRadius * 2, avatarRadius * 2);
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarRadius + 3, 0, Math.PI * 2);
    ctx.strokeStyle = primaryAccent;
    ctx.lineWidth = 4;
    ctx.stroke();

    const titleFit = fitText(ctx, `Goodbye, ${username}`, width - 100, 38, '700', 20);
    ctx.font = `700 ${titleFit.fontSize}px ${fontFam}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.fillText(titleFit.text, width / 2, 246);

    const subFit = fitText(ctx, `Left ${guildName} • ${memberCount} members remain`, width - 120, 22, '500', 14);
    ctx.font = `500 ${subFit.fontSize}px ${fontFam}`;
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(subFit.text, width / 2, 286);

    return canvas.toBuffer('image/png');
  } catch (error) {
    logger.warn('Failed to render goodbye card:', error?.message);
    return null;
  }
}

export async function renderRankCard({
  username = 'Member',
  level = 0,
  xp = 0,
  xpNeeded = 100,
  totalXp = 0,
  tierName = 'Unranked',
  avatarUrl = null,
  customArt = null,
} = {}) {
  try {
    const canvasMod = await getCanvasModule();
    if (!canvasMod?.createCanvas) return null;

    const { createCanvas, loadImage } = canvasMod;
    const width = 720;
    const height = 220;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    const rawAccent = customArt?.levelUpAccent || customArt?.accentColor || '';
    const accent = /^#[0-9a-fA-F]{6}$/.test(rawAccent) ? rawAccent : '#38BDF8';
    const rawBg = customArt?.levelUpCardArtUrl || customArt?.levelUpBgUrl || '';
    const bgUrl = isSafeExternalImageUrl(rawBg) ? rawBg.trim() : null;
    const customBgImg = bgUrl ? await loadAvatarImage(loadImage, bgUrl) : null;
    const fontFam = resolveCardFontFamily(customArt?.cardFont);

    ctx.clearRect(0, 0, width, height);
    ctx.save();
    drawRoundedRect(ctx, 8, 8, width - 16, height - 16, 24);
    ctx.clip();

    ctx.fillStyle = '#121318';
    ctx.fillRect(8, 8, width - 16, height - 16);
    if (customBgImg) {
      ctx.save();
      ctx.globalAlpha = 0.42;
      ctx.drawImage(customBgImg, 8, 8, width - 16, height - 16);
      ctx.restore();
      ctx.fillStyle = 'rgba(9, 9, 11, 0.62)';
      ctx.fillRect(8, 8, width - 16, height - 16);
    }
    ctx.restore();

    ctx.strokeStyle = `${accent}88`;
    ctx.lineWidth = 2.5;
    drawRoundedRect(ctx, 8, 8, width - 16, height - 16, 24);
    ctx.stroke();

    const avatarRadius = 56;
    const avatarX = 96;
    const avatarY = height / 2;
    const avatarImg = await loadAvatarImage(loadImage, avatarUrl);

    ctx.save();
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarRadius, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    if (avatarImg) {
      ctx.drawImage(avatarImg, avatarX - avatarRadius, avatarY - avatarRadius, avatarRadius * 2, avatarRadius * 2);
    } else {
      ctx.fillStyle = '#334155';
      ctx.fillRect(avatarX - avatarRadius, avatarY - avatarRadius, avatarRadius * 2, avatarRadius * 2);
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarRadius + 3, 0, Math.PI * 2);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFFFFF';
    const nameFit = fitText(ctx, username, 340, 30, '800', 18);
    ctx.font = `800 ${nameFit.fontSize}px ${fontFam}`;
    ctx.fillText(nameFit.text, 178, 72);

    ctx.font = `700 22px ${fontFam}`;
    ctx.fillStyle = accent;
    ctx.textAlign = 'right';
    ctx.fillText(`LVL ${level}`, width - 38, 72);

    ctx.textAlign = 'left';
    ctx.font = `500 16px ${fontFam}`;
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(`${tierName} • Total XP: ${Number(totalXp || 0).toLocaleString()}`, 178, 108);

    const barX = 178;
    const barY = 136;
    const barW = width - 216;
    const barH = 22;
    const ratio = xpNeeded > 0 ? Math.max(0, Math.min(1, xp / xpNeeded)) : 0;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    drawRoundedRect(ctx, barX, barY, barW, barH, 11);
    ctx.fill();

    if (ratio > 0.02) {
      ctx.fillStyle = accent;
      drawRoundedRect(ctx, barX, barY, Math.max(22, barW * ratio), barH, 11);
      ctx.fill();
    }

    ctx.font = `600 14px ${fontFam}`;
    ctx.fillStyle = '#9CA3AF';
    ctx.fillText(`${xp.toLocaleString()} / ${xpNeeded.toLocaleString()} XP (${Math.round(ratio * 100)}%)`, barX, 182);

    return canvas.toBuffer('image/png');
  } catch (error) {
    logger.warn('Failed to render rank card:', error?.message);
    return null;
  }
}

