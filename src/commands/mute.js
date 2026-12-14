const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('mute')
        .setDescription('Timeout a member')
        .addUserOption(opt => opt
            .setName('user')
            .setDescription('User to mute')
            .setRequired(true))
        .addStringOption(opt => opt
            .setName('duration')
            .setDescription('Duration (e.g., 10m, 1h, 1d)')
            .setRequired(true))
        .addStringOption(opt => opt
            .setName('reason')
            .setDescription('Reason for mute'))
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

    async execute(interaction) {
        const target = interaction.options.getUser('user');
        const durationStr = interaction.options.getString('duration');
        const reason = interaction.options.getString('reason') || 'No reason provided';

        const member = await interaction.guild.members.fetch(target.id).catch(() => null);
        if (!member) {
            return interaction.reply({ content: '❌ User not found in this server.', ephemeral: true });
        }

        if (!member.moderatable) {
            return interaction.reply({ content: '❌ I cannot mute this user.', ephemeral: true });
        }

        const ms = parseTime(durationStr);
        if (!ms || ms < 1000) {
            return interaction.reply({ content: '❌ Invalid duration. Use: 10m, 1h, 1d', ephemeral: true });
        }

        // Discord timeout max is 28 days
        const maxMs = 28 * 24 * 60 * 60 * 1000;
        if (ms > maxMs) {
            return interaction.reply({ content: '❌ Maximum timeout duration is 28 days.', ephemeral: true });
        }

        try {
            await member.timeout(ms, reason);

            const embed = new EmbedBuilder()
                .setColor('#f59e0b')
                .setTitle('🔇 User Muted')
                .addFields(
                    { name: 'User', value: `${target.tag}`, inline: true },
                    { name: 'Duration', value: durationStr, inline: true },
                    { name: 'Muted by', value: `${interaction.user.tag}`, inline: true },
                    { name: 'Reason', value: reason }
                )
                .setTimestamp();

            await interaction.reply({ embeds: [embed] });
        } catch (err) {
            console.error('[Mute]', err);
            await interaction.reply({ content: '❌ Failed to mute user.', ephemeral: true });
        }
    }
};

function parseTime(str) {
    const regex = /(\d+)\s*(s|m|h|d)/gi;
    let totalMs = 0;
    let match;

    while ((match = regex.exec(str)) !== null) {
        const value = parseInt(match[1]);
        const unit = match[2].toLowerCase();

        if (unit === 's') totalMs += value * 1000;
        else if (unit === 'm') totalMs += value * 60 * 1000;
        else if (unit === 'h') totalMs += value * 60 * 60 * 1000;
        else if (unit === 'd') totalMs += value * 24 * 60 * 60 * 1000;
    }

    return totalMs;
}
