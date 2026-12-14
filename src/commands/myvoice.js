const { SlashCommandBuilder } = require('discord.js');
const { setUserSettings, getUserSettings, clearUserSettings, getSettings } = require('../utils/voiceSettings.js');

// Emotion emoji map for display
const EMOTION_EMOJI = {
    'Normal': '🗣️', 'Whisper': '🤫', 'Excited': '🤩', 'Sad': '😢', 'Angry': '😡',
    'Cheerful': '😊', 'Friendly': '🤗', 'Calm': '😌', 'Shouting': '📢',
    'Terrified': '😱', 'Hopeful': '🌟', 'Gentle': '🕊️', 'Empathetic': '💕',
    'Depressed': '😞', 'Lyrical': '🎵', 'Serious': '😤', 'Affectionate': '🥰',
    'Embarrassed': '😳', 'Envious': '😒', 'Chat': '💬', 'Narration': '📖',
    'Unfriendly': '😑', 'Disgruntled': '😤', 'Advertisement': '📣',
    'High': '⬆️', 'Low': '⬇️'
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('myvoice')
        .setDescription('Set your own PERSONAL voice for TTS (overrides the server default)!')
        .addStringOption(option =>
            option.setName('accent')
                .setDescription('Choose your personal accent')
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
            option.setName('gender')
                .setDescription('Choose your personal voice gender')
                .addChoices(
                    { name: 'Female', value: 'female' },
                    { name: 'Male', value: 'male' }
                ))
        .addStringOption(option =>
            option.setName('speed')
                .setDescription('Choose your personal speaking speed')
                .addChoices(
                    { name: 'Normal', value: 'Normal' },
                    { name: 'Fast', value: 'Fast' },
                    { name: 'Super Fast', value: 'Super Fast' },
                    { name: 'Slow', value: 'Slow' },
                    { name: 'Super Slow', value: 'Super Slow' }
                ))
        .addStringOption(option =>
            option.setName('style')
                .setDescription('Choose a personal speaking style/emotion')
                .addChoices(
                    // Core emotions
                    { name: '🗣️ Normal', value: 'Normal' },
                    { name: '🤫 Whisper', value: 'Whisper' },
                    { name: '🤩 Excited', value: 'Excited' },
                    { name: '😢 Sad', value: 'Sad' },
                    { name: '😡 Angry', value: 'Angry' }
                ))
        .addBooleanOption(option =>
            option.setName('reset')
                .setDescription('Reset to server default voice')
        ),
    async execute(interaction) {
        const userId = interaction.user.id;
        const reset = interaction.options.getBoolean('reset');

        if (reset) {
            clearUserSettings(userId);
            return interaction.reply({
                content: `🗑️ **Personal voice removed!** You will now use the server's default voice.`,
                ephemeral: true
            });
        }

        const accent = interaction.options.getString('accent');
        const style = interaction.options.getString('style');
        const speed = interaction.options.getString('speed');
        const voice = interaction.options.getString('gender');

        if (!accent && !style && !speed && !voice) {
            const current = getUserSettings(userId);
            if (!current) {
                return interaction.reply({
                    content: `You don't have a personal voice set. You are currently using the server's default voice. Use \`/myvoice\` with options to set one!`,
                    ephemeral: true
                });
            }
            
            // Merge with server default just for display context if something is missing
            const serverSettings = getSettings(interaction.guild?.id || 'default');
            const display = { ...serverSettings, ...current };
            
            const emoji = EMOTION_EMOJI[display.style] || '🗣️';
            return interaction.reply({
                content: `**👤 Your Personal Voice Settings:**\n` +
                    `> **Accent:** ${current.accent || '*Server Default*'} (${display.accent})\n` +
                    `> **Gender:** ${current.voice ? (current.voice === 'male' ? '♂️ Male' : '♀️ Female') : '*Server Default*'}\n` +
                    `> **Speed:** ${current.speed || '*Server Default*'}\n` +
                    `> **Style:** ${current.style ? `${emoji} ${current.style}` : '*Server Default*'}`,
                ephemeral: true
            });
        }

        const newSettings = {};
        if (accent) newSettings.accent = accent;
        if (style) newSettings.style = style;
        if (speed) newSettings.speed = speed;
        if (voice) newSettings.voice = voice;

        setUserSettings(userId, newSettings);

        const current = getUserSettings(userId);
        const serverSettings = getSettings(interaction.guild?.id || 'default');
        const display = { ...serverSettings, ...current };
        const emoji = EMOTION_EMOJI[display.style] || '🗣️';

        await interaction.reply({
            content: `✅ **Personal Voice Updated!** It will follow you in any server.\n` +
                `> **Accent:** ${current.accent || '*Server Default*'} (${display.accent})\n` +
                `> **Gender:** ${current.voice ? (current.voice === 'male' ? '♂️ Male' : '♀️ Female') : '*Server Default*'}\n` +
                `> **Speed:** ${current.speed || '*Server Default*'}\n` +
                `> **Style:** ${current.style ? `${emoji} ${current.style}` : '*Server Default*'}`
        });
    },
};
