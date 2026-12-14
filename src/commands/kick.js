const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('kick')
        .setDescription('Kick a member from the server')
        .addUserOption(opt => opt
            .setName('user')
            .setDescription('User to kick')
            .setRequired(true))
        .addStringOption(opt => opt
            .setName('reason')
            .setDescription('Reason for kick'))
        .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),

    async execute(interaction) {
        const target = interaction.options.getUser('user');
        const reason = interaction.options.getString('reason') || 'No reason provided';
        const member = await interaction.guild.members.fetch(target.id).catch(() => null);

        if (!member) {
            return interaction.reply({ content: '❌ User not found in this server.', ephemeral: true });
        }

        if (!member.kickable) {
            return interaction.reply({ content: '❌ I cannot kick this user. They may have higher permissions than me.', ephemeral: true });
        }

        if (member.id === interaction.user.id) {
            return interaction.reply({ content: '❌ You cannot kick yourself.', ephemeral: true });
        }

        try {
            await member.kick(reason);

            const embed = new EmbedBuilder()
                .setColor('#ef4444')
                .setTitle('👢 User Kicked')
                .addFields(
                    { name: 'User', value: `${target.tag}`, inline: true },
                    { name: 'Kicked by', value: `${interaction.user.tag}`, inline: true },
                    { name: 'Reason', value: reason }
                )
                .setTimestamp();

            await interaction.reply({ embeds: [embed] });
        } catch (err) {
            console.error('[Kick]', err);
            await interaction.reply({ content: '❌ Failed to kick user.', ephemeral: true });
        }
    }
};
