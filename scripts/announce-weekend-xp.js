/**
 * 📢 Weekend 2x XP Announcement
 * 
 * Run this script to send the 2x XP weekend announcement
 * to the majo channel, tagging the @hail role.
 * 
 * Usage: node scripts/announce-weekend-xp.js
 */

require('dotenv').config();
const { Client, GatewayIntentBits } = require('discord.js');

const MAJO_CHANNEL_ID = '1197081593483890718';
const HAIL_ROLE_NAME = 'hail';

const client = new Client({
    intents: [GatewayIntentBits.Guilds]
});

client.once('ready', async () => {
    console.log(`[Announce] Logged in as ${client.user.tag}`);

    try {
        const channel = await client.channels.fetch(MAJO_CHANNEL_ID);
        if (!channel) {
            console.error('[Announce] Channel not found:', MAJO_CHANNEL_ID);
            process.exit(1);
        }

        // Find the @hail role in this guild
        const guild = channel.guild;
        const hailRole = guild.roles.cache.find(r => r.name.toLowerCase() === HAIL_ROLE_NAME.toLowerCase());

        const roleMention = hailRole ? `<@&${hailRole.id}>` : '@hail';

        const announcement = [
            `# 🔥 WEEKEND 2x XP IS LIVE! 🔥`,
            ``,
            `${roleMention}`,
            ``,
            `All XP gains are **DOUBLED** this weekend!`,
            ``,
            `💬 Messages → **2x XP**`,
            `🎤 Voice Chat → **2x XP**`,
            `⚡ Commands → **2x XP**`,
            `📅 Daily Rewards → **2x XP**`,
            ``,
            `Get in here and grind those levels! The bonus runs all weekend (Saturday & Sunday).`,
            ``,
            `*— PutaSlator Bot 🤖*`
        ].join('\n');

        await channel.send({
            content: announcement,
            allowedMentions: { parse: ['roles'] }
        });

        console.log('[Announce] ✅ Weekend 2x XP announcement sent!');
    } catch (error) {
        console.error('[Announce] Failed:', error.message);
    }

    // Disconnect after sending
    client.destroy();
    process.exit(0);
});

client.login(process.env.DISCORD_TOKEN);
