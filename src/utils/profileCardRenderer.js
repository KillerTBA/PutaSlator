/**
 * 🎨 Profile Card Renderer — Premium v3
 * Deep space aesthetic, larger badges with blend mode (no black bg), no old emojis
 */

const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const BrowserManager = require('./browserManager');
const { getUserProfileTheme, derivePalette } = require('./customProfileThemes');
const { getPlateById, DEFAULT_PLATE } = require('../economy/namePlateRegistry');

let bgBase64Cache = null;
let badgeImageCache = {};
const MATTE_MAX_CHROMA = 20;
const BLACK_KEY_THRESHOLD = 14;
const MIN_CUSTOM_BADGE_OPAQUE_RATIO = 0.14;
const CUSTOM_BADGE_BLACK_THRESHOLD_OVERRIDES = {
    cat: 16
};

function isBorderMattePixel(data, pixelIndex, maxChroma = MATTE_MAX_CHROMA) {
    const offset = pixelIndex * 4;
    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];
    const a = data[offset + 3];
    if (a === 0) return false;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    return (max - min) <= maxChroma;
}

function removeBorderMatteToTransparent(data, width, height, maxChroma = MATTE_MAX_CHROMA) {
    const total = width * height;
    const visited = new Uint8Array(total);
    const queue = new Uint32Array(total);
    let qh = 0;
    let qt = 0;

    const tryPush = (x, y) => {
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const idx = (y * width) + x;
        if (visited[idx]) return;
        if (!isBorderMattePixel(data, idx, maxChroma)) return;
        visited[idx] = 1;
        queue[qt++] = idx;
    };

    for (let x = 0; x < width; x++) {
        tryPush(x, 0);
        tryPush(x, height - 1);
    }
    for (let y = 1; y < height - 1; y++) {
        tryPush(0, y);
        tryPush(width - 1, y);
    }

    while (qh < qt) {
        const idx = queue[qh++];
        const x = idx % width;
        const y = Math.floor(idx / width);
        tryPush(x - 1, y);
        tryPush(x + 1, y);
        tryPush(x, y - 1);
        tryPush(x, y + 1);
    }

    for (let idx = 0; idx < total; idx++) {
        if (!visited[idx]) continue;
        const offset = idx * 4;
        data[offset + 3] = 0;
    }
}

function isNearBlack(data, pixelIndex, threshold = BLACK_KEY_THRESHOLD) {
    const offset = pixelIndex * 4;
    return data[offset] <= threshold
        && data[offset + 1] <= threshold
        && data[offset + 2] <= threshold
        && data[offset + 3] > 0;
}

function removeBorderBlackToTransparent(data, width, height, threshold = BLACK_KEY_THRESHOLD) {
    const total = width * height;
    const visited = new Uint8Array(total);
    const queue = new Uint32Array(total);
    let qh = 0;
    let qt = 0;

    const tryPush = (x, y) => {
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const idx = (y * width) + x;
        if (visited[idx]) return;
        if (!isNearBlack(data, idx, threshold)) return;
        visited[idx] = 1;
        queue[qt++] = idx;
    };

    for (let x = 0; x < width; x++) {
        tryPush(x, 0);
        tryPush(x, height - 1);
    }
    for (let y = 1; y < height - 1; y++) {
        tryPush(0, y);
        tryPush(width - 1, y);
    }

    while (qh < qt) {
        const idx = queue[qh++];
        const x = idx % width;
        const y = Math.floor(idx / width);
        tryPush(x - 1, y);
        tryPush(x + 1, y);
        tryPush(x, y - 1);
        tryPush(x, y + 1);
    }

    for (let idx = 0; idx < total; idx++) {
        if (!visited[idx]) continue;
        const offset = idx * 4;
        data[offset + 3] = 0;
    }
}

function getOpaqueRatio(data) {
    let opaque = 0;
    for (let i = 3; i < data.length; i += 4) {
        if (data[i] > 0) opaque++;
    }
    return opaque / (data.length / 4);
}

async function loadBadgeBase64WithTransparency(filePath) {
    const { data, info } = await sharp(filePath, { failOnError: false })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

    removeBorderMatteToTransparent(data, info.width, info.height, MATTE_MAX_CHROMA);

    const out = await sharp(data, {
        raw: {
            width: info.width,
            height: info.height,
            channels: 4
        }
    })
        .png({ compressionLevel: 9 })
        .toBuffer();

    return out.toString('base64');
}

async function loadCustomBadgeBase64WithTransparency(filePath, badgeName) {
    const { data, info } = await sharp(filePath, { failOnError: false })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

    const aggressive = Buffer.from(data);
    removeBorderMatteToTransparent(aggressive, info.width, info.height, MATTE_MAX_CHROMA);
    const aggressiveRatio = getOpaqueRatio(aggressive);

    let selected = aggressive;
    if (aggressiveRatio < MIN_CUSTOM_BADGE_OPAQUE_RATIO) {
        const badgeKey = String(badgeName || '').toLowerCase();
        const conservativeThreshold = CUSTOM_BADGE_BLACK_THRESHOLD_OVERRIDES[badgeKey] || BLACK_KEY_THRESHOLD;
        const conservative = Buffer.from(data);
        removeBorderBlackToTransparent(conservative, info.width, info.height, conservativeThreshold);
        const conservativeRatio = getOpaqueRatio(conservative);
        if (conservativeRatio > aggressiveRatio) {
            selected = conservative;
            console.log(`[ProfileCard] Badge ${badgeName} used conservative matte fallback`);
        }
    }

    const out = await sharp(selected, {
        raw: {
            width: info.width,
            height: info.height,
            channels: 4
        }
    })
        .png({ compressionLevel: 9 })
        .toBuffer();

    return out.toString('base64');
}

function getBackgroundBase64() {
    if (!bgBase64Cache) {
        const bgPath = path.join(__dirname, '../../assets/profile_bg.jpg');
        try {
            if (fs.existsSync(bgPath)) {
                bgBase64Cache = fs.readFileSync(bgPath).toString('base64');
            }
        } catch (e) {
            console.log('[ProfileCard] Background not found, using gradient fallback');
        }
    }
    return bgBase64Cache;
}

