const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

const categories = {
    general: 9,
    science: 17,
    history: 23,
    geography: 22,
    sports: 21,
    music: 12,
    movies: 11,
    games: 15,
    anime: 31
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('trivia')
        .setDescription('Play a trivia game!')
        .addStringOption(opt => opt
            .setName('category')
            .setDescription('Question category')
            .addChoices(
                { name: 'General Knowledge', value: 'general' },
                { name: 'Science', value: 'science' },
                { name: 'History', value: 'history' },
                { name: 'Geography', value: 'geography' },
                { name: 'Sports', value: 'sports' },
                { name: 'Music', value: 'music' },
                { name: 'Movies', value: 'movies' },
                { name: 'Video Games', value: 'games' },
                { name: 'Anime', value: 'anime' }
            )),

    async execute(interaction) {
        // Rate limit check (10 second cooldown - prevents API spam)
        const { checkRateLimit } = require('../utils/rateLimiter.js');
        const rateCheck = checkRateLimit(interaction.user.id, 'trivia', 10000);
        if (rateCheck !== true) {
            const seconds = Math.ceil(rateCheck / 1000);
            return interaction.reply({
                content: `🧠 Wait ${seconds}s before starting another trivia!`,
                ephemeral: true
            });
        }

        await interaction.deferReply();

        const category = interaction.options.getString('category') || 'general';
        const categoryId = categories[category];

        try {
            const res = await fetch(`https://opentdb.com/api.php?amount=1&category=${categoryId}&type=multiple`);
            const data = await res.json();

            if (!data.results || !data.results.length) {
                return interaction.editReply('❌ Failed to fetch question.');
            }

            const q = data.results[0];
            const question = decodeHTML(q.question);
            const correct = decodeHTML(q.correct_answer);
            const answers = [...q.incorrect_answers.map(a => decodeHTML(a)), correct].sort(() => Math.random() - 0.5);

            const correctIndex = answers.indexOf(correct);

            const embed = new EmbedBuilder()
                .setColor('#3b82f6')
                .setTitle('🧠 Trivia Time!')
                .setDescription(`**${question}**`)
                .addFields(
                    { name: 'Category', value: q.category, inline: true },
                    { name: 'Difficulty', value: q.difficulty.toUpperCase(), inline: true }
                )
                .setFooter({ text: 'You have 30 seconds to answer!' });

            const row = new ActionRowBuilder();
            const labels = ['A', 'B', 'C', 'D'];

            for (let i = 0; i < answers.length; i++) {
                row.addComponents(
                    new ButtonBuilder()
                        .setCustomId(`trivia_${i}`)
                        .setLabel(`${labels[i]}: ${answers[i].substring(0, 25)}`)
                        .setStyle(ButtonStyle.Secondary)
                );
            }

            const msg = await interaction.editReply({ embeds: [embed], components: [row] });

            const collector = msg.createMessageComponentCollector({ time: 30000 });

            collector.on('collect', async i => {
                if (i.user.id !== interaction.user.id) {
                    return i.reply({ content: '❌ This is not your game!', ephemeral: true });
                }

                const selected = parseInt(i.customId.split('_')[1]);
                const isCorrect = selected === correctIndex;

                let xpMessage = '';
                if (isCorrect) {
                    const profileStore = require('../utils/profileStore.js');
                    const reward = profileStore.addRawXp(interaction.guild?.id || 'dm', i.user.id, 20);
                    xpMessage = `\n\n🎉 **+20 XP**`;
                    if (reward && reward.leveledUp) {
                        xpMessage += `\n🆙 **Level Up!** You are now level **${reward.newLevel}**!`;
                    }
                }

                const resultEmbed = new EmbedBuilder()
                    .setColor(isCorrect ? '#10b981' : '#ef4444')
                    .setTitle(isCorrect ? '✅ Correct!' : '❌ Wrong!')
                    .setDescription(`**${question}**\n\nThe answer was: **${correct}**${xpMessage}`);

                // Disable all buttons
                const disabledRow = new ActionRowBuilder();
                for (let j = 0; j < answers.length; j++) {
                    disabledRow.addComponents(
                        new ButtonBuilder()
                            .setCustomId(`trivia_${j}`)
                            .setLabel(`${labels[j]}: ${answers[j].substring(0, 25)}`)
                            .setStyle(j === correctIndex ? ButtonStyle.Success : (j === selected && !isCorrect ? ButtonStyle.Danger : ButtonStyle.Secondary))
                            .setDisabled(true)
                    );
                }

                await i.update({ embeds: [resultEmbed], components: [disabledRow] });
                collector.stop();
            });

            collector.on('end', (collected, reason) => {
                if (reason === 'time' && collected.size === 0) {
                    const timeoutEmbed = new EmbedBuilder()
                        .setColor('#f59e0b')
                        .setTitle('⏰ Time\'s Up!')
                        .setDescription(`The answer was: **${correct}**`);

                    interaction.editReply({ embeds: [timeoutEmbed], components: [] });
                }
            });

        } catch (err) {
            console.error('[Trivia]', err);
            interaction.editReply('❌ Failed to fetch trivia question.');
        }
    }
};

function decodeHTML(text) {
    return text
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&eacute;/g, 'é')
        .replace(/&ntilde;/g, 'ñ');
}
