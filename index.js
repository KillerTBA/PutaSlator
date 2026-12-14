require('dotenv').config();
const path = require('path');
const fs = require('fs');
const { installNegativeTimeoutGuard } = require('./src/utils/runtimeGuards');
const logger = require('./src/utils/logger');

// --- PRIVACY BOOTSTRAP ---
const rootDir = process.pkg || process.execPath.endsWith('PutaSlator.exe')
    ? path.dirname(process.execPath)
    : __dirname;
const BOT_INSTANCE_LOCK_PATH = path.join(rootDir, '.bot-instance.lock');
let botInstanceLockFd = null;

function tryReadLockPid() {
    try {
        const raw = fs.readFileSync(BOT_INSTANCE_LOCK_PATH, 'utf8').trim();
        const pid = Number(raw);
        return Number.isInteger(pid) && pid > 0 ? pid : null;
    } catch {
        return null;
    }
}

function isProcessAlive(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

function releaseBotInstanceLock() {
    if (botInstanceLockFd !== null) {
        try { fs.closeSync(botInstanceLockFd); } catch (e) { }
        botInstanceLockFd = null;
    }
    try { fs.unlinkSync(BOT_INSTANCE_LOCK_PATH); } catch (e) { }
}

function acquireBotInstanceLock() {
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            botInstanceLockFd = fs.openSync(BOT_INSTANCE_LOCK_PATH, 'wx');
            fs.writeFileSync(botInstanceLockFd, `${process.pid}\n`, 'utf8');
            process.once('exit', releaseBotInstanceLock);
            process.once('SIGINT', releaseBotInstanceLock);
            process.once('SIGTERM', releaseBotInstanceLock);
            return true;
        } catch (error) {
            if (error?.code !== 'EEXIST') {
                process.stderr.write(`[BOOT] Failed to create instance lock (${error?.code || 'UNKNOWN'})\n`);
                return false;
            }

            const existingPid = tryReadLockPid();
            if (existingPid && existingPid !== process.pid && isProcessAlive(existingPid)) {
                process.stderr.write(`[BOOT] Another bot instance is running (pid=${existingPid}). Exiting.\n`);
                return false;
            }

            // Stale lock: remove and retry once.
            try { fs.unlinkSync(BOT_INSTANCE_LOCK_PATH); } catch (e) { }
        }
    }

    process.stderr.write('[BOOT] Could not acquire instance lock after retry.\n');
    return false;
}

if (!acquireBotInstanceLock()) {
    process.exit(1);
}

// --- END BOOTSTRAP ---

// Install runtime guards before loading heavy dependencies.
installNegativeTimeoutGuard();

// Handle .env and FFMPEG for packaged executable
// Check if running as a Single Executable Application (SEA) or packaged
const isPackaged = process.pkg || process.execPath.endsWith('PutaSlator.exe');

if (isPackaged) {
    // 1. Load .env from the same folder as the .exe
    const envPath = path.join(rootDir, '.env');

    if (fs.existsSync(envPath)) {
        require('dotenv').config({ path: envPath });
        console.log('Loaded .env from:', envPath);
    } else {
        console.error('CRITICAL: .env file not found next to executable!');
        console.error(`Expected path: ${envPath}`);
        console.error('The bot cannot log in without the token.');
    }

    // 2. Set FFMPEG path
    const ffmpegPath = path.join(rootDir, 'ffmpeg.exe');
    if (fs.existsSync(ffmpegPath)) {
        process.env.FFMPEG_PATH = ffmpegPath;
        console.log(`FFMPEG Path set to: ${process.env.FFMPEG_PATH}`);
    } else {
        console.error('CRITICAL: ffmpeg.exe not found next to executable!');
        console.error(`Expected path: ${ffmpegPath}`);
        console.error('Voice features will NOT work.');
    }
} else {
    require('dotenv').config();
    // Development mode
    try {
        // In bundled mode, require might behave differently, so we wrap in try-catch
        // or rely on external configuration if excluded from bundle
        process.env.FFMPEG_PATH = require('ffmpeg-static');
        console.log(`FFMPEG Path set to: ${process.env.FFMPEG_PATH}`);
    } catch (err) {
        console.warn('ffmpeg-static not found:', err);
    }
}
const sodium = require('libsodium-wrappers');
const brain = require('./src/core/brain');
const { captureVoiceRecoverySnapshot } = require('./src/utils/voiceRecovery');

