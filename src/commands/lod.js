const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

// LoD schedule in CET/CEST (same as Sweden time)
// Each entry: { hour, channels }
const LOD_SCHEDULE = [
    { hour: 2,  channels: 'CH 7' },
    { hour: 5,  channels: 'CH 1' },
    { hour: 8,  channels: 'CH 1' },
    { hour: 11, channels: 'CH 2' },
    { hour: 14, channels: 'CH 3' },
    { hour: 17, channels: 'CH 2, 3 & 6' },
    { hour: 20, channels: 'CH 4, 5 & 7' },
    { hour: 23, channels: 'CH 4, 5 & 6' },
];

/**
 * Get current time in Sweden (Europe/Stockholm = CET/CEST)
 */
function getSwedenNow() {
    return new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Stockholm' }));
}

/**
 * Build a Unix timestamp for today (Sweden time) at a given hour.
 * If that hour has already passed, use tomorrow.
 */
function getNextOccurrence(hour) {
    const now = new Date();
    // Build a date string in Sweden timezone
    const swedenStr = now.toLocaleString('en-US', { timeZone: 'Europe/Stockholm' });
    const swedenNow = new Date(swedenStr);

    // Create target date at the given hour in Sweden time
    const target = new Date(swedenNow);
    target.setHours(hour, 0, 0, 0);

    if (target <= swedenNow) {
        target.setDate(target.getDate() + 1);
    }

    // Convert back to UTC for Discord timestamp
    // We need the offset: swedenNow vs now
    const offsetMs = swedenNow.getTime() - now.getTime();
    // But this is approximate. Let's use a more reliable method:
    // Build an ISO string and parse it with the timezone
    const year = target.getFullYear();
    const month = String(target.getMonth() + 1).padStart(2, '0');
    const day = String(target.getDate()).padStart(2, '0');
    const dateStr = `${year}-${month}-${day}T${String(hour).padStart(2, '0')}:00:00`;

    // Use Intl to get the exact UTC offset for this date in Stockholm
    const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Europe/Stockholm',
        timeZoneName: 'longOffset'
    });
    const parts = formatter.formatToParts(target);
    const tzPart = parts.find(p => p.type === 'timeZoneName');
    // tzPart.value is like "GMT+02:00" or "GMT+01:00"
    const offsetMatch = tzPart?.value?.match(/GMT([+-]\d{2}):(\d{2})/);
    let utcOffsetMinutes = 0;
    if (offsetMatch) {
        utcOffsetMinutes = parseInt(offsetMatch[1]) * 60 + parseInt(offsetMatch[2]) * Math.sign(parseInt(offsetMatch[1]));
    }

    // Build UTC timestamp
    const utcMs = target.getTime() - (utcOffsetMinutes * 60 * 1000) + offsetMs;
    return Math.floor(utcMs / 1000);
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('lod')
        .setDescription('💀 Land of Death schedule — NosTale (Sweden / CET time)'),

    async execute(interaction) {
        const swedenNow = getSwedenNow();
        const currentHour = swedenNow.getHours();
        const currentMinutes = swedenNow.getMinutes();

        // Find the next upcoming LoD
        let nextIdx = LOD_SCHEDULE.findIndex(s => s.hour > currentHour || (s.hour === currentHour && currentMinutes < 59));
        if (nextIdx === -1) nextIdx = 0; // Wrap to tomorrow's first

        // Build schedule lines
        const lines = LOD_SCHEDULE.map((entry, i) => {
            const isPast = entry.hour < currentHour || (entry.hour === currentHour && currentMinutes >= 59);
            const isNext = i === nextIdx;
            const timeStr = `${String(entry.hour).padStart(2, '0')}:00`;

            if (isNext) {
                return `**▸ \`${timeStr}\` — ${entry.channels}** ⏳ *NEXT*`;
            } else if (isPast) {
                return `~~\`${timeStr}\` — ${entry.channels}~~`;
            } else {
                return `\`${timeStr}\` — ${entry.channels}`;
            }
        });

        // Calculate time until next LoD
        const nextEntry = LOD_SCHEDULE[nextIdx];
        let hoursUntil = nextEntry.hour - currentHour;
        let minutesUntil = 60 - currentMinutes;
        if (hoursUntil <= 0) hoursUntil += 24;
        if (minutesUntil === 60) {
            minutesUntil = 0;
        } else {
            hoursUntil -= 1;
        }

        const countdownStr = hoursUntil > 0 
            ? `${hoursUntil}h ${minutesUntil}m`
            : `${minutesUntil}m`;

        const embed = new EmbedBuilder()
            .setColor(0x8B0000)
            .setTitle('💀 Land of Death — Schedule')
            .setDescription(
                `**🕐 Current time:** ${String(currentHour).padStart(2, '0')}:${String(currentMinutes).padStart(2, '0')} (Sweden)\n` +
                `**⏳ Next LoD in:** ${countdownStr}\n\n` +
                lines.join('\n')
            )
            .setFooter({ text: 'NosTale INT/EU Server • Times in CET/CEST (Sweden)' })
            .setTimestamp();

        await interaction.reply({ embeds: [embed] });
    }
};
