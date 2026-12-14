const fs = require('fs');
const path = require('path');
const { EconomyRepository } = require('./economyRepository');
const { DEFAULT_PLATE, getPlateById, listPlates } = require('./namePlateRegistry');

const STARTING_CREDITS = 1000;
const VOICE_REWARD_EVERY_MINUTES = 10;
const VOICE_REWARD_CREDITS = 25;

const DAILY_STREAK_CAP = 7;
const DAILY_STREAK_GRACE_MS = 48 * 60 * 60 * 1000;
const LEGACY_PROFILES_PATH = path.join(__dirname, '../../data/profiles.json');

let legacyDailyByUser = null;

function nowIso() {
    return new Date().toISOString();
}

function clampStreak(value) {
    const streak = Math.floor(Number(value) || 0);
    if (!Number.isFinite(streak)) return 0;
    return Math.max(0, Math.min(DAILY_STREAK_CAP, streak));
}

function parseIsoMs(isoValue) {
    if (!isoValue || typeof isoValue !== 'string') return null;
    const parsed = Date.parse(isoValue);
    return Number.isFinite(parsed) ? parsed : null;
}

function loadLegacyDailyByUser() {
    if (legacyDailyByUser) return legacyDailyByUser;

    const byUser = new Map();
    try {
        if (!fs.existsSync(LEGACY_PROFILES_PATH)) {
            legacyDailyByUser = byUser;
            return byUser;
        }

        const raw = fs.readFileSync(LEGACY_PROFILES_PATH, 'utf8');
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) {
            legacyDailyByUser = byUser;
            return byUser;
        }

        for (const entry of parsed) {
            const profile = Array.isArray(entry) ? entry[1] : entry;
            if (!profile || typeof profile !== 'object') continue;

            const userId = profile.userId ? String(profile.userId) : null;
            if (!userId) continue;

            const streak = clampStreak(profile.dailyStreak);
            const lastDailyMsRaw = Number(profile.lastDaily);
            const lastDailyMs = Number.isFinite(lastDailyMsRaw) ? lastDailyMsRaw : null;

            if (streak <= 0 && !Number.isFinite(lastDailyMs)) continue;

            const existing = byUser.get(userId);
            if (!existing) {
                byUser.set(userId, { streak, lastDailyMs });
                continue;
            }

            const existingMs = Number.isFinite(existing.lastDailyMs) ? existing.lastDailyMs : null;
            if (Number.isFinite(lastDailyMs) && (!Number.isFinite(existingMs) || lastDailyMs > existingMs)) {
                byUser.set(userId, { streak, lastDailyMs });
                continue;
            }

            if (!Number.isFinite(existingMs) && streak > existing.streak) {
                byUser.set(userId, { streak, lastDailyMs });
            }
        }
    } catch {
        // Ignore migration read failures.
    }

    legacyDailyByUser = byUser;
    return byUser;
}

function getLegacyDailyRecord(userId) {
    return loadLegacyDailyByUser().get(String(userId)) || null;
}

function maybeApplyLegacyDaily(user) {
    if (!user || typeof user !== 'object') return false;

    const rawUserId = String(user.userId).includes('-') ? String(user.userId).split('-')[1] : String(user.userId);
    const legacy = getLegacyDailyRecord(rawUserId);
    if (!legacy) return false;

    if (!user.daily || typeof user.daily !== 'object') {
        user.daily = { streak: 0, lastClaimAt: null };
    }

    const legacyStreak = clampStreak(legacy.streak);
    const legacyMs = Number.isFinite(legacy.lastDailyMs) ? legacy.lastDailyMs : null;

    const currentStreak = clampStreak(user.daily.streak);
    const currentMs = parseIsoMs(user.daily.lastClaimAt);

    if (!Number.isFinite(currentMs) && Number.isFinite(legacyMs)) {
        user.daily.streak = legacyStreak;
        user.daily.lastClaimAt = new Date(legacyMs).toISOString();
        return true;
    }

    if (!Number.isFinite(currentMs) && legacyStreak > currentStreak) {
        user.daily.streak = legacyStreak;
        return true;
    }

    if (Number.isFinite(currentMs) && Number.isFinite(legacyMs)) {
        const withinGrace = Math.abs(currentMs - legacyMs) <= DAILY_STREAK_GRACE_MS;
        const looksReset = currentStreak <= 1 && legacyStreak > 1;

        if (withinGrace && looksReset) {
            const repairedStreak = currentMs > legacyMs
                ? Math.min(legacyStreak + 1, DAILY_STREAK_CAP)
                : legacyStreak;

            user.daily.streak = Math.max(currentStreak, repairedStreak);
            if (legacyMs > currentMs) {
                user.daily.lastClaimAt = new Date(legacyMs).toISOString();
            }
            return true;
        }
    }

    return false;
}

