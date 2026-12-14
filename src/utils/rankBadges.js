/**
 * 🏅 Rank & Tier Badge System
 * 
 * Two separate badge systems:
 * - TIER badges (5 tiers based on level) → used on /profile cards
 * - RANK badges (leaderboard positions 1-8) → used on /leaderboard cards
 * - Below rank 8 gets the trash badge
 */

const path = require('path');
const fs = require('fs');
const sharp = require('sharp');

// Caches
let tierBadgeCache = {};
let rankBadgeCache = {};
const BLACK_KEY_THRESHOLD = 34;

function isNearBlack(data, pixelIndex, threshold = BLACK_KEY_THRESHOLD) {
    const offset = pixelIndex * 4;
    return data[offset] <= threshold
        && data[offset + 1] <= threshold
        && data[offset + 2] <= threshold
        && data[offset + 3] > 0;
}

/**
 * Removes border-connected near-black background pixels.
 * Preserves dark details that are not connected to image borders.
 */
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

async function loadBadgeBase64WithTransparency(filePath) {
    const { data, info } = await sharp(filePath, { failOnError: false })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

    removeBorderBlackToTransparent(data, info.width, info.height, BLACK_KEY_THRESHOLD);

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

// ═══════════════════════════════════════════
// TIER SYSTEM (for /profile, based on level)
// ═══════════════════════════════════════════

const TIERS = [
    { tier: 5, name: 'ARCHITECT', emoji: '🌟', color: '#FF6B6B', minLevel: 80, file: 'tier_5.png' },
    { tier: 4, name: 'UNICORN', emoji: '👑', color: '#FFD93D', minLevel: 60, file: 'tier_4.png' },
    { tier: 3, name: 'VALIDATOR', emoji: '💎', color: '#6BCB77', minLevel: 40, file: 'tier_3.png' },
    { tier: 2, name: 'CREATOR', emoji: '🔮', color: '#4D96FF', minLevel: 20, file: 'tier_2.png' },
    { tier: 1, name: 'CONSUMER', emoji: '🎖️', color: '#8B5CF6', minLevel: 1, file: 'tier_1.png' },
];

/**
 * Get tier info based on player level (for /profile)
 * @param {number} level
 * @returns {{ tier: number, name: string, emoji: string, color: string, file: string }}
 */
function getTierInfo(level) {
    for (const t of TIERS) {
        if (level >= t.minLevel) return { ...t };
    }
    return { ...TIERS[TIERS.length - 1] }; // Default to tier 1
}

/**
 * Get tier badge image as base64
 * @param {number} tierNumber - 1-5
 * @returns {string|null} base64 string
 */
async function getTierBadgeBase64(tierNumber) {
    const cacheKey = `tier_${tierNumber}`;
    if (tierBadgeCache[cacheKey]) return tierBadgeCache[cacheKey];

    const badgePath = path.join(__dirname, `../../assets/tier_badges/tier_${tierNumber}.png`);
    tierBadgeCache[cacheKey] = (async () => {
        try {
            if (fs.existsSync(badgePath)) {
                return await loadBadgeBase64WithTransparency(badgePath);
            }
        } catch (e) {
            console.log(`[RankBadges] Tier badge ${tierNumber} not found`);
        }
        return null;
    })();
    return tierBadgeCache[cacheKey];
}

// ═══════════════════════════════════════════
// RANK SYSTEM (for /leaderboard, position-based)
// ═══════════════════════════════════════════

const RANKS = [
    { rank: 1, name: 'MONARCH', color: '#00FF41', file: 'rank_1.png' },
    { rank: 2, name: 'RANK 2', color: '#FF6B6B', file: 'rank_2.png' },
    { rank: 3, name: 'RANK 3', color: '#FFD93D', file: 'rank_3.png' },
    { rank: 4, name: 'RANK 4', color: '#6BCB77', file: 'rank_4.png' },
    { rank: 5, name: 'RANK 5', color: '#4D96FF', file: 'rank_5.png' },
    { rank: 6, name: 'RANK 6', color: '#FFB830', file: 'rank_6.png' },
    { rank: 7, name: 'RANK 7', color: '#C0C0C0', file: 'rank_7.png' },
    { rank: 8, name: 'RANK 8', color: '#CD7F32', file: 'rank_8.png' },
];

/**
 * Get rank info based on leaderboard position
 * @param {number} position - 1-based leaderboard position
 * @returns {{ rank: number, name: string, color: string, file: string, isUnranked: boolean }}
 */
function getRankInfo(position) {
    const found = RANKS.find(r => r.rank === position);
    if (found) return { ...found, isUnranked: false };
    // Below rank 8 = trash
    return { rank: position, name: 'UNRANKED', color: '#444444', file: 'rank_unranked.png', isUnranked: true };
}

/**
 * Get rank badge image as base64
 * @param {number|string} rankNumberOrFile - rank number (1-8) or 'unranked'
 * @returns {string|null} base64 string
 */
async function getRankBadgeBase64(rankNumberOrFile) {
    const filename = typeof rankNumberOrFile === 'number'
        ? (rankNumberOrFile <= 8 ? `rank_${rankNumberOrFile}.png` : 'rank_unranked.png')
        : 'rank_unranked.png';

    const cacheKey = filename;
    if (rankBadgeCache[cacheKey]) return rankBadgeCache[cacheKey];

    const badgePath = path.join(__dirname, `../../assets/rank_badges/${filename}`);
    rankBadgeCache[cacheKey] = (async () => {
        try {
            if (fs.existsSync(badgePath)) {
                return await loadBadgeBase64WithTransparency(badgePath);
            }
        } catch (e) {
            console.log(`[RankBadges] Rank badge ${filename} not found`);
        }
        return null;
    })();
    return rankBadgeCache[cacheKey];
}

module.exports = {
    // Tier system (level-based, for /profile)
    getTierInfo,
    getTierBadgeBase64,
    TIERS,

    // Rank system (position-based, for /leaderboard)
    getRankInfo,
    getRankBadgeBase64,
    RANKS
};
