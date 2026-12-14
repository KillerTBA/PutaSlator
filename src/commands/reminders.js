const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { reminders: store } = require('../utils/dataStore');

// Grab activeTimers from remind.js so we can cancel scheduled timeouts
let activeTimers;
try {
    activeTimers = require('./remind.js').__activeTimers;
} catch { activeTimers = null; }

const DEFAULT_TZ = 'Europe/Stockholm';

module.exports = {
    data: new SlashCommandBuilder()
        .setName('reminders')
        .setDescription('View and manage your active reminders'),

    async execute(interaction) {
        const userId = interaction.user.id;
        const userReminders = store.get(userId) || [];

        // Filter out expired ones
        const now = Date.now();
        const active = userReminders.filter(r => r.triggerTime > now);

        if (active.length === 0) {
            return interaction.reply({
                content: '📭 You have no active reminders.',
                ephemeral: true
            });
        }

        // Sort by trigger time (soonest first)
        active.sort((a, b) => a.triggerTime - b.triggerTime);

        // Build the list
        const lines = active.map((r, i) => {
            const date = formatDateInTz(new Date(r.triggerTime), DEFAULT_TZ);
            const timeLeft = formatDuration(r.triggerTime - now);
            const msg = r.message.length > 50 ? r.message.slice(0, 47) + '...' : r.message;
            return `**${i + 1}.** ${msg}\n   📅 ${date} (in **${timeLeft}**)`;
        });

        const embed = new EmbedBuilder()
            .setColor('#3b82f6')
            .setTitle('📋 Your Reminders')
            .setDescription(lines.join('\n\n'))
            .setFooter({ text: `${active.length} active reminder${active.length !== 1 ? 's' : ''} • Click a button below to remove one` });

        // Create remove buttons (max 5 per row, max 5 rows = 25 buttons)
        const rows = [];
        const maxButtons = Math.min(active.length, 25);

        for (let i = 0; i < maxButtons; i++) {
            const rowIndex = Math.floor(i / 5);
            if (!rows[rowIndex]) {
                rows[rowIndex] = new ActionRowBuilder();
            }
            rows[rowIndex].addComponents(
                new ButtonBuilder()
                    .setCustomId(`rem_del_${i}`)
                    .setLabel(`Remove #${i + 1}`)
                    .setStyle(ButtonStyle.Danger)
                    .setEmoji('🗑️')
            );
        }

        const msg = await interaction.reply({ embeds: [embed], components: rows, ephemeral: true, fetchReply: true });

        // Collector for button clicks (60 seconds)
        const collector = msg.createMessageComponentCollector({ time: 60000 });

        collector.on('collect', async (btnInteraction) => {
            if (btnInteraction.user.id !== userId) {
                return btnInteraction.reply({ content: '❌ These are not your reminders.', ephemeral: true });
            }

            const index = parseInt(btnInteraction.customId.replace('rem_del_', ''));
            const currentReminders = store.get(userId) || [];
            const currentActive = currentReminders.filter(r => r.triggerTime > Date.now());
            currentActive.sort((a, b) => a.triggerTime - b.triggerTime);

            if (index >= currentActive.length) {
                return btnInteraction.reply({ content: '❌ That reminder no longer exists.', ephemeral: true });
            }

            const toRemove = currentActive[index];

            // Clear the setTimeout if possible
            try {
                const remindModule = require('./remind.js');
                if (remindModule.__activeTimers) {
                    const timerId = remindModule.__activeTimers.get(toRemove.id);
                    if (timerId) {
                        clearTimeout(timerId);
                        remindModule.__activeTimers.delete(toRemove.id);
                    }
                }
            } catch { /* ignore */ }

            // Remove from store
            const updated = currentReminders.filter(r => r.id !== toRemove.id);
            if (updated.length > 0) {
                store.set(userId, updated);
            } else {
                store.delete(userId);
            }

            // Rebuild the embed with remaining reminders
            const remaining = updated.filter(r => r.triggerTime > Date.now());
            remaining.sort((a, b) => a.triggerTime - b.triggerTime);

            if (remaining.length === 0) {
                const doneEmbed = new EmbedBuilder()
                    .setColor('#10b981')
                    .setTitle('📋 Your Reminders')
                    .setDescription('📭 All reminders cleared!');

                await btnInteraction.update({ embeds: [doneEmbed], components: [] });
                collector.stop();
                return;
            }

            const newLines = remaining.map((r, i) => {
                const date = formatDateInTz(new Date(r.triggerTime), DEFAULT_TZ);
                const timeLeft = formatDuration(r.triggerTime - Date.now());
                const rmsg = r.message.length > 50 ? r.message.slice(0, 47) + '...' : r.message;
                return `**${i + 1}.** ${rmsg}\n   📅 ${date} (in **${timeLeft}**)`;
            });

            const newEmbed = new EmbedBuilder()
                .setColor('#3b82f6')
                .setTitle('📋 Your Reminders')
                .setDescription(`✅ Removed: **${toRemove.message.slice(0, 50)}**\n\n${newLines.join('\n\n')}`)
                .setFooter({ text: `${remaining.length} active reminder${remaining.length !== 1 ? 's' : ''}` });

            const newRows = [];
            const newMax = Math.min(remaining.length, 25);
            for (let i = 0; i < newMax; i++) {
                const rowIndex = Math.floor(i / 5);
                if (!newRows[rowIndex]) {
                    newRows[rowIndex] = new ActionRowBuilder();
                }
                newRows[rowIndex].addComponents(
                    new ButtonBuilder()
                        .setCustomId(`rem_del_${i}`)
                        .setLabel(`Remove #${i + 1}`)
                        .setStyle(ButtonStyle.Danger)
                        .setEmoji('🗑️')
                );
            }

            await btnInteraction.update({ embeds: [newEmbed], components: newRows });
        });

        collector.on('end', () => {
            // Disable buttons after timeout
            interaction.editReply({ components: [] }).catch(() => {});
        });
    }
};

// ─── Helpers ────────────────────────────────────────────────

function formatDateInTz(date, tz) {
    return date.toLocaleString('en-GB', {
        timeZone: tz,
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

function formatDuration(ms) {
    if (ms < 0) return 'expired';
    const days = Math.floor(ms / (24 * 60 * 60 * 1000));
    const hours = Math.floor((ms % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
    const minutes = Math.floor((ms % (60 * 60 * 1000)) / (60 * 1000));

    const parts = [];
    if (days > 0) parts.push(`${days}d`);
    if (hours > 0) parts.push(`${hours}h`);
    if (minutes > 0) parts.push(`${minutes}m`);

    return parts.join(' ') || '<1m';
}
