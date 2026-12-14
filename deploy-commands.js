const { REST, Routes } = require('discord.js');
require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');

const commands = [];
const globalCommands = []; // deployed globally so they work in DMs too
const GLOBAL_COMMAND_NAMES = new Set(['Translate']); // context menu commands that need DM support

const foldersPath = path.join(__dirname, 'src', 'commands');
const commandFiles = fs.readdirSync(foldersPath).filter(file => file.endsWith('.js'));

for (const file of commandFiles) {
    const filePath = path.join(foldersPath, file);
    const command = require(filePath);
    if ('data' in command && 'execute' in command) {
        const json = command.data.toJSON();
        commands.push(json);
        if (GLOBAL_COMMAND_NAMES.has(json.name)) {
            globalCommands.push(json);
        }
    } else {
        console.log(`[WARNING] The command at ${filePath} is missing a required "data" or "execute" property.`);
    }
}

const rest = new REST().setToken(process.env.DISCORD_TOKEN);

(async () => {
    try {
        console.log(`Started refreshing ${commands.length} application (/) commands.`);

        // 1. Delete ALL Global Commands (to fix duplicates)
        console.log('Deleting global commands to prevent duplicates...');
        await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), { body: [] });
        console.log('Global commands deleted.');

        // Deploy to multiple guilds (comma-separated in .env)
        // Example: GUILD_IDS=827448709100339231,489840508554706944,1397560866039402616
        const guildIds = (process.env.GUILD_IDS || process.env.GUILD_ID || '').split(',').filter(id => id.trim());

        if (guildIds.length === 0) {
            console.error('❌ No GUILD_IDS found in .env! Add GUILD_IDS=id1,id2,id3');
            return;
        }

        for (const guildId of guildIds) {
            try {
                console.log(`Deploying to Guild: ${guildId}`);
                const data = await rest.put(
                    Routes.applicationGuildCommands(process.env.CLIENT_ID, guildId),
                    { body: commands },
                );
                console.log(`✅ Successfully deployed ${data.length} commands to guild ${guildId}`);
            } catch (err) {
                console.error(`❌ Failed to deploy to guild ${guildId}:`, err.message);
            }
        }

        // Deploy global commands (Translate context menu — works in DMs)
        if (globalCommands.length > 0) {
            console.log(`Deploying ${globalCommands.length} global command(s) for DM support: ${globalCommands.map(c => c.name).join(', ')}`);
            const globalData = await rest.put(
                Routes.applicationCommands(process.env.CLIENT_ID),
                { body: globalCommands }
            );
            console.log(`✅ Deployed ${globalData.length} global command(s) — may take up to 1h to propagate`);
        }

    } catch (error) {
        console.error(error);
    } finally {
        process.exit(0);
    }
})();
