const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const brain = require('../core/brain');
const { checkRateLimit } = require('../utils/rateLimiter');
const { translateTo, formatEngineLabel } = require('../utils/autoTranslate');
const config = require('../config');

function heuristicLanguageGuess(text) {
    const value = String(text || '').trim().toLowerCase();
    if (!value) return 'unknown';

    if (/[áéíóúñ¿¡]/i.test(value)) return 'spanish';
    if (/\b(el|la|los|las|de|que|por|para|como|estoy|eres|una|un|pero|pais)\b/i.test(value)) {
        return 'spanish';
    }
    if (/\b(the|and|you|are|is|what|why|with|for|this|that|your|my|have|dont|don't)\b/i.test(value)) {
        return 'english';
    }
    return 'unknown';
}

function normalizeLanguageGuess(value) {
    const text = String(value || '').trim().toLowerCase();
    if (text.includes('spanish') || text.includes('espanol') || text.includes('español')) return 'spanish';
    if (text.includes('english')) return 'english';
    return 'unknown';
}

async function detectLanguage(text) {
    const heuristic = heuristicLanguageGuess(text);
    if (heuristic !== 'unknown') return heuristic;
    if (!brain.ai.model) return 'unknown';

    try {
        const prompt = `Identify whether this text is closer to English or Spanish.\nRespond with only one word: English, Spanish, or Unknown.\n\nText: "${text}"`;
        const result = await brain.ai.model.generateContent(prompt);
        return normalizeLanguageGuess(result.response.text());
    } catch {
        return 'unknown';
    }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('translate')
        .setDescription('AI-powered translation with slang understanding')
        .addStringOption(option =>
            option.setName('text')
                .setDescription('The text to translate')
                .setRequired(true))
        .addStringOption(option =>
            option.setName('to')
                .setDescription('Target language')
                .addChoices(
                    { name: 'English', value: 'en' },
                    { name: 'Spanish', value: 'es' },
                    { name: 'Auto-detect', value: 'auto' }
                )),

    async execute(interaction) {
        const rateCheck = checkRateLimit(interaction.user.id, 'translate', config.rateLimits.translate);
        if (rateCheck !== true) {
            const seconds = Math.ceil(rateCheck / 1000);
            return interaction.reply({
                content: `Wait ${seconds}s before translating again.`,
                ephemeral: true
            });
        }

        await interaction.deferReply();

        const text = interaction.options.getString('text');
        let targetLang = interaction.options.getString('to') || 'auto';

        try {
            if (targetLang === 'auto') {
                const detected = await detectLanguage(text);
                if (detected === 'spanish') {
                    targetLang = 'en';
                } else if (detected === 'english') {
                    targetLang = 'es';
                } else {
                    targetLang = 'en';
                }
            }

            const translated = await translateTo(text, targetLang, { detailed: true });
            const translation = translated?.translation || null;
            const engine = translated?.engine || null;

            if (!translation) {
                throw new Error('Could not produce a useful translation.');
            }

            const targetName = targetLang === 'en' ? 'English' : 'Spanish';

            const embed = new EmbedBuilder()
                .setColor('#8b5cf6')
                .setTitle(`AI Translation to ${targetName}`)
                .addFields(
                    { name: 'Original', value: text },
                    { name: targetName, value: translation }
                )
                .setFooter({ text: `AI Translation | engine: ${formatEngineLabel(engine)} | ${interaction.user.username}` })
                .setTimestamp();

            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId('speak')
                    .setLabel('Speak')
                    .setStyle(ButtonStyle.Secondary)
            );

            await interaction.editReply({ embeds: [embed], components: [row] });
        } catch (error) {
            console.error('[Translate] Error:', error.message);

            const embed = new EmbedBuilder()
                .setColor(0x0099FF)
                .setTitle('Translation Request')
                .setDescription(text)
                .setFooter({ text: 'Select a language to translate to' });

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
        }
    }
};
