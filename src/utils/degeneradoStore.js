/**
 * 🔥 Degenerado Store — Prestige system for PutaSlator
 * Tracks per-user degenerado level, multiplier, tiers, and ascension history.
 */
const { createStore } = require('./dataStore');

const store = createStore('degenerado', 1000);

const MAX_LEVEL        = 69;
const REQUIRED_LEVEL   = 100;
const BASE_MULTIPLIER  = 3.0;
const MULTIPLIER_STEP  = 0.1;

const DEG_TIERS = [
    { id: 'apex',        min: 69, max: 69, name: 'Apex Degenerado', shortName: 'APEX',        color: '#fbbf24', secondary: '#ff2e63', badge: '💀', desc: 'Peak corruption — maximum 9.8x permanent multiplier.' },
    { id: 'abyssal',     min: 60, max: 68, name: 'Abyssal',         shortName: 'ABYSSAL',     color: '#ef4444', secondary: '#f43f5e', badge: '💀', desc: 'Deep crimson overdrive approaching the final threshold.' },
    { id: 'hellbound',   min: 40, max: 59, name: 'Hellbound',       shortName: 'HELLBOUND',   color: '#f97316', secondary: '#ef4444', badge: '🔥', desc: 'Relentless flame — massive permanent XP scaling.' },
    { id: 'overcharged', min: 20, max: 39, name: 'Overcharged',     shortName: 'OVERCHARGED', color: '#06b6d4', secondary: '#a855f7', badge: '⚡', desc: 'Arc voltage surges through every action.' },
    { id: 'corrupted',   min: 10, max: 19, name: 'Corrupted',       shortName: 'CORRUPTED',   color: '#a855f7', secondary: '#ec4899', badge: '🌀', desc: 'Double-digit prestige — leaving mortals behind.' },
    { id: 'initiate',    min: 1,  max: 9,  name: 'Initiate',        shortName: 'INITIATE',    color: '#f43f5e', secondary: '#fb7185', badge: '🔱', desc: 'First sacrifice complete — 3.0x+ permanent XP unlocked.' },
    { id: 'uncorrupted', min: 0,  max: 0,  name: 'Uncorrupted',     shortName: 'MORTAL',      color: '#64748b', secondary: '#94a3b8', badge: '🕊️', desc: 'Reach Lv. 100 in this server to awaken Degenerado I.' },
];

// Flush to disk on shutdown — dataStore's saveAll() doesn't know about this store
function flushOnExit() { store.save(); }
process.on('SIGINT',  flushOnExit);
process.on('SIGTERM', flushOnExit);
process.on('exit',    flushOnExit);

/**
 * Convert number to Roman numerals (1–69)
 */
function toRoman(n) {
    const vals = [[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']];
    let result = '';
    for (const [v, s] of vals) { while (n >= v) { result += s; n -= v; } }
    return result;
}

/**
 * Get XP multiplier for a degenerado level (0 = not degenerated)
 */
function getMultiplier(degLevel) {
    if (!degLevel || degLevel <= 0) return 1.0;
    return parseFloat((BASE_MULTIPLIER + (degLevel - 1) * MULTIPLIER_STEP).toFixed(2));
}

/**
 * Get display title for a degenerado level
 */
function getTitle(degLevel) {
    if (!degLevel || degLevel <= 0) return null;
    return `Degenerado ${toRoman(degLevel)}`;
}

/**
 * Get prestige bracket metadata for a degenerado level
 */
function getTierMeta(degLevel) {
    const lvl = Math.max(0, Number(degLevel) || 0);
    return DEG_TIERS.find(t => lvl >= t.min && lvl <= t.max) || DEG_TIERS[DEG_TIERS.length - 1];
}

/**
 * Get next bracket milestone above current degenerado level
 */
function getNextTierMeta(degLevel) {
    const lvl = Math.max(0, Number(degLevel) || 0);
    if (lvl >= MAX_LEVEL) return { nextBracket: null, levelsRemaining: 0 };
    const upcoming = [...DEG_TIERS].reverse().find(t => t.min > lvl);
    if (!upcoming) return { nextBracket: null, levelsRemaining: 0 };
    return { nextBracket: upcoming, levelsRemaining: upcoming.min - lvl };
}

/**
 * Get badge emoji string for rank display
 */
function getBadge(degLevel) {
    if (!degLevel || degLevel <= 0) return '';
    return getTierMeta(degLevel).badge;
}

/**
 * Get user's degenerado data (or default)
 */
function getData(userId) {
    return store.get(String(userId)) || { level: 0, ascendedAt: null, totalAscensions: 0, autoAscend: false };
}

/**
 * Get ranked degenerado entries sorted by level DESC, earliest ascendedAt ASC
 */
function getLeaderboard(limit = 50) {
    const entries = [];
    for (const [userId, data] of store.entries()) {
        if (data && Number(data.level) > 0) {
            entries.push({
                userId: String(userId),
                level: Number(data.level),
                ascendedAt: data.ascendedAt || null,
                totalAscensions: Number(data.totalAscensions) || Number(data.level),
                autoAscend: !!data.autoAscend,
            });
        }
    }
    entries.sort((a, b) => {
        if (b.level !== a.level) return b.level - a.level;
        const ta = a.ascendedAt ? Date.parse(a.ascendedAt) : Number.MAX_SAFE_INTEGER;
        const tb = b.ascendedAt ? Date.parse(b.ascendedAt) : Number.MAX_SAFE_INTEGER;
        return ta - tb;
    });
    return entries.slice(0, limit);
}

/**
 * Toggle auto-ascend for a user. Returns the new state.
 */
function setAutoAscend(userId, enabled) {
    const id = String(userId);
    const data = getData(id);
    data.autoAscend = !!enabled;
    store.set(id, data);
    return data.autoAscend;
}

/**
 * Check if a user has auto-ascend enabled.
 */
function getAutoAscend(userId) {
    const data = getData(String(userId));
    return !!data.autoAscend;
}

/**
 * Attempt to ascend a user. Returns result object.
 */
function ascend(userId, currentLevel) {
    const id = String(userId);

    if (currentLevel < REQUIRED_LEVEL) {
        return { ok: false, reason: 'level_too_low', required: REQUIRED_LEVEL, current: currentLevel };
    }

    const data = getData(id);

    if (data.level >= MAX_LEVEL) {
        return { ok: false, reason: 'max_level', level: data.level };
    }

    const prevDegLevel = data.level || 0;
    const newLevel = prevDegLevel + 1;
    const newData = {
        ...data,
        level: newLevel,
        ascendedAt: new Date().toISOString(),
        totalAscensions: (data.totalAscensions || 0) + 1,
    };

    store.set(id, newData);

    return {
        ok: true,
        prevDegLevel,
        newDegLevel: newLevel,
        title: getTitle(newLevel),
        multiplier: getMultiplier(newLevel),
        badge: getBadge(newLevel),
        tier: getTierMeta(newLevel),
    };
}

module.exports = {
    getData,
    ascend,
    getMultiplier,
    getTitle,
    getBadge,
    getTierMeta,
    getNextTierMeta,
    getLeaderboard,
    toRoman,
    setAutoAscend,
    getAutoAscend,
    DEG_TIERS,
    MAX_LEVEL,
    REQUIRED_LEVEL,
    BASE_MULTIPLIER,
    MULTIPLIER_STEP,
};
