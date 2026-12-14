const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('help')
        .setDescription('Show all available commands'),

    async execute(interaction) {
        const embed = new EmbedBuilder()
            .setColor(0x8B5CF6)
            .setTitle('PutaSlator Commands')
            .setDescription('Voice, translation, AI, and economy command list.')
            .addFields(
                {
                    name: 'Voice and TTS',
                    value: [
                        '`/join` - Join voice channel and read messages aloud',
                        '`/leave` - Leave voice channel',
                        '`/247` - Toggle 24/7 mode',
                        '`/voice` - Change TTS voice settings',
                        '`/myvoice` - Set your personal TTS voice',
                        '`/shutup` - Toggle mute on or off'
                    ].join('\n'),
                    inline: false
                },
                {
                    name: 'Music and Watch',
                    value: [
                        '`/music play <url>` - Play from YouTube',
                        '`/music skip` - Skip current track',
                        '`/music stop` - Stop playback',
                        '`/music pause` and `/music resume` - Control playback',
                        '`/music queue` - Show queue',
                        '`/music nowplaying` - Current track',
                        '`/watch` - YouTube Watch Together in VC'
                    ].join('\n'),
                    inline: false
                },
                {
                    name: 'Profile and Leveling',
                    value: [
                        '`/profile [@user]` - View profile card',
                        '`/rank` - View all user rankings and scores',
                        '`/leaderboard` - Server XP rankings',
                        '`/degenerado` - Degenerado Prestige (Lv.100+)'
                    ].join('\n'),
                    inline: false
                },
                {
                    name: 'Economy and Name Plates',
                    value: [
                        '`/daily` - Claim daily credits',
                        '`/balance` - Check your credits',
                        '`/shop` - Browse Name Plates',
                        '`/buy <plate>` - Buy plate directly',
                        '`/inventory` - View owned plates',
                        '`/equip <plate>` - Equip an owned plate'
                    ].join('\n'),
                    inline: false
                },
                {
                    name: 'Games',
                    value: [
                        '`/slots` - Pull the slot machine lever',
                        '`/trivia` - Play trivia',
                        '`/8ball <question>` - Magic 8-ball',
                        '`/coinflip` - Flip a coin',
                        '`/dice` - Roll dice'
                    ].join('\n'),
                    inline: false
                },
                {
                    name: 'Translation',
                    value: [
                        '`/translate <text>` - Translate text',
                        '`/listen` - Configure voice transcription',
                        'Auto-translate - Foreign messages when in VC',
                        'Right-click -> Translate - Context menu'
                    ].join('\n'),
                    inline: false
                },
                {
                    name: 'AI and Chat',
                    value: [
                        '`/memory` - View or clear your bot memory',
                        '`/avatar [@user]` - Get user avatar',
                        '`@PutaSlator create <prompt>` - Generate AI images',
                        '`@PutaSlator` / Reply / DM - Chat, web search, roast, or run commands naturally'
                    ].join('\n'),
                    inline: false
                },
                {
                    name: 'Utility and Moderation',
                    value: [
                        '`/remind <time> <message>` - Set reminder',
                        '`/reminders` - Manage active reminders',
                        '`/poll <question>` - Create poll',
                        '`/lod`, `/xpinfo`, `/stats` - Timers & bot stats',
                        '`/warn`, `/kick`, `/ban`, `/unban`, `/mute`, `/clear` - Moderation'
                    ].join('\n'),
                    inline: false
                }
            )
            .setFooter({ text: 'PutaSlator v0.1' })
            .setTimestamp();

        await interaction.reply({ embeds: [embed] });
    }
};
