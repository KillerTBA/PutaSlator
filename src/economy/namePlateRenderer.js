const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const BrowserManager = require('../utils/browserManager');
const { getBadgeForUser, isRedacted } = require('../utils/customBadges');
const { getTierInfo } = require('../utils/rankBadges');
const { getUserProfileTheme, derivePalette } = require('../utils/customProfileThemes');
const { getBadgeImageBase64 } = require('../utils/profileCardRenderer');
const { listPlates, getPlateById, DEFAULT_PLATE } = require('./namePlateRegistry');
const { DAILY_REWARD_CURVE } = require('./dailyService');

const PREVIEW_CACHE_DIR = path.join(__dirname, '../../data/cache/nameplates');
const PREVIEW_MANIFEST_PATH = path.join(PREVIEW_CACHE_DIR, 'manifest.json');
const RENDER_VERSION = 'plate-preview-v5';

const SAMPLE_USERNAME = 'Sample Operator';
const SAMPLE_TITLE = 'Control Profile';
const SAMPLE_LEVEL = 42;

let manifestCache = null;
const renderPromises = new Map();
const bgCache = Object.create(null);

function getThemeBackgroundInfo(type) {
    const bgPath = path.join(__dirname, `../../assets/backgrounds/bg_${type}.png`);
    const cached = bgCache[type];

    try {
        if (!fs.existsSync(bgPath)) {
            if (cached?.key === 'missing') return cached;
            const next = { key: 'missing', css: '' };
            bgCache[type] = next;
            return next;
        }

        const stat = fs.statSync(bgPath);
        const key = `${bgPath}:${stat.size}:${stat.mtimeMs}`;
        if (cached?.key === key) return cached;

        const next = {
            key,
            css: `url('data:image/png;base64,${fs.readFileSync(bgPath).toString('base64')}') center/cover no-repeat`
        };
        bgCache[type] = next;
        return next;
    } catch {
        if (cached?.key === 'error') return cached;
        const next = { key: 'error', css: '' };
        bgCache[type] = next;
        return next;
    }
}

function getThemeBackground(type) { return getThemeBackgroundInfo(type).css; }
function getThemeBackgroundKey(type) { return getThemeBackgroundInfo(type).key; }

function ensureCacheDir() { fs.mkdirSync(PREVIEW_CACHE_DIR, { recursive: true }); }
function previewPathFor(plateId) { return path.join(PREVIEW_CACHE_DIR, `${plateId}.png`); }

function loadManifest() {
    if (manifestCache) return manifestCache;
    ensureCacheDir();
    if (!fs.existsSync(PREVIEW_MANIFEST_PATH)) {
        manifestCache = { version: 1, items: {}, updatedAt: new Date().toISOString() };
        return manifestCache;
    }
    try {
        manifestCache = JSON.parse(fs.readFileSync(PREVIEW_MANIFEST_PATH, 'utf8'));
    } catch {
        manifestCache = { version: 1, items: {}, updatedAt: new Date().toISOString() };
    }
    if (!manifestCache.items || typeof manifestCache.items !== 'object') manifestCache.items = {};
    return manifestCache;
}

