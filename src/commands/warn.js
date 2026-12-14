const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { warnings } = require('../utils/dataStore');

// Warnings now persist across restarts! 🎉

module.exports = {
    data: new SlashCommandBuilder()
        .setName('warn')
        .setDescription('Warn a user or view warnings')
        .addSubcommand(sub => sub
            .setName('add')
            .setDescription('Warn a user')
            .addUserOption(opt => opt
                .setName('user')
                .setDescription('User to warn')
                .setRequired(true))
            .addStringOption(opt => opt
                .setName('reason')
                .setDescription('Reason for warning')
                .setRequired(true)))
        .addSubcommand(sub => sub
            .setName('list')
            .setDescription('View warnings for a user')
            .addUserOption(opt => opt
                .setName('user')
                .setDescription('User to check')
                .setRequired(true)))
        .addSubcommand(sub => sub
            .setName('clear')
            .setDescription('Clear all warnings for a user')
            .addUserOption(opt => opt
                .setName('user')
                .setDescription('User to clear warnings for')
                .setRequired(true)))
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        const target = interaction.options.getUser('user');
        const guildId = interaction.guild.id;
        const key = `${guildId}-${target.id}`;

        if (sub === 'add') {
            const reason = interaction.options.getString('reason');

            if (!warnings.has(key)) {
                warnings.set(key, []);
            }

            const userWarns = warnings.get(key);
            userWarns.push({
                reason: reason,
                moderator: interaction.user.tag,
                timestamp: Date.now()
            });

            const embed = new EmbedBuilder()
                .setColor('#f59e0b')
                .setTitle('⚠️ Warning Issued')
                .addFields(
                    { name: 'User', value: `${target.tag}`, inline: true },
                    { name: 'Warned by', value: `${interaction.user.tag}`, inline: true },
                    { name: 'Total Warnings', value: `${userWarns.length}`, inline: true },
                    { name: 'Reason', value: reason }
                )
                .setTimestamp();

            // DM the user
            try {
                await target.send(`⚠️ You have been warned in **${interaction.guild.name}**\n**Reason:** ${reason}`);
            } catch {
                // User has DMs disabled
            }

            await interaction.reply({ embeds: [embed] });
        }

        else if (sub === 'list') {
            const userWarns = warnings.get(key) || [];

            if (userWarns.length === 0) {
                return interaction.reply({ content: `✅ ${target.tag} has no warnings.`, ephemeral: true });
            }

            const warnList = userWarns.map((w, i) => {
                const date = new Date(w.timestamp).toLocaleDateString();
                return `**${i + 1}.** ${w.reason}\n   *By ${w.moderator} on ${date}*`;
            }).join('\n\n');

            const embed = new EmbedBuilder()
                .setColor('#3b82f6')
                .setTitle(`📋 Warnings for ${target.tag}`)
                .setDescription(warnList)
                .setFooter({ text: `Total: ${userWarns.length} warning(s)` });

            await interaction.reply({ embeds: [embed] });
        }

        else if (sub === 'clear') {
            warnings.delete(key);

            const embed = new EmbedBuilder()
                .setColor('#10b981')
                .setTitle('✅ Warnings Cleared')
                .setDescription(`All warnings for ${target.tag} have been removed.`);

            await interaction.reply({ embeds: [embed] });
        }
    }
};
