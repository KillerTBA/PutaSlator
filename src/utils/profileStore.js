/**
 * 👤 Profile Store - User progression & stats tracking
 * 
 * Tracks: XP, Level, Messages, Voice Time, Daily Streaks
 * Anti-spam: Cooldowns on XP gain
 * Weekend bonus: 2x XP on Saturday & Sunday
 * Degenerado bonus: 3.0x–9.8x based on prestige level
 * XP Events: One-time overrides (e.g. 4x event) that pause the weekend multiplier
 */

const { createStore } = require('./dataStore');
const degeneradoStore = require('./degeneradoStore');

// Profile data store
const profiles = createStore('profiles', 2000); // 2s debounce

// Cooldown tracking (in-memory only)
const cooldowns = new Map(); // `${guildId}-${userId}-${type}` -> timestamp

// ==========================================
// 🎉 XP EVENT STATE (persisted via dataStore)
// ==========================================
const xpEventStore = createStore('xp-event', 500);

let xpEvent = {
    active: false,
    multiplier: 2,
    label: 'XP EVENT',
    expiresAt: null,     // timestamp — null means no active event
    timer: null          // auto-expire timer handle (not persisted)
};

// Restore XP event from disk on startup
(function restoreXpEvent() {
    const saved = xpEventStore.get('current');
    if (!saved || !saved.active) return;

    const remaining = saved.expiresAt - Date.now();
    if (remaining <= 0) {
        // Event already expired while bot was down
        xpEventStore.delete('current');
        console.log('[XP Event] Previously saved event already expired. Cleared.');
        return;
    }

    // Restore the event state
    xpEvent.active = true;
    xpEvent.multiplier = saved.multiplier;
    xpEvent.label = saved.label;
    xpEvent.expiresAt = saved.expiresAt;

    // Set new timer for remaining duration
    xpEvent.timer = setTimeout(() => {
        deactivateXpEvent();
        console.log('[XP Event] Restored event expired. Weekend 2x resumed if applicable.');
    }, remaining);

    console.log(`[XP Event] Restored "${saved.label}" (${saved.multiplier}x) from disk. ${Math.round(remaining / 3600000)}h remaining.`);
})();

/**
 * Activate a one-time XP event that overrides the weekend multiplier.
 * Expires automatically at end of today (midnight local time) or after duration.
 * @param {number} [multiplier=2] - The XP multiplier for the event (2–10)
 * @param {string} [label='XP EVENT'] - Display label
 * @param {number|null} [durationHours=null] - Duration in hours. If null, expires at midnight.
 */
function activateXpEvent(multiplier = 2, label = 'XP EVENT', durationHours = null) {
    // Clear any existing timer
    if (xpEvent.timer) {
        clearTimeout(xpEvent.timer);
        xpEvent.timer = null;
    }

    const now = new Date();
    let durationMs;
    let expiresAt;

    if (durationHours && durationHours > 0) {
        durationMs = durationHours * 60 * 60 * 1000;
        expiresAt = now.getTime() + durationMs;
    } else {
        // Calculate ms until midnight tonight (local time)
        const midnight = new Date(now);
        midnight.setHours(23, 59, 59, 999);
        durationMs = midnight.getTime() - now.getTime();
        expiresAt = midnight.getTime();
    }

    xpEvent.active = true;
    xpEvent.multiplier = multiplier;
    xpEvent.label = label;
    xpEvent.expiresAt = expiresAt;

    // Persist to disk so it survives restarts
    xpEventStore.set('current', {
        active: true,
        multiplier,
        label,
        expiresAt
    });

    // Auto-deactivate at midnight or after duration
    xpEvent.timer = setTimeout(() => {
        deactivateXpEvent();
        console.log('[XP Event] Event expired. Weekend 2x resumed if applicable.');
    }, durationMs);

    console.log(`[XP Event] ${label} (${multiplier}x) activated. Expires at ${new Date(expiresAt).toLocaleTimeString()}.`);
    return xpEvent;
}