function createDefaultUser(userId) {
    const profile = {
        userId: String(userId),
        credits: STARTING_CREDITS,
        inventory: [],
        equippedPlateId: DEFAULT_PLATE.id,
        daily: {
            streak: 0,
            lastClaimAt: null
        },
        voice: {
            eligibleMinutes: 0,
            totalRewardCredits: 0,
            lastRewardAt: null,
            lastEligibleAt: null
        },
        createdAt: nowIso(),
        updatedAt: nowIso()
    };

    maybeApplyLegacyDaily(profile);
    return profile;
}


function resolveId(guildId, userId) {
    if (!guildId || guildId === 'global') return String(userId);
    return `${guildId}-${userId}`;
}

function getOrCreateUser(state, id) {
    let user = state.users[id];
    if (user) return user;
    
    // Attempt migration from global profile if joining a new server
    if (id.includes('-')) {
        const rawUserId = id.split('-')[1];
        if (state.users[rawUserId]) {
            user = structuredClone(state.users[rawUserId]);
            user.userId = id; // Tie clone to the server ID
            state.users[id] = user;
            return user;
        }
    }
    
    return createDefaultUser(id);
}

class EconomyService {
    constructor(repository = new EconomyRepository()) {
        this.repository = repository;
        this.userLocks = new Map();
    }

    async ensureUser(guildId, userId) {
        const id = resolveId(guildId, userId);
        return this.repository.write((state) => {
            const user = getOrCreateUser(state, id);

            const migrated = maybeApplyLegacyDaily(user);
            if (migrated) {
                user.updatedAt = nowIso();
            }

            state.users[id] = user;
            return structuredClone(user);
        });
    }

    async getUser(guildId, userId) {
        return this.ensureUser(guildId, userId);
    }

    async getBalance(guildId, userId) {
        const user = await this.getUser(guildId, userId);
        return user.credits;
    }

    async getInventory(guildId, userId) {
        const user = await this.getUser(guildId, userId);
        return user.inventory.slice();
    }

    async getEquippedPlateId(guildId, userId) {
        const user = await this.getUser(guildId, userId);
        return user.equippedPlateId || DEFAULT_PLATE.id;
    }

    async withUserLock(guildId, userId, work) {
        const key = resolveId(guildId, userId);
        const previous = this.userLocks.get(key) || Promise.resolve();
        let release;
        const gate = new Promise(resolve => { release = resolve; });
        this.userLocks.set(key, previous.then(() => gate));

        try {
            await previous;
            return await work();
        } finally {
            release();
            if (this.userLocks.get(key) === gate) {
                this.userLocks.delete(key);
            }
        }
    }

    async addCredits(guildId, userId, amount) {
        const value = Math.floor(Number(amount) || 0);
        if (!Number.isFinite(value) || value === 0) {
            const current = await this.getBalance(guildId, userId);
            return { added: 0, balance: current };
        }

        return this.withUserLock(guildId, userId, () => this.repository.write((state) => {
            const id = resolveId(guildId, userId);
            const user = getOrCreateUser(state, id);
            maybeApplyLegacyDaily(user);
            user.credits = Math.max(0, (Number(user.credits) || 0) + value);
            user.updatedAt = nowIso();
            state.users[id] = user;
            return {
                added: value,
                balance: user.credits
            };
        }));
    }

    async spendCredits(guildId, userId, amount) {
        const value = Math.floor(Number(amount) || 0);
        if (!Number.isFinite(value) || value <= 0) {
            return { ok: false, reason: 'invalid_amount' };
        }

        return this.withUserLock(guildId, userId, () => this.repository.write((state) => {
            const id = resolveId(guildId, userId);
            const user = getOrCreateUser(state, id);
            maybeApplyLegacyDaily(user);
            if ((Number(user.credits) || 0) < value) {
                state.users[id] = user;
                return {
                    ok: false,
                    reason: 'insufficient_funds',
                    balance: user.credits
                };
            }

            user.credits -= value;
            user.updatedAt = nowIso();
            state.users[id] = user;
            return {
                ok: true,
                spent: value,
                balance: user.credits
            };
        }));
    }

