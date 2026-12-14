const { ContextMenuCommandBuilder, ApplicationCommandType, ApplicationIntegrationType, InteractionContextType, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { translateTo, formatEngineLabel } = require('../utils/autoTranslate');

function normalizeText(value) {
    return String(value || '')
        .trim()
        .replace(/^['"`]+|['"`]+$/g, '')
        .replace(/\s+/g, ' ')
        .toLowerCase();
}

module.exports = {
    data: new ContextMenuCommandBuilder()
        .setName('Translate')
        .setType(ApplicationCommandType.Message)
        .setIntegrationTypes([
            ApplicationIntegrationType.GuildInstall,
            ApplicationIntegrationType.UserInstall
        ])
        .setContexts([
            InteractionContextType.Guild,
            InteractionContextType.BotDM,
            InteractionContextType.PrivateChannel
        ]),

    async execute(interaction) {
        const text = interaction.targetMessage.content;

        if (!text) {
            return interaction.reply({ content: 'There is no text content in this message to translate.', ephemeral: true });
        }

        await interaction.deferReply({ ephemeral: true });

        try {
            const normalizedOriginal = normalizeText(text);

            let targetLang = 'en';
            let result = await translateTo(text, 'en', { detailed: true });
            let translated = result?.translation || null;
            let engine = result?.engine || null;

            if (!translated || normalizeText(translated) === normalizedOriginal) {
                targetLang = 'es';
                result = await translateTo(text, 'es', { detailed: true });
                translated = result?.translation || null;
                engine = result?.engine || null;
            }

            if (!translated || normalizeText(translated) === normalizedOriginal) {
                await interaction.editReply({ content: 'Could not produce a useful translation for this message.' });
                return;
            }

            const targetName = targetLang === 'en' ? 'English' : 'Spanish';

            const embed = new EmbedBuilder()
                .setColor(0x0099FF)
                .setTitle(`Translated to ${targetName}`)
                .addFields(
                    { name: 'Original', value: text },
                    { name: targetName, value: translated }
                )
                .setFooter({ text: `AI Translation | engine: ${formatEngineLabel(engine)}` });

            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId('translate_en')
                    .setLabel('To English')
                    .setStyle(ButtonStyle.Primary),
                new ButtonBuilder()
                    .setCustomId('translate_es')
                    .setLabel('To Spanish')
                    .setStyle(ButtonStyle.Primary),
                new ButtonBuilder()
                    .setCustomId('speak')
                    .setLabel('Speak')
                    .setStyle(ButtonStyle.Secondary)
            );

            await interaction.editReply({ embeds: [embed], components: [row] });
        } catch (error) {
            console.error('[TranslateContext] Error:', error.message);
            await interaction.editReply({ content: 'Failed to translate text.' });
        }
    }
};
