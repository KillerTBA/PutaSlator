const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { joinVoiceChannel, getVoiceConnection, VoiceConnectionStatus, entersState } = require('@discordjs/voice');
const { twentyFourSeven: store } = require('../utils/dataStore');
const { startListening, getListenConfig } = require('../utils/voiceReceiver');


function attach247Listener(connection, guild) {
    if (!connection || !guild) return;
    if (!getListenConfig(guild.id).enabled) return;
    entersState(connection, VoiceConnectionStatus.Ready, 15000)
        .then(() => startListening(connection, guild, null))
        .catch(() => {});
}

// Active connection handlers (in-memory)
const activeHandlers = new Map();

/**
 * Restore 24/7 mode on bot startup
 * Called from index.js after client is ready
 */
async function restore247Mode(client) {
    let restored = 0;

    for (const [guildId, data] of store.entries()) {
        if (!data.enabled) continue;

        try {
            const guild = await client.guilds.fetch(guildId);
            const channel = await guild.channels.fetch(data.channelId);

            if (channel) {
                const connection = joinVoiceChannel({
                    channelId: channel.id,
                    guildId: guildId,
                    adapterCreator: guild.voiceAdapterCreator,
                    selfDeaf: !getListenConfig(guildId).enabled
                });

                setupDisconnectHandler(connection, guildId, data.channelId, guild);
                attach247Listener(connection, guild);
                restored++;
                console.log(`[247] Restored to ${channel.name} in ${guild.name}`);
            }
        } catch (e) {
            console.error(`[247] Failed to restore for guild ${guildId}:`, e.message);
            store.delete(guildId);
        }
    }

    if (restored > 0) {
        console.log(`[247] Restored ${restored} 24/7 sessions`);
    }
}

/**
 * Set up auto-rejoin handler for a connection
 */
function setupDisconnectHandler(connection, guildId, channelId, guild) {
    connection.on(VoiceConnectionStatus.Disconnected, async () => {
        try {
            // Wait to see if it's just switching channels
            await Promise.race([
                entersState(connection, VoiceConnectionStatus.Signalling, 5000),
                entersState(connection, VoiceConnectionStatus.Connecting, 5000)
            ]);
            // Seems to be reconnecting
        } catch {
            // Not reconnecting, try to rejoin if 24/7 is still enabled
            const data = store.get(guildId);
            if (data && data.enabled) {
                try {
                    const rejoined = joinVoiceChannel({
                        channelId: channelId,
                        guildId: guildId,
                        adapterCreator: guild.voiceAdapterCreator,
                        selfDeaf: !getListenConfig(guildId).enabled
                    });
                    attach247Listener(rejoined, guild);
                } catch (e) {
                    console.error('[247] Failed to rejoin:', e);
                    store.update(guildId, { enabled: false });
                }
            }
        }
    });

    activeHandlers.set(guildId, connection);
}

module.exports = {
    restore247Mode,

    data: new SlashCommandBuilder()
        .setName('247')
        .setDescription('Toggle 24/7 mode - bot stays in voice channel'),

    async execute(interaction) {
        const guildId = interaction.guild.id;
        const member = interaction.member;
        const voiceChannel = member.voice.channel;

        // Check if 24/7 is already active
        const existing = store.get(guildId);
        if (existing && existing.enabled) {
            // Disable 24/7 mode
            const connection = getVoiceConnection(guildId);
            if (connection) {
                connection.destroy();
            }
            store.set(guildId, { enabled: false, channelId: null });
            activeHandlers.delete(guildId);

            const embed = new EmbedBuilder()
                .setColor('#ef4444')
                .setTitle('🔴 24/7 Mode Disabled')
                .setDescription('Bot will now leave when inactive.');

            return interaction.reply({ embeds: [embed] });
        }

        // Enable 24/7 mode
        if (!voiceChannel) {
            return interaction.reply({ content: '❌ Join a voice channel first!', ephemeral: true });
        }

        try {
            const connection = joinVoiceChannel({
                channelId: voiceChannel.id,
                guildId: guildId,
                adapterCreator: interaction.guild.voiceAdapterCreator,
                selfDeaf: !getListenConfig(guildId).enabled
            });

            // Set up auto-rejoin handler
            setupDisconnectHandler(connection, guildId, voiceChannel.id, interaction.guild);
            attach247Listener(connection, interaction.guild);

            // Save to persistent store
            store.set(guildId, {
                enabled: true,
                channelId: voiceChannel.id,
                startedAt: Date.now()
            });

            const embed = new EmbedBuilder()
                .setColor('#10b981')
                .setTitle('🟢 24/7 Mode Enabled')
                .setDescription(`Bot will stay in **${voiceChannel.name}** until you use \`/247\` again.`)
                .setFooter({ text: '✅ Persisted - survives bot restarts!' });

            await interaction.reply({ embeds: [embed] });

        } catch (err) {
            console.error('[247]', err);
            await interaction.reply({ content: '❌ Failed to join voice channel.', ephemeral: true });
        }
    }
};