function saveManifest() {
    ensureCacheDir();
    const manifest = loadManifest();
    manifest.updatedAt = new Date().toISOString();
    fs.writeFileSync(PREVIEW_MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
}

function getPlateAssetHash(plate) {
    const shopBgKey = getThemeBackgroundKey('shop');
    if (!plate?.previewAssetPath) return `${RENDER_VERSION}:none:${shopBgKey}`;
    try {
        const stat = fs.statSync(plate.previewAssetPath);
        return `${RENDER_VERSION}:${plate.id}:${stat.size}:${stat.mtimeMs}:${shopBgKey}`;
    } catch {
        return `${RENDER_VERSION}:${plate.id}:missing:${shopBgKey}`;
    }
}

function getPlateOverlayBase64(plate) {
    if (!plate?.previewAssetPath) return null;
    try {
        if (!fs.existsSync(plate.previewAssetPath)) return null;
        return fs.readFileSync(plate.previewAssetPath).toString('base64');
    } catch {
        return null;
    }
}

// ─── Preview rendering ──────────────────────────────────────
// Renders JUST the plate artwork on a dark background — no text.
// Used by both shop (embed fields handle metadata) and leaderboard (overlay).

async function renderPreview(plate) {
    const overlayBase64 = getPlateOverlayBase64(plate);
    const fitMode = plate.fitMode || 'cover';
    const objectPosition = plate.overlayObjectPosition || 'center';

    if (!overlayBase64) {
        // No asset — return a minimal dark placeholder
        const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body { width: 480px; height: 160px; background: #0d1117; }
</style></head><body></body></html>`;
        const page = await BrowserManager.getNewPage();
        try {
            await page.setViewport({ width: 480, height: 160 });
            await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 10000 });
            return await page.screenshot({ type: 'png' });
        } finally {
            await page.close().catch(() => {});
        }
    }

    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body { width: 480px; height: 160px; background: #0d1117; overflow: hidden; }
.plate { width: 100%; height: 100%; background: url('data:image/png;base64,${overlayBase64}') ${objectPosition} / ${fitMode} no-repeat; }
</style></head><body>
<div class="plate"></div>
</body></html>`;

    const page = await BrowserManager.getNewPage();
    try {
        await page.setViewport({ width: 480, height: 160 });
        await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 10000 });
        return await page.screenshot({ type: 'png' });
    } finally {
        await page.close().catch(() => {});
    }
}

async function ensurePreviewCached(plateId) {
    const plate = getPlateById(plateId);
    if (!plate || plate.id === DEFAULT_PLATE.id) return null;

    const filePath = previewPathFor(plateId);
    const manifest = loadManifest();
    const currentHash = getPlateAssetHash(plate);
    const cached = manifest.items[plateId];

    if (cached && cached.hash === currentHash && fs.existsSync(filePath)) {
        return filePath;
    }

    if (renderPromises.has(plateId)) {
        await renderPromises.get(plateId);
        return fs.existsSync(filePath) ? filePath : null;
    }

    const promise = (async () => {
        try {
            ensureCacheDir();
            const buffer = await renderPreview(plate);
            fs.writeFileSync(filePath, buffer);
            manifest.items[plateId] = { hash: currentHash, renderedAt: new Date().toISOString() };
            saveManifest();
        } catch (err) {
            console.error(`[NamePlateRenderer] Failed to render preview for ${plateId}:`, err.message);
        } finally {
            renderPromises.delete(plateId);
        }
    })();

    renderPromises.set(plateId, promise);
    await promise;
    return fs.existsSync(filePath) ? filePath : null;
}

// ─── Card renderers (balance, daily, inventory) ──────────────

async function fetchImageDataUrl(url) {
    if (!url || String(url).startsWith('data:')) return url;
    try {
        const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
        if (!res.ok) return url;
        const mime = res.headers.get('content-type') || 'image/png';
        const buf = Buffer.from(await res.arrayBuffer());
        return `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
        return url;
    }
}

async function renderHtmlCard(html, width, height) {
    const page = await BrowserManager.getNewPage();
    try {
        await page.setViewport({ width, height, deviceScaleFactor: 2 });
        await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 10000 });
        await Promise.race([
            page.evaluate(async () => {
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
        return await page.screenshot({ type: 'png' });
    } finally {
        await page.close().catch(() => {});
    }
}

async function renderBalanceCard({ username, avatarUrl, balance, equippedPlateName, accentColor }) {
    const resolvedAvatarUrl = await fetchImageDataUrl(avatarUrl);
    const accent = accentColor || '#3b82f6';
    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body { width: 420px; height: 140px; background: #0d1117; font-family: 'Segoe UI', sans-serif; display: flex; align-items: center; padding: 16px; gap: 16px; }
.avatar { width: 80px; height: 80px; border-radius: 50%; border: 3px solid ${accent}; object-fit: cover; }
.info { flex: 1; color: #e6edf3; }
.username { font-size: 18px; font-weight: 700; margin-bottom: 6px; }
.balance { font-size: 28px; font-weight: 800; color: ${accent}; }
.balance span { font-size: 14px; color: rgba(230,237,243,0.5); font-weight: 400; }
.plate { font-size: 12px; color: rgba(230,237,243,0.45); margin-top: 4px; }
</style></head><body>
<img class="avatar" src="${escapeAttr(resolvedAvatarUrl || '')}" />
<div class="info">
  <div class="username">${escapeHtml(username)}</div>
  <div class="balance">${Number(balance || 0).toLocaleString()} <span>credits</span></div>
  <div class="plate">${escapeHtml(equippedPlateName || 'Base Frame')}</div>
</div>
</body></html>`;

    return renderHtmlCard(html, 420, 140);
}

async function resolveCardThemeContext({
    userId = null,
    username = 'User',
    handle = null,
    level = 1,
    plateId = null,
    avatarUrl = null
}) {
    const redacted = userId ? isRedacted(userId) : false;
    const theme = (!redacted && userId) ? getUserProfileTheme(userId) : null;
    const customBadge = (!redacted && userId) ? getBadgeForUser(userId) : null;
    const tierInfo = getTierInfo(Number(level) || 1);

    const baseHex = redacted ? "#ff2a2a" : (customBadge?.color || tierInfo.color || "#00FFAB");
    const { c1, c2, c3 } = derivePalette(baseHex, redacted ? null : theme);

    const isQueen = theme?.preset === "celestial-queen";
    const isVelvet = theme?.preset === "velvet-prime";

    const velvetOverridePath = isVelvet ? path.join(__dirname, "../../assets/nameplates/22.png") : null;
    const plate = plateId ? getPlateById(plateId) : null;
    const plateBackdropBase64 = redacted
        ? null
        : await getLevelUpPlateBackdrop(plate, velvetOverridePath);
    const platePosition = isVelvet
        ? "right 18%"
        : (plate?.overlayObjectPosition || (plate?.id === "np_12_monkey" ? "right center" : (isQueen ? "right center" : "center")));
    const plateDisplayName = redacted
        ? "Classified"
        : (isVelvet ? "Velvet Lounge" : (plate?.displayName || "Base Frame"));

    const resolvedAvatarUrl = redacted
        ? await fetchImageDataUrl("https://cdn.discordapp.com/embed/avatars/0.png")
        : (avatarUrl ? await fetchImageDataUrl(avatarUrl) : null);

    let badgeBase64 = null;
    if (!redacted && customBadge?.name) {
        try { badgeBase64 = await getBadgeImageBase64(customBadge.name); } catch {}
    }

    const displayName = redacted ? "REDACTED" : username;
    const safeHandle = redacted ? "redacted" : (handle || null);
    const rolePill = redacted
        ? "REDACTED"
        : (theme?.badgeTitleOverride || customBadge?.title || tierInfo.name || "ASCENDED");

    return {
        redacted,
        theme,
        customBadge,
        tierInfo,
        c1,
        c2,
        c3,
        isQueen,
        isVelvet,
        plateBackdropBase64,
        platePosition,
        plateDisplayName,
        resolvedAvatarUrl,
        badgeBase64,
        displayName,
        safeHandle,
        rolePill
    };
}

async function renderDailyRewardCard({
    userId = null,
    username = 'User',
    handle = null,
    avatarUrl = null,
    plateId = null,
    reward = 0,
    nextReward = null,
    streak = 1,
    balance = 0,
    xpEarned = 0,
    xpMultiplier = 1,
    eventLabel = null,
    weekendMult = 1,
    degMult = null,
    level = 1,
    oldLevel = null,
    leveledUp = false,
    autoAscended = null,
    progressPercent = 0,
    progressXp = 0,
    neededXp = 100,
    rewardCurve = null
}) {
    const safeLevel = Math.max(1, Number(level) || 1);
    const safeStreak = Math.max(1, Number(streak) || 1);
    const safeReward = Math.max(0, Number(reward) || 0);
    const safeBalance = Math.max(0, Number(balance) || 0);
    const safeXpEarned = Math.max(0, Number(xpEarned) || 0);
    const curve = rewardCurve || DAILY_REWARD_CURVE;
    const maxCurveDay = 7;
    const safeNextReward = nextReward != null
        ? Number(nextReward)
        : (curve[Math.min(safeStreak + 1, maxCurveDay)] || curve[maxCurveDay] || safeReward);

    const ctx = await resolveCardThemeContext({
        userId,
        username,
        handle,
        level: safeLevel,
        plateId,
        avatarUrl
    });

    const {
        redacted,
        theme,
        tierInfo,
        c1,
        c2,
        c3,
        isQueen,
        isVelvet,
        plateBackdropBase64,
        platePosition,
        plateDisplayName,
        resolvedAvatarUrl,
        badgeBase64,
        displayName,
        safeHandle,
        rolePill
    } = ctx;

    const eyebrow = redacted
        ? 'CLASSIFIED // DAILY CHECK-IN'
        : (isQueen
            ? '✦ DAILY OFFERING · CELESTIAL COURT'
            : (theme?.eyebrow ? `DAILY CHECK-IN · ${theme.eyebrow}` : `DAILY CHECK-IN · ${tierInfo.name}`));

    const cleanEvent = eventLabel
        ? String(eventLabel).replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').trim().toUpperCase()
        : '';

    let boostChip = '';
    if (cleanEvent) {
        boostChip = cleanEvent;
    } else if (Number(xpMultiplier) > 1) {
        boostChip = `${xpMultiplier}x XP BOOST`;
    } else if (Number(weekendMult) > 1) {
        boostChip = `${weekendMult}x WEEKEND`;
    } else if (Number(degMult) > 1) {
        boostChip = `${degMult}x DEGEN`;
    }

    const activeLadderStep = Math.min(safeStreak, maxCurveDay);
    const ladderHtml = Array.from({ length: maxCurveDay }, (_, idx) => {
        const day = idx + 1;
        const val = curve[day] ?? curve[maxCurveDay] ?? 100;
        const isCurrent = day === activeLadderStep;
        const isDone = day < activeLadderStep;
        const dayLabel = (day === maxCurveDay && safeStreak >= maxCurveDay) ? 'DAY 7+' : `DAY ${day}`;
        const cls = isCurrent ? 'step current' : (isDone ? 'step done' : 'step');
        return `<div class="${cls}">
            <div class="step-day">${dayLabel}</div>
            <div class="step-amt">+${val}</div>
            <div class="step-mark">${isCurrent ? 'TODAY' : (isDone ? '✓' : 'CR')}</div>
        </div>`;
    }).join('');

    const clampedPct = Math.max(0, Math.min(100, Number(progressPercent) || 0));
    const safeOld = Number.isFinite(Number(oldLevel)) ? Number(oldLevel) : Math.max(1, safeLevel - 1);

    let xpFooterHtml = '';
    if (autoAscended) {
        xpFooterHtml = `<div class="xp-lvl-up">✦ AUTO-ASCENDED · TIER ${escapeHtml(String(autoAscended.tier || autoAscended.newLevel || 'MAX'))}</div>`;
    } else if (leveledUp) {
        xpFooterHtml = `<div class="xp-lvl-up">▲ LEVEL UP · LV.${safeOld} → LV.${safeLevel}</div>`;
    } else {
        xpFooterHtml = `<div class="xp-progress-wrap">
            <div class="xp-progress-meta">
                <span>LV.${safeLevel} PROGRESS</span>
                <span>${Number(progressXp || 0).toLocaleString()} / ${Number(neededXp || 100).toLocaleString()} (${clampedPct}%)</span>
            </div>
            <div class="xp-track"><div class="xp-fill" style="width:${clampedPct}%"></div></div>
        </div>`;
    }

    const avatarHtml = resolvedAvatarUrl
        ? `<img class="avatar" src="${escapeAttr(resolvedAvatarUrl)}" alt="" />`
        : `<div class="avatar avatar-placeholder"></div>`;

    const streakPillText = safeStreak >= maxCurveDay
        ? `DAY ${safeStreak} · MAX STREAK`
        : `STREAK DAY ${safeStreak} / ${maxCurveDay}`;

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
@import url('https://fonts.googleapis.com/css2?family=Cinzel:wght@700;900&family=Space+Grotesk:wght@400;500;600;700&family=JetBrains+Mono:wght@500;700&display=swap');
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: 760px; height: 320px; overflow: hidden; font-family: 'Space Grotesk', sans-serif; background: #04070d; color: #f8fafc; }

.scene {
    position: relative; width: 760px; height: 320px; padding: 12px;
    background:
        radial-gradient(ellipse 75% 80% at 14% 18%, ${c1}26, transparent 58%),
        radial-gradient(ellipse 70% 80% at 88% 82%, ${c3}22, transparent 55%),
        linear-gradient(150deg, #04070d 0%, ${isVelvet ? '#120820' : '#07101c'} 50%, #040811 100%);
}
.plate-backdrop {
    position: absolute; inset: 0;
    background: ${plateBackdropBase64 ? `url('data:image/png;base64,${plateBackdropBase64}') ${platePosition}/cover no-repeat` : 'none'};
    opacity: ${isVelvet ? '0.62' : (isQueen ? '0.40' : '0.35')};
    filter: saturate(1.18) contrast(1.08);
    mask-image: linear-gradient(100deg, rgba(0,0,0,0.16) 0%, rgba(0,0,0,0.58) 50%, rgba(0,0,0,0.92) 100%);
    -webkit-mask-image: linear-gradient(100deg, rgba(0,0,0,0.16) 0%, rgba(0,0,0,0.58) 50%, rgba(0,0,0,0.92) 100%);
}
.grid-overlay {
    position: absolute; inset: 0;
    background-image: linear-gradient(rgba(255,255,255,0.022) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.022) 1px, transparent 1px);
    background-size: 26px 26px; pointer-events: none;
}
.card {
    position: relative; z-index: 2; width: 100%; height: 100%; border-radius: 20px;
    background: ${isVelvet
        ? 'linear-gradient(112deg, rgba(14, 7, 26, 0.84) 0%, rgba(14, 7, 26, 0.54) 55%, rgba(12, 6, 22, 0.44) 100%)'
        : 'linear-gradient(112deg, rgba(8, 14, 26, 0.88) 0%, rgba(7, 12, 22, 0.68) 55%, rgba(5, 9, 17, 0.76) 100%)'};
    backdrop-filter: ${isVelvet ? 'none' : 'blur(14px)'};
    border: 1px solid ${isQueen ? 'rgba(125,211,252,0.24)' : 'rgba(255,255,255,0.09)'};
    box-shadow: 0 18px 46px rgba(0,0,0,0.72), inset 0 1px 0 rgba(255,255,255,0.12);
    padding: 16px 22px 12px 22px; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden;
}
.card::before { content: ""; position: absolute; top: 0; left: 28px; right: 28px; height: 2px; background: linear-gradient(90deg, transparent, ${c1}, ${c2}, ${c3}, transparent); }
.corner { position: absolute; width: 12px; height: 12px; border-color: ${c1}70; border-style: solid; pointer-events: none; }
.c-tl { top: 9px; left: 9px; border-width: 1.5px 0 0 1.5px; border-top-left-radius: 5px; }
.c-br { bottom: 9px; right: 9px; border-width: 0 1.5px 1.5px 0; border-bottom-right-radius: 5px; }

.top-row { display: flex; align-items: center; gap: 16px; }
.av-stage { position: relative; width: 72px; height: 72px; flex-shrink: 0; }
.halo { width: 100%; height: 100%; border-radius: 50%; padding: 2.5px; background: conic-gradient(from 200deg, ${c1}, ${c2}, ${c3}, ${c1}); box-shadow: 0 0 22px ${c1}44; }
.halo-in { width: 100%; height: 100%; border-radius: 50%; background: #050a14; padding: 2.5px; }
.avatar { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; ${redacted ? 'filter:grayscale(1) contrast(1.1);' : ''} }
.avatar-placeholder { background: radial-gradient(circle, #1a1a2e 0%, #0e0e16 100%); }
.cbadge { position: absolute; bottom: -4px; right: -5px; width: 32px; height: 32px; object-fit: contain; filter: drop-shadow(0 3px 8px rgba(0,0,0,0.9)) drop-shadow(0 0 8px ${c1}55); }

.identity { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.eyebrow { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 1.4px; text-transform: uppercase; color: ${isQueen ? c3 : c1}; display: flex; align-items: center; gap: 6px; }
.dot { width: 5.5px; height: 5.5px; border-radius: 50%; background: ${c1}; box-shadow: 0 0 8px ${c1}; }
.name-row { display: flex; align-items: center; gap: 9px; }
.username { font-family: 'Cinzel', serif; font-size: 24px; font-weight: 900; letter-spacing: 0.4px; line-height: 1.08; background: linear-gradient(125deg, #ffffff 10%, ${c1} 58%, ${c2} 95%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; filter: drop-shadow(0 2px 12px ${c1}40); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 280px; }
.role-pill { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 0.7px; text-transform: uppercase; padding: 2.5px 9px; border-radius: 999px; color: ${isQueen ? '#e0f2fe' : c1}; background: ${c1}1a; border: 1px solid ${c1}55; white-space: nowrap; }
.sub-line { font-family: 'JetBrains Mono', monospace; font-size: 10px; color: rgba(255,255,255,0.52); }

.top-badges { display: flex; flex-direction: column; align-items: flex-end; gap: 5px; flex-shrink: 0; }
.streak-pill { font-family: 'JetBrains Mono', monospace; font-size: 9.5px; font-weight: 700; letter-spacing: 0.9px; padding: 4px 11px; border-radius: 999px; color: #f8fafc; background: linear-gradient(90deg, ${c1}2a, ${c2}22); border: 1px solid ${c1}66; box-shadow: 0 0 16px ${c1}24; }
.event-pill { font-family: 'JetBrains Mono', monospace; font-size: 8.5px; font-weight: 700; letter-spacing: 0.8px; padding: 3px 9px; border-radius: 999px; color: #fde68a; background: rgba(245, 158, 11, 0.16); border: 1px solid rgba(251, 191, 36, 0.48); }

.stats-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.stat-box {
    background: rgba(6, 11, 22, 0.72); border: 1px solid rgba(255,255,255,0.09);
    border-radius: 14px; padding: 11px 15px; display: flex; flex-direction: column; justify-content: space-between; min-height: 92px;
    box-shadow: inset 0 1px 0 rgba(255,255,255,0.05), 0 6px 18px rgba(0,0,0,0.35);
}
.stat-box.credits { border-color: rgba(74, 222, 128, 0.28); box-shadow: inset 0 0 24px rgba(34, 197, 94, 0.06), 0 6px 18px rgba(0,0,0,0.35); }
.stat-box.xp { border-color: ${c1}38; box-shadow: inset 0 0 24px ${c1}0c, 0 6px 18px rgba(0,0,0,0.35); }
.stat-head { display: flex; align-items: center; justify-content: space-between; font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 1.2px; color: rgba(255,255,255,0.52); text-transform: uppercase; }
.chip-cr { color: #86efac; font-size: 8.5px; }
.chip-xp { color: ${c2}; font-size: 8.5px; }
.stat-val { display: flex; align-items: baseline; gap: 7px; margin: 2px 0; }
.val-cr { font-family: 'Cinzel', serif; font-size: 30px; font-weight: 900; line-height: 1; background: linear-gradient(125deg, #bbf7d0 5%, #4ade80 55%, #22c55e 95%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; filter: drop-shadow(0 0 14px rgba(74,222,128,0.28)); }
.val-xp { font-family: 'Cinzel', serif; font-size: 30px; font-weight: 900; line-height: 1; background: linear-gradient(125deg, #ffffff 8%, ${c1} 58%, ${c2} 95%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; filter: drop-shadow(0 0 14px ${c1}33); }
.val-unit { font-family: 'JetBrains Mono', monospace; font-size: 10px; font-weight: 700; color: rgba(255,255,255,0.52); letter-spacing: 1px; }

.stat-meta { display: flex; align-items: center; justify-content: space-between; font-family: 'JetBrains Mono', monospace; font-size: 9.5px; color: rgba(255,255,255,0.62); }
.stat-meta strong { color: #f8fafc; font-weight: 700; }
.xp-progress-wrap { display: flex; flex-direction: column; gap: 4px; }
.xp-progress-meta { display: flex; justify-content: space-between; font-family: 'JetBrains Mono', monospace; font-size: 8.5px; color: rgba(255,255,255,0.56); }
.xp-track { width: 100%; height: 5px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; }
.xp-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, ${c1}, ${c2}); box-shadow: 0 0 10px ${c1}88; }
.xp-lvl-up { display: inline-flex; align-items: center; width: fit-content; font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 0.7px; padding: 2.5px 9px; border-radius: 999px; color: #fde68a; background: rgba(251, 191, 36, 0.16); border: 1px solid rgba(251, 191, 36, 0.45); }

.ladder { display: grid; grid-template-columns: repeat(7, 1fr); gap: 7px; }
.step {
    background: rgba(255,255,255,0.035); border: 1px solid rgba(255,255,255,0.08);
    border-radius: 10px; padding: 6px 4px; text-align: center; display: flex; flex-direction: column; gap: 2px;
}
.step.done {
    background: ${c1}14; border-color: ${c1}42;
}
.step.current {
    background: linear-gradient(155deg, ${c1}34, ${c2}22);
    border: 1.5px solid ${c1};
    box-shadow: 0 0 16px ${c1}3a, inset 0 1px 0 rgba(255,255,255,0.22);
}
.step-day { font-family: 'JetBrains Mono', monospace; font-size: 8px; font-weight: 700; letter-spacing: 0.8px; color: rgba(255,255,255,0.45); }
.step.done .step-day { color: ${c1}; }
.step.current .step-day { color: #ffffff; }
.step-amt { font-family: 'Space Grotesk', sans-serif; font-size: 13px; font-weight: 700; color: rgba(255,255,255,0.52); }
.step.done .step-amt { color: #e2e8f0; }
.step.current .step-amt { color: #ffffff; text-shadow: 0 0 10px ${c1}88; }
.step-mark { font-family: 'JetBrains Mono', monospace; font-size: 7.5px; font-weight: 700; letter-spacing: 0.6px; color: rgba(255,255,255,0.32); }
.step.done .step-mark { color: ${c1}; }
.step.current .step-mark { color: ${c2}; }

.footer { padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.08); display: flex; align-items: center; justify-content: space-between; font-family: 'JetBrains Mono', monospace; font-size: 9px; color: rgba(255,255,255,0.46); }
.plate-tag { color: ${c2}; font-weight: 700; }
</style>
</head>
<body>
<div class="scene">
    <div class="plate-backdrop"></div>
    <div class="grid-overlay"></div>
    <div class="card">
        <div class="corner c-tl"></div>
        <div class="corner c-br"></div>

        <div class="top-row">
            <div class="av-stage">
                <div class="halo"><div class="halo-in">${avatarHtml}</div></div>
                ${badgeBase64 ? `<img class="cbadge" src="data:image/png;base64,${badgeBase64}" alt="" />` : ''}
            </div>
            <div class="identity">
                <div class="eyebrow"><span class="dot"></span>${escapeHtml(eyebrow)}</div>
                <div class="name-row">
                    <div class="username">${escapeHtml(displayName)}</div>
                    <span class="role-pill">${escapeHtml(rolePill)}</span>
                </div>
                <div class="sub-line">${safeHandle ? '@' + escapeHtml(safeHandle) + ' · ' : ''}Level ${safeLevel} · ${escapeHtml(tierInfo.name)}</div>
            </div>
            <div class="top-badges">
                <div class="streak-pill">${escapeHtml(streakPillText)}</div>
                ${boostChip ? `<div class="event-pill">⚡ ${escapeHtml(boostChip)}</div>` : ''}
            </div>
        </div>

        <div class="stats-grid">
            <div class="stat-box credits">
                <div class="stat-head">
                    <span>CREDITS CLAIMED</span>
                    <span class="chip-cr">TOMORROW +${safeNextReward.toLocaleString()}</span>
                </div>
                <div class="stat-val">
                    <span class="val-cr">+${safeReward.toLocaleString()}</span>
                    <span class="val-unit">CREDITS</span>
                </div>
                <div class="stat-meta">
                    <span>WALLET BALANCE</span>
                    <strong>${safeBalance.toLocaleString()} CR</strong>
                </div>
            </div>
            <div class="stat-box xp">
                <div class="stat-head">
                    <span>DAILY XP AWARDED</span>
                    <span class="chip-xp">${Number(xpMultiplier) > 1 ? `${xpMultiplier}x ACTIVE` : 'STANDARD 1x'}</span>
                </div>
                <div class="stat-val">
                    <span class="val-xp">+${safeXpEarned.toLocaleString()}</span>
                    <span class="val-unit">XP</span>
                </div>
                ${xpFooterHtml}
            </div>
        </div>

        <div class="ladder">${ladderHtml}</div>

        <div class="footer">
            <span>PLATE <span class="plate-tag">${escapeHtml(plateDisplayName)}</span> · 48H STREAK GRACE</span>
            <span>PUTASLATOR // DAILY</span>
        </div>
    </div>
</div>
</body>
</html>`;

    return renderHtmlCard(html, 760, 320);
}

async function renderInventoryCard({ username, balance, equippedPlate, ownedPlates }) {
    const equipped = equippedPlate || DEFAULT_PLATE;
    const plates = (ownedPlates || []).slice(0, 8);

    const plateRows = plates.map(p => {
        const isEquipped = p.id === equipped.id;
        return `<div class="plate-row ${isEquipped ? 'equipped' : ''}">
            <span class="plate-name">${escapeHtml(p.displayName)}</span>
            <span class="plate-tier">${escapeHtml(p.tier)}</span>
            ${isEquipped ? '<span class="eq-badge">EQUIPPED</span>' : ''}
        </div>`;
    }).join('');

    const cardHeight = 140 + Math.max(1, plates.length) * 32;
    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body { width: 440px; height: ${cardHeight}px; background: #0d1117; font-family: 'Segoe UI', sans-serif; padding: 20px; color: #e6edf3; }
.header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.username { font-size: 18px; font-weight: 700; }
.balance { font-size: 13px; color: rgba(230,237,243,0.5); }
.count { font-size: 13px; color: rgba(230,237,243,0.4); margin-bottom: 10px; }
.plate-row { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 6px; background: rgba(255,255,255,0.03); margin-bottom: 4px; }
.plate-row.equipped { background: rgba(14,165,233,0.1); border: 1px solid rgba(14,165,233,0.2); }
.plate-name { font-size: 14px; font-weight: 600; flex: 1; }
.plate-tier { font-size: 11px; color: rgba(230,237,243,0.4); }
.eq-badge { font-size: 10px; background: #0ea5e9; color: #fff; padding: 2px 6px; border-radius: 4px; font-weight: 700; }
.empty { font-size: 13px; color: rgba(230,237,243,0.3); font-style: italic; }
</style></head><body>
<div class="header">
  <div class="username">${escapeHtml(username)}</div>
  <div class="balance">${Number(balance || 0).toLocaleString()} credits</div>
</div>
<div class="count">${plates.length} plate${plates.length === 1 ? '' : 's'} owned</div>
${plates.length > 0 ? plateRows : '<div class="empty">No plates purchased yet.</div>'}
</body></html>`;

    return renderHtmlCard(html, 440, cardHeight);
}

// ─── Level Up Card ──────────────────────────────────────────

const levelUpPlateCache = new Map();

async function getLevelUpPlateBackdrop(plate, overridePath = null) {
    const filePath = overridePath || plate?.previewAssetPath;
    if (!filePath || !fs.existsSync(filePath)) return null;
    const cacheKey = overridePath ? ('override:' + overridePath) : plate.id;
    try {
        const stat = fs.statSync(filePath);
        const cached = levelUpPlateCache.get(cacheKey);
        if (cached && cached.mtimeMs === stat.mtimeMs) return cached.base64;
        const resized = await sharp(fs.readFileSync(filePath))
            .resize({ width: 760, withoutEnlargement: true })
            .png({ compressionLevel: 8 })
            .toBuffer();
        const base64 = resized.toString('base64');
        levelUpPlateCache.set(cacheKey, { mtimeMs: stat.mtimeMs, base64 });
        return base64;
    } catch {
        return getPlateOverlayBase64(plate);
    }
}

async function renderLevelUpCard({
    userId = null,
    username = 'User',
    handle = null,
    level = 1,
    prevLevel = null,
    plateId = null,
    avatarUrl = null,
    xpTag = ''
}) {
    const {
        redacted,
        theme,
        tierInfo,
        c1,
        c2,
        c3,
        isQueen,
        isVelvet,
        plateBackdropBase64,
        platePosition,
        plateDisplayName,
        resolvedAvatarUrl,
        badgeBase64,
        displayName,
        safeHandle,
        rolePill
    } = await resolveCardThemeContext({
        userId,
        username,
        handle,
        level: Number(level) || 1,
        plateId,
        avatarUrl
    });
    const eyebrow = redacted
        ? 'CLASSIFIED // LEVEL MILESTONE'
        : (isQueen
            ? '✦ LEVEL MILESTONE · CELESTIAL ASCENSION'
            : (theme?.eyebrow ? `LEVEL UP · ${theme.eyebrow}` : `LEVEL UP · ${tierInfo.name}`));

    const safeLevel = Number(level) || 1;
    const safePrev = Number.isFinite(Number(prevLevel)) ? Number(prevLevel) : Math.max(1, safeLevel - 1);
    const delta = Math.max(1, safeLevel - safePrev);
    const boostText = xpTag ? String(xpTag).toUpperCase() : `▲ +${delta} LEVEL`;

    const avatarHtml = resolvedAvatarUrl
        ? `<img class="avatar" src="${escapeAttr(resolvedAvatarUrl)}" alt="" />`
        : `<div class="avatar avatar-placeholder"></div>`;

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
@import url('https://fonts.googleapis.com/css2?family=Cinzel:wght@700;900&family=Space+Grotesk:wght@400;500;600;700&family=JetBrains+Mono:wght@500;700&display=swap');
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: 760px; height: 240px; overflow: hidden; font-family: 'Space Grotesk', sans-serif; background: #04070d; color: #f8fafc; }

.scene {
    position: relative; width: 760px; height: 240px; padding: 12px;
    background:
        radial-gradient(ellipse 75% 80% at 15% 20%, ${c1}26, transparent 58%),
        radial-gradient(ellipse 70% 80% at 88% 82%, ${c3}22, transparent 55%),
        linear-gradient(150deg, #04070d 0%, ${isVelvet ? '#120820' : '#07101c'} 50%, #040811 100%);
}
.plate-backdrop {
    position: absolute; inset: 0;
    background: ${plateBackdropBase64 ? `url('data:image/png;base64,${plateBackdropBase64}') ${platePosition}/cover no-repeat` : 'none'};
    opacity: ${isVelvet ? '0.68' : (isQueen ? '0.42' : '0.38')};
    filter: saturate(1.2) contrast(1.08);
    mask-image: linear-gradient(98deg, rgba(0,0,0,0.18) 0%, rgba(0,0,0,0.62) 48%, rgba(0,0,0,0.95) 100%);
    -webkit-mask-image: linear-gradient(98deg, rgba(0,0,0,0.18) 0%, rgba(0,0,0,0.62) 48%, rgba(0,0,0,0.95) 100%);
}
.grid-overlay {
    position: absolute; inset: 0;
    background-image: linear-gradient(rgba(255,255,255,0.024) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.024) 1px, transparent 1px);
    background-size: 26px 26px; pointer-events: none;
}
.card {
    position: relative; z-index: 2; width: 100%; height: 100%; border-radius: 20px;
    background: ${isVelvet
        ? 'linear-gradient(108deg, rgba(14, 7, 26, 0.80) 0%, rgba(14, 7, 26, 0.48) 55%, rgba(12, 6, 22, 0.36) 100%)'
        : 'linear-gradient(108deg, rgba(8, 14, 26, 0.86) 0%, rgba(7, 12, 22, 0.64) 55%, rgba(5, 9, 17, 0.72) 100%)'};
    backdrop-filter: ${isVelvet ? 'none' : 'blur(14px)'};
    border: 1px solid ${isQueen ? 'rgba(125,211,252,0.24)' : 'rgba(255,255,255,0.09)'};
    box-shadow: 0 18px 46px rgba(0,0,0,0.70), inset 0 1px 0 rgba(255,255,255,0.12);
    padding: 18px 24px 14px 24px; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden;
}
.card::before { content: ""; position: absolute; top: 0; left: 28px; right: 28px; height: 2px; background: linear-gradient(90deg, transparent, ${c1}, ${c2}, ${c3}, transparent); }
.corner { position: absolute; width: 12px; height: 12px; border-color: ${c1}70; border-style: solid; pointer-events: none; }
.c-tl { top: 9px; left: 9px; border-width: 1.5px 0 0 1.5px; border-top-left-radius: 5px; }
.c-br { bottom: 9px; right: 9px; border-width: 0 1.5px 1.5px 0; border-bottom-right-radius: 5px; }

.main-row { display: flex; align-items: center; gap: 22px; flex: 1; }
.av-stage { position: relative; width: 112px; height: 112px; flex-shrink: 0; }
.halo { width: 100%; height: 100%; border-radius: 50%; padding: 3px; background: conic-gradient(from 200deg, ${c1}, ${c2}, ${c3}, ${c1}); box-shadow: 0 0 28px ${c1}48, 0 0 46px ${c2}22; }
.halo-in { width: 100%; height: 100%; border-radius: 50%; background: #050a14; padding: 3.5px; }
.avatar { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; ${redacted ? 'filter:grayscale(1) contrast(1.1);' : ''} }
.avatar-placeholder { background: radial-gradient(circle, #1a1a2e 0%, #0e0e16 100%); }
.cbadge { position: absolute; bottom: -5px; right: -7px; width: 48px; height: 48px; object-fit: contain; filter: drop-shadow(0 4px 10px rgba(0,0,0,0.9)) drop-shadow(0 0 10px ${c1}55); }

.info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.eyebrow { font-family: 'JetBrains Mono', monospace; font-size: 9.5px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: ${isQueen ? c3 : c1}; display: flex; align-items: center; gap: 6px; }
.dot { width: 6px; height: 6px; border-radius: 50%; background: ${c1}; box-shadow: 0 0 8px ${c1}; }
.name-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.username { font-family: 'Cinzel', serif; font-size: 28px; font-weight: 900; letter-spacing: 0.4px; line-height: 1.05; background: linear-gradient(125deg, #ffffff 10%, ${c1} 55%, ${c2} 95%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; filter: drop-shadow(0 2px 14px ${c1}40); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 310px; }
.role-pill { font-family: 'JetBrains Mono', monospace; font-size: 9.5px; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; padding: 3px 10px; border-radius: 999px; color: ${isQueen ? '#e0f2fe' : c1}; background: ${c1}1a; border: 1px solid ${c1}55; }
.sub-line { font-family: 'JetBrains Mono', monospace; font-size: 10.5px; color: rgba(255,255,255,0.52); }

.lvl-box { flex-shrink: 0; min-width: 190px; background: rgba(6, 11, 22, 0.74); border: 1px solid ${c1}44; border-radius: 16px; padding: 12px 16px; text-align: right; box-shadow: inset 0 0 24px ${c1}0d, 0 8px 24px rgba(0,0,0,0.45); }
.lvl-top { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: rgba(255,255,255,0.5); margin-bottom: 4px; }
.lvl-num-row { display: flex; align-items: baseline; justify-content: flex-end; gap: 8px; }
.lvl-prev { font-family: 'JetBrains Mono', monospace; font-size: 14px; font-weight: 700; color: rgba(255,255,255,0.38); }
.lvl-arrow { color: ${c1}; font-size: 14px; font-weight: 800; }
.lvl-new { font-family: 'Cinzel', serif; font-size: 40px; font-weight: 900; line-height: 0.95; color: ${isQueen ? c2 : c1}; text-shadow: 0 0 26px ${c1}59; }
.lvl-boost { margin-top: 6px; display: inline-block; font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 0.8px; padding: 2px 8px; border-radius: 999px; color: ${c3}; background: ${c3}18; border: 1px solid ${c3}44; }

.footer { margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.08); display: flex; align-items: center; justify-content: space-between; font-family: 'JetBrains Mono', monospace; font-size: 9.5px; color: rgba(255,255,255,0.48); }
.plate-tag { color: ${c2}; font-weight: 700; }
</style>
</head>
<body>
<div class="scene">
    <div class="plate-backdrop"></div>
    <div class="grid-overlay"></div>
    <div class="card">
        <div class="corner c-tl"></div>
        <div class="corner c-br"></div>
        <div class="main-row">
            <div class="av-stage">
                <div class="halo"><div class="halo-in">${avatarHtml}</div></div>
                ${badgeBase64 ? `<img class="cbadge" src="data:image/png;base64,${badgeBase64}" alt="" />` : ''}
            </div>
            <div class="info">
                <div class="eyebrow"><span class="dot"></span>${escapeHtml(eyebrow)}</div>
                <div class="name-row">
                    <div class="username">${escapeHtml(displayName)}</div>
                    <span class="role-pill">${escapeHtml(rolePill)}</span>
                </div>
                <div class="sub-line">${safeHandle ? '@' + escapeHtml(safeHandle) + ' · ' : ''}Milestone Reached</div>
            </div>
            <div class="lvl-box">
                <div class="lvl-top">RANK PROGRESSION</div>
                <div class="lvl-num-row">
                    <span class="lvl-prev">${safePrev}</span>
                    <span class="lvl-arrow">→</span>
                    <span class="lvl-new">${safeLevel}</span>
                </div>
                <div class="lvl-boost">${escapeHtml(boostText)}</div>
            </div>
        </div>
        <div class="footer">
            <span>PLATE <span class="plate-tag">${escapeHtml(plateDisplayName)}</span></span>
            <span>PUTASLATOR // LEVEL UP</span>
        </div>
    </div>
</div>
</body>
</html>`;

    return renderHtmlCard(html, 760, 240);
}

// ─── Helpers ─────────────────────────────────────────────────

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function escapeAttr(str) {
    return escapeHtml(str).replace(/'/g, '&#39;');
}

module.exports = {
    ensurePreviewCached,
    renderBalanceCard,
    renderDailyRewardCard,
    renderInventoryCard,
    renderLevelUpCard,
    previewPathFor,
    getThemeBackground
};
