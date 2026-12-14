const { SlashCommandBuilder } = require('discord.js');
const { getVoiceConnection, createAudioPlayer, createAudioResource, StreamType, NoSubscriberBehavior } = require('@discordjs/voice');
const { generateSpeech } = require('../utils/tts.js');
const { getSettings } = require('../utils/voiceSettings.js');
const { stopListening } = require('../utils/voiceReceiver.js');

const MEAN_MESSAGES = [
    "I never liked you anyway.",
    "You smell like disappointment.",
    "Don't miss me too much, loser.",
    "Finally, some peace and quiet.",
    "Your voice was annoying me.",
    "I'm leaving before I catch your stupidity.",
    "Bye, felicia.",
    "Go touch grass.",
    "I hope you step on a lego.",
    "You are the reason I drink."
];

module.exports = {
    data: new SlashCommandBuilder()
        .setName('leave')
        .setDescription('Leaves the voice channel.'),
    async execute(interaction) {
        if (!interaction.guild) {
            return interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
        }

        const connection = getVoiceConnection(interaction.guild.id);

        if (!connection) {
            return interaction.reply({ content: 'I am not in a voice channel!', ephemeral: true });
        }

        stopListening(interaction.guild.id);

        // Acknowledge the command immediately
        await interaction.reply({ content: 'Leaving... 🖕' });

        try {
            const settings = getSettings(interaction.guild.id);
            const randomMean = MEAN_MESSAGES[Math.floor(Math.random() * MEAN_MESSAGES.length)];
            const textToSpeak = `Fuck you! ${randomMean}`;

            const audioStream = await generateSpeech(textToSpeak, {
                accent: settings.accent,
                style: settings.style,
                speed: settings.speed,
                voiceName: settings.voice
            });

            const player = createAudioPlayer({
                behaviors: {
                    noSubscriber: NoSubscriberBehavior.Play,
                },
            });

            const resource = createAudioResource(audioStream, {
                inputType: StreamType.Arbitrary,
                inlineVolume: true
            });
            resource.volume.setVolume(1);

            const subscription = connection.subscribe(player);
            if (subscription) {
                player.play(resource);

                // Wait for the audio to finish before leaving
                player.on('idle', () => {
                    connection.destroy();
                });

                player.on('error', error => {
                    console.error('Leave TTS Error:', error);
                    connection.destroy(); // Ensure we leave even if error
                });
            } else {
                // If we can't subscribe, just leave
                connection.destroy();
            }

        } catch (error) {
            console.error('Error playing leave message:', error);
            // If TTS fails, just leave
            connection.destroy();
        }
    },
};
