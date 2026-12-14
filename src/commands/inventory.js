const { SlashCommandBuilder, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const { economyService, registry, renderer } = require('../economy');
const { resolveDisplayName } = require('../utils/displayName');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('inventory')
        .setDescription('View owned Name Plates')
        .addUserOption(option =>
            option
                .setName('user')
                .setDescription('User to inspect')
                .setRequired(false)
        ),

    async execute(interaction) {
        const targetUser = interaction.options.getUser('user') || interaction.user;
        const displayName = await resolveDisplayName(interaction, targetUser);
        const user = await economyService.getUser(interaction.guildId, targetUser.id);
        const catalog = registry.listPlates();
        const ownedPlates = catalog.filter(item => user.inventory.includes(item.id));
        const equipped = registry.getPlateById(user.equippedPlateId) || registry.DEFAULT_PLATE;

        const embed = new EmbedBuilder()
            .setColor(0x0f766e)
            .setTitle('Name Plate Inventory')
            .setDescription(displayName)
            .addFields(
                { name: 'Balance', value: `${user.credits.toLocaleString()} credits`, inline: true },
                { name: 'Equipped', value: `${equipped.displayName}`, inline: true },
                { name: 'Owned Count', value: `${ownedPlates.length}`, inline: true },
                {
                    name: 'Owned Plates',
                    value: ownedPlates.length > 0
                        ? ownedPlates.slice(0, 10).map(item => `${item.displayName} (${item.id})`).join('\n')
                        : 'No purchased plates yet.',
                    inline: false
                }
            );

        if (ownedPlates.length > 10) {
            embed.addFields({
                name: 'More',
                value: `+${ownedPlates.length - 10} additional owned plate${ownedPlates.length - 10 === 1 ? '' : 's'}`,
                inline: false
            });
        }

        try {
            const image = await renderer.renderInventoryCard({
                username: displayName,
                balance: user.credits,
                equippedPlate: equipped,
                ownedPlates
            });
            const attachment = new AttachmentBuilder(image, { name: 'inventory-card.png' });
            embed.setImage('attachment://inventory-card.png');
            await interaction.reply({ embeds: [embed], files: [attachment] });
            return;
        } catch {
            // Fall through to text-only embed if render fails.
        }

        await interaction.reply({ embeds: [embed] });
    }
};
