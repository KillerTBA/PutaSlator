const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const logger = require('../utils/logger');
const brain = require('../core/brain');
const { captureVoiceRecoverySnapshot } = require('../utils/voiceRecovery');

function getAllowedRestartUsers() {
    return new Set(
        String(process.env.RESTART_USER_IDS || '')
            .split(',')
            .map(id => id.trim())
            .filter(Boolean)
    );
}

function canRestart(interaction) {
    const memberPermissions = interaction.member?.permissions;
    const allowedUsers = getAllowedRestartUsers();

    return interaction.user.id === process.env.OWNER_ID
        || allowedUsers.has(interaction.user.id)
        || Boolean(memberPermissions?.has(PermissionFlagsBits.Administrator))
        || Boolean(memberPermissions?.has(PermissionFlagsBits.ManageGuild));
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('restart')
        .setDescription('Restart the bot process'),

    async execute(interaction) {
        if (!canRestart(interaction)) {
            return interaction.reply({
                content: 'You do not have permission to restart the bot.',
                ephemeral: true
            });
        }

        await interaction.reply({
            content: 'Restart requested. I will be back in a few seconds.'
        });

        logger.warn('System', `Restart initiated by ${interaction.user.tag}`);

        if (process.env.IS_ELECTRON_CHILD === 'true' && process.send) {
            process.send({
                type: 'restart-bot-request',
                requestedBy: interaction.user.tag,
                requestedById: interaction.user.id
            });
            return;
        }

        captureVoiceRecoverySnapshot(brain.client);
        await brain.shutdown();
        process.exit(0);
    },
};