/**
 * Deactivate the active XP event and restore normal multiplier logic.
 */
function deactivateXpEvent() {
    if (xpEvent.timer) {
        clearTimeout(xpEvent.timer);
        xpEvent.timer = null;
    }
    xpEvent.active = false;
    xpEvent.expiresAt = null;

    // Clear from disk
    xpEventStore.delete('current');

    console.log('[XP Event] Event deactivated. Normal multipliers restored.');
}

/**
 * Get current XP event state (safe copy, no timer handle).
 */
function getXpEventState() {
    return {
        active: xpEvent.active,
        multiplier: xpEvent.multiplier,
        label: xpEvent.label,
        expiresAt: xpEvent.expiresAt
    };
}

function isWeekend() {
    const day = new Date().getDay();
    return day === 0 || day === 6;
}

/**
 * Returns the base XP multiplier for the current time.
 * - Active event overrides weekend 2x (does NOT stack with it)
 * - Weekend 2x resumes when event ends
 */
function getXpMultiplier() {
    if (xpEvent.active) return xpEvent.multiplier; // Event overrides weekend
    return isWeekend() ? 2 : 1;
}

// XP Configuration
const XP_CONFIG = {
    message: { min: 2, max: 2, cooldown: 60000 },
    voice: { perMinute: 2 },
    command: { amount: 3, cooldown: 30000 },
    daily: { base: 50, streakBonus: 10, maxStreak: 365 }
};

function xpForLevel(level) {
    return Math.floor(100 * Math.pow(level, 1.5));
}

function levelFromXp(xp) {
    let level = 1;
    while (xpForLevel(level + 1) <= xp) {
        level++;
    }
    return level;
}

function getKey(guildId, userId) {
    return `${guildId}-${userId}`;
}

function getProfile(guildId, userId) {
    const key = getKey(guildId, userId);
    return profiles.getOrDefault(key, {
        userId,
        guildId,
        xp: 0,
        level: 1,
        messages: 0,
        voiceMinutes: 0,
        commandsUsed: 0,
        dailyStreak: 0,
        lastDaily: null,
        lastVoiceUpdate: null,
        joinedAt: Date.now()
    });
}

function saveProfile(guildId, userId, profile) {
    const key = getKey(guildId, userId);
    profiles.set(key, profile);
}

function isOnCooldown(guildId, userId, type) {
    const key = `${guildId}-${userId}-${type}`;
    const lastTime = cooldowns.get(key);
    if (!lastTime) return false;
    const cooldownMs = XP_CONFIG[type]?.cooldown || 0;
    return Date.now() - lastTime < cooldownMs;
}

function setCooldown(guildId, userId, type) {
    const key = `${guildId}-${userId}-${type}`;
    cooldowns.set(key, Date.now());
}

/**
 * Add XP to user and check for level up.
 * Applies weekend/event multiplier + degenerado multiplier stacked.
 */
function addXp(guildId, userId, amount, type = null) {
    if (type && isOnCooldown(guildId, userId, type)) {
        return null;
    }

    const profile = getProfile(guildId, userId);
    const oldLevel = profile.level;

    // Weekend/event multiplier (mutually exclusive — event overrides weekend)
    const weekendMult = getXpMultiplier();

    // Degenerado multiplier (replaces base 1x, stacks with weekend/event)
    const degData    = degeneradoStore.getData(userId);
    const degMult    = degeneradoStore.getMultiplier(degData.level);

    // If degenerado, use degMult instead of 1x (weekend/event still stacks)
    const baseMult   = degData.level > 0 ? degMult : 1;
    const multiplier = parseFloat((baseMult * weekendMult).toFixed(2));

    const finalAmount = Math.round(amount * multiplier);

    profile.xp   += finalAmount;
    profile.level = levelFromXp(profile.xp);

    saveProfile(guildId, userId, profile);

    if (type) {
        setCooldown(guildId, userId, type);
    }

    // ── Auto-Ascend check ──
    let autoAscended = null;
    if (profile.level >= 100 && degeneradoStore.getAutoAscend(userId)) {
        const ascResult = degeneradoStore.ascend(userId, profile.level);
        if (ascResult.ok) {
            // Reset XP in this server — same as manual ascend
            saveProfile(guildId, userId, {
                userId,
                guildId,
                xp:            0,
                level:         1,
                messages:      profile.messages,
                voiceMinutes:  profile.voiceMinutes,
                commandsUsed:  profile.commandsUsed,
                dailyStreak:   profile.dailyStreak,
                lastDaily:     profile.lastDaily,
                lastVoiceUpdate: profile.lastVoiceUpdate,
                joinedAt:      profile.joinedAt,
            });
            autoAscended = ascResult;
        }
    }

    return {
        added: finalAmount,
        leveledUp: profile.level > oldLevel,
        newLevel: autoAscended ? 1 : profile.level,
        totalXp: autoAscended ? 0 : profile.xp,
        multiplier,
        weekendMult,
        degMult: degData.level > 0 ? degMult : null,
        eventActive: xpEvent.active,
        eventLabel: xpEvent.active ? xpEvent.label : null,
        autoAscended,
    };
}

