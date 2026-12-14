const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { reminders: store } = require('../utils/dataStore');

// Default timezone (most users are in Sweden)
const DEFAULT_TZ = 'Europe/Stockholm';

// Active timers (in-memory, but reminder data is persisted)
const activeTimers = new Map();

// Restore reminders on load (called from index.js)
function restoreReminders(client) {
    const now = Date.now();
    let restored = 0;
    let expired = 0;

    store.forEach((reminderList, odId) => {
        const validReminders = [];

        for (const reminder of reminderList) {
            const timeLeft = reminder.triggerTime - now;

            if (timeLeft > 0) {
                scheduleReminder(client, odId, reminder);
                validReminders.push(reminder);
                restored++;
            } else {
                expired++;
            }
        }

        if (validReminders.length !== reminderList.length) {
            store.set(odId, validReminders);
        }
    });

    if (restored > 0 || expired > 0) {
        console.log(`[Remind] Restored ${restored} reminders, ${expired} expired`);
    }
}

function scheduleReminder(client, odId, reminder) {
    const timeLeft = reminder.triggerTime - Date.now();
    if (timeLeft <= 0) return;

    // setTimeout has a 32-bit integer limit (~24.8 days).
    const MAX_TIMEOUT = 2147483647;
    const delay = Math.min(timeLeft, MAX_TIMEOUT);

    const timeoutId = setTimeout(async () => {
        // If we haven't reached the trigger time yet, reschedule
        if (timeLeft > MAX_TIMEOUT) {
            scheduleReminder(client, odId, reminder);
            return;
        }
        try {
            const user = await client.users.fetch(odId);
            await user.send(`⏰ **Reminder:** ${reminder.message}`);
        } catch {
            try {
                const channel = await client.channels.fetch(reminder.channelId);
                if (channel) {
                    await channel.send(`⏰ <@${odId}> **Reminder:** ${reminder.message}`);
                }
            } catch (e) {
                console.error('[Remind] Could not send reminder:', e.message);
            }
        }

        // Remove from store
        const odReminders = store.get(odId) || [];
        const updated = odReminders.filter(r => r.id !== reminder.id);
        if (updated.length > 0) {
            store.set(odId, updated);
        } else {
            store.delete(odId);
        }

        activeTimers.delete(reminder.id);
    }, delay);

    activeTimers.set(reminder.id, timeoutId);
}

const MONTH_CHOICES = [
    { name: 'January',   value: 1 },
    { name: 'February',  value: 2 },
    { name: 'March',     value: 3 },
    { name: 'April',     value: 4 },
    { name: 'May',       value: 5 },
    { name: 'June',      value: 6 },
    { name: 'July',      value: 7 },
    { name: 'August',    value: 8 },
    { name: 'September', value: 9 },
    { name: 'October',   value: 10 },
    { name: 'November',  value: 11 },
    { name: 'December',  value: 12 },
];

const TZ_CHOICES = [
    { name: '🇸🇪 Sweden (Default)',       value: 'Europe/Stockholm' },
    { name: '🇪🇸 Spain',                  value: 'Europe/Madrid' },
    { name: '🇬🇧 UK',                     value: 'Europe/London' },
    { name: '🇩🇪 Germany',                value: 'Europe/Berlin' },
    { name: '🇫🇷 France',                 value: 'Europe/Paris' },
    { name: '🇮🇹 Italy',                  value: 'Europe/Rome' },
    { name: '🇳🇱 Netherlands',            value: 'Europe/Amsterdam' },
    { name: '🇵🇱 Poland',                 value: 'Europe/Warsaw' },
    { name: '🇹🇷 Turkey',                 value: 'Europe/Istanbul' },
    { name: '🇬🇷 Greece',                 value: 'Europe/Athens' },
    { name: '🇷🇴 Romania',                value: 'Europe/Bucharest' },
    { name: '🇺🇸 US East (New York)',      value: 'America/New_York' },
    { name: '🇺🇸 US Central (Chicago)',    value: 'America/Chicago' },
    { name: '🇺🇸 US West (Los Angeles)',   value: 'America/Los_Angeles' },
    { name: '🇧🇷 Brazil (São Paulo)',      value: 'America/Sao_Paulo' },
    { name: '🇲🇽 Mexico',                 value: 'America/Mexico_City' },
    { name: '🇦🇷 Argentina',              value: 'America/Argentina/Buenos_Aires' },
    { name: '🇨🇴 Colombia',               value: 'America/Bogota' },
    { name: '🇯🇵 Japan',                  value: 'Asia/Tokyo' },
    { name: '🇰🇷 South Korea',            value: 'Asia/Seoul' },
    { name: '🇮🇳 India',                  value: 'Asia/Kolkata' },
    { name: '🇦🇺 Australia (Sydney)',      value: 'Australia/Sydney' },
    { name: '🇵🇭 Philippines',            value: 'Asia/Manila' },
    { name: '🇸🇦 Saudi Arabia',           value: 'Asia/Riyadh' },
    { name: '🇪🇬 Egypt',                  value: 'Africa/Cairo' },
];

