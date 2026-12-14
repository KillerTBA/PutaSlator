const { SlashCommandBuilder, AttachmentBuilder } = require('discord.js');
const profileStore = require('../utils/profileStore.js');
const { generateLeaderboardCard, getOptimizedPlateBackdrop } = require('../utils/leaderboardCardRenderer.js');
const degeneradoStore = require('../utils/degeneradoStore.js');
const { getBadgeEmoji, getBadgeForUser, isRedacted } = require('../utils/customBadges.js');
const { getRankInfo, getRankBadgeBase64 } = require('../utils/rankBadges.js');
const { getBadgeImageBase64 } = require('../utils/profileCardRenderer.js');
const logger = require('../utils/logger');
const { METRIC_CODE, SUBSYSTEM, EVENT_CODE } = require('../utils/privacyEnums');
const { repository: economyRepository, registry } = require('../economy');
const fs = require('fs');
const path = require('path');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('leaderboard')
        .setDescription('🏆 View the server XP leaderboard')
        .addBooleanOption(option =>
            option.setName('global')
                .setDescription('View the global leaderboard across all servers')
                .setRequired(false)),

    async execute(interaction) {
        await interaction.deferReply(); // Image generation takes time

        const isGlobal = interaction.options.getBoolean('global') || false;
        const leaderboard = isGlobal
            ? profileStore.getGlobalLeaderboard(10)
            : profileStore.getLeaderboard(interaction.guild.id, 10);
        const ids = {
            guildId: interaction.guild?.id || 'dm',
            userId: interaction.user.id
        };

        logger.persistMetric({
            metric_code: METRIC_CODE.LEADERBOARD_VIEW_COUNT,
            subsystem: SUBSYSTEM.COMMAND,
            value: 1,
            ids
        });

        if (leaderboard.length > 0) {
            logger.persistMetric({
                metric_code: METRIC_CODE.LEADERBOARD_TOP_XP,
                subsystem: SUBSYSTEM.COMMAND,
                value: Number(leaderboard[0]?.xp) || 0,
                ids
            });
        }

        if (leaderboard.length === 0) {
            return interaction.editReply({
                content: '📭 No one has earned XP yet. Start chatting to climb the ranks!'
            });
        }

        // Build entries with user data + rank badges
        const entries = await Promise.all(leaderboard.map(async (profile, index) => {
            let member;
            let userRecord = null;
            try {
                member = await interaction.guild.members.fetch(profile.userId);
            } catch {
                member = null;
            }
            if (!member) {
                userRecord = await interaction.client.users.fetch(profile.userId).catch(() => null);
            }

            // Get custom badge for this user
            const badge = getBadgeForUser(profile.userId);
            const badgeEmoji = getBadgeEmoji(profile.userId);

            // Get rank info and badge image for this leaderboard position
            const position = index + 1;
            const rankInfo = getRankInfo(position);
            const rankBadgeBase64 = await getRankBadgeBase64(position);

            // Redaction check
            const redacted = isRedacted(profile.userId);

            let plateBase64 = null;
            let platePosition = null;
            if (!redacted) {
                if (profile.userId === '1447015412259750079') {
                    const bgPath = path.join(__dirname, '../../assets/nameplates/22.png');
                    const opt = await getOptimizedPlateBackdrop(bgPath, 'center 25%');
                    if (opt) {
                        plateBase64 = opt.base64;
                        platePosition = opt.position;
                    }
                } else {
                    try {
                        const econUser = await economyRepository.read((state) => {
                            const key = interaction.guildId ? `${interaction.guildId}-${profile.userId}` : profile.userId;
                            return state?.users?.[key] || state?.users?.[profile.userId] || null;
                        });
                        const equippedPlate = econUser ? registry.getPlateById(econUser.equippedPlateId) : null;
                        if (equippedPlate && equippedPlate.id !== registry.DEFAULT_PLATE.id) {
                            const opt = await getOptimizedPlateBackdrop(equippedPlate.id);
                            if (opt) {
                                plateBase64 = opt.base64;
                                platePosition = opt.position;
                            }
                        }
                    } catch (err) { }
                }
            }
            const degData = !redacted ? degeneradoStore.getData(profile.userId) : null;

            return {
                rank: position,
                username: redacted ? 'REDACTED USER' : (member?.displayName || 'Unknown User'),
                roleColor: (!redacted && member?.displayHexColor && member.displayHexColor !== '#000000') ? member.displayHexColor : null,
                avatarUrl: redacted
                    ? 'https://cdn.discordapp.com/embed/avatars/0.png'
                    : (
                        member?.displayAvatarURL({ extension: 'png', size: 128 })
                        || userRecord?.displayAvatarURL({ extension: 'png', size: 128 })
                        || 'https://cdn.discordapp.com/embed/avatars/0.png'
                    ),
                level: profile.level,
                xp: profile.xp,
                badgeEmoji: redacted ? '' : badgeEmoji,
                badgeImageBase64: (!redacted && badge) ? await getBadgeImageBase64(badge.name) : null,
                badgeTitle: redacted ? null : (badge?.title || null),
                badgeColor: redacted ? '#ff0000' : (badge?.color || null),
                rankBadgeBase64: rankBadgeBase64,
                rankColor: rankInfo.color,
                isRedacted: redacted,
                plateBase64,
                platePosition,
                degLevel: degData?.level || 0
            };
        }));

        try {
            const guildName = isGlobal ? 'Global Network' : interaction.guild.name;
            const guildIconUrl = isGlobal
                ? (interaction.client.user.displayAvatarURL({ extension: 'png', size: 128 }) || 'https://cdn.discordapp.com/embed/avatars/0.png')
                : (interaction.guild.iconURL({ extension: 'png', size: 128 }) || 'https://cdn.discordapp.com/embed/avatars/0.png');

            const imageBuffer = await generateLeaderboardCard({
                guildName: guildName,
                guildIconUrl: guildIconUrl,
                botAvatarUrl: interaction.client.user.displayAvatarURL({ extension: 'png', size: 64 }),
                entries: entries
            });

            const attachment = new AttachmentBuilder(imageBuffer, { name: 'leaderboard.png' });
            await interaction.editReply({ files: [attachment] });

        } catch (error) {
            logger.persistError({
                event_code: EVENT_CODE.GEN_ERROR,
                subsystem: SUBSYSTEM.COMMAND,
                error,
                ids
            });
            console.error('[Leaderboard] Card generation failed:', error);
            await interaction.editReply({
                content: 'Failed to generate leaderboard. Please try again.'
            });
        }
    }
};


