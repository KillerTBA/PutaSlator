const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const profileStore    = require('../utils/profileStore.js');
const degeneradoStore = require('../utils/degeneradoStore.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('xp')
        .setDescription('📖 Learn how the XP & leveling system works')
        .addStringOption(option =>
            option.setName('language')
                .setDescription('Language / Idioma')
                .setRequired(false)
                .addChoices(
                    { name: '🇬🇧 English', value: 'en' },
                    { name: '🇪🇸 Español', value: 'es' }
                )),

    async execute(interaction) {
        await interaction.deferReply({ ephemeral: false });

        const lang = interaction.options.getString('language') || 'en';
        const isWeekend = profileStore.isWeekend();
        const xpEvent  = profileStore.getXpEventState();

        // Fetch caller's degenerado data for personal multiplier preview
        const degData  = degeneradoStore.getData(interaction.user.id);
        const degLevel = degData.level || 0;
        const degMult  = degLevel > 0 ? degeneradoStore.getMultiplier(degLevel) : null;
        const degTitle = degLevel > 0 ? degeneradoStore.getTitle(degLevel) : null;

        // Event overrides weekend — they don't stack
        const envMult  = xpEvent.active ? xpEvent.multiplier : (isWeekend ? 2 : 1);
        const totalMult = parseFloat(((degMult || 1) * envMult).toFixed(2));

        // Accurate per-action XP
        const msgXp  = Math.round(2 * totalMult);
        const voiceXp = Math.round(2 * totalMult);
        const cmdXp  = Math.round(3 * totalMult);
        const dailyBase = Math.round(50 * totalMult);

        // ─── LEVEL CURVE PREVIEW ───────────────────────────────────────────
        const levelPreview = [1, 5, 10, 25, 50, 100]
            .map(lvl => `Lv.**${lvl}** — \`${profileStore.xpForLevel(lvl).toLocaleString()} XP\``)
            .join('\n');

        // ─── ENGLISH ───────────────────────────────────────────────────────
        if (lang === 'en') {
            const embed = new EmbedBuilder()
                .setColor(0x1BFFFE)
                .setTitle('📖 XP & Leveling System')
                .setDescription(
                    'Earn XP by being active in the server. The more you participate, the faster you level up.\n' +
                    'Every level unlocks new ranks and brings you closer to the top of the leaderboard.'
                )
                .addFields(
                    {
                        name: '💬 Messages',
                        value: `**${msgXp} XP** per message *(base 2 × ${totalMult})*\n⏱️ Cooldown: once per minute — spam won't help you.`,
                        inline: true
                    },
                    {
                        name: '🎙️ Voice Chat',
                        value: `**${voiceXp} XP** per minute in voice *(base 2 × ${totalMult})*\nJust be there — XP accumulates automatically.`,
                        inline: true
                    },
                    {
                        name: '⌨️ Commands',
                        value: `**${cmdXp} XP** per command *(base 3 × ${totalMult})*\n⏱️ Cooldown: once every 30 seconds.`,
                        inline: true
                    },
                    {
                        name: '📅 Daily Reward',
                        value: `**${dailyBase} XP** base daily *(base 50 × ${totalMult})*\nUse \`/daily\` every 24 hours.\n` +
                               'Streak bonus: **+10% per day** (up to 365 days). Miss 2 days → streak resets.',
                        inline: false
                    },
                    {
                        name: '🔥 Multipliers',
                        value: '**Weekend Bonus:** All XP is **×2** on Saturday & Sunday.\n' +
                               '**Degenerado Prestige:** `/degenerado` — **×3.0 to ×9.8**, stacks with weekend/event.\n' +
                               '**XP Events:** Owner-activated boosts (×2–×20) that override the weekend bonus.\n\n' +
                               `> Weekend: ${isWeekend ? '**🟢 Active — 2× XP!**' : '⚫ Inactive (weekday)'}\n` +
                               `> Event: ${xpEvent.active ? `**⚡ ${xpEvent.label} (×${xpEvent.multiplier})** — expires <t:${Math.floor(xpEvent.expiresAt / 1000)}:R>` : '⚫ No event running'}\n` +
                               `> Your total: **×${totalMult}**` +
                               (degLevel > 0 ? ` *(${degTitle} ×${degMult}${xpEvent.active ? ` × Event ×${xpEvent.multiplier}` : isWeekend ? ' × Weekend ×2' : ''})*` : ''),
                        inline: false
                    },
                    {
                        name: '📈 Level Milestones',
                        value: 'XP required to reach each level:\n' + levelPreview,
                        inline: true
                    },
                    {
                        name: '🏆 Track Your Progress',
                        value: '`/profile` — Your personal stats & level\n`/leaderboard` — Server XP rankings\n`/rank` — Full ranking list\n`/daily` — Claim your daily XP bonus',
                        inline: true
                    }
                )
                .setFooter({
                    text: `Your active multiplier: ×${totalMult}` +
                        (degLevel > 0 ? `  •  ${degTitle} (×${degMult})` : '') +
                        (xpEvent.active ? `  •  ${xpEvent.label}` : isWeekend ? '  •  Weekend ×2' : ''),
                    iconURL: interaction.user.displayAvatarURL({ size: 32 })
                })
                .setTimestamp();

            return interaction.editReply({ embeds: [embed] });
        }

        // ─── ESPAÑOL ───────────────────────────────────────────────────────
        const embed = new EmbedBuilder()
            .setColor(0x1BFFFE)
            .setTitle('📖 Sistema de XP y Niveles')
            .setDescription(
                'Gana XP siendo activo en el servidor. Cuanto más participas, más rápido subes de nivel.\n' +
                'Cada nivel desbloquea nuevos rangos y te acerca a lo más alto del ranking.'
            )
            .addFields(
                {
                    name: '💬 Mensajes',
                    value: `**${msgXp} XP** por mensaje *(base 2 × ${totalMult})*\n⏱️ Límite: una vez por minuto — el spam no te servirá.`,
                    inline: true
                },
                {
                    name: '🎙️ Canal de Voz',
                    value: `**${voiceXp} XP** por minuto en voz *(base 2 × ${totalMult})*\nSolo tienes que estar — el XP se acumula automáticamente.`,
                    inline: true
                },
                {
                    name: '⌨️ Comandos',
                    value: `**${cmdXp} XP** por comando *(base 3 × ${totalMult})*\n⏱️ Límite: una vez cada 30 segundos.`,
                    inline: true
                },
                {
                    name: '📅 Recompensa Diaria',
                    value: `**${dailyBase} XP** base diaria *(base 50 × ${totalMult})*\nUsa \`/daily\` cada 24 horas.\n` +
                           'Bonus de racha: **+10% por día** (hasta 365 días). Fallas 2 días → racha se reinicia.',
                    inline: false
                },
                {
                    name: '🔥 Multiplicadores',
                    value: '**Fin de Semana:** Todo el XP es **×2** sábados y domingos.\n' +
                           '**Prestigio Degenerado:** `/degenerado` — **×3.0 a ×9.8**, se acumula con weekend/evento.\n' +
                           '**Eventos XP:** Boosts del owner (×2–×20) que reemplazan el bonus de fin de semana.\n\n' +
                           `> Fin de semana: ${isWeekend ? '**🟢 Activo — ¡×2 XP!**' : '⚫ Inactivo (día de semana)'}\n` +
                           `> Evento: ${xpEvent.active ? `**⚡ ${xpEvent.label} (×${xpEvent.multiplier})** — expira <t:${Math.floor(xpEvent.expiresAt / 1000)}:R>` : '⚫ Sin evento activo'}\n` +
                           `> Tu total: **×${totalMult}**` +
                           (degLevel > 0 ? ` *(${degTitle} ×${degMult}${xpEvent.active ? ` × Evento ×${xpEvent.multiplier}` : isWeekend ? ' × Finde ×2' : ''})*` : ''),
                    inline: false
                },
                {
                    name: '📈 Hitos de Nivel',
                    value: 'XP necesario para alcanzar cada nivel:\n' + levelPreview,
                    inline: true
                },
                {
                    name: '🏆 Sigue tu Progreso',
                    value: '`/profile` — Tus estadísticas y nivel\n`/leaderboard` — Ranking de XP del servidor\n`/rank` — Lista completa de rankings\n`/daily` — Reclamar tu bonus de XP diario',
                    inline: true
                }
            )
            .setFooter({
                text: `Tu multiplicador activo: ×${totalMult}` +
                    (degLevel > 0 ? `  •  ${degTitle} (×${degMult})` : '') +
                    (xpEvent.active ? `  •  ${xpEvent.label}` : isWeekend ? '  •  Fin de semana ×2' : ''),
                iconURL: interaction.user.displayAvatarURL({ size: 32 })
            })
            .setTimestamp();

        return interaction.editReply({ embeds: [embed] });
    }
};