let putaslatorBgCache = null;
function getPutaslatorBackgroundBase64() {
    if (!putaslatorBgCache) {
        const bgPath = path.join(__dirname, '../../assets/putaslator_profile_bg.png');
        try {
            if (fs.existsSync(bgPath)) {
                putaslatorBgCache = fs.readFileSync(bgPath).toString('base64');
            }
        } catch (e) {
            console.log('[ProfileCard] PutaSlator background not found');
        }
    }
    return putaslatorBgCache;
}

async function getBadgeImageBase64(badgeName) {
    if (!badgeName) return null;
    const cacheKey = badgeName.toLowerCase();
    const badgePath = path.join(__dirname, `../../assets/badges/badge_${cacheKey}.png`);
    try {
        if (!fs.existsSync(badgePath)) {
            return null;
        }

        const { mtimeMs } = fs.statSync(badgePath);
        const cached = badgeImageCache[cacheKey];
        if (cached && cached.mtimeMs === mtimeMs) {
            return cached.value;
        }

        const value = await loadCustomBadgeBase64WithTransparency(badgePath, badgeName);
        badgeImageCache[cacheKey] = { value, mtimeMs };
        return value;
    } catch (e) {
        console.log(`[ProfileCard] Badge ${badgeName} not found`);
        return null;
    }
}

// Stat icon cache
const statIconCache = {};

async function getStatIconBase64(iconName) {
    if (statIconCache[iconName]) return statIconCache[iconName];
    const iconPath = path.join(__dirname, `../../assets/stat_icons/${iconName}.png`);
    statIconCache[iconName] = (async () => {
        try {
            if (fs.existsSync(iconPath)) {
                return await loadBadgeBase64WithTransparency(iconPath);
            }
        } catch (e) {
            console.log(`[ProfileCard] Stat icon ${iconName} not found`);
        }
        return null;
    })();
    return statIconCache[iconName];
}


const profilePlateCache = new Map();

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

async function getProfilePlateBackdrop(plateId, overridePath = null, overrideName = null) {
    if (overridePath && fs.existsSync(overridePath)) {
        try {
            const stat = fs.statSync(overridePath);
            const cacheKey = 'override:' + overridePath;
            const cached = profilePlateCache.get(cacheKey);
            if (cached && cached.mtimeMs === stat.mtimeMs) {
                return { name: overrideName || 'Velvet Lounge', base64: cached.base64, position: 'right 18%' };
            }
            const resized = await sharp(fs.readFileSync(overridePath))
                .resize({ width: 720, withoutEnlargement: true })
                .png({ compressionLevel: 8 })
                .toBuffer();
            const base64 = resized.toString('base64');
            profilePlateCache.set(cacheKey, { mtimeMs: stat.mtimeMs, base64 });
            return { name: overrideName || 'Velvet Lounge', base64, position: 'right 18%' };
        } catch {
            return { name: overrideName || 'Velvet Lounge', base64: null, position: 'right 18%' };
        }
    }
    const plate = plateId ? getPlateById(plateId) : null;
    if (!plate || plate.id === DEFAULT_PLATE.id || !plate.previewAssetPath) {
        return { name: plate?.displayName || DEFAULT_PLATE.displayName, base64: null, position: 'center' };
    }
    const position = plate.overlayObjectPosition || (plate.id === 'np_12_monkey' ? 'right center' : 'center');
    try {
        if (!fs.existsSync(plate.previewAssetPath)) {
            return { name: plate.displayName, base64: null, position };
        }
        const stat = fs.statSync(plate.previewAssetPath);
        const cached = profilePlateCache.get(plate.id);
        if (cached && cached.mtimeMs === stat.mtimeMs) {
            return { name: plate.displayName, base64: cached.base64, position };
        }
        const resized = await sharp(fs.readFileSync(plate.previewAssetPath))
            .resize({ width: 720, withoutEnlargement: true })
            .png({ compressionLevel: 8 })
            .toBuffer();
        const base64 = resized.toString('base64');
        profilePlateCache.set(plate.id, { mtimeMs: stat.mtimeMs, base64 });
        return { name: plate.displayName, base64, position };
    } catch {
        return { name: plate.displayName, base64: null, position };
    }
}

