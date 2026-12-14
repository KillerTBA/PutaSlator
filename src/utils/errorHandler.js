/**
 * 🛡️ Premium Error Handler - Connected to Brain
 */

const { EmbedBuilder } = require('discord.js');
const brain = require('../core/brain');

/**
 * Get AI-powered error explanation
 */
async function getSmartErrorHelp(commandName, errorMessage, userInput = '') {
    if (!brain.ai.model) return null;

    try {
        const prompt = `A Discord bot command failed. Help the user.
Command: /${commandName}
Error: ${errorMessage}
${userInput ? `Input: "${userInput}"` : ''}

Format:
CAUSE: [1 sentence why]
FIX: [1-2 steps to fix]
TIP: [helpful tip]

Be friendly, under 100 words.`;

        const result = await brain.ai.model.generateContent(prompt);
        const text = result.response.text().trim();

        const causeMatch = text.match(/CAUSE:\s*(.+?)(?=FIX:|$)/si);
        const fixMatch = text.match(/FIX:\s*(.+?)(?=TIP:|$)/si);
        const tipMatch = text.match(/TIP:\s*(.+?)$/si);

        return {
            cause: causeMatch?.[1]?.trim() || 'Something unexpected happened.',
            fix: fixMatch?.[1]?.trim() || 'Try again in a moment.',
            tip: tipMatch?.[1]?.trim() || 'If issues persist, ask for help!'
        };
    } catch (e) {
        console.error('[ErrorHandler] AI failed:', e.message);
        return null;
    }
}

function createErrorEmbed(title, cause, fix, tip) {
    return new EmbedBuilder()
        .setColor('#ef4444')
        .setTitle(`❌ ${title}`)
        .addFields(
            { name: '🔍 What Happened', value: cause },
            { name: '🔧 How to Fix', value: fix },
            { name: '💡 Pro Tip', value: tip }
        )
        .setFooter({ text: '🧠 PutaSlator AI' })
        .setTimestamp();
}

async function handleCommandError(interaction, commandName, error, userInput = '') {
    console.error(`[${commandName}] Error:`, error.message || error);
    brain.reportIssue('command', error, 'error', { command: commandName, userInput });

    const aiHelp = await getSmartErrorHelp(commandName, error.message || String(error), userInput);

    const embed = aiHelp
        ? createErrorEmbed(`${commandName} had a problem`, aiHelp.cause, aiHelp.fix, aiHelp.tip)
        : createErrorEmbed(`${commandName} had a problem`, error.message || 'An unexpected error occurred.', 'Try again, or try different input.', 'Most issues are temporary!');

    try {
        if (interaction.deferred || interaction.replied) {
            await interaction.editReply({ embeds: [embed] });
        } else {
            await interaction.reply({ embeds: [embed], ephemeral: true });
        }
    } catch (e) {
        console.error('[ErrorHandler] Could not send error:', e.message);
    }
}

module.exports = { handleCommandError, createErrorEmbed, getSmartErrorHelp };