/**
 * Add exact amount of XP without any multipliers (no weekend, no event, no degenerado).
 */
function addRawXp(guildId, userId, amount) {
    const profile = getProfile(guildId, userId);
    const oldLevel = profile.level;

    profile.xp += amount;
    profile.level = levelFromXp(profile.xp);

    saveProfile(guildId, userId, profile);

    return {
        added: amount,
        leveledUp: profile.level > oldLevel,
        newLevel: profile.level,
        totalXp: profile.xp
    };
}

function trackMessage(guildId, userId) {
    const profile = getProfile(guildId, userId);
    profile.messages++;
    saveProfile(guildId, userId, profile);

    if (isOnCooldown(guildId, userId, 'message')) {
        return null;
    }

    const xp = Math.floor(Math.random() * (XP_CONFIG.message.max - XP_CONFIG.message.min + 1)) + XP_CONFIG.message.min;
    return addXp(guildId, userId, xp, 'message');
}

function trackVoiceMinute(guildId, userId) {
    return trackVoiceMinutes(guildId, userId, 1);
}

function trackVoiceMinutes(guildId, userId, minutes = 1) {
    const roundedMinutes = Math.max(1, Math.floor(Number(minutes) || 1));

    const profile = getProfile(guildId, userId);
    profile.voiceMinutes += roundedMinutes;
    profile.lastVoiceUpdate = Date.now();
    saveProfile(guildId, userId, profile);

    const voiceXp = XP_CONFIG.voice.perMinute * roundedMinutes;
    return addXp(guildId, userId, voiceXp);
}

function trackCommand(guildId, userId) {
    const profile = getProfile(guildId, userId);
    profile.commandsUsed++;
    saveProfile(guildId, userId, profile);
    return addXp(guildId, userId, XP_CONFIG.command.amount, 'command');
}

function claimDaily(guildId, userId) {
    const profile = getProfile(guildId, userId);
    const now = Date.now();
    const oneDayMs  = 24 * 60 * 60 * 1000;
    const twoDaysMs = 2 * oneDayMs;

    if (profile.lastDaily) {
        const timeSince = now - profile.lastDaily;
        if (timeSince < oneDayMs) {
            const hoursLeft = Math.ceil((oneDayMs - timeSince) / (60 * 60 * 1000));
            return { success: false, hoursLeft };
        }
        if (timeSince > twoDaysMs) {
            profile.dailyStreak = 0;
        }
    }

    profile.dailyStreak = Math.min(profile.dailyStreak + 1, XP_CONFIG.daily.maxStreak);
    profile.lastDaily = now;
    const oldLevel = profile.level;
    saveProfile(guildId, userId, profile);

    const streakMultiplier = 1 + (profile.dailyStreak - 1) * (XP_CONFIG.daily.streakBonus / 100);
    const xpGained = Math.floor(XP_CONFIG.daily.base * streakMultiplier);

    const result = addXp(guildId, userId, xpGained);

    return {
        success: true,
        xp: result?.added ?? xpGained,
        baseXp: xpGained,
        multiplier: result?.multiplier ?? 1,
        weekendMult: result?.weekendMult ?? 1,
        degMult: result?.degMult ?? null,
        eventActive: result?.eventActive || false,
        eventLabel: result?.eventLabel || null,
        oldLevel,
        streak: profile.dailyStreak,
        leveledUp: result?.leveledUp || false,
        newLevel: result?.newLevel || profile.level,
        totalXp: result?.totalXp ?? profile.xp,
        autoAscended: result?.autoAscended || null
    };
}

