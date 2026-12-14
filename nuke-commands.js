const { REST, Routes } = require('discord.js');
require('dotenv').config();

const rest = new REST().setToken(process.env.DISCORD_TOKEN);

(async () => {
    try {
        console.log('--- NUKING ALL COMMANDS ---');
        
        // 1. Delete Global Commands
        console.log('Deleting ALL Global Commands...');
        await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), { body: [] });
        console.log('Global Commands Deleted.');

        // 2. Delete Guild Commands (for the specific guild)
        if (process.env.GUILD_ID) {
            console.log(`Deleting ALL Guild Commands for ${process.env.GUILD_ID}...`);
            await rest.put(Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID), { body: [] });
            console.log('Guild Commands Deleted.');
        }

        console.log('--- NUKE COMPLETE ---');
        console.log('Please run "npm run deploy" to re-register the correct commands.');

    } catch (error) {
        console.error(error);
    }
})();
