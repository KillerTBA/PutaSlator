/**
 * 🎤 Voice Tracker - Tracks time spent in voice channels
 * 
 * Runs every minute to award XP for voice activity
 */

const { getVoiceConnection } = require('@discordjs/voice');
const profileStore = require('./profileStore.js');
const logger = require('./logger');
const { createStore } = require('./dataStore');
const { METRIC_CODE, SUBSYSTEM } = require('./privacyEnums');

const trackerState = createStore('voice-tracker-state', 1000);
const MAX_BACKFILL_MINUTES = Math.max(1, parseInt(process.env.VOICE_TRACKER_MAX_BACKFILL_MINUTES || '720', 10));

// Interval reference
let trackingInterval = null;
let inFlight = false;

function getElapsedMinutes(now) {
    const lastRunAt = Number(trackerState.get('lastRunAt') || 0);
    if (!Number.isFinite(lastRunAt) || lastRunAt <= 0) return 1;

    const raw = Math.floor((now - lastRunAt) / 60000);
    if (!Number.isFinite(raw) || raw <= 0) return 1;
    return Math.min(raw, MAX_BACKFILL_MINUTES);
}

function markRun(now) {
    trackerState.set('lastRunAt', now);
}

function persistVoiceMetrics(totalTracked, totalXpAwarded, elapsedMinutes) {
    logger.persistMetric({
        metric_code: METRIC_CODE.VOICE_TRACKED_USERS,
        subsystem: SUBSYSTEM.VOICE,
        value: totalTracked
    });
    logger.persistMetric({
        metric_code: METRIC_CODE.VOICE_XP_AWARDED,
        subsystem: SUBSYSTEM.VOICE,
        value: totalXpAwarded
    });
    logger.persistMetric({
        metric_code: METRIC_CODE.VOICE_ELAPSED_MINUTES,
        subsystem: SUBSYSTEM.VOICE,
        value: elapsedMinutes,
        unit: 'minute'
    });
}

function runTrackingTick(client) {
    if (inFlight) return;
    inFlight = true;

    try {
        const now = Date.now();
        const elapsedMinutes = getElapsedMinutes(now);
        let totalTracked = 0;
        let totalXpAwarded = 0;

        client.guilds.cache.forEach(guild => {
            const connection = getVoiceConnection(guild.id);
            if (!connection) return;

            const channelId = connection.joinConfig.channelId;
            const channel = guild.channels.cache.get(channelId);
            if (!channel) return;

            channel.members.forEach(member => {
                if (member.user.bot) return;
                if (member.voice.deaf || member.voice.selfDeaf) return;
                if (member.voice.mute || member.voice.selfMute) return;

                // Count eligible (non-bot, non-deaf) humans in this channel
                const eligibleHumans = channel.members.filter(m =>
                    !m.user.bot && !m.voice.deaf && !m.voice.selfDeaf && !m.voice.mute && !m.voice.selfMute
                ).size;

                // Anti-solo-farm: require 2+ active humans (matches economy voice rewards)
                if (eligibleHumans < 2) return;

                const result = profileStore.trackVoiceMinutes(guild.id, member.id, elapsedMinutes);
                if (result) {
                    totalTracked++;
                    totalXpAwarded += Number(result.added) || 0;

                    if (result.leveledUp) {
                        console.log(`[VoiceTracker] ${member.displayName} leveled up to ${result.newLevel}!`);
                    }
                }
            });
        });

        markRun(now);
        persistVoiceMetrics(totalTracked, totalXpAwarded, elapsedMinutes);

        if (totalTracked > 0) {
            console.log(`[VoiceTracker] Tracked ${totalTracked} users in voice (+${totalXpAwarded} XP over ${elapsedMinutes}m)`);
        }
    } finally {
        inFlight = false;
    }
}

/**
 * Start tracking voice time (call once on bot ready)
 */
function startTracking(client) {
    if (trackingInterval) return; // Already running

    console.log('[VoiceTracker] Starting voice time tracking...');

    // Run immediate catch-up tick once, then every minute.
    runTrackingTick(client);
    trackingInterval = setInterval(() => runTrackingTick(client), 60000);

    console.log('[VoiceTracker] Voice tracking started (1 min intervals)');
}

/**
 * Stop tracking (for graceful shutdown)
 */
function stopTracking() {
    if (trackingInterval) {
        clearInterval(trackingInterval);
        trackingInterval = null;
        console.log('[VoiceTracker] Voice tracking stopped');
    }
}

module.exports = {
    startTracking,
    stopTracking
};
