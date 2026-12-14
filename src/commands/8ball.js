const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const brain = require('../core/brain');
const userMemoryStore = require('../utils/userMemoryStore');

const FALLBACK = [
    'I already see the outcome and honestly you should start deleting evidence right now.',
    'Oh, 100% happening—and you are going to lie about how much you enjoyed it.',
    'Not a chance in hell unless you stop pretending to be innocent first.',
    'The universe says yes, my gut says it ends with bad decisions at 3 AM.',
    'Give it forty-eight hours and someone in this VC is gonna owe an explanation.'
];

async function generatePrediction(question, interaction) {
    if (brain.ai.model) {
        try {
            const role = userMemoryStore.getRelationshipRole(interaction.user.id, interaction.guild);
            const profileContext = userMemoryStore.buildAiProfileContext({
                guildId: interaction.guild?.id || 'dm',
                userId: interaction.user.id,
                username: interaction.user.username,
                guild: interaction.guild
            });
            const asker = interaction.member?.displayName || interaction.user.username;

            const prompt = [
                'You are PutaSlator — an unfiltered female +18 adult Discord friend-group regular acting as a chaotic oracle.',
                'Instead of generic 8-ball answers ("yes", "no", "ask later", "Google it"), MAKE UP a vivid, funny, absurdly specific +18 prediction or scenario riffing directly on what they asked.',
                `User asking: ${asker} (role: ${role})`,
                profileContext ? `User context:\n${profileContext}` : '',
                `Question: "${question}"`,
                'Rules:',
                '- Invent a bold, specific, hilarious fate/outcome or juicy detail—make things up creatively rather than dodging the question.',
                '- Unfiltered +18 humor, swearing, and dirty/dark jokes are welcome (no asterisk censoring, no slurs/threats).',
                '- Respect your relationship: with Jusuf (owner/penguin) be teaseful, flirty, and fond; with Ali (Jusuf\'s girlfriend) keep competitive/cheeky banter fun and never harsh-burn; with Majo keep it warm-sassy; with others match your vibe toward them.',
                '- Match the language of the question (default English; in Spanish use female self-reference like "lista").',
                '- 1 to 2 punchy sentences max. Return ONLY the prediction.'
            ].filter(Boolean).join('\n');

            const result = await brain.ai.model.generateContent(prompt);
            const answer = (result.response.text?.() || result.response.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
            if (answer && answer.length > 5 && answer.length < 450) {
                return answer;
            }
        } catch (e) {
            console.error('[8Ball] AI failed:', e.message);
        }
    }
    return FALLBACK[Math.floor(Math.random() * FALLBACK.length)];
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('8ball')
        .setDescription('Ask PutaSlator for an unfiltered, made-up prediction')
        .addStringOption(opt => opt
            .setName('question')
            .setDescription('Your question')
            .setRequired(true)),

    async execute(interaction) {
        await interaction.deferReply();

        const question = interaction.options.getString('question');
        const answer = await generatePrediction(question, interaction);

        const embed = new EmbedBuilder()
            .setColor('#8b5cf6')
            .setTitle('🎱 PutaSlator Says...')
            .addFields(
                { name: '❓ Question', value: question },
                { name: '🔮 Verdict', value: answer }
            )
            .setFooter({ text: `Asked by ${interaction.member?.displayName || interaction.user.username}` })
            .setTimestamp();

        await interaction.editReply({ embeds: [embed] });
    }
};
