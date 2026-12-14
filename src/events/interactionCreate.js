const { Events, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { translateTo, formatEngineLabel } = require('../utils/autoTranslate.js');
const { generateSpeech } = require('../utils/tts.js');
const profileStore = require('../utils/profileStore.js');
const { handleCommandError } = require('../utils/errorHandler.js');
const brain = require('../core/brain');
const analytics = require('../utils/commandAnalytics');

function normalizeEmbedText(text) {
    return String(text || '')
        .trim()
        .replace(/^\*\*|\*\*$/g, '');
}

function getEmbedFieldValue(embed, fieldName) {
    const field = embed?.fields?.find(entry => String(entry?.name || '').toLowerCase() === fieldName.toLowerCase());
    return normalizeEmbedText(field?.value || '');
}

function getSourceTextFromEmbed(embed) {
    return getEmbedFieldValue(embed, 'Original') || normalizeEmbedText(embed?.description || '');
}

function getSpeechTextFromEmbed(embed) {
    return getEmbedFieldValue(embed, 'English')
        || getEmbedFieldValue(embed, 'Spanish')
        || getSourceTextFromEmbed(embed);
}

function getAccentFromEmbed(embed) {
    if (getEmbedFieldValue(embed, 'Spanish') || embed?.title?.includes('Spanish')) {
        return 'Spanish';
    }
    return 'American';
}

module.exports = {
    name: Events.InteractionCreate,
    async execute(interaction) {
        if (interaction.isChatInputCommand() || interaction.isContextMenuCommand()) {
            const command = interaction.client.commands.get(interaction.commandName);

            if (!command) {
                console.error(`No command matching ${interaction.commandName} was found.`);
                brain.reportIssue('command-router', new Error(`Missing command: ${interaction.commandName}`), 'error');
                return;
            }

            const _start = Date.now();
            try {
                await command.execute(interaction);
                analytics.recordUsage(interaction.commandName, interaction.user.id, interaction.guild?.id || 'dm', { duration: Date.now() - _start, error: false });
                if (interaction.guild) {
                    profileStore.trackCommand(interaction.guild.id, interaction.user.id);
                    // PutaSlator earns XP for every command it handles
                    profileStore.trackCommand(interaction.guild.id, '1447015412259750079');
                }
            } catch (error) {
                analytics.recordUsage(interaction.commandName, interaction.user.id, interaction.guild?.id || 'dm', { duration: Date.now() - _start, error: true });
                if (interaction.guild) profileStore.trackCommand(interaction.guild.id, '1447015412259750079');
                await handleCommandError(interaction, interaction.commandName, error);
            }
            return;
        }

        if (!interaction.isButton()) return;

        if (interaction.customId === 'speak') {
            const embed = interaction.message.embeds[0];
            const textToSpeak = getSpeechTextFromEmbed(embed);
            const accent = getAccentFromEmbed(embed);

            await interaction.deferReply({ ephemeral: true });

            try {
                if (!textToSpeak) {
                    await interaction.editReply({ content: 'There is no translatable text to speak in this message.' });
                    return;
                }

                const audioStream = await generateSpeech(textToSpeak, { accent });
                const chunks = [];
                for await (const chunk of audioStream) {
                    chunks.push(chunk);
                }
                const audioBuffer = Buffer.concat(chunks);

                await interaction.editReply({
                    content: `Generated ${accent} TTS`,
                    files: [{ attachment: audioBuffer, name: 'tts_output.mp3' }]
                });
            } catch (error) {
                console.error(error);
                await interaction.editReply({ content: 'Failed to generate TTS.' });
            }
            return;
        }

        if (!interaction.customId.startsWith('translate_')) return;

        const targetLangCode = interaction.customId.split('_')[1];
        const targetLang = targetLangCode === 'en' ? 'English' : 'Spanish';
        const sourceEmbed = interaction.message.embeds[0];
        const textToTranslate = getSourceTextFromEmbed(sourceEmbed);

        await interaction.deferReply({ ephemeral: true });

        try {
            if (!textToTranslate) {
                await interaction.editReply({ content: 'There is no text in this message to translate.' });
                return;
            }

            const translated = await translateTo(textToTranslate, targetLangCode, { detailed: true });
            const translatedText = translated?.translation || null;
            const engine = translated?.engine || null;
            const slangNotes = translated?.slangNotes || null;

            if (!translatedText) {
                await interaction.editReply({ content: 'Translation failed. Please try again.' });
                return;
            }

            const embed = new EmbedBuilder()
                .setColor(0x00FF00)
                .setTitle(`Translated to ${targetLang}`)
                .addFields(
                    { name: 'Original', value: textToTranslate },
                    { name: targetLang, value: translatedText }
                )
                .setFooter({ text: `AI Translation | engine: ${formatEngineLabel(engine)}` });

            if (slangNotes && slangNotes.length > 0) {
                const uniqueNotes = [];
                const seenWords = new Set();
                for (const note of slangNotes) {
                    if (!seenWords.has(note.word)) {
                        seenWords.add(note.word);
                        uniqueNotes.push(note);
                    }
                }
                const slangText = uniqueNotes.map(n => `- **${n.word}**: ${n.meaning}`).join('\n');
                embed.addFields({ name: '📖 Slang Detected', value: slangText });
            }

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
            console.error(error);
            await interaction.editReply({ content: 'Failed to translate text.' });
        }
    }
};
