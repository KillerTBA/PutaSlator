const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { activateXpEvent, deactivateXpEvent, getXpEventState } = require('../utils/profileStore');

const OWNER_ID = process.env.OWNER_ID;

module.exports = {
    data: new SlashCommandBuilder()
        .setName('xpevent')
        .setDescription('🎉 Manage XP events (owner only)')
        .addStringOption(opt =>
            opt.setName('action')
                .setDescription('What to do')
                .setRequired(true)
                .addChoices(
                    { name: '🚀 Start event', value: 'start' },
                    { name: '🛑 Stop event', value: 'stop' },
                    { name: '📊 Status', value: 'status' }
                ))
        .addIntegerOption(opt =>
            opt.setName('multiplier')
                .setDescription('XP multiplier (2–20, default 2)')
                .setMinValue(2)
                .setMaxValue(20)
                .setRequired(false))
        .addIntegerOption(opt =>
            opt.setName('duration')
                .setDescription('Duration in hours. If left empty, expires at midnight tonight.')
                .setMinValue(1)
                .setRequired(false))
        .addBooleanOption(opt =>
            opt.setName('ping')
                .setDescription('Ping @everyone? (default: false)')
                .setRequired(false))
        .addChannelOption(opt =>
            opt.setName('channel')
                .setDescription('Channel for announcement (defaults to current channel)')
                .setRequired(false)),

    async execute(interaction) {
        // Owner-only guard
        if (interaction.user.id !== OWNER_ID && interaction.user.id !== '660557476776902675') {
            return interaction.reply({
                content: '🔒 This command is restricted to authorized users.',
                ephemeral: true
            });
        }

        const action = interaction.options.getString('action');

        // ── START ──────────────────────────────────────────────
        if (action === 'start') {
            const state = getXpEventState();
            if (state.active) {
                return interaction.reply({
                    content: `⚠️ An XP event is already running: **${state.label}**. Stop it first.`,
                    ephemeral: true
                });
            }

            const mult = interaction.options.getInteger('multiplier') || 2;
            const duration = interaction.options.getInteger('duration') || null;
            const ping = interaction.options.getBoolean('ping') ?? false;

            // Activate event
            activateXpEvent(mult, `⚡ ${mult}x XP EVENT`, duration);

            const newState = getXpEventState();
            const expiresAt = newState.expiresAt
                ? `<t:${Math.floor(newState.expiresAt / 1000)}:t>`
                : 'midnight tonight';

            // ── Public announcement ──
            const announcementEmbed = new EmbedBuilder()
                .setColor(0xFFD700)
                .setTitle(`⚡ ${mult}x XP EVENT — ACTIVE NOW!`)
                .setDescription(
                    `**All XP gains are boosted to ${mult}x**!\n` +
                    'Chat, hang in voice, use commands — everything counts.\n\n' +
                    `⏰ Event ends: ${expiresAt}\n` +
                    '*(Weekend 2x is paused during this event and will resume normally after.)*'
                )
                .setFooter({ text: 'PutaSlator • XP Event' })
                .setTimestamp();

            const announceChannel = interaction.options.getChannel('channel') || interaction.channel;
            const content = ping ? '@everyone' : '';
            try {
                if (announceChannel?.isTextBased()) {
                    await announceChannel.send({ content, embeds: [announcementEmbed] });
                }
            } catch (err) {
                console.error('[XP Event] Failed to send announcement:', err.message);
            }

            // Ephemeral confirmation to owner
            return interaction.reply({
                content: `✅ **${mult}x XP Event** activated. Expires ${expiresAt}. Announcement sent to <#${announceChannel.id}>.`,
                ephemeral: true
            });
        }

        // ── STOP ───────────────────────────────────────────────
        if (action === 'stop') {
            const state = getXpEventState();
            if (!state.active) {
                return interaction.reply({
                    content: '⚠️ No XP event is currently active.',
                    ephemeral: true
                });
            }

            deactivateXpEvent();

            // Announce in the same channel or specified channel
            const stopChannel = interaction.options.getChannel('channel') || interaction.channel;
            try {
                if (stopChannel?.isTextBased()) {
                    await stopChannel.send({
                        content: `⚡ The **${state.label || 'XP Event'}** has ended. Weekend 2x bonus resumes if today is Saturday or Sunday. Thanks for grinding!`
                    });
                }
            } catch (err) {
                console.error('[XP Event] Failed to send stop notification:', err.message);
            }

            return interaction.reply({
                content: '✅ XP Event stopped. Normal multipliers restored.',
                ephemeral: true
            });
        }

        // ── STATUS ─────────────────────────────────────────────
        if (action === 'status') {
            const state = getXpEventState();

            const embed = new EmbedBuilder()
                .setColor(state.active ? 0xFFD700 : 0x555555)
                .setTitle('📊 XP Event Status')
                .addFields(
                    { name: 'Active', value: state.active ? '✅ Yes' : '❌ No', inline: true },
                    { name: 'Multiplier', value: state.active ? `${state.multiplier}x` : 'N/A', inline: true },
                    { name: 'Expires', value: state.expiresAt ? `<t:${Math.floor(state.expiresAt / 1000)}:R>` : 'N/A', inline: true }
                )
                .setTimestamp();

            return interaction.reply({ embeds: [embed], ephemeral: true });
        }
    }
};
