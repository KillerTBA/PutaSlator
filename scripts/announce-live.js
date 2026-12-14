const path = require('path');
const { REST, Routes } = require('discord.js');

const DEFAULT_MAJO_CHANNEL_ID = '1197081593483890718';
const MAX_MESSAGE_LENGTH = 2000;

function loadEnv() {
    require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
}

function printUsageAndExit() {
    process.stderr.write('Usage: npm run announce -- "Your message here"\n');
    process.stderr.write('Optional: --channel <channelId> --allow-mentions\n');
    process.exit(1);
}

function parseArgs(argv) {
    const args = [...argv];
    let channelId = process.env.MAJO_CHANNEL_ID || DEFAULT_MAJO_CHANNEL_ID;
    let allowMentions = false;
    const textParts = [];

    while (args.length > 0) {
        const token = args.shift();
        if (token === '--channel') {
            const value = args.shift();
            if (!value) {
                process.stderr.write('Missing value for --channel\n');
                printUsageAndExit();
            }
            channelId = value.trim();
            continue;
        }
        if (token === '--allow-mentions') {
            allowMentions = true;
            continue;
        }
        textParts.push(token);
    }

    const message = textParts.join(' ').trim();
    if (!message) {
        printUsageAndExit();
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
        process.stderr.write(`Message too long (${message.length}/${MAX_MESSAGE_LENGTH})\n`);
        process.exit(1);
    }
    return { channelId, allowMentions, message };
}

async function sendAnnouncement({ channelId, allowMentions, message }) {
    const token = process.env.DISCORD_TOKEN;
    if (!token || !token.trim()) {
        throw new Error('DISCORD_TOKEN is missing');
    }

    const rest = new REST({ version: '10' }).setToken(token.trim());
    const payload = {
        content: message
    };

    if (!allowMentions) {
        payload.allowed_mentions = { parse: [] };
    }

    const response = await rest.post(Routes.channelMessages(channelId), { body: payload });
    const messageId = response && response.id ? response.id : 'unknown';
    process.stdout.write(`Announcement sent to ${channelId} (messageId=${messageId})\n`);
}

async function main() {
    loadEnv();
    const parsed = parseArgs(process.argv.slice(2));
    await sendAnnouncement(parsed);
}

main().catch((error) => {
    process.stderr.write(`[announce] Failed: ${error.message}\n`);
    process.exit(1);
});
