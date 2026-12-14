const { SlashCommandBuilder } = require('discord.js');
const { economyService, registry } = require('../economy');

const plateChoices = [
    { name: registry.DEFAULT_PLATE.displayName, value: registry.DEFAULT_PLATE.id },
    ...registry.listPlates().map(item => ({ name: item.displayName, value: item.id }))
];

module.exports = {
    data: new SlashCommandBuilder()
        .setName('equip')
        .setDescription('Equip an owned Name Plate')
        .addStringOption(option =>
            option.setName('plate')
                .setDescription('Plate to equip')
                .setRequired(true)
                .addChoices(...plateChoices)),

    async execute(interaction) {
        const plateId = interaction.options.getString('plate', true);
        const result = await economyService.equipPlate(interaction.guildId, interaction.user.id, plateId);
        if (!result.ok) {
            const reason = result.reason === 'not_owned'
                ? 'You do not own this plate.'
                : 'Plate selection is invalid.';
            await interaction.reply({ content: reason, ephemeral: true });
            return;
        }

        const equipped = registry.getPlateById(result.equippedPlateId) || registry.DEFAULT_PLATE;
        await interaction.reply({
            content: `Equipped plate: ${equipped.displayName}`,
            ephemeral: true
        });
    }
};
