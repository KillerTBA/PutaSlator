const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

// Funny messages for specific rolls
const criticalSuccessMessages = [
    'NATURAL 20! YOU ARE THE CHOSEN ONE!',
    'CRITICAL SUCCESS! The gods smile upon you!',
    'MAX ROLL! Today is literally your day!',
    'JACKPOT! Buy a lottery ticket NOW!',
    'YOU DID IT! The prophecy is complete!'
];

const criticalFailMessages = [
    'NAT 1... Oof. The dice have abandoned you.',
    'CRITICAL FAIL! Maybe try again... in another life.',
    'You rolled a 1. The universe is laughing at you.',
    'Ouch. A 1. That\'s rough, buddy.',
    'FUMBLE! The dice gods are cruel today.'
];

const funnyRollMessages = [
    'The dice have spoken, mortal.',
    'May RNGesus be with you.',
    'The ancient dice magic reveals...',
    'The spirits guide the dice...',
    'And the roll says...',
    'Fate has decided!',
    'The prophecy unfolds...',
    'Behold, the sacred numbers!',
    'The dice whisper their secrets...',
    'Roll for initiative!'
];

// Cool dice face emojis
const diceFaces = {
    1: '⚀',
    2: '⚁',
    3: '⚂',
    4: '⚃',
    5: '⚄',
    6: '⚅'
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('dice')
        .setDescription('Roll some dice!')
        .addIntegerOption(opt => opt
            .setName('sides')
            .setDescription('Number of sides (default: 6)')
            .setMinValue(2)
            .setMaxValue(100))
        .addIntegerOption(opt => opt
            .setName('count')
            .setDescription('Number of dice to roll (default: 1)')
            .setMinValue(1)
            .setMaxValue(20))
        .addIntegerOption(opt => opt
            .setName('modifier')
            .setDescription('Add/subtract from total (e.g., +5 or -2)')
            .setMinValue(-100)
            .setMaxValue(100)),

    async execute(interaction) {
        const sides = interaction.options.getInteger('sides') || 6;
        const count = interaction.options.getInteger('count') || 1;
        const modifier = interaction.options.getInteger('modifier') || 0;

        const rolls = [];
        for (let i = 0; i < count; i++) {
            rolls.push(Math.floor(Math.random() * sides) + 1);
        }

        const rawTotal = rolls.reduce((a, b) => a + b, 0);
        const total = rawTotal + modifier;
        const average = (rawTotal / count).toFixed(1);

        // Determine special message
        let specialMessage = funnyRollMessages[Math.floor(Math.random() * funnyRollMessages.length)];
        let color = '#3b82f6'; // Default blue

        // Check for critical success (all max rolls)
        if (rolls.every(r => r === sides)) {
            specialMessage = criticalSuccessMessages[Math.floor(Math.random() * criticalSuccessMessages.length)];
            color = '#10b981'; // Green
        }
        // Check for critical fail (all 1s)
        else if (rolls.every(r => r === 1)) {
            specialMessage = criticalFailMessages[Math.floor(Math.random() * criticalFailMessages.length)];
            color = '#ef4444'; // Red
        }

        // Format rolls display
        let rollsDisplay = rolls.join(', ');
        if (sides === 6 && count <= 10) {
            // Use dice face emojis for d6
            rollsDisplay = rolls.map(r => diceFaces[r]).join(' ');
        }

        // Format dice notation
        let notation = `${count}d${sides}`;
        if (modifier !== 0) {
            notation += modifier > 0 ? `+${modifier}` : modifier;
        }

        const embed = new EmbedBuilder()
            .setColor(color)
            .setTitle(`🎲 ${notation}`)
            .setDescription(specialMessage)
            .addFields(
                { name: 'Rolls', value: rollsDisplay, inline: false },
                { name: 'Raw Total', value: `${rawTotal}`, inline: true },
                { name: 'Modifier', value: modifier >= 0 ? `+${modifier}` : `${modifier}`, inline: true },
                { name: 'Final Total', value: `**${total}**`, inline: true }
            )
            .setFooter({ text: `Rolled by ${interaction.user.username} | Avg: ${average}` });

        await interaction.reply({ embeds: [embed] });
    }
};
