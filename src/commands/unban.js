const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('unban')
        .setDescription('Unban a member from the server')
        .addUserOption(opt => opt
            .setName('user')
            .setDescription('User to unban (by ID or mention)')
            .setRequired(true))
        .addStringOption(opt => opt
            .setName('reason')
            .setDescription('Reason for unban'))
        .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),

    async execute(interaction) {
        const target = interaction.options.getUser('user');
        const reason = interaction.options.getString('reason') || 'No reason provided';

        try {
            await interaction.guild.bans.remove(target.id, reason);

            const embed = new EmbedBuilder()
                .setColor('#10b981') // Green for unban
                .setTitle('🔓 User Unbanned')
                .addFields(
                    { name: 'User', value: `${target.tag} (${target.id})`, inline: false },
                    { name: 'Unbanned by', value: `${interaction.user.tag}`, inline: true },
                    { name: 'Reason', value: reason, inline: true }
                )
                .setTimestamp();

            await interaction.reply({ embeds: [embed] });
        } catch (err) {
            if (err.code === 10026) { // Unknown Ban error code
                return interaction.reply({ content: '❌ This user is not banned.', ephemeral: true });
            }
            console.error('[Unban]', err);
            await interaction.reply({ content: '❌ Failed to unban user.', ephemeral: true });
        }
    }
};
