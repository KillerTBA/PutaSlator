const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getXpEventState } = require('../utils/profileStore');

const OWNER_ID = process.env.OWNER_ID;
const MAJO_ID = '949753510617034792';

module.exports = {
    data: new SlashCommandBuilder()
        .setName('xpinfo')
        .setDescription('📊 View current XP event details (restricted)'),

    async execute(interaction) {
        // Restricted to owner and Majo
        if (interaction.user.id !== OWNER_ID && interaction.user.id !== MAJO_ID && interaction.user.id !== '660557476776902675') {
            return interaction.reply({
                content: '🔒 This command is restricted.',
                ephemeral: true
            });
        }

        const state = getXpEventState();

        if (!state.active) {
            const embed = new EmbedBuilder()
                .setColor(0x555555)
                .setTitle('📊 XP Event Info')
                .setDescription('No XP event is currently active.')
                .setTimestamp();

            return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        const expiresUnix = Math.floor(state.expiresAt / 1000);
        const remainingMs = state.expiresAt - Date.now();
        const remainingHours = Math.floor(remainingMs / 3600000);
        const remainingMinutes = Math.floor((remainingMs % 3600000) / 60000);

        const embed = new EmbedBuilder()
            .setColor(0xFFD700)
            .setTitle(`⚡ ${state.label || 'XP Event'} — Active`)
            .addFields(
                { name: '🔢 Multiplier', value: `**${state.multiplier}x**`, inline: true },
                { name: '⏰ Ends', value: `<t:${expiresUnix}:F>`, inline: true },
                { name: '⏳ Remaining', value: `**${remainingHours}h ${remainingMinutes}m**`, inline: true },
                { name: '🔄 Countdown', value: `<t:${expiresUnix}:R>`, inline: false }
            )
            .setFooter({ text: 'PutaSlator • XP Event Info' })
            .setTimestamp();

        return interaction.reply({ embeds: [embed], ephemeral: true });
    }
};