    async purchasePlate(guildId, userId, plateId) {
        const plate = getPlateById(plateId);
        if (!plate || plate.id === DEFAULT_PLATE.id) {
            return { ok: false, reason: 'invalid_plate' };
        }

        return this.withUserLock(guildId, userId, () => this.repository.write((state) => {
            const id = resolveId(guildId, userId);
            const user = getOrCreateUser(state, id);
            maybeApplyLegacyDaily(user);

            if (user.inventory.includes(plate.id)) {
                state.users[id] = user;
                return {
                    ok: false,
                    reason: 'already_owned',
                    balance: user.credits
                };
            }

            const credits = Number(user.credits) || 0;
            if (credits < plate.price) {
                state.users[id] = user;
                return {
                    ok: false,
                    reason: 'insufficient_funds',
                    balance: credits,
                    price: plate.price
                };
            }

            user.credits = credits - plate.price;
            user.inventory.push(plate.id);
            user.updatedAt = nowIso();
            state.users[id] = user;
            return {
                ok: true,
                plateId: plate.id,
                balance: user.credits
            };
        }));
    }

    async equipPlate(guildId, userId, plateId) {
        const plate = getPlateById(plateId);
        if (!plate) {
            return { ok: false, reason: 'invalid_plate' };
        }

        return this.withUserLock(guildId, userId, () => this.repository.write((state) => {
            const id = resolveId(guildId, userId);
            const user = getOrCreateUser(state, id);
            maybeApplyLegacyDaily(user);

            if (plate.id !== DEFAULT_PLATE.id && !user.inventory.includes(plate.id)) {
                state.users[id] = user;
                return { ok: false, reason: 'not_owned' };
            }

            user.equippedPlateId = plate.id;
            user.updatedAt = nowIso();
            state.users[id] = user;
            return { ok: true, equippedPlateId: plate.id };
        }));
    }

    async claimVoiceMinutes(guildId, userId, minutes) {
        const claimedMinutes = Math.max(0, Math.floor(Number(minutes) || 0));
        if (claimedMinutes <= 0) {
            return { awardedCredits: 0, pendingMinutes: 0, balance: await this.getBalance(guildId, userId) };
        }

        return this.withUserLock(guildId, userId, () => this.repository.write((state) => {
            const id = resolveId(guildId, userId);
            const user = getOrCreateUser(state, id);
            maybeApplyLegacyDaily(user);

            user.voice.eligibleMinutes = (Number(user.voice.eligibleMinutes) || 0) + claimedMinutes;
            user.voice.lastEligibleAt = nowIso();

            const rewardUnits = Math.floor(user.voice.eligibleMinutes / VOICE_REWARD_EVERY_MINUTES);
            const awardedCredits = rewardUnits * VOICE_REWARD_CREDITS;
            user.voice.eligibleMinutes = user.voice.eligibleMinutes % VOICE_REWARD_EVERY_MINUTES;

            if (awardedCredits > 0) {
                user.credits += awardedCredits;
                user.voice.totalRewardCredits = (Number(user.voice.totalRewardCredits) || 0) + awardedCredits;
                user.voice.lastRewardAt = nowIso();
            }

            user.updatedAt = nowIso();
            state.users[id] = user;

            return {
                awardedCredits,
                pendingMinutes: user.voice.eligibleMinutes,
                balance: user.credits
            };
        }));
    }

    async updateDailyState(guildId, userId, updater) {
        return this.withUserLock(guildId, userId, () => this.repository.write((state) => {
            const id = resolveId(guildId, userId);
            const user = getOrCreateUser(state, id);
            maybeApplyLegacyDaily(user);
            const result = updater(user);
            user.updatedAt = nowIso();
            state.users[id] = user;
            return result;
        }));
    }

    getCatalog() {
        return listPlates();
    }
}

module.exports = {
    EconomyService,
    STARTING_CREDITS,
    VOICE_REWARD_EVERY_MINUTES,
    VOICE_REWARD_CREDITS
};