const reportProcessIssue = (error, severity) => {
    if (!brain || typeof brain.reportIssue !== 'function') return;
    try {
        brain.reportIssue('process', error, severity);
    } catch {
        // Avoid recursive failures in crash handlers
    }
};

// Catch unhandled errors to log them before crashing
process.on('uncaughtException', (error) => {
    logger.error('Process', 'Uncaught exception:', error);
    reportProcessIssue(error, 'critical');
});

process.on('unhandledRejection', (reason) => {
    logger.error('Process', 'Unhandled rejection:', reason instanceof Error ? reason : String(reason));
    reportProcessIssue(reason, 'error');
});

const { Client, Collection, GatewayIntentBits, Partials, ChannelType } = require('discord.js');
const { getVoiceConnection, joinVoiceChannel, VoiceConnectionStatus, entersState } = require('@discordjs/voice');
const { generateSpeech } = require('./src/utils/tts.js');
const { getSettings } = require('./src/utils/voiceSettings.js');
const audioPlayerManager = require('./src/utils/audioPlayerManager.js');

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.DirectMessages
    ],
    partials: [Partials.Channel] // Required to receive DMs
});

client.commands = new Collection();

// Load all commands from src/commands
const commandsPath = path.join(__dirname, 'src', 'commands');
const commandFiles = fs.readdirSync(commandsPath).filter(file => file.endsWith('.js'));

for (const file of commandFiles) {
    const filePath = path.join(commandsPath, file);
    try {
        const command = require(filePath);
        if ('data' in command && 'execute' in command) {
            client.commands.set(command.data.name, command);
        } else {
            console.log(`[WARNING] Command ${file} missing required "data" or "execute" property.`);
        }
    } catch (err) {
        console.log(`[WARNING] Failed to load command ${file}: ${err.message}`);
    }
}

// Manually load events
const events = [
    { name: 'interactionCreate', module: require('./src/events/interactionCreate.js') },
    { name: 'messageCreate', module: require('./src/events/messageCreate.js') },
    { name: 'ready', module: require('./src/events/ready.js') },
    { name: 'voiceStateUpdate', module: require('./src/events/voiceStateUpdate.js') }
];

for (const { name, module: event } of events) {
    if (event.once) {
        client.once(event.name, (...args) => event.execute(...args));
    } else {
        client.on(event.name, (...args) => event.execute(...args));
    }
}

(async () => {
    try {
        await sodium.ready;
        console.log('Sodium is ready!');
        await client.login(process.env.DISCORD_TOKEN);
    } catch (error) {
        console.error('Failed to start bot:', error);
    }
})();

function snapshotVoiceStateForRestart() {
    try {
        return captureVoiceRecoverySnapshot(client);
    } catch (error) {
        console.error('[VoiceRecovery] Snapshot failed:', error);
        return 0;
    }
}

function sendIpcLog(level, message) {
    if (process.send) {
        process.send({ type: 'bot-log', level, message });
    }
}

function buildGuildsData() {
    const guildsData = {};
    client.guilds.cache.forEach(guild => {
        const voiceChannels = guild.channels.cache
            .filter(c => c.type === ChannelType.GuildVoice)
            .map(c => ({ id: c.id, name: c.name }));

        if (voiceChannels.length > 0) {
            guildsData[guild.id] = {
                name: guild.name,
                channels: voiceChannels
            };
        }
    });
    return guildsData;
}

function sendGuildsDataToUi() {
    const guildsData = buildGuildsData();
    if (process.send) {
        process.send({ type: 'guilds-data', data: guildsData });
        process.send({ type: 'server-count', count: client.guilds.cache.size });
    }
    console.log(`[IPC] Sent guild data for ${Object.keys(guildsData).length} servers`);
}

