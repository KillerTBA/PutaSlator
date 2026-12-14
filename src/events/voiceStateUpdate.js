const { Events } = require('discord.js');
const { getVoiceConnection } = require('@discordjs/voice');
const { generateSpeech } = require('../utils/tts.js');
const { getSettings } = require('../utils/voiceSettings.js');
const audioPlayerManager = require('../utils/audioPlayerManager.js');
const { generateJoinGreeting } = require('../utils/roastGenerator.js');
const userMemoryStore = require('../utils/userMemoryStore');
const { twentyFourSeven } = require('../utils/dataStore');

const recentJoins = new Map();
const COOLDOWN_MS = 10000;

const ACCENT_BY_USER = {
    '949753510617034792': { language: 'Spanish', accent: 'Mexican' },
    '660557476776902675': { language: 'Spanish', accent: 'Spanish' },
    '460102380961267723': { language: 'English', accent: 'American' }
};

module.exports = {
    name: Events.VoiceStateUpdate,
    async execute(oldState, newState) {
        const guildId = newState.guild.id;
        const connection = getVoiceConnection(guildId);

        // 1. Handle User Joining
        if (connection && newState.channelId === connection.joinConfig.channelId && oldState.channelId !== newState.channelId) {
            if (!newState.member.user.bot) {
                const displayName = newState.member.displayName;
                const userId = newState.member.id;

                const cooldownKey = `${guildId}-${userId}`;
                if (recentJoins.has(cooldownKey)) {
                    console.log(`[Voice] Ignoring duplicate join for ${displayName} (cooldown)`);
                    return;
                }
                recentJoins.set(cooldownKey, Date.now());
                setTimeout(() => recentJoins.delete(cooldownKey), COOLDOWN_MS);

                console.log(`[Voice] ${displayName} joined the channel.`);
                try {
                    const settings = getSettings(guildId);
                    const profileArgs = {
                        guildId,
                        userId,
                        username: newState.member.user.username,
                        guild: newState.guild
                    };
                    const snapshot = userMemoryStore.getProfileSnapshot(profileArgs);
                    const profileContext = userMemoryStore.buildJoinProfileContext(profileArgs);
                    const rel = snapshot?.relationship || {};
                    const role = rel.role || userMemoryStore.getRelationshipRole(userId, newState.guild);
                    const attitude = rel.attitude || 'guarded';

                    const override = ACCENT_BY_USER[userId];
                    const language = override?.language
                        || (snapshot?.dominantLanguage === 'spanish' ? 'Spanish' : 'English');

                    const accent = override?.accent
                        || (language === 'Spanish'
                            ? 'Mexican'
                            : (settings.accent === 'Japanese' ? 'American' : settings.accent));

                    const text = await generateJoinGreeting(displayName, {
                        role,
                        attitude,
                        profileContext,
                        language
                    });

                    const options = {
                        accent,
                        style: role === 'owner' ? 'Normal' : settings.style,
                        intensity: settings.intensity,
                        speed: settings.speed,
                        voiceName: settings.voice
                    };
                    const audioStream = await generateSpeech(text, options);
                    audioPlayerManager.play(guildId, connection, audioStream, true);
                } catch (error) {
                    console.error('Join Announcement Error:', error);
                }
            }
        }

        // 2. Handle Auto-Disconnect
        if (!oldState.channelId) return;
        if (!connection) return;

        if (connection.joinConfig.channelId === oldState.channelId) {
            if (twentyFourSeven.get(guildId)?.enabled) {
                console.log(`[Auto-Disconnect] 24/7 active in guild ${guildId}. Staying in channel.`);
                return;
            }

            const channel = oldState.channel;
            const humans = channel.members.filter(member => !member.user.bot);

            if (humans.size === 0) {
                console.log(`[Auto-Disconnect] Channel ${channel.name} is empty. Leaving in 30 seconds...`);
                setTimeout(() => {
                    if (twentyFourSeven.get(oldState.guild.id)?.enabled) {
                        console.log('[Auto-Disconnect] 24/7 active during delayed check. Staying.');
                        return;
                    }
                    const currentConnection = getVoiceConnection(oldState.guild.id);
                    if (currentConnection && currentConnection.joinConfig.channelId === oldState.channelId) {
                        const currentChannel = oldState.guild.channels.cache.get(oldState.channelId);
                        const currentHumans = currentChannel ? currentChannel.members.filter(m => !m.user.bot).size : 0;
                        if (currentHumans === 0) {
                            console.log(`[Auto-Disconnect] Leaving empty channel ${channel.name}.`);
                            currentConnection.destroy();
                        }
                    }
                }, 30000);
            }
        }
    },
};
