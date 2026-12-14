const {
    SlashCommandBuilder,
    EmbedBuilder,
    AttachmentBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
} = require('discord.js');
const profileStore = require('../utils/profileStore');
const degeneradoStore = require('../utils/degeneradoStore');
const {
    renderDegeneradoInfoCard,
    renderDegeneradoAscendCard,
    renderDegeneradoLeaderboardCard,
    renderDegeneradoTiersCard,
    renderDegeneradoCompareCard,
} = require('../utils/degeneradoCardRenderer');
const { resolveDisplayName, resolveDisplayAvatar } = require('../utils/displayName');
const { repository: economyRepository } = require('../economy');
const { generateRoast } = require('../utils/roastGenerator');
const { generateSpeech } = require('../utils/tts');
const { getSettings } = require('../utils/voiceSettings');
const audioPlayerManager = require('../utils/audioPlayerManager');
const { getVoiceConnection } = require('@discordjs/voice');

const ANNOUNCE_CHANNEL = '1197081593483890718';

const ASCENSION_LINES = [
    (name, title, mult) => `${name} ha trascendido la lógica y el buen juicio. Bienvenido al ${title}. XP: ${mult}x. Dios te ayude.`,
    (name, title, mult) => `El universo llora. ${name} es ahora ${title}. ${mult}x XP. El sistema no estaba listo para esto.`,
    (name, title, mult) => `${name} se ha corrompido voluntariamente hasta alcanzar ${title}. ${mult}x XP. Que empiece el caos.`,
    (name, title, mult) => `Científicos confundidos. ${name} ha alcanzado ${title}. ${mult}x XP. Esto no debería ser posible.`,
    (name, title, mult) => `${name} ha abandonado toda dignidad y ahora es ${title}. ${mult}x XP. El chat llora.`,
];

function getAscensionLine(name, title, mult) {
    const fn = ASCENSION_LINES[Math.floor(Math.random() * ASCENSION_LINES.length)];
    return fn(name, title, mult);
}

async function resolveEquippedPlate(guildId, userId) {
    const economyId = guildId && guildId !== 'global' ? `${guildId}-${userId}` : userId;
    return economyRepository.read((state) => {
        const econUser = state?.users?.[economyId] || state?.users?.[userId];
        return econUser?.equippedPlateId || null;
    }).catch(() => null);
}

async function resolveMemberIdentity(interaction, userId, fallbackUser = null) {
    let targetUser = fallbackUser;
    if (!targetUser) {
        targetUser = await interaction.client.users.fetch(userId).catch(() => null);
    }
    if (!targetUser) {
        return {
            username: 'Unknown Soul',
            handle: null,
            avatarUrl: 'https://cdn.discordapp.com/embed/avatars/0.png',
        };
    }
    const username = await resolveDisplayName(interaction, targetUser);
    const avatarUrl = await resolveDisplayAvatar(interaction, targetUser, { extension: 'png', size: 256 });
    return {
        username,
        handle: targetUser.username || null,
        avatarUrl,
    };
}

