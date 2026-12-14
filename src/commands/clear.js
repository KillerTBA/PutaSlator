const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('clear')
        .setDescription('Delete multiple messages')
        .addIntegerOption(opt => opt
            .setName('count')
            .setDescription('Number of messages to delete (1-100)')
            .setRequired(true)
            .setMinValue(1)
            .setMaxValue(100))
        .addUserOption(opt => opt
            .setName('user')
            .setDescription('Only delete messages from this user'))
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

    async execute(interaction) {
        const count = interaction.options.getInteger('count');
        const targetUser = interaction.options.getUser('user');

        await interaction.deferReply({ ephemeral: true });

        try {
            // Fetch messages
            const messages = await interaction.channel.messages.fetch({ limit: 100 });

            let toDelete = messages;
            if (targetUser) {
                toDelete = messages.filter(m => m.author.id === targetUser.id);
            }

            // Filter out messages older than 14 days (Discord limitation)
            const twoWeeksAgo = Date.now() - 14 * 24 * 60 * 60 * 1000;
            toDelete = toDelete.filter(m => m.createdTimestamp > twoWeeksAgo);

            // Take only the requested count
            const messagesToDelete = Array.from(toDelete.values()).slice(0, count);

            if (messagesToDelete.length === 0) {
                return interaction.editReply('❌ No messages found to delete.');
            }

            // Bulk delete
            const deleted = await interaction.channel.bulkDelete(messagesToDelete, true);

            const embed = new EmbedBuilder()
                .setColor('#10b981')
                .setTitle('🧹 Messages Cleared')
                .setDescription(`Deleted **${deleted.size}** message(s)${targetUser ? ` from ${targetUser.tag}` : ''}.`)
                .setFooter({ text: `Cleared by ${interaction.user.tag}` });

            await interaction.editReply({ embeds: [embed] });

            // Auto-delete the confirmation after 5 seconds
            setTimeout(() => {
                interaction.deleteReply().catch(() => { });
            }, 5000);

        } catch (err) {
            console.error('[Clear]', err);
            await interaction.editReply('❌ Failed to delete messages.');
        }
    }
};
