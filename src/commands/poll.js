const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('poll')
        .setDescription('Create a simple poll.')
        .addStringOption(option =>
            option.setName('question')
                .setDescription('The question to ask')
                .setRequired(true))
        .addStringOption(option =>
            option.setName('option1')
                .setDescription('First option')
                .setRequired(true))
        .addStringOption(option =>
            option.setName('option2')
                .setDescription('Second option')
                .setRequired(true))
        .addStringOption(option => option.setName('option3').setDescription('Third option'))
        .addStringOption(option => option.setName('option4').setDescription('Fourth option'))
        .addStringOption(option => option.setName('option5').setDescription('Fifth option')),
    async execute(interaction) {
        const question = interaction.options.getString('question');
        const options = [
            interaction.options.getString('option1'),
            interaction.options.getString('option2'),
            interaction.options.getString('option3'),
            interaction.options.getString('option4'),
            interaction.options.getString('option5')
        ].filter(Boolean); // Remove nulls

        if (options.length < 2) {
            return interaction.reply({ content: '❌ You must provide at least 2 options for a poll!', ephemeral: true });
        }

        const emojis = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];

        let description = '';
        options.forEach((opt, index) => {
            description += `${emojis[index]} ${opt}\n\n`;
        });

        const embed = new EmbedBuilder()
            .setColor(0x0099FF)
            .setTitle(`📊 ${question}`)
            .setDescription(description)
            .setFooter({ text: `Poll created by ${interaction.user.username}` })
            .setTimestamp();

        const message = await interaction.reply({ embeds: [embed], fetchReply: true });

        // Add reactions
        for (let i = 0; i < options.length; i++) {
            await message.react(emojis[i]);
        }
    },
};