module.exports = {
    restoreReminders,
    __activeTimers: activeTimers,

    data: new SlashCommandBuilder()
        .setName('remind')
        .setDescription('Set a reminder (by duration OR by date)')
        .addStringOption(opt => opt
            .setName('message')
            .setDescription('What to remind you about')
            .setRequired(true))
        .addStringOption(opt => opt
            .setName('time')
            .setDescription('Duration until reminder (e.g., 10m, 1h, 3d, 2h30m)'))
        .addIntegerOption(opt => opt
            .setName('day')
            .setDescription('Day of the month (1-31)')
            .setMinValue(1)
            .setMaxValue(31))
        .addIntegerOption(opt => opt
            .setName('month')
            .setDescription('Month (defaults to current month)')
            .addChoices(...MONTH_CHOICES))
        .addIntegerOption(opt => opt
            .setName('hour')
            .setDescription('Hour of the day in YOUR timezone (0-23, defaults to 12:00)')
            .setMinValue(0)
            .setMaxValue(23))
        .addStringOption(opt => opt
            .setName('timezone')
            .setDescription('Your timezone (defaults to Sweden)')
            .addChoices(...TZ_CHOICES)),

    async execute(interaction) {
        const message   = interaction.options.getString('message');
        const timeStr   = interaction.options.getString('time');
        const dayOpt    = interaction.options.getInteger('day');
        const monthOpt  = interaction.options.getInteger('month');
        const hourOpt   = interaction.options.getInteger('hour');
        const tz        = interaction.options.getString('timezone') || DEFAULT_TZ;

        const hasDateOpts = dayOpt !== null;
        const hasDuration = !!timeStr;

        // Must provide either duration or day
        if (!hasDuration && !hasDateOpts) {
            return interaction.reply({
                content: '❌ Provide either a **time** duration (e.g. `10m`, `3d`) or a **day** (and optionally month/hour).',
                ephemeral: true
            });
        }

        // Can't use both
        if (hasDuration && hasDateOpts) {
            return interaction.reply({
                content: '❌ Use either **time** (duration) or **day/month** (date), not both.',
                ephemeral: true
            });
        }

        let triggerTime;
        let displayDate;

        if (hasDuration) {
            // ─── DURATION MODE ───
            const ms = parseTime(timeStr);
            if (!ms || ms < 1000) {
                return interaction.reply({ content: '❌ Invalid time format. Use: `10s`, `5m`, `1h`, `3d`, `2h30m`', ephemeral: true });
            }
            if (ms > 365 * 24 * 60 * 60 * 1000) {
                return interaction.reply({ content: '❌ Maximum reminder time is 365 days.', ephemeral: true });
            }

            triggerTime = Date.now() + ms;
            displayDate = formatDateInTz(new Date(triggerTime), tz);
        } else {
            // ─── DATE MODE ───
            const now = new Date();
            // Get current date parts in user's timezone
            const userNow = new Date(now.toLocaleString('en-US', { timeZone: tz }));
            const currentYear  = userNow.getFullYear();
            const currentMonth = userNow.getMonth() + 1; // 1-indexed

            const month = monthOpt ?? currentMonth;
            const day   = dayOpt;
            const hour  = hourOpt ?? 12; // Default to noon

            // Validate day for the given month
            const daysInMonth = new Date(currentYear, month, 0).getDate();
            if (day > daysInMonth) {
                return interaction.reply({
                    content: `❌ ${getMonthName(month)} only has **${daysInMonth}** days.`,
                    ephemeral: true
                });
            }

            // Build target date in user's timezone
            let targetYear = currentYear;

            // If the chosen month/day/hour is in the past, push to next year
            const targetCheck = new Date(currentYear, month - 1, day, hour, 0, 0);
            if (targetCheck <= userNow) {
                targetYear++;
            }

            triggerTime = localDateToTimestamp(targetYear, month, day, hour, 0, tz);

            if (triggerTime <= Date.now()) {
                targetYear++;
                triggerTime = localDateToTimestamp(targetYear, month, day, hour, 0, tz);
            }

            if (triggerTime - Date.now() > 365 * 24 * 60 * 60 * 1000) {
                return interaction.reply({ content: '❌ Maximum reminder time is 365 days.', ephemeral: true });
            }

            displayDate = formatDateInTz(new Date(triggerTime), tz);
        }

        // Create reminder object
        const reminder = {
            id: `${interaction.user.id}-${Date.now()}`,
            message: message,
            triggerTime: triggerTime,
            channelId: interaction.channel.id,
            createdAt: Date.now()
        };

        // Save to persistent store
        const userReminders = store.get(interaction.user.id) || [];
        userReminders.push(reminder);
        store.set(interaction.user.id, userReminders);

        // Schedule the timer
        scheduleReminder(interaction.client, interaction.user.id, reminder);

        const ms = triggerTime - Date.now();

        // Find the short timezone label for the embed
        const tzLabel = TZ_CHOICES.find(t => t.value === tz)?.name || tz;

        const embed = new EmbedBuilder()
            .setColor('#10b981')
            .setTitle('⏰ Reminder Set!')
            .setDescription(`I'll remind you about: **${message}**`)
            .addFields(
                { name: '📅 Date', value: displayDate, inline: true },
                { name: '⏳ In', value: formatDuration(ms), inline: true },
                { name: '🌍 Timezone', value: tzLabel, inline: true }
            )
            .setFooter({ text: '✅ Persisted - survives bot restarts!' });

        await interaction.reply({ embeds: [embed] });
    }
};

