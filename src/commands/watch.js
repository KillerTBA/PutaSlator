const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('watch')
        .setDescription('Start a YouTube Watch Together session in your voice channel! 🍿'),

    async execute(interaction) {
        const { channel } = interaction.member.voice;

        if (!channel) {
            return interaction.reply({ content: '❌ You need to be in a voice channel to use this!', ephemeral: true });
        }

        // Check if bot has permissions to create invite
        if (!channel.permissionsFor(interaction.client.user).has(PermissionFlagsBits.CreateInstantInvite)) {
            return interaction.reply({ content: '❌ I need "Create Invite" permissions in your voice channel!', ephemeral: true });
        }

        try {
            // Create activity invite
            // 880218394199220334 is the Application ID for Watch Together
            const invite = await channel.createInvite({
                targetApplication: '880218394199220334',
                targetType: 2 // TargetType.EmbeddedApplication
            });

            const embed = new EmbedBuilder()
                .setTitle('🍿 YouTube Watch Together')
                .setDescription(`Click below to start watching videos together in **${channel.name}**!`)
                .setColor(0xFF0000)
                .setThumbnail('https://cdn.discordapp.com/app-icons/880218394199220334/ec9990264177d643d9377484d8525b6a.png')
                .addFields({ name: 'Link', value: `[👉 **Click here to join Watch Together**](${invite.url})` })
                .setFooter({ text: 'Powered by Discord Activities' });

            await interaction.reply({ embeds: [embed] });

        } catch (error) {
            console.error('[Watch] Error:', error);
            await interaction.reply({ content: '❌ Failed to start Watch Together. Make sure I have permissions!', ephemeral: true });
        }
    },
};
