/**
 * 💀 Degenerado Card Renderer — Sovereign Abyssal Suite
 * Renders /degenerado info, leaderboard, tiers codex, compare, and ascension cards.
 */
const fs = require('fs');
const path = require('path');
const BrowserManager = require('./browserManager');
const degeneradoStore = require('./degeneradoStore');
const { getUserProfileTheme, derivePalette } = require('./customProfileThemes');
const { getBadgeForUser, isRedacted } = require('./customBadges');
const { getBadgeImageBase64 } = require('./profileCardRenderer');
const { getOptimizedPlateBackdrop } = require('./leaderboardCardRenderer');
const { DEFAULT_PLATE } = require('../economy/namePlateRegistry');

let degCrestCache = null;

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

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

async function getDegeneradoCrestBase64() {
    if (degCrestCache !== null) return degCrestCache || null;
    try {
        const b64 = await getBadgeImageBase64('degenerado');
        degCrestCache = b64 || '';
        return b64 || null;
    } catch {
        degCrestCache = '';
        return null;
    }
}

async function resolveUserBackdrop(userId, equippedPlateId) {
    if (!userId || isRedacted(userId)) return { base64: null, position: 'center' };
    if (String(userId) === '1447015412259750079') {
        const p = path.join(__dirname, '../../assets/nameplates/22.png');
        const opt = await getOptimizedPlateBackdrop(p, 'right 20%');
        if (opt) return opt;
    }
    if (equippedPlateId && equippedPlateId !== DEFAULT_PLATE.id) {
        const opt = await getOptimizedPlateBackdrop(equippedPlateId);
        if (opt) return opt;
    }
    return { base64: null, position: 'center' };
}

function resolveUserColors(userId, degLevel) {
    const redacted = userId ? isRedacted(userId) : false;
    const tierMeta = degeneradoStore.getTierMeta(degLevel);
    if (redacted) {
        return {
            redacted: true,
            tierMeta,
            theme: null,
            c1: '#ff2a2a',
            c2: '#fb7185',
            c3: '#991b1b',
        };
    }
    const theme = userId ? getUserProfileTheme(userId) : null;
    const baseHex = degLevel > 0 ? tierMeta.color : '#f43f5e';
    const pal = derivePalette(baseHex, null);
    return {
        redacted: false,
        tierMeta,
        theme,
        c1: tierMeta.color || pal.c1,
        c2: tierMeta.secondary || pal.c2,
        c3: theme?.accent || pal.c3,
    };
}

async function renderCard(html, width, height) {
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
            new Promise((resolve) => setTimeout(resolve, 2500)),
        ]);
        return await page.screenshot({ type: 'png' });
    } finally {
        await page.close().catch(() => {});
    }
}

const SHARED_FONTS_AND_RESET = `
@import url('https://fonts.googleapis.com/css2?family=Cinzel:wght@700;900&family=Space+Grotesk:wght@400;500;600;700&family=JetBrains+Mono:wght@500;700&display=swap');
* { margin: 0; padding: 0; box-sizing: border-box; }
`;