function getLeaderboard(guildId, limit = 10) {
    const guildProfiles = [];
    profiles.forEach((profile) => {
        if (profile.guildId === guildId) {
            guildProfiles.push(profile);
        }
    });
    return guildProfiles.sort((a, b) => b.xp - a.xp).slice(0, limit);
}

function getGlobalProfile(userId) {
    const globalProfile = {
        userId,
        guildId: 'global',
        xp: 0, level: 1, messages: 0, voiceMinutes: 0,
        commandsUsed: 0, dailyStreak: 0, joinedAt: Date.now()
    };
    let foundAny = false;
    profiles.forEach((profile) => {
        if (profile.userId === userId) {
            foundAny = true;
            globalProfile.xp           += profile.xp;
            globalProfile.messages     += profile.messages;
            globalProfile.voiceMinutes += profile.voiceMinutes;
            globalProfile.commandsUsed += profile.commandsUsed;
            if (profile.dailyStreak > globalProfile.dailyStreak) globalProfile.dailyStreak = profile.dailyStreak;
            if (profile.joinedAt < globalProfile.joinedAt) globalProfile.joinedAt = profile.joinedAt;
        }
    });
    if (!foundAny) return getProfile('global', userId);
    globalProfile.level = levelFromXp(globalProfile.xp);
    return globalProfile;
}

function getGlobalLeaderboard(limit = 10) {
    const map = new Map();
    profiles.forEach((profile) => {
        if (!map.has(profile.userId)) {
            map.set(profile.userId, {
                userId: profile.userId, guildId: 'global',
                xp: 0, level: 1, messages: 0, voiceMinutes: 0,
                commandsUsed: 0, dailyStreak: 0
            });
        }
        const g = map.get(profile.userId);
        g.xp           += profile.xp;
        g.messages     += profile.messages;
        g.voiceMinutes += profile.voiceMinutes;
        g.commandsUsed += profile.commandsUsed;
        if (profile.dailyStreak > g.dailyStreak) g.dailyStreak = profile.dailyStreak;
    });
    const arr = Array.from(map.values());
    arr.forEach(p => { p.level = levelFromXp(p.xp); });
    return arr.sort((a, b) => b.xp - a.xp).slice(0, limit);
}

function getRankPosition(guildId, userId, isGlobal = false) {
    const board = isGlobal
        ? getGlobalLeaderboard(Number.MAX_SAFE_INTEGER)
        : getLeaderboard(guildId, Number.MAX_SAFE_INTEGER);
    const index = board.findIndex(p => p.userId === userId);
    return index >= 0 ? index + 1 : null;
}

function formatVoiceTime(minutes) {
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    const mins  = minutes % 60;
    if (hours < 24) return `${hours}h ${mins}m`;
    const days  = Math.floor(hours / 24);
    return `${days}d ${Math.floor(hours % 24)}h`;
}

module.exports = {
    getProfile, saveProfile, addXp, addRawXp,
    trackMessage, trackVoiceMinute, trackVoiceMinutes, trackCommand,
    claimDaily, getLeaderboard, getGlobalProfile, getGlobalLeaderboard,
    getRankPosition, xpForLevel, levelFromXp, formatVoiceTime,
    isWeekend, getXpMultiplier, XP_CONFIG,
    // XP Event controls
    activateXpEvent, deactivateXpEvent, getXpEventState
};
