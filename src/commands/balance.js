const { SlashCommandBuilder, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const { economyService, registry, renderer } = require('../economy');
const { resolveDisplayName, resolveDisplayAvatar } = require('../utils/displayName');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('balance')
        .setDescription('View your credit balance'),

    async execute(interaction) {
        await interaction.deferReply({ ephemeral: true });

        const user = await economyService.getUser(interaction.guildId, interaction.user.id);
        const equipped = registry.getPlateById(user.equippedPlateId) || registry.DEFAULT_PLATE;
        const displayName = await resolveDisplayName(interaction, interaction.user);
        const avatarUrl = await resolveDisplayAvatar(interaction, interaction.user, { extension: 'png', size: 128 });

        try {
            const image = await renderer.renderBalanceCard({
                username: displayName,
                avatarUrl,
                balance: user.credits,
                equippedPlateName: equipped.displayName,
                accentColor: getTierAccent(equipped)
            });

            const attachment = new AttachmentBuilder(image, { name: 'balance.png' });
            await interaction.editReply({ files: [attachment] });
        } catch (err) {
            console.error('[Balance] Card render failed:', err);
            const embed = new EmbedBuilder()
                .setColor(0x1d4ed8)
                .setTitle('Credit Balance')
                .setDescription(displayName)
                .addFields(
                    { name: 'Available Credits', value: `${user.credits.toLocaleString()}`, inline: true },
                    { name: 'Equipped', value: equipped.displayName, inline: true }
                );
            await interaction.editReply({ embeds: [embed] });
        }
    }
};

function getTierAccent(plate) {
    const tier = String(plate?.tier || '').toLowerCase();
    if (tier.includes('x') || tier.includes('mythic')) return '#ffcc66';
    if (tier.includes('ix') || tier.includes('legend')) return '#ff9f4f';
    if (tier.includes('viii') || tier.includes('epic')) return '#c78bff';
    if (tier.includes('vii')) return '#6ea8ff';
    if (tier.includes('vi')) return '#4ee3d0';
    if (tier.includes('v')) return '#4cd964';
    if (tier.includes('iv')) return '#57c1ff';
    if (tier.includes('iii')) return '#74a8ff';
    if (tier.includes('ii')) return '#8ea1ff';
    return '#3b82f6';
}