function formatDateShort(iso) {
    if (!iso) return 'Never ascended';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Unknown';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// ─── 1. /degenerado info ─────────────────────────────────────────────────────

async function renderDegeneradoInfoCard({
    userId,
    username,
    handle = null,
    avatarUrl = null,
    equippedPlateId = null,
    degData = {},
    serverLevel = 1,
    envMult = 1,
    envLabel = null,
    rankPos = null,
}) {
    const degLevel = Number(degData?.level) || 0;
    const totalAscensions = Number(degData?.totalAscensions) || 0;
    const autoAscend = !!degData?.autoAscend;
    const maxDeg = degeneradoStore.MAX_LEVEL;
    const reqLvl = degeneradoStore.REQUIRED_LEVEL;

    const { redacted, tierMeta, theme, c1, c2, c3 } = resolveUserColors(userId, degLevel);
    const customBadge = (!redacted && userId) ? getBadgeForUser(userId) : null;
    const badgeImg = (!redacted && customBadge?.name)
        ? await getBadgeImageBase64(customBadge.name).catch(() => null)
        : null;
    const degCrest = await getDegeneradoCrestBase64();
    const plate = await resolveUserBackdrop(userId, equippedPlateId);
    const resolvedAvatar = redacted
        ? await fetchImageDataUrl('https://cdn.discordapp.com/embed/avatars/0.png')
        : (avatarUrl ? await fetchImageDataUrl(avatarUrl) : null);

    const degMult = degeneradoStore.getMultiplier(degLevel);
    const effectiveMult = parseFloat((degMult * (Number(envMult) || 1)).toFixed(2));
    const roman = degLevel > 0 ? degeneradoStore.toRoman(degLevel) : '0';
    const degTitle = degLevel > 0 ? degeneradoStore.getTitle(degLevel) : 'Uncorrupted';
    const displayName = redacted ? 'REDACTED' : (username || 'Unknown');
    const safeHandle = redacted ? 'redacted' : handle;
    const corruptionPct = Math.min(100, Math.round((degLevel / maxDeg) * 100));
    const serverPct = Math.min(100, Math.round((Math.min(serverLevel, reqLvl) / reqLvl) * 100));
    const isMax = degLevel >= maxDeg;
    const readyToAscend = !isMax && serverLevel >= reqLvl;

    const cleanEnv = envLabel
        ? String(envLabel).replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').trim().toUpperCase()
        : (envMult > 1 ? `${envMult}x WEEKEND` : 'BASE 1x');

    const nextText = isMax
        ? 'MAX CORRUPTION ACHIEVED'
        : `NEXT: ${degeneradoStore.getTitle(degLevel + 1)} (${degeneradoStore.getMultiplier(degLevel + 1)}x)`;

    const gateValue = isMax
        ? 'LIMIT BREACHED'
        : (readyToAscend ? 'READY TO ASCEND' : `LV. ${serverLevel} / ${reqLvl}`);
    const gateSub = isMax
        ? 'No further ascensions remain'
        : (readyToAscend ? 'Run /degenerado ascend now' : `${reqLvl - serverLevel} levels left here`);

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
${SHARED_FONTS_AND_RESET}
html, body { width: 780px; height: 350px; overflow: hidden; font-family: 'Space Grotesk', sans-serif; background: #050308; color: #f8fafc; }
.scene {
    position: relative; width: 780px; height: 350px; padding: 12px;
    background:
        radial-gradient(ellipse 75% 85% at 15% 15%, ${c1}2b, transparent 58%),
        radial-gradient(ellipse 70% 80% at 88% 85%, ${c2}24, transparent 55%),
        linear-gradient(148deg, #050308 0%, #120612 52%, #07040c 100%);
}
.plate-bg {
    position: absolute; inset: 0;
    background: ${plate.base64 ? `url('data:image/png;base64,${plate.base64}') ${plate.position}/cover no-repeat` : 'none'};
    opacity: 0.30; filter: saturate(1.15) contrast(1.08);
    mask-image: linear-gradient(100deg, rgba(0,0,0,0.14) 0%, rgba(0,0,0,0.58) 55%, rgba(0,0,0,0.92) 100%);
    -webkit-mask-image: linear-gradient(100deg, rgba(0,0,0,0.14) 0%, rgba(0,0,0,0.58) 55%, rgba(0,0,0,0.92) 100%);
}
.grid {
    position: absolute; inset: 0;
    background-image: linear-gradient(rgba(255,255,255,0.022) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.022) 1px, transparent 1px);
    background-size: 26px 26px; pointer-events: none;
}
.card {
    position: relative; z-index: 2; width: 100%; height: 100%; border-radius: 20px;
    background: linear-gradient(112deg, rgba(12, 6, 16, 0.90) 0%, rgba(16, 8, 22, 0.72) 55%, rgba(9, 5, 14, 0.80) 100%);
    border: 1px solid ${c1}40;
    box-shadow: 0 20px 50px rgba(0,0,0,0.78), inset 0 1px 0 rgba(255,255,255,0.10);
    padding: 18px 22px 13px 22px; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden;
}
.card::before { content: ""; position: absolute; top: 0; left: 28px; right: 28px; height: 2px; background: linear-gradient(90deg, transparent, ${c1}, ${c2}, transparent); }
.watermark-roman {
    position: absolute; right: 20px; top: 10px; font-family: 'Cinzel', serif; font-size: 86px; font-weight: 900; line-height: 0.9;
    color: ${c1}12; letter-spacing: 3px; pointer-events: none; user-select: none;
}
.corner { position: absolute; width: 12px; height: 12px; border-color: ${c1}75; border-style: solid; pointer-events: none; }
.c-tl { top: 9px; left: 9px; border-width: 1.5px 0 0 1.5px; border-top-left-radius: 5px; }
.c-br { bottom: 9px; right: 9px; border-width: 0 1.5px 1.5px 0; border-bottom-right-radius: 5px; }

.top { display: flex; align-items: center; gap: 16px; position: relative; z-index: 2; }
.av-wrap { position: relative; width: 78px; height: 78px; flex-shrink: 0; }
.halo { width: 100%; height: 100%; border-radius: 50%; padding: 2.5px; background: conic-gradient(from 190deg, ${c1}, ${c2}, ${c3}, ${c1}); box-shadow: 0 0 24px ${c1}52; }
.halo-in { width: 100%; height: 100%; border-radius: 50%; background: #07030b; padding: 2.5px; }
.avatar { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; ${redacted ? 'filter:grayscale(1) contrast(1.1);' : ''} }
.cbadge { position: absolute; bottom: -4px; right: -5px; width: 32px; height: 32px; object-fit: contain; filter: drop-shadow(0 3px 8px rgba(0,0,0,0.95)); }

.id-col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.eyebrow { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 1.5px; color: ${c1}; text-transform: uppercase; display: flex; align-items: center; gap: 6px; }
.dot { width: 6px; height: 6px; border-radius: 50%; background: ${c1}; box-shadow: 0 0 8px ${c1}; }
.name-row { display: flex; align-items: center; gap: 9px; }
.username { font-family: 'Cinzel', serif; font-size: 25px; font-weight: 900; background: linear-gradient(125deg, #ffffff 10%, ${c1} 58%, ${c2} 95%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 280px; }
.tier-pill { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 0.9px; padding: 3px 10px; border-radius: 999px; color: #fff; background: ${c1}26; border: 1px solid ${c1}75; text-transform: uppercase; }
.subline { font-family: 'JetBrains Mono', monospace; font-size: 10px; color: rgba(255,255,255,0.56); }

.crest-col { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
.auto-pill { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 0.8px; padding: 4px 10px; border-radius: 999px; border: 1px solid ${autoAscend ? 'rgba(52,211,153,0.55)' : 'rgba(255,255,255,0.18)'}; color: ${autoAscend ? '#6ee7b7' : 'rgba(255,255,255,0.55)'}; background: ${autoAscend ? 'rgba(16,185,129,0.14)' : 'rgba(255,255,255,0.04)'}; }
.deg-crest { width: 46px; height: 46px; object-fit: contain; filter: drop-shadow(0 4px 12px rgba(0,0,0,0.9)) drop-shadow(0 0 12px ${c1}55); }

.tiles { display: grid; grid-template-columns: 1.08fr 1fr 1fr; gap: 11px; position: relative; z-index: 2; }
.tile {
    background: rgba(8, 4, 14, 0.76); border: 1px solid rgba(255,255,255,0.09); border-radius: 14px;
    padding: 12px 14px; display: flex; flex-direction: column; justify-content: space-between; min-height: 114px;
    box-shadow: inset 0 1px 0 rgba(255,255,255,0.05), 0 8px 20px rgba(0,0,0,0.4);
}
.tile.accent { border-color: ${c1}4d; box-shadow: inset 0 0 26px ${c1}0f, 0 8px 20px rgba(0,0,0,0.4); }
.tile-lbl { font-family: 'JetBrains Mono', monospace; font-size: 8.5px; font-weight: 700; letter-spacing: 1.2px; color: rgba(255,255,255,0.50); text-transform: uppercase; display: flex; justify-content: space-between; }
.tile-val { font-family: 'Cinzel', serif; font-size: 23px; font-weight: 900; line-height: 1.1; color: #ffffff; margin: 4px 0; }
.tile-val.grad { background: linear-gradient(120deg, #fff 8%, ${c1} 55%, ${c2} 95%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
.tile-val.ready { color: #fde68a; text-shadow: 0 0 16px rgba(251,191,36,0.45); font-size: 18px; }
.tile-sub { font-family: 'JetBrains Mono', monospace; font-size: 9px; color: rgba(255,255,255,0.58); }

.bar-wrap { display: flex; flex-direction: column; gap: 4px; margin-top: 2px; }
.bar-meta { display: flex; justify-content: space-between; font-family: 'JetBrains Mono', monospace; font-size: 8.5px; color: rgba(255,255,255,0.55); }
.track { width: 100%; height: 6px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; }
.fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, ${c1}, ${c2}); box-shadow: 0 0 10px ${c1}88; }

.mult-split { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 2px; }
.mchip { font-family: 'JetBrains Mono', monospace; font-size: 8.5px; font-weight: 700; padding: 2.5px 7px; border-radius: 6px; background: rgba(255,255,255,0.06); color: #e2e8f0; border: 1px solid rgba(255,255,255,0.10); }
.mchip.hot { color: #fde68a; background: rgba(245,158,11,0.16); border-color: rgba(251,191,36,0.42); }

.prog-strip {
    display: flex; align-items: center; gap: 12px; background: rgba(255,255,255,0.03);
    border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 8px 12px; position: relative; z-index: 2;
}
.prog-label { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; color: rgba(255,255,255,0.65); white-space: nowrap; }
.prog-track { flex: 1; height: 7px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; }
.prog-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, ${c1}, ${c2}); box-shadow: 0 0 12px ${c1}88; }
.prog-right { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; color: ${c1}; white-space: nowrap; }

.footer { padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.08); display: flex; justify-content: space-between; font-family: 'JetBrains Mono', monospace; font-size: 9px; color: rgba(255,255,255,0.46); position: relative; z-index: 2; }
.footer strong { color: ${c2}; }
</style></head><body>
<div class="scene">
    <div class="plate-bg"></div>
    <div class="grid"></div>
    <div class="card">
        <div class="corner c-tl"></div><div class="corner c-br"></div>
        <div class="watermark-roman">${escapeHtml(roman)}</div>

        <div class="top">
            <div class="av-wrap">
                <div class="halo"><div class="halo-in">${resolvedAvatar ? `<img class="avatar" src="${escapeHtml(resolvedAvatar)}" alt="">` : `<div class="avatar"></div>`}</div></div>
                ${badgeImg ? `<img class="cbadge" src="data:image/png;base64,${badgeImg}" alt="">` : ''}
            </div>
            <div class="id-col">
                <div class="eyebrow"><span class="dot"></span>${redacted ? 'CLASSIFIED // DEGENERADO' : `DEGENERADO CODEX · ${escapeHtml(tierMeta.name)}`}</div>
                <div class="name-row">
                    <div class="username">${escapeHtml(displayName)}</div>
                    <span class="tier-pill">${escapeHtml(tierMeta.shortName)}</span>
                </div>
                <div class="subline">${safeHandle ? '@' + escapeHtml(safeHandle) + ' · ' : ''}${escapeHtml(degTitle)}${rankPos ? ` · Global #${rankPos}` : ''}${theme?.badgeTitleOverride ? ` · ${escapeHtml(theme.badgeTitleOverride)}` : ''}</div>
            </div>
            <div class="crest-col">
                <div class="auto-pill">AUTO ${autoAscend ? 'ON' : 'OFF'}</div>
                ${degCrest ? `<img class="deg-crest" src="data:image/png;base64,${degCrest}" alt="">` : ''}
            </div>
        </div>

        <div class="tiles">
            <div class="tile accent">
                <div class="tile-lbl"><span>PRESTIGE RANK</span><span>${degLevel} / ${maxDeg}</span></div>
                <div class="tile-val grad">${escapeHtml(degTitle)}</div>
                <div class="tile-sub">${escapeHtml(nextText)}</div>
            </div>
            <div class="tile">
                <div class="tile-lbl"><span>EFFECTIVE XP RATE</span><span>BASE ${degMult}x</span></div>
                <div class="tile-val grad">${effectiveMult}x XP</div>
                <div class="mult-split">
                    <span class="mchip">DEG ${degMult}x</span>
                    <span class="mchip ${envMult > 1 ? 'hot' : ''}">${escapeHtml(cleanEnv)}</span>
                </div>
            </div>
            <div class="tile">
                <div class="tile-lbl"><span>ASCENSION GATE</span><span>REQ LV.${reqLvl}</span></div>
                <div class="tile-val ${readyToAscend || isMax ? 'ready' : ''}">${escapeHtml(gateValue)}</div>
                <div class="bar-wrap">
                    <div class="bar-meta"><span>${escapeHtml(gateSub)}</span><span>${serverPct}%</span></div>
                    <div class="track"><div class="fill" style="width:${serverPct}%"></div></div>
                </div>
            </div>
        </div>

        <div class="prog-strip">
            <span class="prog-label">CORRUPTION LADDER</span>
            <div class="prog-track"><div class="prog-fill" style="width:${corruptionPct}%"></div></div>
            <span class="prog-right">${degLevel} / ${maxDeg} (${corruptionPct}%)</span>
        </div>

        <div class="footer">
            <span>ASCENSIONS: <strong>${totalAscensions}</strong> · LAST: <strong>${escapeHtml(formatDateShort(degData?.ascendedAt))}</strong></span>
            <span>PUTASLATOR // DEGENERADO</span>
        </div>
    </div>
</div>
</body></html>`;

    return renderCard(html, 780, 350);
}

// ─── 2. /degenerado ascend & auto-ascend celebration card ────────────────────

async function renderDegeneradoAscendCard({
    userId,
    username,
    handle = null,
    avatarUrl = null,
    equippedPlateId = null,
    prevDegLevel = 0,
    newDegLevel = 1,
    multiplier = 3.0,
    envMult = 1,
    envLabel = null,
    quote = '',
    isAuto = false,
}) {
    const tierMeta = degeneradoStore.getTierMeta(newDegLevel);
    const { redacted, c1, c2, c3 } = resolveUserColors(userId, newDegLevel);
    const customBadge = (!redacted && userId) ? getBadgeForUser(userId) : null;
    const badgeImg = (!redacted && customBadge?.name)
        ? await getBadgeImageBase64(customBadge.name).catch(() => null)
        : null;
    const degCrest = await getDegeneradoCrestBase64();
    const plate = await resolveUserBackdrop(userId, equippedPlateId);
    const resolvedAvatar = redacted
        ? await fetchImageDataUrl('https://cdn.discordapp.com/embed/avatars/0.png')
        : (avatarUrl ? await fetchImageDataUrl(avatarUrl) : null);

    const prevRoman = prevDegLevel > 0 ? degeneradoStore.toRoman(prevDegLevel) : '0';
    const newRoman = degeneradoStore.toRoman(newDegLevel);
    const title = degeneradoStore.getTitle(newDegLevel);
    const effective = parseFloat((multiplier * (Number(envMult) || 1)).toFixed(2));
    const displayName = redacted ? 'REDACTED' : (username || 'Unknown');

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
${SHARED_FONTS_AND_RESET}
html, body { width: 780px; height: 270px; overflow: hidden; font-family: 'Space Grotesk', sans-serif; background: #070208; color: #f8fafc; }
.scene {
    position: relative; width: 780px; height: 270px; padding: 12px;
    background:
        radial-gradient(ellipse 75% 85% at 15% 18%, ${c1}36, transparent 58%),
        radial-gradient(ellipse 70% 80% at 88% 82%, ${c2}2a, transparent 55%),
        linear-gradient(148deg, #070208 0%, #190612 52%, #08030a 100%);
}
.plate-bg {
    position: absolute; inset: 0;
    background: ${plate.base64 ? `url('data:image/png;base64,${plate.base64}') ${plate.position}/cover no-repeat` : 'none'};
    opacity: 0.34; filter: saturate(1.2) contrast(1.08);
    mask-image: linear-gradient(100deg, rgba(0,0,0,0.16) 0%, rgba(0,0,0,0.60) 50%, rgba(0,0,0,0.95) 100%);
    -webkit-mask-image: linear-gradient(100deg, rgba(0,0,0,0.16) 0%, rgba(0,0,0,0.60) 50%, rgba(0,0,0,0.95) 100%);
}
.grid {
    position: absolute; inset: 0;
    background-image: linear-gradient(rgba(255,255,255,0.024) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.024) 1px, transparent 1px);
    background-size: 26px 26px; pointer-events: none;
}
.card {
    position: relative; z-index: 2; width: 100%; height: 100%; border-radius: 20px;
    background: linear-gradient(110deg, rgba(16, 6, 16, 0.90) 0%, rgba(20, 7, 18, 0.72) 56%, rgba(10, 4, 12, 0.80) 100%);
    border: 1px solid ${c1}60;
    box-shadow: 0 20px 50px rgba(0,0,0,0.8), inset 0 1px 0 rgba(255,255,255,0.14);
    padding: 18px 24px 14px 24px; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden;
}
.card::before { content: ""; position: absolute; top: 0; left: 28px; right: 28px; height: 2.5px; background: linear-gradient(90deg, transparent, ${c1}, #fde68a, ${c2}, transparent); }
.corner { position: absolute; width: 12px; height: 12px; border-color: ${c1}88; border-style: solid; pointer-events: none; }
.c-tl { top: 9px; left: 9px; border-width: 1.5px 0 0 1.5px; border-top-left-radius: 5px; }
.c-br { bottom: 9px; right: 9px; border-width: 0 1.5px 1.5px 0; border-bottom-right-radius: 5px; }

.main { display: flex; align-items: center; gap: 20px; flex: 1; }
.av-wrap { position: relative; width: 104px; height: 104px; flex-shrink: 0; }
.halo { width: 100%; height: 100%; border-radius: 50%; padding: 3px; background: conic-gradient(from 180deg, ${c1}, #fde68a, ${c2}, ${c1}); box-shadow: 0 0 30px ${c1}66; }
.halo-in { width: 100%; height: 100%; border-radius: 50%; background: #09030c; padding: 3px; }
.avatar { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; }
.cbadge { position: absolute; bottom: -5px; right: -6px; width: 40px; height: 40px; object-fit: contain; filter: drop-shadow(0 4px 10px rgba(0,0,0,0.95)); }

.info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.eyebrow { font-family: 'JetBrains Mono', monospace; font-size: 9.5px; font-weight: 700; letter-spacing: 1.6px; color: #fde68a; text-transform: uppercase; display: flex; align-items: center; gap: 7px; }
.dot { width: 6px; height: 6px; border-radius: 50%; background: ${c1}; box-shadow: 0 0 10px ${c1}; }
.username { font-family: 'Cinzel', serif; font-size: 27px; font-weight: 900; background: linear-gradient(125deg, #fff 12%, ${c1} 58%, #fde68a 96%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pills { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.pill { font-family: 'JetBrains Mono', monospace; font-size: 9.5px; font-weight: 700; letter-spacing: 0.7px; padding: 3px 10px; border-radius: 999px; color: #fff; background: ${c1}2b; border: 1px solid ${c1}70; }
.pill.gold { color: #fde68a; background: rgba(245,158,11,0.16); border-color: rgba(251,191,36,0.48); }
.quote { font-size: 12px; color: rgba(255,255,255,0.70); font-style: italic; line-height: 1.3; margin-top: 2px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

.rank-box {
    flex-shrink: 0; min-width: 196px; background: rgba(8, 3, 12, 0.78); border: 1px solid ${c1}55; border-radius: 16px;
    padding: 13px 16px; text-align: right; box-shadow: inset 0 0 26px ${c1}14, 0 8px 24px rgba(0,0,0,0.45);
}
.rank-lbl { font-family: 'JetBrains Mono', monospace; font-size: 8.5px; font-weight: 700; letter-spacing: 1.4px; color: rgba(255,255,255,0.52); }
.rank-step { display: flex; align-items: baseline; justify-content: flex-end; gap: 8px; margin: 4px 0; }
.r-prev { font-family: 'JetBrains Mono', monospace; font-size: 14px; font-weight: 700; color: rgba(255,255,255,0.36); }
.r-arrow { color: ${c1}; font-size: 15px; font-weight: 800; }
.r-new { font-family: 'Cinzel', serif; font-size: 36px; font-weight: 900; line-height: 0.95; background: linear-gradient(125deg, #fff 10%, ${c1} 55%, #fde68a 95%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
.r-mult { font-family: 'JetBrains Mono', monospace; font-size: 10px; font-weight: 700; color: #fde68a; }

.footer { margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.08); display: flex; justify-content: space-between; align-items: center; font-family: 'JetBrains Mono', monospace; font-size: 9px; color: rgba(255,255,255,0.48); }
.footer strong { color: ${c1}; }
</style></head><body>
<div class="scene">
    <div class="plate-bg"></div>
    <div class="grid"></div>
    <div class="card">
        <div class="corner c-tl"></div><div class="corner c-br"></div>
        <div class="main">
            <div class="av-wrap">
                <div class="halo"><div class="halo-in">${resolvedAvatar ? `<img class="avatar" src="${escapeHtml(resolvedAvatar)}" alt="">` : `<div class="avatar"></div>`}</div></div>
                ${badgeImg ? `<img class="cbadge" src="data:image/png;base64,${badgeImg}" alt="">` : (degCrest ? `<img class="cbadge" src="data:image/png;base64,${degCrest}" alt="">` : '')}
            </div>
            <div class="info">
                <div class="eyebrow"><span class="dot"></span>${isAuto ? 'AUTO-ASCENSION TRIGGERED' : 'XP SACRIFICED · PRESTIGE UNLOCKED'}</div>
                <div class="username">${escapeHtml(displayName)}</div>
                <div class="pills">
                    <span class="pill">${escapeHtml(title.toUpperCase())}</span>
                    <span class="pill gold">${multiplier}x BASE${envMult > 1 ? ` · ${effective}x EFFECTIVE` : ''}</span>
                    <span class="pill">${escapeHtml(tierMeta.shortName)}</span>
                </div>
                ${quote ? `<div class="quote">"${escapeHtml(quote)}"</div>` : ''}
            </div>
            <div class="rank-box">
                <div class="rank-lbl">CORRUPTION TIER</div>
                <div class="rank-step">
                    <span class="r-prev">${escapeHtml(prevRoman)}</span>
                    <span class="r-arrow">→</span>
                    <span class="r-new">${escapeHtml(newRoman)}</span>
                </div>
                <div class="r-mult">${newDegLevel} / ${degeneradoStore.MAX_LEVEL} · ${multiplier}x XP</div>
            </div>
        </div>
        <div class="footer">
            <span>SERVER XP RESET TO <strong>LV. 1</strong> · MULTIPLIER APPLIES GLOBALLY</span>
            <span>PUTASLATOR // ASCENSION</span>
        </div>
    </div>
</div>
</body></html>`;

    return renderCard(html, 780, 270);
}

// ─── 3. /degenerado leaderboard (Hall of Corruption) ─────────────────────────

async function renderDegeneradoLeaderboardCard({ guildName = 'Server', guildIconUrl = null, entries = [], envMult = 1 }) {
    const first = entries[0] || null;
    const second = entries[1] || null;
    const third = entries[2] || null;
    const rest = entries.slice(3, 10);

    const degCrest = await getDegeneradoCrestBase64();
    const safeGuildIcon = guildIconUrl ? await fetchImageDataUrl(guildIconUrl) : null;

    // Resolve all avatars, badges, plates in parallel
    const enriched = await Promise.all(entries.slice(0, 10).map(async (e) => {
        const redacted = isRedacted(e.userId);
        const avatar = redacted
            ? await fetchImageDataUrl('https://cdn.discordapp.com/embed/avatars/0.png')
            : await fetchImageDataUrl(e.avatarUrl);
        const customBadge = !redacted ? getBadgeForUser(e.userId) : null;
        const badgeImg = (!redacted && customBadge?.name)
            ? await getBadgeImageBase64(customBadge.name).catch(() => null)
            : null;
        const plate = await resolveUserBackdrop(e.userId, e.equippedPlateId);
        const tierMeta = degeneradoStore.getTierMeta(e.level);
        return {
            ...e,
            redacted,
            name: redacted ? 'REDACTED' : e.username,
            avatar,
            badgeImg,
            plate,
            tierMeta,
            roman: degeneradoStore.toRoman(e.level),
            mult: degeneradoStore.getMultiplier(e.level),
        };
    }));

    const e1 = enriched[0] || null;
    const e2 = enriched[1] || null;
    const e3 = enriched[2] || null;
    const eRest = enriched.slice(3);

    const renderThrone = (e) => {
        if (!e) return '';
        return `<div class="throne">
            ${e.plate.base64 ? `<div class="plate-layer" style="background-image:url('data:image/png;base64,${e.plate.base64}');background-position:${e.plate.position}"></div>` : ''}
            <div class="scrim"></div>
            <div class="throne-in">
                <div class="t-av-wrap">
                    <div class="t-halo"><div class="t-halo-in">${e.avatar ? `<img class="t-av" src="${escapeHtml(e.avatar)}" alt="">` : ''}</div></div>
                    ${e.badgeImg ? `<img class="t-badge" src="data:image/png;base64,${e.badgeImg}" alt="">` : ''}
                </div>
                <div class="t-info">
                    <div class="t-eyebrow">#1 APEX THRONE · ${escapeHtml(e.tierMeta.shortName)}</div>
                    <div class="t-name">${escapeHtml(e.name)}</div>
                    <div class="t-meta">Degenerado ${escapeHtml(e.roman)} · Lv.${e.serverLevel || 1} here · ${e.totalAscensions} ascensions</div>
                </div>
                <div class="t-stat">
                    <div class="t-roman">${escapeHtml(e.roman)}</div>
                    <div class="t-mult">${e.mult}x XP</div>
                </div>
            </div>
        </div>`;
    };

    const renderSub = (e, pos) => {
        if (!e) return '';
        const ac = pos === 2 ? '#f43f5e' : '#fb923c';
        return `<div class="sub-card" style="--ac:${ac}">
            ${e.plate.base64 ? `<div class="plate-layer sub" style="background-image:url('data:image/png;base64,${e.plate.base64}');background-position:${e.plate.position}"></div>` : ''}
            <div class="scrim sub"></div>
            <div class="sub-in">
                <div class="sub-top">
                    <span class="sub-rank">#${pos} · ${escapeHtml(e.tierMeta.shortName)}</span>
                    <span class="sub-mult">${e.mult}x XP</span>
                </div>
                <div class="sub-body">
                    <div class="s-av-wrap">
                        <div class="s-halo"><div class="s-halo-in">${e.avatar ? `<img class="s-av" src="${escapeHtml(e.avatar)}" alt="">` : ''}</div></div>
                        ${e.badgeImg ? `<img class="s-badge" src="data:image/png;base64,${e.badgeImg}" alt="">` : ''}
                    </div>
                    <div class="s-text">
                        <div class="s-name">${escapeHtml(e.name)}</div>
                        <div class="s-sub">Degenerado ${escapeHtml(e.roman)} (${e.level}/69)</div>
                    </div>
                </div>
            </div>
        </div>`;
    };

    const renderRow = (e, idx) => {
        const pos = idx + 4;
        const pct = Math.min(100, Math.round((e.level / degeneradoStore.MAX_LEVEL) * 100));
        return `<div class="row">
            <span class="r-pos">#${pos}</span>
            <div class="r-av-wrap">${e.avatar ? `<img class="r-av" src="${escapeHtml(e.avatar)}" alt="">` : ''}</div>
            <div class="r-name">${escapeHtml(e.name)}</div>
            <span class="r-tier" style="color:${e.tierMeta.color};border-color:${e.tierMeta.color}55">${escapeHtml(e.roman)} · ${escapeHtml(e.tierMeta.shortName)}</span>
            <div class="r-bar"><div class="r-bar-fill" style="width:${pct}%;background:${e.tierMeta.color}"></div></div>
            <span class="r-mult">${e.mult}x</span>
        </div>`;
    };

    const subCount = (e2 || e3) ? 1 : 0;
    const height = 112 + (e1 ? 116 : 0) + (subCount ? 104 : 0) + (eRest.length ? eRest.length * 46 + 18 : 0) + 38;

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
${SHARED_FONTS_AND_RESET}
html, body { width: 820px; height: ${height}px; overflow: hidden; font-family: 'Space Grotesk', sans-serif; background: #050208; color: #f8fafc; }
.scene {
    position: relative; width: 820px; height: ${height}px; padding: 16px 18px;
    background:
        radial-gradient(ellipse 75% 40% at 15% 10%, rgba(244,63,94,0.20), transparent 60%),
        radial-gradient(ellipse 70% 45% at 88% 85%, rgba(251,191,36,0.14), transparent 58%),
        linear-gradient(155deg, #050208 0%, #120512 52%, #06030a 100%);
    display: flex; flex-direction: column; gap: 11px;
}
.hdr { display: flex; align-items: center; justify-content: space-between; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.09); }
.hdr-left { display: flex; align-items: center; gap: 12px; }
.g-ico { width: 42px; height: 42px; border-radius: 12px; object-fit: cover; border: 1px solid rgba(244,63,94,0.45); }
.hdr-eyebrow { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 1.5px; color: #f43f5e; }
.hdr-title { font-family: 'Cinzel', serif; font-size: 22px; font-weight: 900; background: linear-gradient(120deg, #fff, #fbbf24 60%, #f43f5e); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
.hdr-right { display: flex; align-items: center; gap: 10px; }
.hdr-pill { font-family: 'JetBrains Mono', monospace; font-size: 9.5px; font-weight: 700; padding: 5px 11px; border-radius: 999px; background: rgba(244,63,94,0.14); border: 1px solid rgba(244,63,94,0.45); color: #fda4af; }
.crest-sm { width: 38px; height: 38px; object-fit: contain; }

.plate-layer { position: absolute; inset: 0; background-size: cover; background-repeat: no-repeat; opacity: 0.42; }
.scrim { position: absolute; inset: 0; background: linear-gradient(96deg, rgba(10,4,14,0.92) 0%, rgba(12,5,16,0.72) 55%, rgba(10,4,14,0.88) 100%); }

.throne { position: relative; border-radius: 16px; border: 1px solid rgba(251,191,36,0.52); overflow: hidden; height: 106px; box-shadow: 0 12px 32px rgba(0,0,0,0.6), inset 0 0 28px rgba(251,191,36,0.08); }
.throne-in { position: relative; z-index: 2; height: 100%; padding: 14px 20px; display: flex; align-items: center; gap: 16px; }
.t-av-wrap { position: relative; width: 72px; height: 72px; flex-shrink: 0; }
.t-halo { width: 100%; height: 100%; border-radius: 50%; padding: 2.5px; background: conic-gradient(from 180deg, #fbbf24, #ff2e63, #fde68a, #fbbf24); }
.t-halo-in { width: 100%; height: 100%; border-radius: 50%; background: #09030b; padding: 2px; }
.t-av { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
.t-badge { position: absolute; bottom: -4px; right: -4px; width: 28px; height: 28px; object-fit: contain; }
.t-info { flex: 1; min-width: 0; }
.t-eyebrow { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 1.3px; color: #fbbf24; }
.t-name { font-family: 'Cinzel', serif; font-size: 24px; font-weight: 900; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.t-meta { font-family: 'JetBrains Mono', monospace; font-size: 10px; color: rgba(255,255,255,0.65); margin-top: 2px; }
.t-stat { text-align: right; flex-shrink: 0; }
.t-roman { font-family: 'Cinzel', serif; font-size: 32px; font-weight: 900; line-height: 1; background: linear-gradient(125deg, #fff, #fbbf24 55%, #ff2e63); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
.t-mult { font-family: 'JetBrains Mono', monospace; font-size: 11px; font-weight: 700; color: #fde68a; }

.sub-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 11px; }
.sub-card { position: relative; border-radius: 14px; border: 1px solid color-mix(in srgb, var(--ac) 45%, transparent); overflow: hidden; height: 94px; }
.sub-in { position: relative; z-index: 2; height: 100%; padding: 10px 14px; display: flex; flex-direction: column; justify-content: space-between; }
.sub-top { display: flex; justify-content: space-between; font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; }
.sub-rank { color: var(--ac); }
.sub-mult { color: #fde68a; }
.sub-body { display: flex; align-items: center; gap: 11px; }
.s-av-wrap { position: relative; width: 48px; height: 48px; flex-shrink: 0; }
.s-halo { width: 100%; height: 100%; border-radius: 50%; padding: 2px; background: var(--ac); }
.s-halo-in { width: 100%; height: 100%; border-radius: 50%; background: #09030b; padding: 1.5px; }
.s-av { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
.s-badge { position: absolute; bottom: -3px; right: -4px; width: 20px; height: 20px; object-fit: contain; }
.s-text { min-width: 0; }
.s-name { font-family: 'Cinzel', serif; font-size: 16px; font-weight: 900; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 270px; }
.s-sub { font-family: 'JetBrains Mono', monospace; font-size: 9.5px; color: rgba(255,255,255,0.62); }

.rows { display: flex; flex-direction: column; gap: 6px; }
.row { display: flex; align-items: center; gap: 10px; height: 40px; padding: 0 12px; border-radius: 10px; background: rgba(255,255,255,0.035); border: 1px solid rgba(255,255,255,0.07); }
.r-pos { font-family: 'JetBrains Mono', monospace; font-size: 11px; font-weight: 700; color: rgba(255,255,255,0.48); width: 26px; }
.r-av-wrap { width: 26px; height: 26px; border-radius: 50%; overflow: hidden; flex-shrink: 0; background: #181020; }
.r-av { width: 100%; height: 100%; object-fit: cover; }
.r-name { font-weight: 700; font-size: 13px; flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.r-tier { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; padding: 2px 8px; border-radius: 999px; border: 1px solid; background: rgba(0,0,0,0.3); }
.r-bar { width: 90px; height: 5px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; }
.r-bar-fill { height: 100%; border-radius: 999px; }
.r-mult { font-family: 'JetBrains Mono', monospace; font-size: 11px; font-weight: 700; color: #fde68a; width: 42px; text-align: right; }

.ftr { margin-top: auto; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.08); display: flex; justify-content: space-between; font-family: 'JetBrains Mono', monospace; font-size: 9px; color: rgba(255,255,255,0.45); }
</style></head><body>
<div class="scene">
    <div class="hdr">
        <div class="hdr-left">
            ${safeGuildIcon ? `<img class="g-ico" src="${escapeHtml(safeGuildIcon)}" alt="">` : ''}
            <div>
                <div class="hdr-eyebrow">HALL OF CORRUPTION · ${escapeHtml(guildName.toUpperCase())}</div>
                <div class="hdr-title">DEGENERADO LEADERBOARD</div>
            </div>
        </div>
        <div class="hdr-right">
            <div class="hdr-pill">${entries.length} CORRUPTED SOULS${envMult > 1 ? ` · ${envMult}x EVENT` : ''}</div>
            ${degCrest ? `<img class="crest-sm" src="data:image/png;base64,${degCrest}" alt="">` : ''}
        </div>
    </div>

    ${renderThrone(e1)}
    ${(e2 || e3) ? `<div class="sub-grid">${renderSub(e2, 2)}${renderSub(e3, 3)}</div>` : ''}
    ${eRest.length ? `<div class="rows">${eRest.map((e, i) => renderRow(e, i)).join('')}</div>` : ''}

    <div class="ftr">
        <span>PRESTIGE CAP: LXIX (9.8x PERMANENT)</span>
        <span>PUTASLATOR // HALL OF SHAME</span>
    </div>
</div>
</body></html>`;

    return renderCard(html, 820, height);
}

// ─── 4. /degenerado tiers (Prestige Codex) ───────────────────────────────────

async function renderDegeneradoTiersCard({ userDegLevel = 0, envMult = 1, envLabel = null }) {
    const degCrest = await getDegeneradoCrestBase64();
    const userBracket = degeneradoStore.getTierMeta(userDegLevel);
    const userMult = degeneradoStore.getMultiplier(userDegLevel);
    const combinedMult = parseFloat((userMult * (Number(envMult) || 1)).toFixed(2));
    const displayTiers = degeneradoStore.DEG_TIERS.filter(t => t.min > 0);

    const rowsHtml = displayTiers.map((t) => {
        const isCurrent = t.id === userBracket.id;
        const rangeRoman = t.min === t.max
            ? degeneradoStore.toRoman(t.min)
            : `${degeneradoStore.toRoman(t.min)} – ${degeneradoStore.toRoman(t.max)}`;
        const multMin = degeneradoStore.getMultiplier(t.min);
        const multMax = degeneradoStore.getMultiplier(t.max);
        const multText = multMin === multMax ? `${multMax}x XP` : `${multMin}x – ${multMax}x`;
        return `<div class="t-row ${isCurrent ? 'current' : ''}" style="--tc:${t.color}">
            <div class="t-dot"></div>
            <div class="t-main">
                <div class="t-top">
                    <span class="t-name">${escapeHtml(t.name)}</span>
                    <span class="t-roman">${escapeHtml(rangeRoman)} (${t.min === t.max ? `Lv.${t.min}` : `Lv.${t.min}-${t.max}`})</span>
                    ${isCurrent ? '<span class="t-you">YOUR BRACKET</span>' : ''}
                </div>
                <div class="t-desc">${escapeHtml(t.desc)}</div>
            </div>
            <div class="t-mult">${escapeHtml(multText)}</div>
        </div>`;
    }).join('');

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
${SHARED_FONTS_AND_RESET}
html, body { width: 780px; height: 495px; overflow: hidden; font-family: 'Space Grotesk', sans-serif; background: #050208; color: #f8fafc; }
.scene {
    position: relative; width: 780px; height: 495px; padding: 14px;
    background:
        radial-gradient(ellipse 75% 70% at 15% 15%, rgba(244,63,94,0.22), transparent 60%),
        radial-gradient(ellipse 70% 70% at 88% 85%, rgba(251,191,36,0.16), transparent 58%),
        linear-gradient(150deg, #050208 0%, #120614 50%, #07030b 100%);
}
.card {
    position: relative; width: 100%; height: 100%; border-radius: 20px;
    background: rgba(10, 5, 16, 0.88); border: 1px solid rgba(244,63,94,0.34);
    box-shadow: 0 20px 50px rgba(0,0,0,0.75); padding: 18px 22px 13px 22px;
    display: flex; flex-direction: column; gap: 11px; overflow: hidden;
}
.card::before { content: ""; position: absolute; top: 0; left: 28px; right: 28px; height: 2px; background: linear-gradient(90deg, transparent, #fbbf24, #f43f5e, #a855f7, transparent); }
.hdr { display: flex; align-items: center; justify-content: space-between; }
.hdr-eyebrow { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 1.5px; color: #f43f5e; }
.hdr-title { font-family: 'Cinzel', serif; font-size: 23px; font-weight: 900; background: linear-gradient(120deg, #fff, #fbbf24 55%, #f43f5e); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
.hdr-right { display: flex; align-items: center; gap: 10px; }
.you-pill { font-family: 'JetBrains Mono', monospace; font-size: 9.5px; font-weight: 700; padding: 5px 12px; border-radius: 999px; background: rgba(251,191,36,0.14); border: 1px solid rgba(251,191,36,0.45); color: #fde68a; }
.crest { width: 40px; height: 40px; object-fit: contain; }

.rules { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.rule { background: rgba(255,255,255,0.035); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 7px 10px; }
.rule-t { font-family: 'JetBrains Mono', monospace; font-size: 8.5px; font-weight: 700; color: #fda4af; letter-spacing: 0.9px; }
.rule-d { font-size: 10.5px; color: rgba(255,255,255,0.68); margin-top: 2px; }

.list { display: flex; flex-direction: column; gap: 6px; flex: 1; justify-content: center; }
.t-row { display: flex; align-items: center; gap: 12px; padding: 7px 12px; border-radius: 11px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); }
.t-row.current { background: color-mix(in srgb, var(--tc) 14%, rgba(10,5,16,0.9)); border: 1.5px solid var(--tc); box-shadow: 0 0 18px color-mix(in srgb, var(--tc) 25%, transparent); }
.t-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--tc); box-shadow: 0 0 10px var(--tc); flex-shrink: 0; }
.t-main { flex: 1; min-width: 0; }
.t-top { display: flex; align-items: center; gap: 8px; }
.t-name { font-family: 'Cinzel', serif; font-size: 13.5px; font-weight: 900; color: var(--tc); }
.t-roman { font-family: 'JetBrains Mono', monospace; font-size: 9px; color: rgba(255,255,255,0.60); }
.t-you { font-family: 'JetBrains Mono', monospace; font-size: 8px; font-weight: 700; padding: 1.5px 7px; border-radius: 999px; background: var(--tc); color: #050208; }
.t-desc { font-size: 10.5px; color: rgba(255,255,255,0.58); }
.t-mult { font-family: 'JetBrains Mono', monospace; font-size: 11.5px; font-weight: 700; color: #fff; flex-shrink: 0; }

.ftr { padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.08); display: flex; justify-content: space-between; font-family: 'JetBrains Mono', monospace; font-size: 9px; color: rgba(255,255,255,0.46); }
</style></head><body>
<div class="scene">
    <div class="card">
        <div class="hdr">
            <div>
                <div class="hdr-eyebrow">PRESTIGE CODEX · STEPS I – LXIX</div>
                <div class="hdr-title">DEGENERADO TIER LADDER</div>
            </div>
            <div class="hdr-right">
                <div class="you-pill">YOUR RATE: ${userMult}x${envMult > 1 ? ` × ${envMult}x = ${combinedMult}x` : ' XP'}</div>
                ${degCrest ? `<img class="crest" src="data:image/png;base64,${degCrest}" alt="">` : ''}
            </div>
        </div>
        <div class="rules">
            <div class="rule"><div class="rule-t">REQUIREMENT</div><div class="rule-d">Hit Lv. 100 in this server to ascend</div></div>
            <div class="rule"><div class="rule-t">SACRIFICE</div><div class="rule-d">Resets THIS server XP to Lv. 1 only</div></div>
            <div class="rule"><div class="rule-t">STACKING</div><div class="rule-d">Multiplies cleanly with 2x–20x Events</div></div>
        </div>
        <div class="list">${rowsHtml}</div>
        <div class="ftr">
            <span>TOGGLE HANDS-FREE WITH /DEGENERADO AUTO</span>
            <span>PUTASLATOR // CODEX</span>
        </div>
    </div>
</div>
</body></html>`;

    return renderCard(html, 780, 495);
}

// ─── 5. /degenerado compare (Head-to-Head VS Card) ────────────────────────────

async function renderDegeneradoCompareCard({ left, right, envMult = 1 }) {
    const buildFighter = async (u) => {
        const degLevel = Number(u.degData?.level) || 0;
        const { redacted, tierMeta, c1, c2 } = resolveUserColors(u.userId, degLevel);
        const customBadge = (!redacted && u.userId) ? getBadgeForUser(u.userId) : null;
        const badgeImg = (!redacted && customBadge?.name)
            ? await getBadgeImageBase64(customBadge.name).catch(() => null)
            : null;
        const avatar = redacted
            ? await fetchImageDataUrl('https://cdn.discordapp.com/embed/avatars/0.png')
            : await fetchImageDataUrl(u.avatarUrl);
        const mult = degeneradoStore.getMultiplier(degLevel);
        const effective = parseFloat((mult * (Number(envMult) || 1)).toFixed(2));
        return {
            ...u,
            redacted,
            name: redacted ? 'REDACTED' : u.username,
            degLevel,
            roman: degLevel > 0 ? degeneradoStore.toRoman(degLevel) : '0',
            title: degLevel > 0 ? degeneradoStore.getTitle(degLevel) : 'Uncorrupted',
            tierMeta,
            c1,
            c2,
            avatar,
            badgeImg,
            mult,
            effective,
            pct: Math.min(100, Math.round((degLevel / degeneradoStore.MAX_LEVEL) * 100)),
        };
    };

    const [L, R] = await Promise.all([buildFighter(left), buildFighter(right)]);
    const degCrest = await getDegeneradoCrestBase64();

    let verdict = 'DEAD EVEN IN CORRUPTION';
    if (L.degLevel !== R.degLevel) {
        const winner = L.degLevel > R.degLevel ? L : R;
        const diff = Math.abs(L.degLevel - R.degLevel);
        const multDiff = Math.abs(L.mult - R.mult).toFixed(1);
        verdict = `${winner.name.toUpperCase()} LEADS BY +${diff} TIER${diff === 1 ? '' : 'S'} (+${multDiff}x BASE XP)`;
    } else if (L.serverLevel !== R.serverLevel) {
        const winner = L.serverLevel > R.serverLevel ? L : R;
        verdict = `TIED AT ${L.title.toUpperCase()} · ${winner.name.toUpperCase()} LEADS SERVER LV.${winner.serverLevel}`;
    }

    const renderSide = (F, isWinner) => `
    <div class="fighter ${isWinner ? 'lead' : ''}" style="--fc:${F.c1};--fc2:${F.c2}">
        <div class="f-head">
            <div class="f-av-wrap">
                <div class="f-halo"><div class="f-halo-in">${F.avatar ? `<img class="f-av" src="${escapeHtml(F.avatar)}" alt="">` : ''}</div></div>
                ${F.badgeImg ? `<img class="f-badge" src="data:image/png;base64,${F.badgeImg}" alt="">` : ''}
            </div>
            <div class="f-id">
                <div class="f-tier">${escapeHtml(F.tierMeta.shortName)}${isWinner ? ' · ★ LEAD' : ''}</div>
                <div class="f-name">${escapeHtml(F.name)}</div>
                <div class="f-sub">${escapeHtml(F.title)}</div>
            </div>
        </div>
        <div class="f-stats">
            <div class="f-stat"><span>DEG RANK</span><strong>${escapeHtml(F.roman)} (${F.degLevel}/69)</strong></div>
            <div class="f-stat"><span>MULTIPLIER</span><strong class="hot">${F.mult}x (${F.effective}x NOW)</strong></div>
            <div class="f-stat"><span>SERVER LEVEL</span><strong>Lv. ${F.serverLevel}</strong></div>
        </div>
        <div class="f-track"><div class="f-fill" style="width:${F.pct}%"></div></div>
    </div>`;

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
${SHARED_FONTS_AND_RESET}
html, body { width: 780px; height: 330px; overflow: hidden; font-family: 'Space Grotesk', sans-serif; background: #050208; color: #f8fafc; }
.scene {
    position: relative; width: 780px; height: 330px; padding: 14px;
    background:
        radial-gradient(circle at 20% 25%, ${L.c1}26, transparent 52%),
        radial-gradient(circle at 80% 25%, ${R.c1}26, transparent 52%),
        linear-gradient(155deg, #050208 0%, #120614 55%, #06030a 100%);
}
.card {
    position: relative; width: 100%; height: 100%; border-radius: 20px; background: rgba(10,5,15,0.88);
    border: 1px solid rgba(255,255,255,0.10); padding: 16px 20px 13px 20px;
    display: flex; flex-direction: column; justify-content: space-between;
}
.hdr { display: flex; justify-content: space-between; align-items: center; }
.hdr-l { font-family: 'JetBrains Mono', monospace; font-size: 9.5px; font-weight: 700; letter-spacing: 1.5px; color: #f43f5e; }
.hdr-r { font-family: 'JetBrains Mono', monospace; font-size: 9.5px; font-weight: 700; color: #fde68a; }
.arena { display: grid; grid-template-columns: 1fr 48px 1fr; gap: 8px; align-items: center; }
.vs-col { display: flex; flex-direction: column; align-items: center; gap: 6px; }
.vs-badge { width: 42px; height: 42px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-family: 'Cinzel', serif; font-weight: 900; font-size: 14px; background: rgba(244,63,94,0.20); border: 1.5px solid #f43f5e; color: #fff; box-shadow: 0 0 18px rgba(244,63,94,0.4); }
.crest-mini { width: 28px; height: 28px; object-fit: contain; opacity: 0.85; }

.fighter {
    background: rgba(255,255,255,0.035); border: 1px solid color-mix(in srgb, var(--fc) 35%, transparent);
    border-radius: 15px; padding: 13px 14px; display: flex; flex-direction: column; gap: 11px;
}
.fighter.lead { background: color-mix(in srgb, var(--fc) 10%, rgba(10,5,15,0.9)); border: 1.5px solid var(--fc); box-shadow: 0 0 22px color-mix(in srgb, var(--fc) 22%, transparent); }
.f-head { display: flex; align-items: center; gap: 11px; }
.f-av-wrap { position: relative; width: 58px; height: 58px; flex-shrink: 0; }
.f-halo { width: 100%; height: 100%; border-radius: 50%; padding: 2px; background: linear-gradient(135deg, var(--fc), var(--fc2)); }
.f-halo-in { width: 100%; height: 100%; border-radius: 50%; background: #09030b; padding: 2px; }
.f-av { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
.f-badge { position: absolute; bottom: -3px; right: -4px; width: 22px; height: 22px; object-fit: contain; }
.f-id { min-width: 0; }
.f-tier { font-family: 'JetBrains Mono', monospace; font-size: 8.5px; font-weight: 700; letter-spacing: 1px; color: var(--fc); }
.f-name { font-family: 'Cinzel', serif; font-size: 18px; font-weight: 900; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 215px; }
.f-sub { font-family: 'JetBrains Mono', monospace; font-size: 9.5px; color: rgba(255,255,255,0.58); }

.f-stats { display: flex; flex-direction: column; gap: 5px; }
.f-stat { display: flex; justify-content: space-between; font-family: 'JetBrains Mono', monospace; font-size: 9.5px; color: rgba(255,255,255,0.58); }
.f-stat strong { color: #fff; }
.f-stat strong.hot { color: #fde68a; }
.f-track { width: 100%; height: 6px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; }
.f-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--fc), var(--fc2)); }

.verdict {
    text-align: center; font-family: 'JetBrains Mono', monospace; font-size: 10px; font-weight: 700;
    letter-spacing: 1.1px; color: #fde68a; background: rgba(251,191,36,0.10);
    border: 1px solid rgba(251,191,36,0.34); border-radius: 999px; padding: 6px 12px;
}
</style></head><body>
<div class="scene">
    <div class="card">
        <div class="hdr">
            <span class="hdr-l">CORRUPTION CLASH · HEAD TO HEAD</span>
            <span class="hdr-r">${envMult > 1 ? `⚡ ${envMult}x EVENT ACTIVE` : 'PRESTIGE DUEL'}</span>
        </div>
        <div class="arena">
            ${renderSide(L, L.degLevel > R.degLevel || (L.degLevel === R.degLevel && L.serverLevel > R.serverLevel))}
            <div class="vs-col">
                <div class="vs-badge">VS</div>
                ${degCrest ? `<img class="crest-mini" src="data:image/png;base64,${degCrest}" alt="">` : ''}
            </div>
            ${renderSide(R, R.degLevel > L.degLevel || (R.degLevel === L.degLevel && R.serverLevel > L.serverLevel))}
        </div>
        <div class="verdict">${escapeHtml(verdict)}</div>
    </div>
</div>
</body></html>`;

    return renderCard(html, 780, 330);
}

module.exports = {
    renderDegeneradoInfoCard,
    renderDegeneradoAscendCard,
    renderDegeneradoLeaderboardCard,
    renderDegeneradoTiersCard,
    renderDegeneradoCompareCard,
};