// ─── Helpers ────────────────────────────────────────────────

/**
 * Convert a local date/time in the given timezone to a UTC timestamp (ms).
 */
function localDateToTimestamp(year, month, day, hour, minute, tz) {
    const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);

    const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', second: 'numeric',
        hour12: false
    });

    const parts = formatter.formatToParts(new Date(utcGuess));
    const get = (type) => parseInt(parts.find(p => p.type === type).value);
    const localAtGuess = new Date(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    const offsetMs = utcGuess - localAtGuess.getTime();

    const localAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
    return localAsUtc + offsetMs;
}

/**
 * Format a Date object into a nice string in the given timezone.
 */
function formatDateInTz(date, tz) {
    return date.toLocaleString('en-GB', {
        timeZone: tz,
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

function getMonthName(month) {
    const names = ['', 'January', 'February', 'March', 'April', 'May', 'June',
                   'July', 'August', 'September', 'October', 'November', 'December'];
    return names[month] || 'Unknown';
}

function parseTime(str) {
    const regex = /(\d+)\s*(s|sec|second|seconds|m|min|minute|minutes|h|hr|hour|hours|d|day|days)/gi;
    let totalMs = 0;
    let match;

    while ((match = regex.exec(str)) !== null) {
        const value = parseInt(match[1]);
        const unit = match[2].toLowerCase();

        if (unit.startsWith('s')) totalMs += value * 1000;
        else if (unit.startsWith('m')) totalMs += value * 60 * 1000;
        else if (unit.startsWith('h')) totalMs += value * 60 * 60 * 1000;
        else if (unit.startsWith('d')) totalMs += value * 24 * 60 * 60 * 1000;
    }

    // Handle simple number (assume minutes)
    if (totalMs === 0 && /^\d+$/.test(str)) {
        totalMs = parseInt(str) * 60 * 1000;
    }

    return totalMs;
}

function formatDuration(ms) {
    const days = Math.floor(ms / (24 * 60 * 60 * 1000));
    const hours = Math.floor((ms % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
    const minutes = Math.floor((ms % (60 * 60 * 1000)) / (60 * 1000));
    const seconds = Math.floor((ms % (60 * 1000)) / 1000);

    const parts = [];
    if (days > 0) parts.push(`${days}d`);
    if (hours > 0) parts.push(`${hours}h`);
    if (minutes > 0) parts.push(`${minutes}m`);
    if (seconds > 0 && hours === 0 && days === 0) parts.push(`${seconds}s`);

    return parts.join(' ') || '0s';
}
