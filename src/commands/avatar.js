const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('avatar')
        .setDescription('Get a user\'s avatar')
        .addUserOption(opt => opt
            .setName('user')
            .setDescription('User to get avatar of (defaults to you)')),

    async execute(interaction) {
        const user = interaction.options.getUser('user') || interaction.user;

        const avatarUrl = user.displayAvatarURL({ size: 4096, dynamic: true });

        const embed = new EmbedBuilder()
            .setColor('#5865f2')
            .setTitle(`${user.username}'s Avatar`)
            .setImage(avatarUrl)
            .addFields(
                { name: 'PNG', value: `[Link](${user.displayAvatarURL({ size: 4096, format: 'png' })})`, inline: true },
                { name: 'JPG', value: `[Link](${user.displayAvatarURL({ size: 4096, format: 'jpg' })})`, inline: true },
                { name: 'WEBP', value: `[Link](${user.displayAvatarURL({ size: 4096, format: 'webp' })})`, inline: true }
            );

        await interaction.reply({ embeds: [embed] });
    }
};
