const { SlashCommandBuilder } = require('discord.js');
const { getVoiceConnection } = require('@discordjs/voice');
const brain = require('../core/brain');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('shutup')
        .setDescription('Mute/unmute the bot from speaking')
        .addBooleanOption(opt => opt
            .setName('mute')
            .setDescription('Mute the bot? (true = mute, false = unmute)')
            .setRequired(false)),

    async execute(interaction) {
        if (!interaction.guild) {
            return interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
        }

        const muteOption = interaction.options.getBoolean('mute');
        const guildId = interaction.guild.id;

        let newState;
        if (muteOption === null) {
            // Toggle using brain
            newState = brain.toggleMute(guildId);
        } else {
            brain.setMuted(guildId, muteOption);
            newState = muteOption;
        }

        // Stop current audio if muting
        if (newState) {
            const connection = getVoiceConnection(guildId);
            if (connection?.state?.subscription?.player) {
                connection.state.subscription.player.stop();
            }
        } else {
            // When unmuting, reset the audio player state
            // This ensures the mixer restarts properly for next TTS
            const audioPlayerManager = require('../utils/audioPlayerManager');
            if (audioPlayerManager.players.has(guildId)) {
                // Force recreation of player state on next TTS
                audioPlayerManager.players.delete(guildId);
            }
        }

        if (newState) {
            await interaction.reply({ content: '🤐 **Muted!** I will not speak until unmuted.\n*Use `/shutup` again to toggle.*' });
        } else {
            await interaction.reply({ content: '🔊 **Unmuted!** I can speak again.' });
        }
    },

    // Export for backward compatibility
    isMuted: (guildId) => brain.isMuted(guildId),
};
