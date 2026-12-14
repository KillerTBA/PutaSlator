const { SlashCommandBuilder, AttachmentBuilder } = require('discord.js');
const profileStore = require('../utils/profileStore.js');
const { generateProfileCard, getBadgeImageBase64 } = require('../utils/profileCardRenderer.js');
const { getBadgeForUser, getBadgeEmoji, isRedacted } = require('../utils/customBadges.js');
const { getTierInfo, getTierBadgeBase64, getRankInfo, getRankBadgeBase64 } = require('../utils/rankBadges.js');
const { repository: economyRepository } = require('../economy');
const degeneradoStore = require('../utils/degeneradoStore');
const logger = require('../utils/logger');
const { METRIC_CODE, SUBSYSTEM, EVENT_CODE } = require('../utils/privacyEnums');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('profile')
        .setDescription('View your premium profile card')
        .addUserOption(option =>
            option.setName('user')
                .setDescription('User to view profile of')
                .setRequired(false))
        .addBooleanOption(option =>
            option.setName('global')
                .setDescription('View the global profile across all servers')
                .setRequired(false)),

    async execute(interaction) {
        await interaction.deferReply();

        const targetUser = interaction.options.getUser('user') || interaction.user;
        const isGlobal   = interaction.options.getBoolean('global') || false;

        let member = null;
        if (interaction.guild) {
            member = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
        }
        if (!isGlobal && !member) {
            return interaction.editReply({ content: 'User not found in this server. Use `/profile global:True` to check global stats.' });
        }

        const profile = isGlobal
            ? profileStore.getGlobalProfile(targetUser.id)
            : profileStore.getProfile(interaction.guild.id, targetUser.id);

        const displayName   = isRedacted(targetUser.id) ? 'REDACTED' : (member ? member.displayName : targetUser.username);
        const displayAvatar = isRedacted(targetUser.id)
            ? 'https://cdn.discordapp.com/embed/avatars/0.png'
            : (member?.displayAvatarURL({ extension: 'png', size: 256 }) || targetUser.displayAvatarURL({ extension: 'png', size: 256 }));

        const currentLevelXp  = profile.level === 1 ? 0 : profileStore.xpForLevel(profile.level);
        const nextLevelXp     = profileStore.xpForLevel(profile.level + 1);
        const progressXp      = Math.max(0, profile.xp - currentLevelXp);
        const neededXp        = nextLevelXp - currentLevelXp;
        const progressPercent = Math.min(100, Math.max(0, Math.floor((progressXp / neededXp) * 100)));

        const tierInfo        = getTierInfo(profile.level);
        const tierBadgeBase64 = await getTierBadgeBase64(tierInfo.tier);

        // Original badge — unchanged
        const customBadge      = getBadgeForUser(targetUser.id);
        const customBadgeEmoji = getBadgeEmoji(targetUser.id);

        // Degenerado — separate title row, zero theme override
        const degData     = degeneradoStore.getData(targetUser.id);
        const degTitle    = degData.level > 0 ? degeneradoStore.getTitle(degData.level) : null;

        let degBadgeBase64 = null;
        if (degData.level > 0) {
            try { degBadgeBase64 = await getBadgeImageBase64('degenerado'); } catch {}
        }

        const rankPosition    = profileStore.getRankPosition(
            isGlobal ? null : interaction.guild.id,
            targetUser.id,
            isGlobal
        );
        const serverRank      = rankPosition || '-';
        const rankInfo        = typeof serverRank === 'number' ? getRankInfo(serverRank) : null;
        const rankBadgeBase64 = rankInfo ? await getRankBadgeBase64(serverRank) : null;

        const economyId = isGlobal || !interaction.guild ? targetUser.id : `${interaction.guild.id}-${targetUser.id}`;
        const economySummary = await economyRepository.read((state) => {
            let econUser = state?.users?.[economyId];
            if (!econUser && !isGlobal) {
                // fallback to global economy if server economy is empty
                econUser = state?.users?.[targetUser.id];
            }
            const rawStreak = econUser?.daily?.streak;
            const parsed = Number(rawStreak);
            const streak = Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : null;
            const credits = Number.isFinite(Number(econUser?.credits)) ? Number(econUser.credits) : 0;
            const equippedPlateId = econUser?.equippedPlateId || 'np_default';
            return { streak, credits, equippedPlateId };
        }).catch(() => ({ streak: null, credits: 0, equippedPlateId: 'np_default' }));
        
        // Use economyStreak as the primary source of truth since it handles resets correctly
        const streakForCard = economySummary.streak !== null ? economySummary.streak : (profile.dailyStreak ?? 0);

        try {
            const ids = { guildId: interaction.guild?.id || 'dm', userId: targetUser.id };

            logger.persistMetric({ metric_code: METRIC_CODE.PROFILE_VIEW_COUNT,  subsystem: SUBSYSTEM.COMMAND, value: 1,                         ids });
            logger.persistMetric({ metric_code: METRIC_CODE.PROFILE_XP_TOTAL,    subsystem: SUBSYSTEM.COMMAND, value: Number(profile.xp) || 0,    ids });
            logger.persistMetric({ metric_code: METRIC_CODE.PROFILE_LEVEL,       subsystem: SUBSYSTEM.COMMAND, value: Number(profile.level) || 0, ids });
            if (typeof rankPosition === 'number' && Number.isFinite(rankPosition)) {
                logger.persistMetric({ metric_code: METRIC_CODE.PROFILE_RANK, subsystem: SUBSYSTEM.COMMAND, value: rankPosition, ids });
            }

            const rankLabel = rankInfo?.name
                ? (rankInfo.name.charAt(0) + rankInfo.name.slice(1).toLowerCase())
                : null;

            const imageBuffer = await generateProfileCard({
                userId: targetUser.id,
                handle: targetUser.username,
                isRedacted: isRedacted(targetUser.id),
                username: displayName,
                avatarUrl: displayAvatar,
                rank: tierInfo.name,
                rankBadge: tierInfo.emoji,
                isGlobal,
                level: profile.level,
                xp: progressXp,
                xpNeeded: neededXp,
                totalXp: profile.xp,
                progressPercent,
                messages: profile.messages,
                voiceTime: profileStore.formatVoiceTime(profile.voiceMinutes),
                commands: profile.commandsUsed,
                streak: streakForCard,
                serverRank,
                rankLabel,
                credits: economySummary.credits,
                equippedPlateId: economySummary.equippedPlateId,
                color: customBadge ? customBadge.color : tierInfo.color,  // original color preserved
                customBadge,       // original badge preserved
                customBadgeEmoji,
                degBadgeBase64,
                degTitle,
                botAvatarUrl: interaction.client.user.displayAvatarURL({ extension: 'png', size: 64 }),
                tierBadgeBase64,
                rankBadgeBase64,
                isPutaSlator: targetUser.id === '1447015412259750079',
            });

            const attachment = new AttachmentBuilder(imageBuffer, { name: 'profile.png' });
            await interaction.editReply({ files: [attachment] });
        } catch (error) {
            logger.persistError({
                event_code: EVENT_CODE.GEN_ERROR,
                subsystem: SUBSYSTEM.COMMAND,
                error,
                ids: { guildId: interaction.guild?.id || 'dm', userId: targetUser.id }
            });
            console.error('[Profile] Card generation failed:', error);
            await interaction.editReply({ content: 'Failed to generate profile card. Please try again.' });
        }
    }
};
