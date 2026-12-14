/**
 * 🏆 Leaderboard Card Renderer — Sovereign Podium v4
 */

const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const BrowserManager = require('./browserManager');
const { getPlateById, DEFAULT_PLATE } = require('../economy/namePlateRegistry');

const LEADERBOARD_SETCONTENT_TIMEOUT_MS = 10000;
const LEADERBOARD_ASSET_WAIT_MS = 3000;

const plateAssetCache = new Map();

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function toRoman(n) {
    const vals = [[50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
    let r = '';
    let num = Number(n) || 0;
    for (const [v, s] of vals) {
        while (num >= v) { r += s; num -= v; }
    }
    return r;
}

/**
 * Loads and caches a raw nameplate image (resized to max 720px wide) without
 * baked-in letterbox bars, preserving per-plate focal positioning.
 */
async function getOptimizedPlateBackdrop(plateIdOrPath, explicitPosition = null) {
    if (!plateIdOrPath) return null;

    let filePath = null;
    let position = explicitPosition || 'center 30%';
    let cacheKey = plateIdOrPath;

    if (fs.existsSync(plateIdOrPath)) {
        filePath = plateIdOrPath;
    } else {
        const plate = getPlateById(plateIdOrPath);
        if (!plate || plate.id === DEFAULT_PLATE.id || !plate.previewAssetPath) return null;
        if (!fs.existsSync(plate.previewAssetPath)) return null;
        filePath = plate.previewAssetPath;
        position = explicitPosition || plate.overlayObjectPosition || (plate.id === 'np_12_monkey' ? 'right center' : 'center 30%');
        cacheKey = plate.id;
    }

    try {
        const stat = fs.statSync(filePath);
        const cached = plateAssetCache.get(cacheKey);
        if (cached && cached.mtimeMs === stat.mtimeMs) {
            return { base64: cached.base64, position };
        }
        const buf = fs.readFileSync(filePath);
        const resized = await sharp(buf)
            .resize({ width: 720, withoutEnlargement: true })
            .png({ compressionLevel: 8 })
            .toBuffer();
        const base64 = resized.toString('base64');
        plateAssetCache.set(cacheKey, { mtimeMs: stat.mtimeMs, base64 });
        return { base64, position };
    } catch {
        return null;
    }
}

async function generateLeaderboardCard(data) {
    const { guildName, guildIconUrl, entries = [] } = data;
    const topXp = Math.max(1, Number(entries[0]?.xp) || 1);
    const topRestXp = Math.max(1, Number(entries[3]?.xp) || 1);

    const first = entries[0] || null;
    const second = entries[1] || null;
    const third = entries[2] || null;
    const rest = entries.slice(3);

    const renderPlateBackdrop = (entry, mode) => {
        if (!entry?.plateBase64) return '';
        const pos = entry.platePosition ? `;background-position:${entry.platePosition}` : '';
        return `<div class="plate-layer ${mode}" style="background-image:url('data:image/png;base64,${entry.plateBase64}')${pos}"></div>`;
    };

    const renderPodiumSub = (entry, pos) => {
        const accents = {
            2: { c: '#fb7185', label: '#2 · RUNNER-UP' },
            3: { c: '#fbbf24', label: '#3 · CONTENDER' }
        }[pos];
        const pct = Math.max(4, Math.min(100, Math.round(((Number(entry.xp) || 0) / topXp) * 100)));
        const badgeIcon = entry.badgeImageBase64
            ? `<img class="sub-badge" src="data:image/png;base64,${entry.badgeImageBase64}" alt="">`
            : '';
        const degText = entry.degLevel > 0 ? `DEG ${toRoman(entry.degLevel)}` : '';

        return `
        <div class="podium-sub ${entry.isRedacted ? 'is-redacted' : ''}" style="--ac:${entry.isRedacted ? '#ef4444' : accents.c}">
            ${renderPlateBackdrop(entry, 'sub')}
            <div class="sub-scrim"></div>
            <div class="sub-content">
                <div class="sub-top">
                    <span class="sub-tag">${accents.label}</span>
                    ${entry.rankBadgeBase64 ? `<img class="sub-rank-ico" src="data:image/png;base64,${entry.rankBadgeBase64}" alt="">` : ''}
                </div>
                <div class="sub-mid">
                    <div class="sub-av-wrap">
                        <img class="sub-av" src="${entry.avatarUrl}" alt="">
                        ${badgeIcon}
                    </div>
                    <div class="sub-info">
                        <div class="sub-name">${escapeHtml(entry.username)}</div>
                        <div class="sub-pills">
                            ${entry.badgeTitle ? `<span class="sub-title" style="--tc:${entry.badgeColor || accents.c}">${escapeHtml(entry.badgeTitle)}</span>` : ''}
                            ${degText ? `<span class="sub-deg">${escapeHtml(degText)}</span>` : ''}
                        </div>
                    </div>
                </div>
                <div class="sub-bottom">
                    <div class="sub-stats">
                        <span class="sub-lvl">LV ${Number(entry.level || 0).toLocaleString()}</span>
                        <span class="sub-xp">${Number(entry.xp || 0).toLocaleString()} XP</span>
                    </div>
                    <div class="mini-track"><div class="mini-fill" style="width:${pct}%"></div></div>
                </div>
            </div>
        </div>`;
    };

    const restRowsHtml = rest.map((entry, idx) => {
        const pos = idx + 4;
        const pct = Math.max(6, Math.min(100, Math.round(((Number(entry.xp) || 0) / topRestXp) * 100)));
        const isUnranked = pos > 8;
        const badgeImg = entry.badgeImageBase64
            ? `<img class="row-cbadge" src="data:image/png;base64,${entry.badgeImageBase64}" alt="">`
            : '';
        const titleChip = entry.badgeTitle
            ? `<span class="row-title" style="--tc:${entry.badgeColor || '#94a3b8'}">${escapeHtml(entry.badgeTitle)}</span>`
            : '';
        const degChip = (!entry.isRedacted && entry.degLevel > 0)
            ? `<span class="row-deg">DEG ${escapeHtml(toRoman(entry.degLevel))}</span>`
            : '';

        return `
        <div class="lb-row ${entry.isRedacted ? 'is-redacted' : ''} ${isUnranked ? 'is-unranked' : ''}">
            ${renderPlateBackdrop(entry, 'row')}
            <div class="row-scrim"></div>
            <div class="row-inner">
                <div class="row-rank">
                    ${entry.rankBadgeBase64 ? `<img class="row-rbadge" src="data:image/png;base64,${entry.rankBadgeBase64}" alt="">` : ''}
                    <span class="row-num">#${pos}</span>
                </div>
                <img class="row-av" src="${entry.avatarUrl}" alt="">
                <div class="row-user">
                    <div class="row-name-line">
                        <span class="row-name">${escapeHtml(entry.username)}</span>
                        ${badgeImg}
                        ${titleChip}
                        ${degChip}
                    </div>
                    <div class="row-bar-wrap">
                        <div class="row-bar"><div class="row-bar-fill" style="width:${pct}%"></div></div>
                    </div>
                </div>
                <div class="row-metrics">
                    <div class="row-lvl">LV ${Number(entry.level || 0).toLocaleString()}</div>
                    <div class="row-xp">${Number(entry.xp || 0).toLocaleString()} XP</div>
                </div>
            </div>
        </div>`;
    }).join('');

    const heroDeg = (!first?.isRedacted && first?.degLevel > 0)
        ? `<span class="hero-deg">DEGENERADO ${escapeHtml(toRoman(first.degLevel))}</span>`
        : '';

    const heroHtml = first ? `
        <div class="podium-hero ${first.isRedacted ? 'is-redacted' : ''}">
            ${renderPlateBackdrop(first, 'hero')}
            <div class="hero-scrim"></div>
            <div class="hero-content">
                <div class="hero-left">
                    <div class="hero-av-stage">
                        <div class="hero-ring"><div class="hero-ring-in"><img class="hero-av" src="${first.avatarUrl}" alt=""></div></div>
                        ${first.badgeImageBase64 ? `<img class="hero-cbadge" src="data:image/png;base64,${first.badgeImageBase64}" alt="">` : ''}
                    </div>
                    <div class="hero-meta">
                        <div class="hero-eyebrow">
                            ${first.rankBadgeBase64 ? `<img class="hero-rbadge" src="data:image/png;base64,${first.rankBadgeBase64}" alt="">` : ''}
                            <span>#1 · MONARCH</span>
                        </div>
                        <div class="hero-name">${escapeHtml(first.username)}</div>
                        <div class="hero-pills">
                            ${first.badgeTitle ? `<span class="hero-pill" style="--tc:${first.badgeColor || '#00FFAB'}">${escapeHtml(first.badgeTitle)}</span>` : ''}
                            ${heroDeg}
                        </div>
                    </div>
                </div>
                <div class="hero-right">
                    <div class="hero-lvl-tag">LEVEL</div>
                    <div class="hero-lvl">${Number(first.level || 0).toLocaleString()}</div>
                    <div class="hero-xp">${Number(first.xp || 0).toLocaleString()} <span>XP</span></div>
                </div>
            </div>
        </div>` : '';

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
@import url('https://fonts.googleapis.com/css2?family=Cinzel:wght@700;900&family=Space+Grotesk:wght@400;500;600;700&family=JetBrains+Mono:wght@500;700&display=swap');
* { margin: 0; padding: 0; box-sizing: border-box; }
body {
    width: 620px; padding: 14px;
    font-family: 'Space Grotesk', sans-serif; color: #f8fafc;
    background:
        radial-gradient(ellipse 75% 45% at 15% 8%, rgba(0, 255, 171, 0.12), transparent 60%),
        radial-gradient(ellipse 70% 45% at 88% 92%, rgba(56, 189, 248, 0.11), transparent 60%),
        linear-gradient(165deg, #04070d 0%, #07101c 50%, #040811 100%);
    position: relative;
}
.grid-bg {
    position: absolute; inset: 0;
    background-image:
        linear-gradient(rgba(255,255,255,0.022) 1px, transparent 1px),
        linear-gradient(90deg, rgba(255,255,255,0.022) 1px, transparent 1px);
    background-size: 28px 28px; pointer-events: none;
}
.chassis {
    position: relative; z-index: 2; border-radius: 22px;
    background: linear-gradient(155deg, rgba(10, 18, 30, 0.86), rgba(5, 9, 17, 0.94));
    border: 1px solid rgba(255, 255, 255, 0.08);
    box-shadow: 0 22px 55px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.09);
    padding: 18px 18px 16px 18px; overflow: hidden;
}
.chassis::before {
    content: ""; position: absolute; top: 0; left: 32px; right: 32px; height: 2px;
    background: linear-gradient(90deg, transparent, #00FFAB, #38BDF8, #A78BFA, transparent);
}
.hdr { display: flex; align-items: center; justify-content: space-between; padding-bottom: 13px; margin-bottom: 13px; border-bottom: 1px solid rgba(255,255,255,0.07); }
.hdr-left { display: flex; align-items: center; gap: 12px; min-width: 0; }
.hdr-icon { width: 44px; height: 44px; border-radius: 13px; object-fit: cover; border: 1.5px solid rgba(0, 255, 171, 0.40); box-shadow: 0 0 18px rgba(0, 255, 171, 0.18); }
.hdr-eyebrow { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 1.6px; text-transform: uppercase; color: #00FFAB; margin-bottom: 2px; }
.hdr-title { font-family: 'Cinzel', serif; font-size: 20px; font-weight: 900; letter-spacing: 0.4px; color: #fff; line-height: 1.05; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hdr-pill { font-family: 'JetBrains Mono', monospace; font-size: 9.5px; font-weight: 700; letter-spacing: 1.2px; text-transform: uppercase; color: rgba(255,255,255,0.45); border: 1px solid rgba(255,255,255,0.09); background: rgba(255,255,255,0.03); padding: 4px 10px; border-radius: 999px; flex-shrink: 0; }

.plate-layer { position: absolute; inset: 0; z-index: 0; background-size: cover; background-position: center 30%; background-repeat: no-repeat; }
.plate-layer.hero { opacity: 0.68; }
.plate-layer.sub { opacity: 0.60; }
.plate-layer.row { opacity: 0.62; background-position: center 25%; }

.podium-hero { position: relative; border-radius: 17px; overflow: hidden; border: 1.5px solid rgba(0, 255, 171, 0.50); background: linear-gradient(135deg, rgba(0,255,171,0.12), rgba(7,16,28,0.92)); box-shadow: 0 10px 32px rgba(0, 255, 171, 0.12), inset 0 1px 0 rgba(255,255,255,0.12); margin-bottom: 9px; }
.hero-scrim { position: absolute; inset: 0; z-index: 1; background: linear-gradient(95deg, rgba(5,10,18,0.92) 0%, rgba(5,10,18,0.72) 55%, rgba(5,10,18,0.48) 100%); }
.hero-content { position: relative; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 14px 18px; }
.hero-left { display: flex; align-items: center; gap: 14px; min-width: 0; flex: 1; }
.hero-av-stage { position: relative; width: 64px; height: 64px; flex-shrink: 0; }
.hero-ring { width: 100%; height: 100%; border-radius: 50%; padding: 2.5px; background: conic-gradient(from 200deg, #00FFAB, #38BDF8, #A78BFA, #00FFAB); box-shadow: 0 0 22px rgba(0, 255, 171, 0.40); }
.hero-ring-in { width: 100%; height: 100%; border-radius: 50%; background: #050a12; padding: 2.5px; }
.hero-av { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; }
.hero-cbadge { position: absolute; bottom: -5px; right: -6px; width: 30px; height: 30px; object-fit: contain; filter: drop-shadow(0 2px 6px rgba(0,0,0,0.9)); }
.hero-meta { min-width: 0; flex: 1; }
.hero-eyebrow { display: flex; align-items: center; gap: 6px; font-family: 'JetBrains Mono', monospace; font-size: 10px; font-weight: 700; letter-spacing: 1.4px; color: #00FFAB; margin-bottom: 2px; }
.hero-rbadge { width: 20px; height: 20px; object-fit: cover; mix-blend-mode: screen; filter: brightness(1.2); border-radius: 4px; }
.hero-name { font-family: 'Cinzel', serif; font-size: 20px; font-weight: 900; color: #ffffff; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 2px 12px rgba(0,0,0,0.9); }
.hero-pills { display: flex; align-items: center; gap: 6px; margin-top: 5px; flex-wrap: wrap; }
.hero-pill { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 0.7px; text-transform: uppercase; padding: 2px 8px; border-radius: 999px; color: var(--tc); background: color-mix(in srgb, var(--tc) 16%, rgba(5,10,18,0.85)); border: 1px solid color-mix(in srgb, var(--tc) 42%, transparent); }
.hero-deg { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 0.7px; padding: 2px 7px; border-radius: 6px; color: #fca5a5; background: rgba(239, 68, 68, 0.16); border: 1px solid rgba(248, 113, 113, 0.35); }
.hero-right { text-align: right; flex-shrink: 0; }
.hero-lvl-tag { font-family: 'JetBrains Mono', monospace; font-size: 8.5px; letter-spacing: 1.4px; color: rgba(255,255,255,0.55); }
.hero-lvl { font-family: 'Cinzel', serif; font-size: 26px; font-weight: 900; color: #00FFAB; line-height: 1; text-shadow: 0 0 18px rgba(0,255,171,0.45); }
.hero-xp { font-family: 'JetBrains Mono', monospace; font-size: 11px; font-weight: 700; color: #e2e8f0; margin-top: 2px; }
.hero-xp span { color: rgba(255,255,255,0.45); font-size: 9.5px; }

.podium-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; margin-bottom: 10px; }
.podium-sub { position: relative; border-radius: 15px; overflow: hidden; border: 1px solid color-mix(in srgb, var(--ac) 35%, transparent); background: rgba(10, 16, 28, 0.85); }
.sub-scrim { position: absolute; inset: 0; z-index: 1; background: linear-gradient(135deg, rgba(6,11,20,0.88) 0%, rgba(6,11,20,0.56) 62%, rgba(6,11,20,0.78) 100%); }
.sub-content { position: relative; z-index: 2; padding: 11px 13px; display: flex; flex-direction: column; gap: 8px; }
.sub-top { display: flex; align-items: center; justify-content: space-between; }
.sub-tag { font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: 700; letter-spacing: 1px; color: var(--ac); }
.sub-rank-ico { width: 22px; height: 22px; object-fit: cover; mix-blend-mode: screen; filter: brightness(1.2); border-radius: 4px; }
.sub-mid { display: flex; align-items: center; gap: 10px; min-width: 0; }
.sub-av-wrap { position: relative; width: 44px; height: 44px; flex-shrink: 0; }
.sub-av { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; border: 2px solid color-mix(in srgb, var(--ac) 65%, transparent); }
.sub-badge { position: absolute; bottom: -4px; right: -5px; width: 22px; height: 22px; object-fit: contain; filter: drop-shadow(0 2px 5px rgba(0,0,0,0.9)); }
.sub-info { min-width: 0; flex: 1; }
.sub-name { font-size: 14.5px; font-weight: 800; color: #ffffff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 1px 6px rgba(0,0,0,0.95); }
.sub-pills { display: flex; align-items: center; gap: 4px; margin-top: 2px; flex-wrap: wrap; }
.sub-title { display: inline-block; font-family: 'JetBrains Mono', monospace; font-size: 8.5px; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase; padding: 1.5px 6px; border-radius: 6px; color: var(--tc); background: color-mix(in srgb, var(--tc) 15%, rgba(5,10,18,0.88)); border: 1px solid color-mix(in srgb, var(--tc) 35%, transparent); }
.sub-deg { display: inline-block; font-family: 'JetBrains Mono', monospace; font-size: 8.5px; font-weight: 700; padding: 1.5px 5px; border-radius: 6px; color: #fca5a5; background: rgba(239,68,68,0.16); border: 1px solid rgba(248,113,113,0.34); }
.sub-bottom { display: flex; flex-direction: column; gap: 4px; }
.sub-stats { display: flex; align-items: baseline; justify-content: space-between; font-family: 'JetBrains Mono', monospace; }
.sub-lvl { font-size: 11px; font-weight: 700; color: var(--ac); }
.sub-xp { font-size: 10px; color: rgba(255,255,255,0.75); font-weight: 600; }
.mini-track { height: 4px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; }
.mini-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--ac), #fff); opacity: 0.9; }

.rows-list { display: flex; flex-direction: column; gap: 6px; }
.lb-row { position: relative; border-radius: 12px; overflow: hidden; background: rgba(255,255,255,0.028); border: 1px solid rgba(255,255,255,0.06); }
.lb-row.is-unranked { opacity: 0.86; border-color: rgba(255,255,255,0.04); }
.lb-row.is-redacted { border-color: rgba(255,64,64,0.48); background: linear-gradient(140deg, rgba(90,10,10,0.45), rgba(30,6,6,0.85)); }
.lb-row.is-redacted .row-name { color: #fca5a5; }
.lb-row.is-redacted .row-av { filter: grayscale(1) contrast(1.1); border-color: rgba(255,80,80,0.45); }
.row-scrim { position: absolute; inset: 0; z-index: 1; background: linear-gradient(90deg, rgba(7,12,22,0.92) 0%, rgba(7,12,22,0.68) 46%, rgba(7,12,22,0.34) 76%, rgba(7,12,22,0.78) 100%); }
.row-inner { position: relative; z-index: 2; display: flex; align-items: center; gap: 10px; padding: 8px 12px; }
.row-rank { display: flex; align-items: center; gap: 5px; width: 54px; flex-shrink: 0; }
.row-rbadge { width: 26px; height: 26px; object-fit: cover; mix-blend-mode: screen; filter: brightness(1.15); border-radius: 5px; }
.row-num { font-family: 'JetBrains Mono', monospace; font-size: 11.5px; font-weight: 700; color: rgba(255,255,255,0.58); }
.row-av { width: 34px; height: 34px; border-radius: 50%; object-fit: cover; border: 1.5px solid rgba(255,255,255,0.12); flex-shrink: 0; }
.row-user { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.row-name-line { display: flex; align-items: center; gap: 5px; min-width: 0; }
.row-name { font-size: 13px; font-weight: 700; color: #f8fafc; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 1px 4px rgba(0,0,0,0.9); }
.row-cbadge { width: 17px; height: 17px; object-fit: contain; flex-shrink: 0; }
.row-title { font-family: 'JetBrains Mono', monospace; font-size: 8px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; padding: 1px 5px; border-radius: 5px; flex-shrink: 0; color: var(--tc); background: color-mix(in srgb, var(--tc) 14%, rgba(5,10,18,0.8)); border: 1px solid color-mix(in srgb, var(--tc) 32%, transparent); }
.row-deg { font-family: 'JetBrains Mono', monospace; font-size: 8px; font-weight: 700; padding: 1px 5px; border-radius: 5px; flex-shrink: 0; color: #fca5a5; background: rgba(239,68,68,0.14); border: 1px solid rgba(248,113,113,0.3); }
.row-bar-wrap { width: 100%; }
.row-bar { height: 3px; border-radius: 999px; background: rgba(255,255,255,0.06); overflow: hidden; max-width: 200px; }
.row-bar-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #38BDF8, #A78BFA); opacity: 0.75; }
.row-metrics { text-align: right; flex-shrink: 0; font-family: 'JetBrains Mono', monospace; }
.row-lvl { font-size: 11px; font-weight: 700; color: #e2e8f0; }
.row-xp { font-size: 9.5px; color: rgba(255,255,255,0.52); margin-top: 1px; }

.ftr { margin-top: 11px; padding-top: 9px; border-top: 1px solid rgba(255,255,255,0.06); display: flex; align-items: center; justify-content: space-between; font-family: 'JetBrains Mono', monospace; font-size: 9px; color: rgba(255,255,255,0.34); letter-spacing: 1px; }
</style>
</head>
<body>
<div class="grid-bg"></div>
<div class="chassis">
    <div class="hdr">
        <div class="hdr-left">
            <img class="hdr-icon" src="${guildIconUrl}" alt="">
            <div>
                <div class="hdr-eyebrow">SERVER STANDINGS · TOP ${entries.length}</div>
                <div class="hdr-title">${escapeHtml(guildName)}</div>
            </div>
        </div>
        <div class="hdr-pill">XP LEADERBOARD</div>
    </div>

    ${heroHtml}

    ${(second || third) ? `<div class="podium-grid">
        ${second ? renderPodiumSub(second, 2) : ''}
        ${third ? renderPodiumSub(third, 3) : ''}
    </div>` : ''}

    ${rest.length > 0 ? `<div class="rows-list">${restRowsHtml}</div>` : ''}

    <div class="ftr">
        <span>PUTASLATOR // RANKINGS</span>
        <span>MONARCH: ${escapeHtml(first?.username || '-')}</span>
    </div>
</div>
</body>
</html>`;

    let page = null;
    try {
        page = await BrowserManager.getNewPage();
        await page.setViewport({ width: 620, height: 100, deviceScaleFactor: 2 });
        await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: LEADERBOARD_SETCONTENT_TIMEOUT_MS });
        await page.waitForSelector('.chassis', { timeout: 1500 });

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
            new Promise((resolve) => setTimeout(resolve, LEADERBOARD_ASSET_WAIT_MS))
        ]);

        const buf = await page.screenshot({ type: 'png', fullPage: true });
        console.log('[Leaderboard] Generated Sovereign Podium v4 PNG');
        return buf;
    } catch (error) {
        console.error('[Leaderboard] Error:', error);
        throw error;
    } finally {
        if (page) { try { if (!page.isClosed()) await page.close(); } catch (e) { } }
    }
}

async function closeBrowser() { await BrowserManager.closeBrowser(); }
module.exports = { generateLeaderboardCard, closeBrowser, getOptimizedPlateBackdrop };
