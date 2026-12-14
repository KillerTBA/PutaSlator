const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

const headsMessages = [
    'The coin landed on **Heads**!',
    '**HEADS!** You win... whatever you were betting.',
    '**Heads** it is! The gods favor you today.',
    '**Heads!** The coin has spoken.',
    'It\'s **Heads**! Quick, make a wish!',
    '**Heads!** You\'re basically a fortune teller now.',
    'The coin chose **Heads**. Destiny has spoken.',
    '**Heads!** Was there ever any doubt?',
    'BOOM! **Heads!** 💥',
    '**Heads!** The prophecy is fulfilled.',
    '**Heads!** Today is your lucky day.',
    'Aaand it\'s **Heads**! Congratulations, I guess.',
    '**Heads!** The universe smiles upon you.',
    'The ancient coin magic reveals... **Heads!**'
];

const tailsMessages = [
    'The coin landed on **Tails**!',
    '**TAILS!** Better luck next time... or not.',
    '**Tails** it is! The wind changed direction.',
    '**Tails!** The coin has made its choice.',
    'It\'s **Tails**! Was that what you wanted?',
    '**Tails!** The spirits guide the coin.',
    'The coin chose **Tails**. Accept your fate.',
    '**Tails!** Plot twist!',
    'FLIP FLIP FLIP... **Tails!** 🪙',
    '**Tails!** The oracle decrees it so.',
    '**Tails!** RNG is RNG.',
    'Aaand it\'s **Tails**! Shocking, I know.',
    '**Tails!** The flip don\'t lie.',
    'The mysterious coin magic reveals... **Tails!**'
];

const edgeMessages = [
    'Wait... it landed on its **EDGE**?! 🤯 (0.0001% chance!)',
    'IMPOSSIBLE! The coin is standing on its **EDGE**! What are the odds?!',
    'Bruh. The coin literally landed on its **EDGE**. You broke probability.',
    'The coin defied physics and landed on its **EDGE**. Are you a wizard?!'
];

module.exports = {
    data: new SlashCommandBuilder()
        .setName('coinflip')
        .setDescription('Flip a coin!')
        .addIntegerOption(opt => opt
            .setName('times')
            .setDescription('Flip multiple times (1-10)')
            .setMinValue(1)
            .setMaxValue(10)),

    async execute(interaction) {
        const times = interaction.options.getInteger('times') || 1;

        if (times === 1) {
            // Single flip with dramatic message
            const rand = Math.random();
            let result, emoji, message, color;

            // 0.01% chance of landing on edge
            if (rand < 0.0001) {
                result = 'Edge';
                emoji = '⚡';
                message = edgeMessages[Math.floor(Math.random() * edgeMessages.length)];
                color = '#8b5cf6'; // Purple for rare
            } else if (rand < 0.5001) {
                result = 'Heads';
                emoji = '🪙';
                message = headsMessages[Math.floor(Math.random() * headsMessages.length)];
                color = '#3b82f6'; // Blue
            } else {
                result = 'Tails';
                emoji = '💰';
                message = tailsMessages[Math.floor(Math.random() * tailsMessages.length)];
                color = '#f59e0b'; // Gold
            }

            const embed = new EmbedBuilder()
                .setColor(color)
                .setTitle(`${emoji} Coin Flip`)
                .setDescription(message)
                .setFooter({ text: `Flipped by ${interaction.user.username}` });

            await interaction.reply({ embeds: [embed] });
        } else {
            // Multiple flips
            const results = [];
            let heads = 0, tails = 0;

            for (let i = 0; i < times; i++) {
                const flip = Math.random() < 0.5 ? 'Heads' : 'Tails';
                results.push(flip === 'Heads' ? '🪙' : '💰');
                if (flip === 'Heads') heads++;
                else tails++;
            }

            const embed = new EmbedBuilder()
                .setColor('#f59e0b')
                .setTitle(`🪙 Coin Flip x${times}`)
                .addFields(
                    { name: 'Results', value: results.join(' '), inline: false },
                    { name: '🪙 Heads', value: `${heads}`, inline: true },
                    { name: '💰 Tails', value: `${tails}`, inline: true }
                )
                .setFooter({ text: `Flipped by ${interaction.user.username}` });

            await interaction.reply({ embeds: [embed] });
        }
    }
};
