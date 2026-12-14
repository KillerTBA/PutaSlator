const DAILY_REWARD_CURVE = Object.freeze({
    1: 100,
    2: 118,
    3: 136,
    4: 154,
    5: 172,
    6: 188,
    7: 200
});

const DAILY_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const STREAK_GRACE_MS = 48 * 60 * 60 * 1000;

function getRewardForStreak(streakDay) {
    if (streakDay >= 7) return DAILY_REWARD_CURVE[7];
    return DAILY_REWARD_CURVE[streakDay] || DAILY_REWARD_CURVE[1];
}

class DailyService {
    constructor(economyService) {
        this.economyService = economyService;
    }

    getRewardForStreak(streakDay) {
        return getRewardForStreak(streakDay);
    }

    async claim(guildId, userId, claimedAt = Date.now()) {
        const now = Number(claimedAt) || Date.now();
        return this.economyService.updateDailyState(guildId, userId, (user) => {
            const lastClaimAt = user.daily?.lastClaimAt ? Date.parse(user.daily.lastClaimAt) : null;
            if (lastClaimAt && Number.isFinite(lastClaimAt)) {
                const elapsed = now - lastClaimAt;
                if (elapsed < DAILY_COOLDOWN_MS) {
                    const msLeft = DAILY_COOLDOWN_MS - elapsed;
                    return {
                        ok: false,
                        reason: 'cooldown',
                        msLeft,
                        streak: user.daily.streak || 0,
                        balance: user.credits
                    };
                }
            }

            let streak = 1;
            if (lastClaimAt && Number.isFinite(lastClaimAt)) {
                const elapsed = now - lastClaimAt;
                if (elapsed <= STREAK_GRACE_MS) {
                    streak = (user.daily.streak || 0) + 1;
                }
            }

            const reward = getRewardForStreak(streak);
            user.daily.streak = streak;
            user.daily.lastClaimAt = new Date(now).toISOString();
            user.credits = (Number(user.credits) || 0) + reward;

            return {
                ok: true,
                streak,
                reward,
                balance: user.credits,
                nextReward: getRewardForStreak(Math.min(streak + 1, 7)),
                equippedPlateId: user.equippedPlateId || null
            };
        });
    }
}

module.exports = {
    DailyService,
    DAILY_REWARD_CURVE,
    DAILY_COOLDOWN_MS
};
