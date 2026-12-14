const { ChannelType } = require('discord.js');
const { joinVoiceChannel, getVoiceConnection, VoiceConnectionStatus, entersState } = require('@discordjs/voice');
const { twentyFourSeven, voiceRecovery: store } = require('./dataStore');
const { startListening } = require('./voiceReceiver');

function captureVoiceRecoverySnapshot(client) {
    if (!client) return 0;

    let captured = 0;
    store.clear();

    client.guilds.cache.forEach((guild) => {
        const connection = getVoiceConnection(guild.id);
        const channelId = connection?.joinConfig?.channelId;
        if (!channelId) return;

        if (twentyFourSeven.get(guild.id)?.enabled) {
            return;
        }

        store.set(guild.id, {
            channelId,
            selfDeaf: Boolean(connection.joinConfig.selfDeaf),
            selfMute: Boolean(connection.joinConfig.selfMute),
            savedAt: Date.now()
        });
        captured += 1;
    });

    store.save();
    return captured;
}

async function restoreVoiceRecoverySnapshot(client) {
    if (!client || store.size === 0) {
        return 0;
    }

    const snapshots = Array.from(store.entries());
    let restored = 0;

    for (const [guildId, data] of snapshots) {
        try {
            if (twentyFourSeven.get(guildId)?.enabled) {
                continue;
            }

            const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId);
            const channel = guild.channels.cache.get(data.channelId) || await guild.channels.fetch(data.channelId);

            if (!channel || !channel.isVoiceBased() || channel.type === ChannelType.GuildCategory) {
                continue;
            }

            const connection = joinVoiceChannel({
                channelId: channel.id,
                guildId,
                adapterCreator: guild.voiceAdapterCreator,
                selfDeaf: Boolean(data.selfDeaf),
                selfMute: Boolean(data.selfMute)
            });

            await entersState(connection, VoiceConnectionStatus.Ready, 15000);
            startListening(connection, guild, null);
            restored += 1;
            console.log(`[VoiceRecovery] Restored voice session in ${guild.name} -> ${channel.name}`);
        } catch (error) {
            console.error(`[VoiceRecovery] Failed to restore for guild ${guildId}:`, error.message);
        }
    }

    store.clear();
    store.save();

    if (restored > 0) {
        console.log(`[VoiceRecovery] Restored ${restored} voice session(s) after restart`);
    }

    return restored;
}

module.exports = {
    captureVoiceRecoverySnapshot,
    restoreVoiceRecoverySnapshot
};
