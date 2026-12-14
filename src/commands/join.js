const { SlashCommandBuilder } = require('discord.js');
const { joinVoiceChannel, getVoiceConnection, createAudioPlayer, createAudioResource, NoSubscriberBehavior, VoiceConnectionStatus, entersState, StreamType } = require('@discordjs/voice');
// TTS handled by utils/tts.js (msedge-tts)
const { generateSpeech } = require('../utils/tts.js');
const { getSettings, setSettings } = require('../utils/voiceSettings.js');
const { startListening, setListenConfig } = require('../utils/voiceReceiver.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('join')
        .setDescription('Joins your voice channel to read messages out loud.')
        .addStringOption(option =>
            option.setName('accent')
                .setDescription('Choose an accent')
                .addChoices(
                    { name: 'Spanish', value: 'Spanish' },
                    { name: 'American', value: 'American' },
                    { name: 'British', value: 'British' },
                    { name: 'French', value: 'French' },
                    { name: 'German', value: 'German' },
                    { name: 'Japanese', value: 'Japanese' },
                    { name: 'Russian', value: 'Russian' },
                    { name: 'Italian', value: 'Italian' },
                    { name: 'Australian', value: 'Australian' },
                    { name: 'Indian', value: 'Indian' },
                    { name: 'Mexican', value: 'Mexican' },
                    { name: 'Brazilian', value: 'Brazilian' },
                    { name: 'Chinese', value: 'Chinese' },
                    { name: 'Korean', value: 'Korean' },
                    { name: 'Arabic', value: 'Arabic' },
                    { name: 'Canadian', value: 'Canadian' },
                    { name: 'Irish', value: 'Irish' },
                    { name: 'Indonesian', value: 'Indonesian' },
                    { name: 'Dutch', value: 'Dutch' },
                    { name: 'Polish', value: 'Polish' },
                    { name: 'Turkish', value: 'Turkish' },
                    { name: 'Swedish', value: 'Swedish' },
                    { name: 'Filipino', value: 'Filipino' },
                    { name: 'Ukrainian', value: 'Ukrainian' },
                    { name: 'Greek', value: 'Greek' }
                ))
        .addStringOption(option =>
            option.setName('style')
                .setDescription('Choose a speaking style/emotion')
                .addChoices(
                    { name: 'Normal', value: 'Normal' },
                    { name: 'Whisper', value: 'Whisper' },
                    { name: 'Excited', value: 'Excited' },
                    { name: 'Sad', value: 'Sad' },
                    { name: 'Angry', value: 'Angry' },
                    { name: 'High Pitch', value: 'High' },
                    { name: 'Low Pitch', value: 'Low' }
                ))
        .addStringOption(option =>
            option.setName('speed')
                .setDescription('Choose speaking speed')
                .addChoices(
                    { name: 'Normal', value: 'Normal' },
                    { name: 'Fast', value: 'Fast' },
                    { name: 'Super Fast', value: 'Super Fast' },
                    { name: 'Slow', value: 'Slow' },
                    { name: 'Super Slow', value: 'Super Slow' }
                ))
        .addStringOption(option =>
            option.setName('gender')
                .setDescription('Choose voice gender')
                .addChoices(
                    { name: 'Female', value: 'female' },
                    { name: 'Male', value: 'male' }
                )),
    async execute(interaction) {
        if (!interaction.guild) {
            return interaction.reply({ content: 'I cannot join a voice channel in DMs! Please use this command in a server.', ephemeral: true });
        }

        const channel = interaction.member.voice.channel;

        if (!channel) {
            return interaction.reply({ content: 'You need to be in a voice channel first!', ephemeral: true });
        }

        // Update settings if provided
        const accent = interaction.options.getString('accent');
        const style = interaction.options.getString('style');
        const speed = interaction.options.getString('speed');
        const voice = interaction.options.getString('gender');

        if (accent || style || speed || voice) {
            setSettings(interaction.guild.id, {
                ...(accent && { accent }),
                ...(style && { style }),
                ...(speed && { speed }),
                ...(voice && { voice })
            });
        }

        try {
            const guildId = channel.guild.id;
            const existingConnection = getVoiceConnection(guildId);

            // Check if already connected
            if (existingConnection) {
                if (existingConnection.joinConfig.channelId === channel.id && !existingConnection.joinConfig.selfDeaf) {
                    setListenConfig(guildId, { textChannelId: interaction.channel.id });
                    startListening(existingConnection, interaction.guild, interaction.channel);
                    const settings = getSettings(guildId);
                    return interaction.reply({
                        content: `✅ I am already in this channel!\n**Current Settings:** Voice: ${settings.voice}, Accent: ${settings.accent}, Style: ${settings.style}, Speed: ${settings.speed}`,
                        ephemeral: true
                    });
                } else {
                    // Connected to a different channel - move or rejoin
                    existingConnection.destroy();
                }
            }

            const connection = joinVoiceChannel({
                channelId: channel.id,
                guildId: channel.guild.id,
                adapterCreator: channel.guild.voiceAdapterCreator,
                selfDeaf: false,
                selfMute: false,
            });

            // Wait for the connection to be ready
            try {
                await entersState(connection, VoiceConnectionStatus.Ready, 15000);
                console.log('Voice Connection Ready!');
                // Start live voice translation — always on
                setListenConfig(guildId, { textChannelId: interaction.channel.id });
                startListening(connection, interaction.guild, interaction.channel);
            } catch (error) {
                console.error('Failed to connect within 15 seconds.', error);
                connection.destroy();
                return interaction.reply({ content: 'Failed to connect to voice channel (timeout).', ephemeral: true });
            }

            const settings = getSettings(guildId);
            await interaction.reply({ content: `Joined! I will now read messages in this channel.\n**Current Settings:** Voice: ${settings.voice}, Accent: ${settings.accent}, Style: ${settings.style}, Speed: ${settings.speed}\n\n*Tip: You can change these settings by selecting options when using \`/join\` (e.g. \`/join accent:British style:Excited\`) or by using the \`/voice\` command at any time!*` });

            // Play entrance sound using SHARED player (audioPlayerManager)
            setTimeout(async () => {
                try {
                    console.log('Attempting to play entrance sound...');
                    // Use TTS for entrance
                    const audioStream = await generateSpeech('Hola Putas', {
                        accent: settings.accent,
                        style: settings.style,
                        intensity: settings.intensity,
                        speed: settings.speed,
                        voiceName: settings.voice
                    });

                    // Import shared manager here to avoid circular dependency issues at top level if any
                    const audioPlayerManager = require('../utils/audioPlayerManager.js');
                    audioPlayerManager.play(guildId, connection, audioStream, true);

                } catch (err) {
                    console.error('Error playing entrance sound:', err);
                }
            }, 1000);

        } catch (error) {
            console.error(error);
            if (!interaction.replied) {
                await interaction.reply({ content: 'Failed to join voice channel.', ephemeral: true });
            }
        }
    },
};
