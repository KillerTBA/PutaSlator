const { SlashCommandBuilder } = require('discord.js');
const { economyService, registry } = require('../economy');

const buyChoices = registry.listPublicPlates().map(item => ({
    name: `${item.displayName} (${item.price.toLocaleString()})`,
    value: item.id
}));

module.exports = {
    data: new SlashCommandBuilder()
        .setName('buy')
        .setDescription('Buy a Name Plate directly')
        .addStringOption(option =>
            option.setName('plate')
                .setDescription('Plate to buy')
                .setRequired(true)
                .addChoices(...buyChoices)),

    async execute(interaction) {
        const plateId = interaction.options.getString('plate', true);
        const plate = registry.getPlateById(plateId);
        if (!plate || plate.id === registry.DEFAULT_PLATE.id) {
            await interaction.reply({ content: 'Invalid plate selection.', ephemeral: true });
            return;
        }

        const result = await economyService.purchasePlate(interaction.guildId, interaction.user.id, plate.id);
        if (!result.ok) {
            if (result.reason === 'already_owned') {
                await interaction.reply({ content: 'You already own this plate.', ephemeral: true });
                return;
            }
            if (result.reason === 'insufficient_funds') {
                await interaction.reply({
                    content: `Insufficient credits. Required: ${plate.price.toLocaleString()}, Balance: ${(result.balance || 0).toLocaleString()}`,
                    ephemeral: true
                });
                return;
            }
            await interaction.reply({ content: 'Purchase failed.', ephemeral: true });
            return;
        }

        await interaction.reply({
            content: `Purchase complete: ${plate.displayName}. Remaining balance: ${result.balance.toLocaleString()}`,
            ephemeral: true
        });
    }
};
