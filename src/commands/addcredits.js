const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { economyService } = require('../economy');

const OWNER_ID = '460102380961267723';

module.exports = {
    data: new SlashCommandBuilder()
        .setName('addcredits')
        .setDescription('Owner only: add credits to a user')
        .addUserOption(opt =>
            opt.setName('user')
                .setDescription('The user to give credits to')
                .setRequired(true))
        .addIntegerOption(opt =>
            opt.setName('amount')
                .setDescription('Amount of credits to add')
                .setRequired(true)
                .setMinValue(1)),

    async execute(interaction) {
        if (interaction.user.id !== OWNER_ID) {
            return interaction.reply({ content: '❌ You are not authorized to use this command.', ephemeral: true });
        }

        await interaction.deferReply({ ephemeral: true });

        const target = interaction.options.getUser('user');
        const amount = interaction.options.getInteger('amount');

        const { balance } = await economyService.addCredits(interaction.guildId, target.id, amount);
        const newBalance = balance;

        const embed = new EmbedBuilder()
            .setColor(0x22c55e)
            .setTitle('✅ Credits Added')
            .addFields(
                { name: 'User', value: `<@${target.id}>`, inline: true },
                { name: 'Added', value: `🪙 ${amount.toLocaleString()}`, inline: true },
                { name: 'New Balance', value: `🪙 ${newBalance.toLocaleString()}`, inline: true }
            );

        await interaction.editReply({ embeds: [embed] });
    }
};
