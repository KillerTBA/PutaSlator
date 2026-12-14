const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ban')
        .setDescription('Ban a member from the server')
        .addUserOption(opt => opt
            .setName('user')
            .setDescription('User to ban')
            .setRequired(true))
        .addStringOption(opt => opt
            .setName('reason')
            .setDescription('Reason for ban'))
        .addIntegerOption(opt => opt
            .setName('days')
            .setDescription('Days of messages to delete (0-7)')
            .setMinValue(0)
            .setMaxValue(7))
        .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),

    async execute(interaction) {
        const target = interaction.options.getUser('user');
        const reason = interaction.options.getString('reason') || 'No reason provided';
        const days = interaction.options.getInteger('days') || 0;
        const member = await interaction.guild.members.fetch(target.id).catch(() => null);

        if (member) {
            if (!member.bannable) {
                return interaction.reply({ content: '❌ I cannot ban this user. They may have higher permissions than me.', ephemeral: true });
            }

            if (member.id === interaction.user.id) {
                return interaction.reply({ content: '❌ You cannot ban yourself.', ephemeral: true });
            }
        }

        try {
            await interaction.guild.members.ban(target.id, {
                reason: reason,
                deleteMessageDays: days
            });

            const embed = new EmbedBuilder()
                .setColor('#dc2626')
                .setTitle('🔨 User Banned')
                .addFields(
                    { name: 'User', value: `${target.tag}`, inline: true },
                    { name: 'Banned by', value: `${interaction.user.tag}`, inline: true },
                    { name: 'Reason', value: reason },
                    { name: 'Messages Deleted', value: `${days} day(s)`, inline: true }
                )
                .setTimestamp();

            await interaction.reply({ embeds: [embed] });
        } catch (err) {
            console.error('[Ban]', err);
            await interaction.reply({ content: '❌ Failed to ban user.', ephemeral: true });
        }
    }
};
