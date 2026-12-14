const { getVoiceConnection } = require('@discordjs/voice');
const { generateRoast } = require('../utils/roastGenerator');

const VOICE_TICK_MS      = 60000;
const REWARD_CHANNEL_ID  = '1197081593483890718';

const REWARD_LINES = [
    (name, credits) => `${name} somehow survived 10 minutes without saying anything stupid. Here's ${credits} credits, don't spend it all on one braincell.`,
    (name, credits) => `+${credits} credits for ${name}. The bar was "stay in VC for 10 minutes" and you cleared it. Barely.`,
    (name, credits) => `${name} has been awarded ${credits} credits. The economy is cooked if THIS is what earns money.`,
    (name, credits) => `${credits} credits dropped into ${name}'s account. Your bank account is growing faster than your personality.`,
    (name, credits) => `${name} earned ${credits} credits just by existing in a voice channel. Must be nice having that as your biggest achievement today.`,
    (name, credits) => `Depositing ${credits} credits to ${name}. Even the economy feels bad for you at this point.`,
    (name, credits) => `${name} clocked 10 minutes in VC. ${credits} credits added. The participation trophy has been upgraded to cash.`,
];

function getRewardLine(name, credits) {
    const fn = REWARD_LINES[Math.floor(Math.random() * REWARD_LINES.length)];
    return fn(name, credits);
}

class VoiceRewardsService {
    constructor(economyService) {
        this.economyService = economyService;
        this.interval       = null;
        this.inFlight       = false;
    }

    isEligibleMember(member) {
        if (!member || member.user?.bot)                       return false;
        if (member.voice?.deaf || member.voice?.selfDeaf)     return false;
        if (member.voice?.mute || member.voice?.selfMute)     return false;
        return true;
    }

    async _announce(client, member, awardedCredits) {
        const displayName = member.displayName || member.user.username;

        let roastLine;
        try {
            roastLine = await generateRoast(displayName, 'savage', { short: true });
        } catch {
            roastLine = null;
        }

        const creditLine = getRewardLine(displayName, awardedCredits);
        const fullMsg    = roastLine
            ? `🪙 **+${awardedCredits} credits** — ${creditLine}\n> *${roastLine}*`
            : `🪙 **+${awardedCredits} credits** — ${creditLine}`;

        try {
            const channel = await client.channels.fetch(REWARD_CHANNEL_ID).catch(() => null);
            if (channel?.isTextBased()) {
                await channel.send(fullMsg);
            }
        } catch (e) {
            console.error('[VoiceRewards] Failed to post to reward channel:', e.message);
        }
    }

    async runTick(client) {
        if (this.inFlight) return;
        this.inFlight = true;

        try {
            let rewardedUsers   = 0;
            let rewardedCredits = 0;

            for (const guild of client.guilds.cache.values()) {
                const connection = getVoiceConnection(guild.id);
                if (!connection) continue;

                const channelId = connection.joinConfig.channelId;
                const channel   = guild.channels.cache.get(channelId);
                if (!channel?.members) continue;

                const humans   = Array.from(channel.members.values()).filter(m => !m.user.bot);
                if (humans.length < 2) continue;

                const eligible = humans.filter(m => this.isEligibleMember(m));
                if (eligible.length < 2) continue;

                for (const member of eligible) {
                    const reward = await this.economyService.claimVoiceMinutes(guild.id, member.id, 1);
                    if ((reward?.awardedCredits || 0) > 0) {
                        rewardedUsers   += 1;
                        rewardedCredits += reward.awardedCredits;
                        // announcements silenced — too spammy every 10 min
                    }
                }
            }

            if (rewardedCredits > 0) {
                console.log(`[VoiceRewards] Awarded ${rewardedCredits} credits to ${rewardedUsers} users`);
            }
        } finally {
            this.inFlight = false;
        }
    }

    start(client) {
        if (this.interval) return;
        this.runTick(client).catch(() => {});
        this.interval = setInterval(() => {
            this.runTick(client).catch(() => {});
        }, VOICE_TICK_MS);
        this.interval.unref?.();
    }

    stop() {
        if (!this.interval) return;
        clearInterval(this.interval);
        this.interval = null;
    }
}

module.exports = { VoiceRewardsService };