function getActiveEnvMultiplier() {
    const envMult = profileStore.getXpMultiplier();
    const xpEvent = profileStore.getXpEventState();
    const envLabel = xpEvent?.active ? xpEvent.label : (envMult > 1 ? `${envMult}x WEEKEND` : null);
    return { envMult, envLabel };
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('degenerado')
        .setDescription('💀 Degenerado Prestige — ascend at Lv.100 for permanent XP multipliers')
        .addSubcommand(s => s
            .setName('info')
            .setDescription('📊 View Degenerado status, multiplier matrix, and corruption progress')
            .addUserOption(o => o
                .setName('user')
                .setDescription('User to inspect (defaults to you)')
                .setRequired(false)))
        .addSubcommand(s => s
            .setName('leaderboard')
            .setDescription('🏆 View the Degenerado Hall of Corruption'))
        .addSubcommand(s => s
            .setName('tiers')
            .setDescription('📜 View all Degenerado brackets, multipliers, and prestige rules'))
        .addSubcommand(s => s
            .setName('compare')
            .setDescription('⚔️ Compare Degenerado progression head-to-head with another user')
            .addUserOption(o => o
                .setName('target')
                .setDescription('Opponent to compare against')
                .setRequired(true))
            .addUserOption(o => o
                .setName('against')
                .setDescription('Optional second user (defaults to you)')
                .setRequired(false)))
        .addSubcommand(s => s
            .setName('ascend')
            .setDescription('🔱 Sacrifice this server XP (requires Lv.100) for permanent global XP multiplier'))
        .addSubcommand(s => s
            .setName('auto')
            .setDescription('⚙️ Toggle automatic ascension when reaching Lv.100')),

    async execute(interaction) {
        if (!interaction.guild) {
            return interaction.reply({ content: 'This command can only be used inside a server.', ephemeral: true });
        }

        const sub = interaction.options.getSubcommand();
        const userId = interaction.user.id;
        const guildId = interaction.guild.id;
        const { envMult, envLabel } = getActiveEnvMultiplier();

        // ── INFO ──
        if (sub === 'info') {
            await interaction.deferReply();
            const targetUser = interaction.options.getUser('user') || interaction.user;
            const degData = degeneradoStore.getData(targetUser.id);
            const profile = profileStore.getProfile(guildId, targetUser.id);
            const [{ username, handle, avatarUrl }, equippedPlateId] = await Promise.all([
                resolveMemberIdentity(interaction, targetUser.id, targetUser),
                resolveEquippedPlate(guildId, targetUser.id),
            ]);
            const board = degeneradoStore.getLeaderboard(100);
            const posIndex = board.findIndex(e => e.userId === targetUser.id);
            const rankPos = posIndex >= 0 ? posIndex + 1 : null;

            try {
                const img = await renderDegeneradoInfoCard({
                    userId: targetUser.id,
                    username,
                    handle,
                    avatarUrl,
                    equippedPlateId,
                    degData,
                    serverLevel: profile.level,
                    envMult,
                    envLabel,
                    rankPos,
                });
                const file = new AttachmentBuilder(img, { name: 'degenerado-info.png' });
                return interaction.editReply({ files: [file] });
            } catch (err) {
                console.error('[Degenerado] Info card render failed:', err);
                const mult = degeneradoStore.getMultiplier(degData.level);
                const title = degeneradoStore.getTitle(degData.level) || 'Uncorrupted';
                const embed = new EmbedBuilder()
                    .setColor(0xf43f5e)
                    .setTitle(`💀 ${title} — ${username}`)
                    .addFields(
                        { name: 'Degenerado Level', value: `${degData.level} / ${degeneradoStore.MAX_LEVEL}`, inline: true },
                        { name: 'Multiplier', value: `${mult}x Base (${parseFloat((mult * envMult).toFixed(2))}x Now)`, inline: true },
                        { name: 'Server Level', value: `Lv. ${profile.level} / ${degeneradoStore.REQUIRED_LEVEL}`, inline: true },
                        { name: 'Auto-Ascend', value: degData.autoAscend ? 'ON' : 'OFF', inline: true },
                    );
                return interaction.editReply({ embeds: [embed] });
            }
        }

        // ── TIERS CODEX ──
        if (sub === 'tiers') {
            await interaction.deferReply();
            const degData = degeneradoStore.getData(userId);
            try {
                const img = await renderDegeneradoTiersCard({
                    userDegLevel: degData.level || 0,
                    envMult,
                    envLabel,
                });
                const file = new AttachmentBuilder(img, { name: 'degenerado-tiers.png' });
                return interaction.editReply({ files: [file] });
            } catch (err) {
                console.error('[Degenerado] Tiers card render failed:', err);
                return interaction.editReply({ content: 'Failed to render Degenerado tier codex.' });
            }
        }

        // ── COMPARE ──
        if (sub === 'compare') {
            const targetUser = interaction.options.getUser('target');
            const leftUser = interaction.options.getUser('against') || interaction.user;
            if (leftUser.id === targetUser.id) {
                return interaction.reply({ content: 'Pick two different users to compare!', ephemeral: true });
            }

            await interaction.deferReply();
            const [leftId, rightId] = await Promise.all([
                resolveMemberIdentity(interaction, leftUser.id, leftUser),
                resolveMemberIdentity(interaction, targetUser.id, targetUser),
            ]);

            const left = {
                userId: leftUser.id,
                ...leftId,
                degData: degeneradoStore.getData(leftUser.id),
                serverLevel: profileStore.getProfile(guildId, leftUser.id).level,
            };
            const right = {
                userId: targetUser.id,
                ...rightId,
                degData: degeneradoStore.getData(targetUser.id),
                serverLevel: profileStore.getProfile(guildId, targetUser.id).level,
            };

            try {
                const img = await renderDegeneradoCompareCard({ left, right, envMult });
                const file = new AttachmentBuilder(img, { name: 'degenerado-compare.png' });
                return interaction.editReply({ files: [file] });
            } catch (err) {
                console.error('[Degenerado] Compare card render failed:', err);
                return interaction.editReply({ content: 'Failed to render comparison card.' });
            }
        }

        // ── LEADERBOARD ──
        if (sub === 'leaderboard') {
            await interaction.deferReply();
            const rawTop = degeneradoStore.getLeaderboard(10);
            if (!rawTop.length) {
                return interaction.editReply({ content: '😇 Nadie ha descendido a la oscuridad todavía. Sé el primero.' });
            }

            const entries = await Promise.all(rawTop.map(async (e) => {
                const [idInfo, equippedPlateId] = await Promise.all([
                    resolveMemberIdentity(interaction, e.userId),
                    resolveEquippedPlate(guildId, e.userId),
                ]);
                const profile = profileStore.getProfile(guildId, e.userId);
                return {
                    ...e,
                    username: idInfo.username,
                    avatarUrl: idInfo.avatarUrl,
                    equippedPlateId,
                    serverLevel: profile.level,
                };
            }));

            try {
                const img = await renderDegeneradoLeaderboardCard({
                    guildName: interaction.guild.name,
                    guildIconUrl: interaction.guild.iconURL({ extension: 'png', size: 128 }),
                    entries,
                    envMult,
                });
                const file = new AttachmentBuilder(img, { name: 'degenerado-leaderboard.png' });
                return interaction.editReply({ files: [file] });
            } catch (err) {
                console.error('[Degenerado] Leaderboard card render failed:', err);
                const lines = entries.map((e, i) => `#${i + 1} **${e.username}** — **${degeneradoStore.getTitle(e.level)}** (${degeneradoStore.getMultiplier(e.level)}x XP)`);
                const embed = new EmbedBuilder()
                    .setColor(0xff2222)
                    .setTitle('💀 Degenerado Leaderboard')
                    .setDescription(lines.join('\n'));
                return interaction.editReply({ embeds: [embed] });
            }
        }

        // ── AUTO ──
        if (sub === 'auto') {
            const before = degeneradoStore.getData(userId);
            const newState = degeneradoStore.setAutoAscend(userId, !before.autoAscend);
            const profile = profileStore.getProfile(guildId, userId);
            const mult = degeneradoStore.getMultiplier(before.level);
            const isMax = before.level >= degeneradoStore.MAX_LEVEL;
            const readyNow = !isMax && newState && profile.level >= degeneradoStore.REQUIRED_LEVEL;

            const embed = new EmbedBuilder()
                .setColor(newState ? 0x10b981 : 0xf43f5e)
                .setTitle(newState ? '⚙️ Auto-Ascend: ENABLED' : '⚙️ Auto-Ascend: DISABLED')
                .setDescription(newState
                    ? (readyNow
                        ? `✅ Auto-ascend is now **ON**! Since you are already **Lv. ${profile.level}** here, your very next XP action will automatically ascend you to **${degeneradoStore.getTitle(before.level + 1)}**!`
                        : '✅ When you reach **Lv. 100** in any server, you will **automatically ascend** and reset to Lv. 1 with a higher permanent multiplier.')
                    : '❌ Auto-ascend disabled. Use `/degenerado ascend` manually when you hit **Lv. 100**.')
                .addFields(
                    { name: 'Degenerado Rank', value: degeneradoStore.getTitle(before.level) || 'Uncorrupted', inline: true },
                    { name: 'Base Multiplier', value: `${mult}x XP`, inline: true },
                    { name: 'Server Level', value: `Lv. ${profile.level} / 100`, inline: true },
                );

            return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        // ── ASCEND ──
        if (sub === 'ascend') {
            const profile = profileStore.getProfile(guildId, userId);
            const currentDeg = degeneradoStore.getData(userId);

            if (profile.level < degeneradoStore.REQUIRED_LEVEL) {
                return interaction.reply({
                    content: `❌ Necesitas **Nivel ${degeneradoStore.REQUIRED_LEVEL}** en ESTE servidor para ascender. Tienes **Nivel ${profile.level}**.`,
                    ephemeral: true,
                });
            }
            if (currentDeg.level >= degeneradoStore.MAX_LEVEL) {
                return interaction.reply({
                    content: `💀 Ya eres **${degeneradoStore.getTitle(currentDeg.level)}** (${degeneradoStore.getMultiplier(currentDeg.level)}x XP). Has alcanzado el límite máximo.`,
                    ephemeral: true,
                });
            }

            const nextLevel = currentDeg.level + 1;
            const nextTitle = degeneradoStore.getTitle(nextLevel);
            const nextMult = degeneradoStore.getMultiplier(nextLevel);
            const effectiveMult = parseFloat((nextMult * envMult).toFixed(2));

            const confirmEmbed = new EmbedBuilder()
                .setColor(0xf43f5e)
                .setTitle(`🔱 Confirm Ascension → ${nextTitle}`)
                .setDescription(
                    `Sacrificing your progress in **${interaction.guild.name}** resets **this server only** from **Lv. ${profile.level} → Lv. 1**.\n\n` +
                    `Credits, nameplates, daily streaks, and other servers stay untouched.`
                )
                .addFields(
                    { name: 'New Rank', value: `${nextTitle} (${nextLevel}/${degeneradoStore.MAX_LEVEL})`, inline: true },
                    { name: 'Permanent Mult', value: `${nextMult}x XP${envMult > 1 ? ` (${effectiveMult}x now)` : ''}`, inline: true },
                )
                .setFooter({ text: 'Confirmation expires in 30 seconds.' });

            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId('deg_ascend_confirm')
                    .setLabel(`Sacrifice Lv.${profile.level} & Ascend`)
                    .setStyle(ButtonStyle.Danger),
                new ButtonBuilder()
                    .setCustomId('deg_ascend_cancel')
                    .setLabel('Cancel')
                    .setStyle(ButtonStyle.Secondary),
            );

            const confirmMsg = await interaction.reply({
                embeds: [confirmEmbed],
                components: [row],
                ephemeral: true,
                fetchReply: true,
            });

            let btnInteraction;
            try {
                btnInteraction = await confirmMsg.awaitMessageComponent({
                    filter: i => i.user.id === userId,
                    time: 30000,
                });
            } catch {
                return interaction.editReply({
                    content: '⏳ Ascension ritual timed out — no XP was reset.',
                    embeds: [],
                    components: [],
                }).catch(() => {});
            }

            if (btnInteraction.customId === 'deg_ascend_cancel') {
                return btnInteraction.update({
                    content: 'Cancelled — your XP remains untouched.',
                    embeds: [],
                    components: [],
                });
            }

            await btnInteraction.update({
                content: '🔥 Ascending into the Abyss...',
                embeds: [],
                components: [],
            });

            // Re-read fresh profile before mutating
            const freshProfile = profileStore.getProfile(guildId, userId);
            const result = degeneradoStore.ascend(userId, freshProfile.level);
            if (!result.ok) {
                const msg = result.reason === 'max_level'
                    ? `💀 Ya eres **${degeneradoStore.getTitle(result.level)}**. Has alcanzado el límite máximo.`
                    : `❌ Necesitas **Nivel ${result.required}** en ESTE servidor para ascender.`;
                return interaction.editReply({ content: msg }).catch(() => {});
            }

            profileStore.saveProfile(guildId, userId, {
                userId,
                guildId,
                xp: 0,
                level: 1,
                messages: freshProfile.messages,
                voiceMinutes: freshProfile.voiceMinutes,
                commandsUsed: freshProfile.commandsUsed,
                dailyStreak: freshProfile.dailyStreak,
                lastDaily: freshProfile.lastDaily,
                lastVoiceUpdate: freshProfile.lastVoiceUpdate,
                joinedAt: freshProfile.joinedAt,
            });

            const [{ username, handle, avatarUrl }, equippedPlateId] = await Promise.all([
                resolveMemberIdentity(interaction, userId, interaction.user),
                resolveEquippedPlate(guildId, userId),
            ]);

            const line = getAscensionLine(username, result.title, result.multiplier);
            let roast = '';
            try {
                roast = await Promise.race([
                    generateRoast(username, 'savage', { short: true }),
                    new Promise(resolve => setTimeout(() => resolve(''), 3500)),
                ]);
            } catch {}

            let ascendAttachment = null;
            try {
                const cardBuf = await renderDegeneradoAscendCard({
                    userId,
                    username,
                    handle,
                    avatarUrl,
                    equippedPlateId,
                    prevDegLevel: result.prevDegLevel,
                    newDegLevel: result.newDegLevel,
                    multiplier: result.multiplier,
                    envMult,
                    envLabel,
                    quote: roast || line,
                    isAuto: false,
                });
                ascendAttachment = new AttachmentBuilder(cardBuf, { name: 'degenerado-ascend.png' });
            } catch (err) {
                console.error('[Degenerado] Ascend card render failed:', err);
            }

            await interaction.editReply({
                content: `✅ Ascended to **${result.title}** (**${result.multiplier}x XP** permanently)!`,
            }).catch(() => {});

            const publicPayload = ascendAttachment
                ? {
                    content: `${result.badge} <@${userId}> ascended to **${result.title}** (**${result.multiplier}x XP**)!`,
                    files: [ascendAttachment],
                }
                : {
                    embeds: [
                        new EmbedBuilder()
                            .setColor(0xff0000)
                            .setTitle(`${result.badge} ${result.title.toUpperCase()} ASCENDED`)
                            .setDescription(`<@${userId}> ha sacrificado todo por el poder.\n\n*${line}*${roast ? `\n\n> ${roast}` : ''}`)
                            .addFields(
                                { name: 'Multiplier', value: `${result.multiplier}x XP`, inline: true },
                                { name: 'Level', value: `${result.newDegLevel} / ${degeneradoStore.MAX_LEVEL}`, inline: true },
                            ),
                    ],
                };

            try {
                if (interaction.channel?.isTextBased()) {
                    await interaction.channel.send(publicPayload);
                }
            } catch (e) {
                console.error('[Degenerado] Channel send failed:', e.message);
            }

            try {
                if (ANNOUNCE_CHANNEL && ANNOUNCE_CHANNEL !== interaction.channelId) {
                    const ch = await interaction.client.channels.fetch(ANNOUNCE_CHANNEL).catch(() => null);
                    if (ch?.isTextBased() && ch.guildId === guildId) {
                        await ch.send(publicPayload);
                    }
                }
            } catch (e) {
                console.error('[Degenerado] Announce failed:', e.message);
            }

            try {
                const conn = getVoiceConnection(guildId);
                if (conn) {
                    const settings = getSettings(guildId);
                    const stream = await generateSpeech(line, settings);
                    audioPlayerManager.play(guildId, conn, stream, true);
                }
            } catch (e) {
                console.error('[Degenerado] TTS failed:', e.message);
            }
        }
    },
};