async function handleJoinVc(guildId, channelId) {
    console.log('[IPC] Join VC requested');

    if (!guildId || !channelId) {
        const message = '[IPC] Missing guildId or channelId';
        console.warn(message);
        sendIpcLog('ERROR', message);
        return;
    }

    const guild = client.guilds.cache.get(guildId);
    if (!guild) {
        const message = `[IPC] Guild not found: ${guildId}`;
        console.warn(message);
        sendIpcLog('ERROR', message);
        return;
    }

    const channel = guild.channels.cache.get(channelId);
    if (!channel || channel.type !== ChannelType.GuildVoice) {
        const message = '[IPC] Voice channel not found';
        console.warn(message);
        sendIpcLog('ERROR', message);
        return;
    }

    const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
    const perms = botMember ? channel.permissionsFor(botMember) : null;
    if (!perms || !perms.has('Connect')) {
        const message = `[IPC] Missing Connect permission for #${channel.name}`;
        console.warn(message);
        sendIpcLog('ERROR', message);
        return;
    }

    let connection = getVoiceConnection(guildId);
    if (connection && connection.joinConfig.channelId === channelId) {
        const message = `[IPC] Already in ${channel.name}`;
        console.log(message);
        sendIpcLog('INFO', message);
        return;
    }

    if (connection) {
        connection.destroy();
    }

    try {
        connection = joinVoiceChannel({
            channelId: channel.id,
            guildId: guild.id,
            adapterCreator: guild.voiceAdapterCreator,
            selfDeaf: false,
            selfMute: false,
        });

        await entersState(connection, VoiceConnectionStatus.Ready, 15000);
        require('./src/utils/voiceReceiver').startListening(connection, guild, null);
        const message = `[IPC] Joined: ${channel.name} in ${guild.name}`;
        console.log(message);
        sendIpcLog('INFO', message);
    } catch (error) {
        if (connection) {
            connection.destroy();
        }
        const message = `[IPC] Failed to join voice: ${error.message}`;
        console.error(message);
        sendIpcLog('ERROR', message);
    }
}

// Listen for messages from the Electron Main Process
process.on('message', async (msg) => {
    if (!msg || !msg.type) return;

    if (msg.type === 'prepare-restart') {
        const captured = snapshotVoiceStateForRestart();
        console.log(`[IPC] Preparing restart. Captured ${captured} voice session(s).`);
        await brain.shutdown();
        process.exit(0);
    }

    if (msg.type === 'request-guilds') {
        console.log('[IPC] Guilds data requested');
        sendGuildsDataToUi();
        return;
    }

    if (msg.type === 'join-vc') {
        await handleJoinVc(msg.guildId, msg.channelId);
        return;
    }

    if (msg.type === 'speak' && msg.content) {
        console.log(`[IPC] Received message: ${msg.content}`);

        const guildId = process.env.GUILD_ID;
        if (!guildId) {
            console.warn('[IPC] GUILD_ID not set in .env');
            return;
        }

        const connection = getVoiceConnection(guildId);
        if (!connection) {
            console.warn('[IPC] Bot is not connected to voice.');
            return;
        }

        try {
            // 1. Speak it
            const settings = getSettings(guildId);
            const audioStream = await generateSpeech(msg.content, {
                accent: settings.accent,
                style: settings.style,
                intensity: settings.intensity,
                speed: settings.speed,
                voiceName: settings.voice
            });

            audioPlayerManager.play(guildId, connection, audioStream, true);

            // 2. Send Text Message
            const guild = client.guilds.cache.get(guildId);
            if (guild) {
                // Try to find a suitable text channel
                // Priority: 'general', 'chat', or just the first text channel we can send to
                const channel = guild.channels.cache.find(c =>
                    c.type === 0 &&
                    c.permissionsFor(guild.members.me).has('SendMessages') &&
                    (c.name === 'general' || c.name === 'chat')
                ) || guild.channels.cache.find(c =>
                    c.type === 0 &&
                    c.permissionsFor(guild.members.me).has('SendMessages')
                );

                if (channel) {
                    channel.send(`**[App]**: ${msg.content}`).catch(console.error);
                }
            }

        } catch (error) {
            console.error('[IPC] Error processing message:', error);
        }
    }
});

process.on('SIGTERM', () => {
    snapshotVoiceStateForRestart();
});

process.on('SIGINT', () => {
    snapshotVoiceStateForRestart();
});


