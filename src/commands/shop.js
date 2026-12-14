const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    AttachmentBuilder
} = require('discord.js');
const { shopService } = require('../economy');

const SHOP_IDLE_TIMEOUT_MS = Math.max(20000, Number(process.env.SHOP_IDLE_TIMEOUT_MS || 90000));
const SHOP_MAX_LIFETIME_MS = Math.max(SHOP_IDLE_TIMEOUT_MS, Number(process.env.SHOP_MAX_LIFETIME_MS || 600000));

function buildShopEmbed(view, footerText) {
    const plate = view.plate;
    const ownership = view.owned ? 'Owned' : 'Not Owned';
    const equipped = view.equipped ? 'Equipped' : 'Not Equipped';

    return new EmbedBuilder()
        .setColor(0x1e3a8a)
        .setTitle('Name Plate Shop')
        .setDescription(plate.displayName)
        .addFields(
            { name: 'Tier', value: `${plate.tier} - ${plate.rarity}`, inline: true },
            { name: 'Price', value: `${plate.price.toLocaleString()} credits`, inline: true },
            { name: 'Status', value: `${ownership} - ${equipped}`, inline: true },
            { name: 'Balance', value: `${view.balance.toLocaleString()} credits`, inline: true },
            { name: 'Page', value: `${view.page + 1}/${view.total}`, inline: true },
            { name: 'Description', value: plate.description, inline: false }
        )
        .setFooter({ text: footerText || `Session active. Closes after ${Math.ceil(SHOP_IDLE_TIMEOUT_MS / 1000)}s of inactivity.` })
        .setImage('attachment://plate-preview.png');
}

function buildControls(sessionId, disabled = false) {
    return [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`shop:${sessionId}:prev`)
                .setLabel('Previous')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(disabled),
            new ButtonBuilder()
                .setCustomId(`shop:${sessionId}:next`)
                .setLabel('Next')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(disabled),
            new ButtonBuilder()
                .setCustomId(`shop:${sessionId}:preview`)
                .setLabel('Preview')
                .setStyle(ButtonStyle.Primary)
                .setDisabled(disabled),
            new ButtonBuilder()
                .setCustomId(`shop:${sessionId}:buy`)
                .setLabel('Buy')
                .setStyle(ButtonStyle.Success)
                .setDisabled(disabled)
        )
    ];
}

function buildAttachment(previewPath) {
    return new AttachmentBuilder(previewPath, { name: 'plate-preview.png' });
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('shop')
        .setDescription('Browse and purchase Name Plates'),

    async execute(interaction) {
        const ownerId = interaction.user.id;
        const sessionId = interaction.id.slice(-10);
        let page = 0;
        let busy = false;
        let ended = false;

        await interaction.deferReply();

        const renderState = async (targetInteraction = null, footerText = null) => {
            const view = await shopService.getViewModel(interaction.guildId, ownerId, page);
            const embed = buildShopEmbed(view, footerText);
            const payload = {
                embeds: [embed],
                files: [buildAttachment(view.previewPath)],
                components: buildControls(sessionId, false)
            };

            if (targetInteraction) {
                await targetInteraction.update(payload);
                return;
            }

            await interaction.editReply(payload);
        };

        await renderState();
        const message = await interaction.fetchReply();

        const ownerCollector = message.createMessageComponentCollector({
            filter: i => i.customId.startsWith(`shop:${sessionId}:`) && i.user.id === ownerId,
            time: SHOP_MAX_LIFETIME_MS,
            idle: SHOP_IDLE_TIMEOUT_MS
        });

        const guardCollector = message.createMessageComponentCollector({
            filter: i => i.customId.startsWith(`shop:${sessionId}:`) && i.user.id !== ownerId,
            time: SHOP_MAX_LIFETIME_MS
        });

        guardCollector.on('collect', async (buttonInteraction) => {
            await buttonInteraction.reply({
                content: 'Only the user who opened this shop can interact with it.',
                ephemeral: true
            }).catch(() => { });
        });

        ownerCollector.on('collect', async (buttonInteraction) => {
            if (busy) {
                await buttonInteraction.reply({
                    content: 'Shop is processing your previous action.',
                    ephemeral: true
                });
                return;
            }

            busy = true;
            try {
                ownerCollector.resetTimer({ time: SHOP_MAX_LIFETIME_MS, idle: SHOP_IDLE_TIMEOUT_MS });

                const action = buttonInteraction.customId.split(':')[2];
                if (action === 'prev') {
                    page = shopService.clampPage(page - 1);
                    await renderState(buttonInteraction);
                } else if (action === 'next') {
                    page = shopService.clampPage(page + 1);
                    await renderState(buttonInteraction);
                } else if (action === 'preview') {
                    await renderState(buttonInteraction);
                } else if (action === 'buy') {
                    const plate = shopService.getPlateAtPage(page);
                    const result = await shopService.buy(interaction.guildId, ownerId, plate.id);

                    if (!result.ok) {
                        let reason = 'Purchase failed.';
                        if (result.reason === 'already_owned') reason = 'You already own this plate.';
                        if (result.reason === 'insufficient_funds') reason = 'Insufficient credits for this purchase.';
                        await buttonInteraction.reply({ content: reason, ephemeral: true });
                        await renderState();
                    } else {
                        await buttonInteraction.reply({
                            content: `Purchase complete: ${plate.displayName}`,
                            ephemeral: true
                        });
                        await renderState();
                    }
                }
            } catch {
                if (!buttonInteraction.replied && !buttonInteraction.deferred) {
                    await buttonInteraction.reply({ content: 'Shop action failed.', ephemeral: true });
                }
            } finally {
                busy = false;
            }
        });

        ownerCollector.on('end', async (_collected, reason) => {
            if (ended) return;
            ended = true;
            guardCollector.stop('owner-ended');

            let footer = 'Shop session expired. Run /shop to open again.';
            if (reason === 'idle') {
                footer = 'Shop session expired due to inactivity. Run /shop to open again.';
            } else if (reason === 'time') {
                footer = 'Shop session reached max lifetime. Run /shop to open again.';
            }

            try {
                const view = await shopService.getViewModel(interaction.guildId, ownerId, page);
                const embed = buildShopEmbed(view, footer);
                await interaction.editReply({
                    embeds: [embed],
                    files: [buildAttachment(view.previewPath)],
                    components: buildControls(sessionId, true)
                });
            } catch {
                // No-op on cleanup failure.
            }
        });
    }
};