function buildModernProfileHtml({
    theme, color, isRedacted, username, handle, avatarUrl, rank, level,
    xp, xpNeeded, totalXp, progressPercent, messages, voiceTime,
    commands, streak, serverRank, rankLabel, isGlobal,
    customBadge, degBadgeBase64, degTitle, badgeBase64,
    tierBadgeBase64, rankBadgeBase64, msgIcon, voiceIcon,
    cmdIcon, streakIcon, credits, equippedPlateName,
    plateBackdropBase64, platePosition
}) {
    const isQueen = theme?.preset === 'celestial-queen';
    const isVelvet = theme?.preset === 'velvet-prime';
    const baseHex = isRedacted ? '#ff2a2a' : (color || '#00FFAB');
    const { c1, c2, c3 } = derivePalette(baseHex, isRedacted ? null : theme);

    const eyebrow = isRedacted
        ? 'CLASSIFIED // ACCESS RESTRICTED'
        : (theme?.eyebrow || `${isGlobal ? 'GLOBAL' : 'TIER'} PROFILE · ${rank}`);
    const watermark = isRedacted
        ? 'PUTASLATOR // REDACTED'
        : (theme?.watermark || 'PUTASLATOR // PROFILE');
    const verified = Boolean(!isRedacted && theme?.verified);
    const roleTitle = isRedacted ? 'REDACTED' : (theme?.badgeTitleOverride || customBadge?.title || null);
    const totalXpDisplay = Number.isFinite(Number(totalXp)) ? Number(totalXp).toLocaleString() : Number(xp || 0).toLocaleString();
    const streakText = streak > 0 ? `${streak} ${streak === 1 ? 'day' : 'days'}` : 'None';
    const rankDisplay = typeof serverRank === 'number'
        ? `#${serverRank}${rankLabel ? ' · ' + rankLabel : ''}`
        : '#-';

    const tiaraSvg = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 18L4.5 8.5L9 12L12 5L15 12L19.5 8.5L21 18H3Z" fill="url(#tg)" stroke="#fde68a" stroke-width="1.3" stroke-linejoin="round"/><circle cx="12" cy="4.2" r="1.4" fill="#1bbeff"/><defs><linearGradient id="tg" x1="3" y1="5" x2="21" y2="18" gradientUnits="userSpaceOnUse"><stop stop-color="#fde68a"/><stop offset="0.5" stop-color="#fbbf24"/><stop offset="1" stop-color="#38bdf8"/></linearGradient></defs></svg>`;

    const sealHtml = !verified ? '' : (isQueen
        ? `<span class="royal-seal">${tiaraSvg}</span>`
        : '<span class="verified-seal">✓</span>');

    const cornersHtml = isQueen
        ? '<div class="gem-corner gc-tl"></div><div class="gem-corner gc-tr"></div><div class="gem-corner gc-bl"></div><div class="gem-corner gc-br"></div>'
        : '<div class="corner c-tl"></div><div class="corner c-br"></div>';

    const safeHandle = isRedacted ? 'redacted' : handle;
    const safeCredits = isRedacted ? '—' : Number(credits || 0).toLocaleString();
    const safePlateName = isRedacted ? 'Classified' : equippedPlateName;
    const bgPlateCss = (!isRedacted && plateBackdropBase64)
        ? `url('data:image/png;base64,${plateBackdropBase64}') ${isVelvet ? 'right 18%' : (isQueen ? 'right center' : (platePosition || 'center'))}/cover no-repeat`
        : 'none';

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
@import url('https://fonts.googleapis.com/css2?family=Cinzel:wght@700;900&family=Space+Grotesk:wght@400;500;600;700&family=JetBrains+Mono:wght@500;700&display=swap');
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: 680px; height: 360px; overflow: hidden; font-family: 'Space Grotesk', sans-serif; background: #04070d; color: #f8fafc; }
.scene {
    position: relative; width: 680px; height: 360px; padding: 14px;
    background:
        radial-gradient(ellipse 80% 70% at 12% 15%, ${c1}2b, transparent 58%),
        radial-gradient(ellipse 70% 65% at 88% 85%, ${c3}24, transparent 55%),
        radial-gradient(ellipse 50% 50% at 70% 10%, ${c2}1c, transparent 55%),
        linear-gradient(155deg, #04070d 0%, ${isQueen ? '#071022' : '#07101c'} 48%, #040811 100%);
}
.plate-backdrop {
    position: absolute; inset: 0;
    background: ${bgPlateCss};
    opacity: ${isVelvet ? '0.72' : (isQueen ? '0.30' : '0.24')};
    filter: saturate(1.18) contrast(1.06);
    mask-image: ${isVelvet ? 'linear-gradient(102deg, rgba(0,0,0,0.16) 0%, rgba(0,0,0,0.54) 50%, rgba(0,0,0,0.92) 100%)' : (isQueen ? 'linear-gradient(110deg, rgba(0,0,0,0.22) 0%, rgba(0,0,0,0.52) 45%, rgba(0,0,0,0.95) 100%)' : 'linear-gradient(125deg, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.45) 55%, rgba(0,0,0,0.12) 100%)')};
    -webkit-mask-image: ${isVelvet ? 'linear-gradient(102deg, rgba(0,0,0,0.16) 0%, rgba(0,0,0,0.54) 50%, rgba(0,0,0,0.92) 100%)' : (isQueen ? 'linear-gradient(110deg, rgba(0,0,0,0.22) 0%, rgba(0,0,0,0.52) 45%, rgba(0,0,0,0.95) 100%)' : 'linear-gradient(125deg, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.45) 55%, rgba(0,0,0,0.12) 100%)')};
}
.grid-overlay {
    position: absolute; inset: 0;
    background-image: ${isQueen
        ? 'radial-gradient(rgba(125,211,252,0.22) 1px, transparent 1px), radial-gradient(rgba(253,230,138,0.16) 1px, transparent 1px)'
        : 'linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px)'};
    background-size: ${isQueen ? '36px 36px, 54px 54px' : '28px 28px'};
    background-position: ${isQueen ? '0 0, 18px 22px' : '0 0'};
    opacity: ${isQueen ? '0.45' : '1'};
    pointer-events: none;
}
.card {
    position: relative; z-index: 2; width: 100%; height: 100%; border-radius: 22px;
    background: ${isVelvet ? 'linear-gradient(105deg, rgba(14, 7, 26, 0.78) 0%, rgba(14, 7, 26, 0.44) 52%, rgba(12, 6, 22, 0.28) 100%)' : 'linear-gradient(145deg, rgba(10, 18, 30, 0.80), rgba(5, 9, 17, 0.88))'};
    backdrop-filter: ${isVelvet ? 'none' : 'blur(22px)'};
    border: 1px solid ${isQueen ? 'rgba(125, 211, 252, 0.22)' : 'rgba(255, 255, 255, 0.08)'};
    box-shadow: 0 20px 50px rgba(0, 0, 0, 0.65), inset 0 1px 0 ${isQueen ? 'rgba(253,230,138,0.22)' : 'rgba(255,255,255,0.10)'}, inset 0 0 36px ${c1}0d;
    padding: 18px 22px 14px 22px; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden;
}
.card::before { content: ""; position: absolute; top: 0; left: 28px; right: 28px; height: 2px; background: linear-gradient(90deg, transparent, ${c1}, ${c2}, ${c3}, transparent); opacity: 0.92; }
.corner { position: absolute; width: 14px; height: 14px; border-color: ${c1}6b; border-style: solid; pointer-events: none; }
.c-tl { top: 10px; left: 10px; border-width: 1.5px 0 0 1.5px; border-top-left-radius: 6px; }
.c-br { bottom: 10px; right: 10px; border-width: 0 1.5px 1.5px 0; border-bottom-right-radius: 6px; }
.gem-corner { position: absolute; width: 10px; height: 10px; border: 1.5px solid rgba(251, 191, 36, 0.65); transform: rotate(45deg); background: rgba(27, 190, 255, 0.18); pointer-events: none; }
.gc-tl { top: 10px; left: 10px; } .gc-tr { top: 10px; right: 10px; } .gc-bl { bottom: 10px; left: 10px; } .gc-br { bottom: 10px; right: 10px; }
.main-row { display: flex; gap: 22px; align-items: stretch; flex: 1; }
.left { width: 176px; flex-shrink: 0; display: flex; flex-direction: column; align-items: center; justify-content: space-between; padding: 4px 12px 2px 4px; border-right: 1px solid rgba(255, 255, 255, 0.07); }
.avatar-stage { position: relative; width: 116px; height: 116px; display: flex; align-items: center; justify-content: center; }
.halo-ring { position: absolute; inset: 0; border-radius: 50%; padding: 3px; background: conic-gradient(from 210deg, ${c1}, ${c2}, ${c3}, ${c1}); box-shadow: 0 0 26px ${c1}4d, 0 0 48px ${c2}24; }
.halo-inner { width: 100%; height: 100%; border-radius: 50%; background: #060b14; padding: 4px; }
.avatar { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; ${isRedacted ? 'filter:grayscale(1) contrast(1.1);' : ''} }
.custom-badge { position: absolute; bottom: -6px; right: -8px; width: 52px; height: 52px; object-fit: contain; filter: drop-shadow(0 4px 10px rgba(0,0,0,0.85)) drop-shadow(0 0 10px ${c1}59); }
.bot-orb { position: absolute; bottom: -2px; right: -4px; font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 0.8px; padding: 3px 8px; border-radius: 999px; color: #120820; background: linear-gradient(135deg, #fde68a, #f59e0b); border: 1.5px solid #090512; box-shadow: 0 2px 10px rgba(245, 158, 11, 0.55); }
.crest-stack { width: 100%; display: flex; flex-direction: column; gap: 7px; margin-top: 8px; }
.crest-chip { display: flex; align-items: center; gap: 8px; padding: 5px 10px; border-radius: 12px; background: rgba(255, 255, 255, 0.035); border: 1px solid rgba(255, 255, 255, 0.08); }
.crest-chip.monarch { background: linear-gradient(135deg, ${c1}26, ${c2}0f); border-color: ${c1}61; }
.crest-icon { width: 28px; height: 28px; border-radius: 6px; object-fit: contain; mix-blend-mode: screen; filter: brightness(1.18); flex-shrink: 0; }
.crest-meta { display: flex; flex-direction: column; min-width: 0; }
.crest-k { font-size: 8.5px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: rgba(255,255,255,0.45); line-height: 1.1; }
.crest-v { font-size: 11.5px; font-weight: 700; color: #f8fafc; letter-spacing: 0.3px; line-height: 1.2; text-transform: capitalize; }
.crest-chip.monarch .crest-v { color: ${isQueen ? c2 : c1}; }
.right { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: space-between; padding: 1px 0 2px 0; }
.top-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.eyebrow { font-family: 'JetBrains Mono', monospace; font-size: 9.5px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: ${isVelvet ? c2 : (isQueen ? c3 : c1)}; display: flex; align-items: center; gap: 6px; }
.eyebrow-dot { width: 6px; height: 6px; border-radius: 50%; background: ${c1}; box-shadow: 0 0 8px ${c1}; }
.brand-tag { font-family: 'JetBrains Mono', monospace; font-size: 9px; letter-spacing: 1.2px; color: ${isQueen ? 'rgba(253,230,138,0.62)' : 'rgba(255,255,255,0.36)'}; border: 1px solid ${isQueen ? 'rgba(251,191,36,0.28)' : 'rgba(255,255,255,0.08)'}; padding: 2px 8px; border-radius: 999px; background: ${isQueen ? 'rgba(251,191,36,0.06)' : 'rgba(255,255,255,0.02)'}; }
.identity-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 3px; }
.name-group { display: flex; align-items: center; gap: 9px; min-width: 0; flex: 1; }
.username { font-family: 'Cinzel', serif; font-size: 28px; font-weight: 900; letter-spacing: 0.4px; line-height: 1.05; background: linear-gradient(125deg, #ffffff 10%, ${c1} 55%, ${c2} 95%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; filter: drop-shadow(0 2px 14px ${c1}40); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.verified-seal { width: 20px; height: 20px; border-radius: 50%; background: linear-gradient(135deg, ${c1}, ${c2}); color: #041016; font-size: 11px; font-weight: 900; display: inline-flex; align-items: center; justify-content: center; box-shadow: 0 0 12px ${c1}73; flex-shrink: 0; }
.royal-seal { width: 24px; height: 24px; border-radius: 50%; background: linear-gradient(135deg, rgba(27,190,255,0.25), rgba(251,191,36,0.25)); border: 1px solid rgba(253,230,138,0.60); display: inline-flex; align-items: center; justify-content: center; box-shadow: 0 0 14px rgba(27,190,255,0.40); flex-shrink: 0; }
.role-pill { font-size: 10px; font-weight: 700; letter-spacing: 0.7px; text-transform: uppercase; padding: 4px 10px; border-radius: 999px; color: ${isVelvet ? c2 : (isQueen ? '#e0f2fe' : c1)}; background: ${c1}1a; border: 1px solid ${isVelvet ? 'rgba(253,230,138,0.45)' : (isQueen ? 'rgba(125,211,252,0.50)' : c1 + '59')}; white-space: nowrap; flex-shrink: 0; }
.sub-handle { font-family: 'JetBrains Mono', monospace; font-size: 10.5px; color: rgba(255,255,255,0.48); margin-top: 2px; display: flex; align-items: center; gap: 8px; }
.deg-row { display: inline-flex; align-items: center; gap: 7px; margin-top: 5px; padding: 3px 10px 3px 6px; border-radius: 9px; background: linear-gradient(90deg, rgba(239, 68, 68, 0.16), rgba(239, 68, 68, 0.04)); border: 1px solid rgba(248, 113, 113, 0.34); box-shadow: 0 0 14px rgba(239, 68, 68, 0.12); width: fit-content; }
.deg-badge { width: 20px; height: 20px; object-fit: contain; flex-shrink: 0; filter: brightness(1.18) drop-shadow(0 0 6px rgba(248, 113, 113, 0.65)); }
.deg-title { font-family: 'JetBrains Mono', monospace; font-size: 10.5px; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; color: #fca5a5; text-shadow: 0 0 10px rgba(239, 68, 68, 0.35); }
.xp-panel { background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(255, 255, 255, 0.07); border-radius: 14px; padding: 9px 14px; }
.xp-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 6px; }
.lvl-display { display: flex; align-items: baseline; gap: 7px; }
.lvl-tag { font-family: 'JetBrains Mono', monospace; font-size: 10px; font-weight: 700; letter-spacing: 1.4px; color: rgba(255,255,255,0.48); text-transform: uppercase; }
.lvl-val { font-family: 'Cinzel', serif; font-size: 22px; font-weight: 900; color: ${isQueen ? c2 : c1}; line-height: 1; text-shadow: 0 0 18px ${c1}66; }
.xp-numbers { font-family: 'JetBrains Mono', monospace; font-size: 11px; color: rgba(255,255,255,0.68); }
.xp-numbers span { color: ${isQueen ? c3 : c1}; font-weight: 700; }
.bar-track { position: relative; height: 9px; border-radius: 999px; background: rgba(255, 255, 255, 0.06); overflow: hidden; box-shadow: inset 0 1px 3px rgba(0,0,0,0.6); }
.bar-fill { position: relative; height: 100%; width: ${progressPercent}%; border-radius: 999px; background: linear-gradient(90deg, ${c1}, ${c2}, ${c3}); box-shadow: 0 0 14px ${c1}8c; }
.bar-ticks { position: absolute; inset: 0; background: repeating-linear-gradient(90deg, transparent, transparent 19%, rgba(4,7,13,0.45) 19%, rgba(4,7,13,0.45) 20%); pointer-events: none; }
.stats-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.stat-tile { background: rgba(255, 255, 255, 0.032); border: 1px solid rgba(255, 255, 255, 0.065); border-radius: 12px; padding: 8px 10px; display: flex; flex-direction: column; gap: 4px; position: relative; overflow: hidden; }
.stat-tile::after { content: ""; position: absolute; top: 0; left: 0; right: 0; height: 1px; background: linear-gradient(90deg, transparent, ${c1}59, transparent); opacity: 0.7; }
.stat-top { display: flex; align-items: center; justify-content: space-between; }
.stat-lbl { font-size: 9px; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; color: rgba(255,255,255,0.42); }
.stat-ico { width: 19px; height: 19px; border-radius: 5px; object-fit: cover; mix-blend-mode: screen; filter: brightness(1.2); }
.stat-val { font-family: 'Space Grotesk', sans-serif; font-size: 14.5px; font-weight: 700; color: #ffffff; line-height: 1.1; }
.vault-bar { margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(255, 255, 255, 0.07); display: flex; align-items: center; justify-content: space-between; font-family: 'JetBrains Mono', monospace; font-size: 10px; color: rgba(255,255,255,0.52); }
.vault-left, .vault-right { display: flex; align-items: center; gap: 8px; }
.vault-pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 8px; background: rgba(255,255,255,0.035); border: 1px solid rgba(255,255,255,0.07); }
.vault-accent { color: ${isQueen ? c3 : c1}; font-weight: 700; }
.vault-blue { color: ${c2}; font-weight: 700; }
</style>
</head>
<body>
<div class="scene">
    <div class="plate-backdrop"></div>
    <div class="grid-overlay"></div>
    <div class="card">
        ${cornersHtml}
        <div class="main-row">
            <div class="left">
                <div class="avatar-stage">
                    <div class="halo-ring"><div class="halo-inner"><img class="avatar" src="${avatarUrl}" alt=""></div></div>
                    ${(!isRedacted && badgeBase64) ? `<img class="custom-badge" src="data:image/png;base64,${badgeBase64}" alt="">` : ''}${theme?.isApp ? '<span class="bot-orb">APP</span>' : ''}
                </div>
                <div class="crest-stack">
                    <div class="crest-chip monarch">
                        ${rankBadgeBase64 ? `<img class="crest-icon" src="data:image/png;base64,${rankBadgeBase64}" alt="">` : ''}
                        <div class="crest-meta">
                            <span class="crest-k">${isGlobal ? 'Global' : 'Server'} Rank</span>
                            <span class="crest-v">${escapeHtml(rankDisplay)}</span>
                        </div>
                    </div>
                    <div class="crest-chip">
                        ${tierBadgeBase64 ? `<img class="crest-icon" src="data:image/png;base64,${tierBadgeBase64}" alt="">` : ''}
                        <div class="crest-meta">
                            <span class="crest-k">Power Tier</span>
                            <span class="crest-v">${escapeHtml(rank)}</span>
                        </div>
                    </div>
                </div>
            </div>
            <div class="right">
                <div>
                    <div class="top-bar">
                        <div class="eyebrow">${isQueen ? '' : '<span class="eyebrow-dot"></span>'}${escapeHtml(eyebrow)}</div>
                        <div class="brand-tag">${escapeHtml(watermark)}</div>
                    </div>
                    <div class="identity-row">
                        <div class="name-group">
                            <div class="username">${escapeHtml(username)}</div>
                            ${sealHtml}
                        </div>
                        ${roleTitle ? `<div class="role-pill">${isQueen ? '✦ ' : ''}${escapeHtml(roleTitle)}</div>` : ''}
                    </div>
                    <div class="sub-handle">
                        ${safeHandle ? `<span>@${escapeHtml(safeHandle)}</span><span>•</span>` : ''}
                        <span>${totalXpDisplay} Total XP</span>
                    </div>
                    ${(!isRedacted && degBadgeBase64 && degTitle) ? `<div class="deg-row"><img class="deg-badge" src="data:image/png;base64,${degBadgeBase64}" alt=""><span class="deg-title">${escapeHtml(degTitle)}</span></div>` : ''}
                </div>
                <div class="xp-panel">
                    <div class="xp-head">
                        <div class="lvl-display">
                            <span class="lvl-tag">Level</span>
                            <span class="lvl-val">${level}</span>
                        </div>
                        <div class="xp-numbers">${Number(xp || 0).toLocaleString()} / ${Number(xpNeeded || 0).toLocaleString()} XP <span>(${progressPercent}%)</span></div>
                    </div>
                    <div class="bar-track">
                        <div class="bar-fill"></div>
                        <div class="bar-ticks"></div>
                    </div>
                </div>
                <div class="stats-grid">
                    <div class="stat-tile">
                        <div class="stat-top"><span class="stat-lbl">Messages</span>${msgIcon ? `<img class="stat-ico" src="data:image/png;base64,${msgIcon}" alt="">` : ''}</div>
                        <div class="stat-val">${Number(messages || 0).toLocaleString()}</div>
                    </div>
                    <div class="stat-tile">
                        <div class="stat-top"><span class="stat-lbl">Voice</span>${voiceIcon ? `<img class="stat-ico" src="data:image/png;base64,${voiceIcon}" alt="">` : ''}</div>
                        <div class="stat-val">${escapeHtml(voiceTime)}</div>
                    </div>
                    <div class="stat-tile">
                        <div class="stat-top"><span class="stat-lbl">Commands</span>${cmdIcon ? `<img class="stat-ico" src="data:image/png;base64,${cmdIcon}" alt="">` : ''}</div>
                        <div class="stat-val">${Number(commands || 0).toLocaleString()}</div>
                    </div>
                    <div class="stat-tile">
                        <div class="stat-top"><span class="stat-lbl">Streak</span>${streakIcon ? `<img class="stat-ico" src="data:image/png;base64,${streakIcon}" alt="">` : ''}</div>
                        <div class="stat-val">${escapeHtml(streakText)}</div>
                    </div>
                </div>
            </div>
        </div>
        <div class="vault-bar">
            <div class="vault-left">
                <span class="vault-pill">CREDITS <span class="vault-accent">${safeCredits}</span></span>
                <span class="vault-pill">PLATE <span class="vault-blue">${escapeHtml(safePlateName)}</span></span>
            </div>
            <div class="vault-right">
                <span>${theme?.preset ? 'PRESET: ' + escapeHtml(theme.preset.toUpperCase()) : 'COLOR ' + escapeHtml(baseHex.toUpperCase())}</span>
            </div>
        </div>
    </div>
</div>
</body>
</html>`;
}

async function generateProfileCard(data) {
    const {
        userId, handle, isRedacted,
        username, avatarUrl, rank, level,
        xp, xpNeeded, totalXp, progressPercent, messages, voiceTime,
        commands, streak, serverRank, rankLabel, color,
        customBadge, customBadgeEmoji, verified,
        tierBadgeBase64, rankBadgeBase64, isGlobal,
        degBadgeBase64, degTitle, isPutaSlator,
        credits, equippedPlateId
    } = data;

    const putaslatorBgBase64 = isPutaSlator ? getPutaslatorBackgroundBase64() : null;

    const badgeBase64 = customBadge ? await getBadgeImageBase64(customBadge.name) : null;

    // Load stat icons
    const msgIcon = await getStatIconBase64('messages');
    const voiceIcon = await getStatIconBase64('voice');
    const cmdIcon = await getStatIconBase64('commands');
    const streakStage = streak <= 0 ? null : streak <= 2 ? 's1' : streak <= 4 ? 's2' : 's3';
    const streakIcon = streakStage ? await getStatIconBase64(`streak_${streakStage}`) : null;

    // Modern 680x360 card for all users (including PutaSlator Velvet Prime)
    if (true) {
        const userTheme = (!isRedacted && userId) ? getUserProfileTheme(userId) : null;
        const velvetPath = userTheme?.preset === 'velvet-prime'
            ? path.join(__dirname, '../../assets/nameplates/22.png')
            : null;
        const { name: equippedPlateName, base64: plateBackdropBase64, position: platePosition } =
            isRedacted
                ? { name: 'Classified', base64: null, position: 'center' }
                : await getProfilePlateBackdrop(equippedPlateId, velvetPath, velvetPath ? 'Velvet Lounge' : null);

        const modernHtml = buildModernProfileHtml({
            theme: userTheme,
            color,
            isRedacted: Boolean(isRedacted),
            username,
            handle,
            avatarUrl,
            rank,
            level,
            xp,
            xpNeeded,
            totalXp,
            progressPercent,
            messages,
            voiceTime,
            commands,
            streak,
            serverRank,
            rankLabel,
            isGlobal,
            customBadge,
            degBadgeBase64,
            degTitle,
            badgeBase64,
            tierBadgeBase64,
            rankBadgeBase64,
            msgIcon,
            voiceIcon,
            cmdIcon,
            streakIcon,
            credits,
            equippedPlateName,
            plateBackdropBase64,
            platePosition
        });

        let modernPage = null;
        try {
            modernPage = await BrowserManager.getNewPage();
            await modernPage.setViewport({ width: 680, height: 360, deviceScaleFactor: 2 });
            await modernPage.setContent(modernHtml, { waitUntil: 'domcontentloaded', timeout: 10000 });
            await Promise.race([
                modernPage.evaluate(async () => {
                    const fontsReady = (document.fonts && document.fonts.ready)
                        ? document.fonts.ready.catch(() => undefined)
                        : Promise.resolve();
                    const imagesReady = Promise.all(
                        Array.from(document.images).map((img) => {
                            if (img.complete) return Promise.resolve();
                            return new Promise((resolve) => {
                                img.addEventListener('load', resolve, { once: true });
                                img.addEventListener('error', resolve, { once: true });
                            });
                        })
                    );
                    await Promise.all([fontsReady, imagesReady]);
                }),
                new Promise((resolve) => setTimeout(resolve, 2500))
            ]);
            const imageBuffer = await modernPage.screenshot({ type: 'png' });
            console.log(`[ProfileCard] Generated modern PNG (${userTheme?.preset || 'adaptive'}) for ${userId || username}`);
            return imageBuffer;
        } catch (error) {
            console.error('[ProfileCard] Error generating modern card:', error);
            throw error;
        } finally {
            if (modernPage) {
                try { if (!modernPage.isClosed()) await modernPage.close(); } catch (e) { }
            }
        }
    }

    // Tier badge
    const tierBadgeHtml = tierBadgeBase64
        ? `<img class="tier-img" src="data:image/png;base64,${tierBadgeBase64}" alt="">`
        : '';

    // Rank badge
    const rankBadgeHtml = rankBadgeBase64
        ? `<img class="rank-img" src="data:image/png;base64,${rankBadgeBase64}" alt="">`
        : '';

    const html = `<!DOCTYPE html>
<html>
<head>
<style>
@import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&display=swap');
*{margin:0;padding:0;box-sizing:border-box}

@keyframes breathe{
    0%,100%{transform:scale(1);filter:brightness(1) drop-shadow(0 0 20px ${color}30)}
    50%{transform:scale(1.015);filter:brightness(1.08) drop-shadow(0 0 40px ${color}50)}
}
@keyframes barGlow{
    0%,100%{box-shadow:0 0 8px ${color}40}
    50%{box-shadow:0 0 16px ${color}70}
}

body{
    font-family:'Space Grotesk',-apple-system,sans-serif;
    width:520px;height:290px;
    display:flex;align-items:center;justify-content:center;
    overflow:hidden;
    background:
        ${putaslatorBgBase64 ? `url('data:image/png;base64,${putaslatorBgBase64}') center 75%/cover no-repeat` : `radial-gradient(ellipse at 15% 20%, ${color}08 0%, transparent 50%),
        radial-gradient(ellipse at 85% 80%, rgba(139,92,246,0.05) 0%, transparent 50%),
        radial-gradient(ellipse at 50% 50%, rgba(27,255,254,0.03) 0%, transparent 60%),
        linear-gradient(160deg, #07071a 0%, #0b0d20 35%, #0f1130 65%, #07071a 100%)`};
}

.card{
    width:496px;height:270px;
    background: ${isPutaSlator ? 'transparent' : 'linear-gradient(145deg, rgba(16,18,38,0.75), rgba(10,12,28,0.85))'};
    backdrop-filter: ${isPutaSlator ? 'none' : 'blur(30px)'};
    border-radius:22px;
    border: ${isPutaSlator ? 'none' : '1px solid rgba(255,255,255,0.06)'};
    padding:22px 24px;
    display:flex;gap:22px;
    animation:breathe 3s ease-in-out infinite;
    box-shadow: ${isPutaSlator ? 'none' : '0 8px 40px rgba(0,0,0,0.4),inset 0 1px 0 rgba(255,255,255,0.06)'};
}

/* ─── LEFT COLUMN ─── */
.left{display:flex;flex-direction:column;align-items:center;gap:10px;min-width:125px}

.avatar-wrap{position:relative;width:105px;height:105px}
.avatar{
    width:105px;height:105px;border-radius:50%;
    border:3px solid ${color};
    box-shadow:0 0 20px ${color}30;
}
.custom-badge{
    position:absolute;bottom:-4px;right:-4px;
    width:44px;height:44px;border-radius:0;
    border:none;background:transparent;
    object-fit:contain;
    mix-blend-mode:normal;
    filter:contrast(1.18) brightness(1.12) saturate(1.12) drop-shadow(0 0 4px rgba(255,99,245,0.22));
    image-rendering:auto;
}

.tier-pill{
    display:flex;align-items:center;gap:8px;
    background:linear-gradient(135deg, ${color}25, ${color}10);
    border:1px solid ${color}60;
    padding:4px 14px;border-radius:20px;
    font-size:14px;font-weight:800;color:white;letter-spacing:0.5px;
    margin-top:2px;
}
.tier-img{
    width:42px;height:42px;border-radius:8px;
    mix-blend-mode:screen;
    filter:brightness(1.15);
    margin-left:-6px;
    image-rendering:auto;
}
.server-rank-row{display:flex;align-items:center;gap:6px;margin-top:2px}
.rank-img{
    width:32px;height:32px;border-radius:6px;
    mix-blend-mode:screen;
    filter:brightness(1.15);
    image-rendering:auto;
}
.server-rank-text{color:rgba(255,255,255,0.5);font-size:12px;font-weight:600}

/* ─── RIGHT COLUMN ─── */
.right{flex:1;display:flex;flex-direction:column;justify-content:center;gap:12px;padding-bottom:10px;min-width:0;}

.username{
    font-size:24px;font-weight:800;
    display:flex;align-items:center;gap:7px;
    letter-spacing:-0.5px;
    filter:drop-shadow(0 0 8px ${color}40);
    white-space:nowrap;
    max-width:100%;
}
.username-text{
    background:linear-gradient(130deg, #ffffff 0%, ${color} 60%, #ffffff 100%);
    -webkit-background-clip:text;
    -webkit-text-fill-color:transparent;
    background-clip:text;
    background-size:200% auto;
    animation:nameShimmer 4s linear infinite;
    overflow:hidden;
    text-overflow:ellipsis;
    flex-shrink:1;
    min-width:0;
}
.verified{
    display:inline-flex;align-items:center;justify-content:center;
    width:20px;height:20px;background:#3b82f6;border-radius:50%;
    font-size:12px;color:white;font-weight:800;
    box-shadow:0 0 8px rgba(59,130,246,0.6);flex-shrink:0;
}
.custom-title{
    font-size:11px;font-weight:600;
    background:linear-gradient(135deg, ${color}40, ${color}15);
    padding:3px 9px;border-radius:8px;color:${color};
    border:1px solid ${color}35;margin-left:2px;
}
.deg-row{
    display:flex;align-items:center;gap:7px;
    margin-top:-4px;
}
.deg-badge{
    width:22px;height:22px;object-fit:contain;flex-shrink:0;
    mix-blend-mode:screen;
    filter:brightness(1.2) drop-shadow(0 0 4px rgba(255,80,80,0.5));
    image-rendering:auto;
}
.deg-title{
    font-size:13px;font-weight:700;
    color:rgba(255,255,255,0.75);
    letter-spacing:0.3px;
}

.level-row{display:flex;align-items:center;gap:12px;margin-top:2px}
.lvl-label{font-size:14px;font-weight:600;color:rgba(255,255,255,0.55)}
.lvl-num{color:${color};font-weight:800;font-size:20px;text-shadow:0 0 10px ${color}40}
.progress-track{
    flex:1;height:12px;
    background:rgba(255,255,255,0.06);
    border-radius:12px;overflow:hidden;
    box-shadow:inset 0 1px 3px rgba(0,0,0,0.5);
}
.progress-fill{
    height:100%;width:${progressPercent}%;
    background:linear-gradient(90deg, ${color}, ${color}cc);
    border-radius:12px;
    animation:barGlow 2s ease-in-out infinite;
}
.xp-text{font-size:11px;font-weight:500;color:rgba(255,255,255,0.4);text-align:right;margin-top:-6px}
/* ─── STAT CARDS ─── */
.stats{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-top:2px}
.stat{
    background:rgba(255,255,255,0.03);
    border:1px solid rgba(255,255,255,0.05);
    border-radius:12px;padding:10px 13px;
    display:flex;align-items:center;gap:10px;
}
.stat-icon{width:32px;height:32px;border-radius:8px;object-fit:cover;mix-blend-mode:screen;filter:brightness(1.15);flex-shrink:0}
.stat-val{color:white;font-weight:700;font-size:14px;line-height:1}
.stat-lbl{color:rgba(255,255,255,0.38);font-size:9px;font-weight:600;text-transform:uppercase;letter-spacing:0.8px;margin-top:2px}
@keyframes nameShimmer{0%{background-position:0% center}100%{background-position:200% center}}
</style>
</head>
<body>
<div class="card">
    <div class="left">
        <div class="avatar-wrap">
            <img class="avatar" src="${avatarUrl}" alt="">
            ${badgeBase64 ? `<img class="custom-badge" src="data:image/png;base64,${badgeBase64}" alt="">` : ''}
        </div>
        <div class="tier-pill">${tierBadgeHtml}${rank}</div>
        <div class="server-rank-row">
            ${rankBadgeHtml}
            <span class="server-rank-text">${isGlobal ? 'Global' : 'Server'} Rank #${serverRank}</span>
        </div>
    </div>
    <div class="right">
        <div class="username"><span class="username-text">${username}</span>${verified ? '<span class="verified">✓</span>' : ''}${customBadge ? '<span class="custom-title">' + customBadge.title + '</span>' : ''}</div>
        ${degBadgeBase64 && degTitle ? `<div class="deg-row"><img class="deg-badge" src="data:image/png;base64,${degBadgeBase64}" alt=""><span class="deg-title">${degTitle}</span></div>` : ''}
        <div class="level-row">
            <span class="lvl-label">Level <span class="lvl-num">${level}</span></span>
            <div class="progress-track"><div class="progress-fill"></div></div>
        </div>
        <div class="xp-text">${xp.toLocaleString()} / ${xpNeeded.toLocaleString()} XP (${progressPercent}%)</div>
        <div class="stats">
            <div class="stat">
                ${msgIcon ? `<img class="stat-icon" src="data:image/png;base64,${msgIcon}" alt="">` : '<div class="stat-icon"></div>'}
                <div><div class="stat-val">${messages.toLocaleString()}</div><div class="stat-lbl">Messages</div></div>
            </div>
<script>
(function() {
    var el = document.querySelector('.username-text');
    if (!el) return;
    var parent = el.closest('.username');
    var maxW = parent.offsetWidth - 10;
    var sizes = [24, 22, 20, 18, 16, 14];
    for (var i = 0; i < sizes.length; i++) {
        parent.style.fontSize = sizes[i] + 'px';
        if (el.scrollWidth <= maxW) break;
    }
})();
</script>
            <div class="stat">
                ${voiceIcon ? `<img class="stat-icon" src="data:image/png;base64,${voiceIcon}" alt="">` : '<div class="stat-icon"></div>'}
                <div><div class="stat-val">${voiceTime}</div><div class="stat-lbl">Voice</div></div>
            </div>
            <div class="stat">
                ${cmdIcon ? `<img class="stat-icon" src="data:image/png;base64,${cmdIcon}" alt="">` : '<div class="stat-icon"></div>'}
                <div><div class="stat-val">${commands.toLocaleString()}</div><div class="stat-lbl">Commands</div></div>
            </div>
            <div class="stat">
                ${streakIcon ? `<img class="stat-icon" src="data:image/png;base64,${streakIcon}" alt="">` : '<div class="stat-icon"></div>'}
                <div><div class="stat-val">${streak > 0 ? streak + ' days' : 'None'}</div><div class="stat-lbl">Streak</div></div>
            </div>
        </div>
    </div>
</div>
</body>
</html>`;

    let page = null;
    try {
        page = await BrowserManager.getNewPage();
        await page.setViewport({ width: 520, height: 290, deviceScaleFactor: 2 });
        await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 10000 });
        const imageBuffer = await page.screenshot({ type: 'png' });
        console.log('[ProfileCard] Generated premium v3 PNG');
        return imageBuffer;
    } catch (error) {
        console.error('[ProfileCard] Error generating card:', error);
        throw error;
    } finally {
        if (page) {
            try { if (!page.isClosed()) await page.close(); } catch (e) { }
        }
    }
}

async function closeBrowser() {
    await BrowserManager.closeBrowser();
}

module.exports = { generateProfileCard, closeBrowser, getBadgeImageBase64 };
