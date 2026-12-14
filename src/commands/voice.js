const { SlashCommandBuilder } = require('discord.js');
const { setSettings, getSettings } = require('../utils/voiceSettings.js');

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
        .setName('voice')
        .setDescription('Change the bot voice settings — now with 25 emotions & intensity!')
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
                .setDescription('Choose a speaking style/emotion — 25 options!')
                .addChoices(
                    // Core emotions
                    { name: '🗣️ Normal', value: 'Normal' },
                    { name: '🤫 Whisper', value: 'Whisper' },
                    { name: '🤩 Excited', value: 'Excited' },
                    { name: '😢 Sad', value: 'Sad' },
                    { name: '😡 Angry', value: 'Angry' },
                    { name: '😊 Cheerful', value: 'Cheerful' },
                    { name: '🤗 Friendly', value: 'Friendly' },
                    { name: '😌 Calm', value: 'Calm' },
                    { name: '📢 Shouting', value: 'Shouting' },
                    // Expanded emotions
                    { name: '😱 Terrified', value: 'Terrified' },
                    { name: '🌟 Hopeful', value: 'Hopeful' },
                    { name: '🕊️ Gentle', value: 'Gentle' },
                    { name: '💕 Empathetic', value: 'Empathetic' },
                    { name: '😞 Depressed', value: 'Depressed' },
                    { name: '🎵 Lyrical', value: 'Lyrical' },
                    { name: '😤 Serious', value: 'Serious' },
                    { name: '🥰 Affectionate', value: 'Affectionate' },
                    { name: '😳 Embarrassed', value: 'Embarrassed' },
                    { name: '😒 Envious', value: 'Envious' },
                    { name: '💬 Chat', value: 'Chat' },
                    { name: '📖 Narration', value: 'Narration' },
                    { name: '😑 Unfriendly', value: 'Unfriendly' },
                    { name: '😤 Disgruntled', value: 'Disgruntled' },
                    { name: '📣 Advertisement', value: 'Advertisement' },
                    { name: '⬆️ High Pitch', value: 'High' }
                ))
        .addStringOption(option =>
            option.setName('intensity')
                .setDescription('How intense the emotion should be')
                .addChoices(
                    { name: '🔹 Subtle — light touch of emotion', value: 'Subtle' },
                    { name: '🔸 Normal — balanced emotion', value: 'Normal' },
                    { name: '🔥 Strong — very emotional', value: 'Strong' },
                    { name: '💥 Maximum — extreme emotion', value: 'Maximum' }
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
        const guildId = interaction.guild ? interaction.guild.id : interaction.user.id;

        const accent = interaction.options.getString('accent');
        const style = interaction.options.getString('style');
        const intensity = interaction.options.getString('intensity');
        const speed = interaction.options.getString('speed');
        const voice = interaction.options.getString('gender');

        if (!accent && !style && !intensity && !speed && !voice) {
            const current = getSettings(guildId);
            const emoji = EMOTION_EMOJI[current.style] || '🗣️';
            return interaction.reply({
                content: `**🎤 Current Voice Settings:**\n` +
                    `> **Accent:** ${current.accent}\n` +
                    `> **Style:** ${emoji} ${current.style}\n` +
                    `> **Intensity:** ${current.intensity || 'Normal'}\n` +
                    `> **Speed:** ${current.speed}\n` +
                    `> **Voice:** ${current.voice === 'male' ? '♂️ Male' : '♀️ Female'}`,
                ephemeral: true
            });
        }

        const newSettings = {};
        if (accent) newSettings.accent = accent;
        if (style) newSettings.style = style;
        if (intensity) newSettings.intensity = intensity;
        if (speed) newSettings.speed = speed;
        if (voice) newSettings.voice = voice;

        setSettings(guildId, newSettings);

        const current = getSettings(guildId);
        const emoji = EMOTION_EMOJI[current.style] || '🗣️';
        await interaction.reply({
            content: `✅ **Voice Updated!**\n` +
                `> **Accent:** ${current.accent}\n` +
                `> **Style:** ${emoji} ${current.style}\n` +
                `> **Intensity:** ${current.intensity || 'Normal'}\n` +
                `> **Speed:** ${current.speed}\n` +
                `> **Voice:** ${current.voice === 'male' ? '♂️ Male' : '♀️ Female'}`
        });
    },
};
