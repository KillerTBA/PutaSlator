const { SlashCommandBuilder, AttachmentBuilder, EmbedBuilder } = require('discord.js');
const { dailyService, renderer } = require('../economy');
const { resolveDisplayName, resolveDisplayAvatar } = require('../utils/displayName');
const profileStore = require('../utils/profileStore');

function formatDuration(ms) {
    const minutes = Math.max(1, Math.ceil(ms / 60000));
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hours <= 0) return `${mins}m`;
    return `${hours}h ${mins}m`;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('daily')
        .setDescription('Claim your daily credit and XP reward'),

    async execute(interaction) {
        const now = Date.now();
        const result = await dailyService.claim(interaction.guildId, interaction.user.id, now);
        if (!result.ok) {
            const readyUnix = Math.floor((now + Number(result.msLeft || 0)) / 1000);
            await interaction.reply({
                content: `⏳ Daily reward is on cooldown — next claim available <t:${readyUnix}:R> (**${formatDuration(result.msLeft)}**). Current streak: **Day ${result.streak || 0}**.`,
                ephemeral: true
            });
            return;
        }

        await interaction.deferReply();

        const guildKey = interaction.guildId || 'global';
        const xpResult = profileStore.claimDaily(guildKey, interaction.user.id);
        const profile = profileStore.getProfile(guildKey, interaction.user.id);

        const currentLevelXp = profile.level === 1 ? 0 : profileStore.xpForLevel(profile.level);
        const nextLevelXp = profileStore.xpForLevel(profile.level + 1);
        const progressXp = Math.max(0, profile.xp - currentLevelXp);
        const neededXp = Math.max(1, nextLevelXp - currentLevelXp);
        const progressPercent = Math.min(100, Math.max(0, Math.floor((progressXp / neededXp) * 100)));

        let replyContent = '';
        if (xpResult?.autoAscended) {
            replyContent = `✦ **AUTO-ASCENDED!** <@${interaction.user.id}> ascended via daily check-in!`;
        } else if (xpResult?.leveledUp) {
            replyContent = `🎉 **LEVEL UP!** <@${interaction.user.id}> reached **Level ${xpResult.newLevel}**!`;
        }

        const displayName = await resolveDisplayName(interaction, interaction.user);
        const avatarUrl = await resolveDisplayAvatar(interaction, interaction.user, { extension: 'png', size: 256 });

        try {
            const image = await renderer.renderDailyRewardCard({
                userId: interaction.user.id,
                username: displayName,
                handle: interaction.user.username,
                avatarUrl,
                plateId: result.equippedPlateId,
                reward: result.reward,
                nextReward: result.nextReward,
                streak: result.streak,
                balance: result.balance,
                xpEarned: xpResult?.xp || 0,
                xpMultiplier: xpResult?.multiplier || 1,
                eventLabel: xpResult?.eventActive ? xpResult.eventLabel : null,
                weekendMult: xpResult?.weekendMult || 1,
                degMult: xpResult?.degMult || null,
                level: xpResult?.newLevel || profile.level,
                oldLevel: xpResult?.oldLevel || profile.level,
                leveledUp: Boolean(xpResult?.leveledUp),
                autoAscended: xpResult?.autoAscended || null,
                progressPercent,
                progressXp,
                neededXp
            });
            const attachment = new AttachmentBuilder(image, { name: 'daily-reward.png' });

            const replyPayload = { files: [attachment] };
            if (replyContent) replyPayload.content = replyContent;

            await interaction.editReply(replyPayload);
        } catch (err) {
            console.error('[Daily] Card render failed:', err);
            const embed = new EmbedBuilder()
                .setColor(0x15803d)
                .setTitle('Daily Reward Claimed')
                .addFields(
                    { name: 'Credits', value: `+${result.reward.toLocaleString()}`, inline: true },
                    { name: 'XP Gained', value: `+${(xpResult?.xp || 0).toLocaleString()}`, inline: true },
                    { name: 'Streak', value: `Day ${result.streak}`, inline: true },
                    { name: 'Balance', value: `${result.balance.toLocaleString()} credits`, inline: true }
                );

            const replyPayload = { embeds: [embed] };
            if (replyContent) replyPayload.content = replyContent;

            await interaction.editReply(replyPayload);
        }
    }
};
