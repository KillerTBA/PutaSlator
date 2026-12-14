const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const profileStore     = require('../utils/profileStore.js');
const degeneradoStore  = require('../utils/degeneradoStore.js');
const { getTierInfo, getRankInfo } = require('../utils/rankBadges.js');
const { getBadgeEmoji, isRedacted } = require('../utils/customBadges.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('rank')
        .setDescription('📊 View all user rankings and scores')
        .addBooleanOption(option =>
            option.setName('global')
                .setDescription('Show global rankings across all servers')
                .setRequired(false)),

    async execute(interaction) {
        await interaction.deferReply();

        const isGlobal = interaction.options.getBoolean('global') || false;
        const leaderboard = isGlobal
            ? profileStore.getGlobalLeaderboard(50)
            : profileStore.getLeaderboard(interaction.guild.id, 50);

        if (leaderboard.length === 0) {
            return interaction.editReply({ content: '📭 No rankings yet. Start chatting to earn XP!' });
        }

        const userPos  = leaderboard.findIndex(p => p.userId === interaction.user.id) + 1;
        const maxShow  = Math.min(leaderboard.length, 25);
        const lines    = [];

        for (let i = 0; i < maxShow; i++) {
            const profile  = leaderboard[i];
            const pos      = i + 1;
            const tierInfo = getTierInfo(profile.level);
            const rankInfo = getRankInfo(pos);
            const badge    = getBadgeEmoji(profile.userId);

            // Degenerado badge
            const degData  = degeneradoStore.getData(profile.userId);
            const degBadge = degData.level > 0 ? degeneradoStore.getBadge(degData.level) : '';
            const degTitle = degData.level > 0 ? ` *(${degeneradoStore.getTitle(degData.level)})*` : '';

            let posText;
            if (pos === 1)      posText = '🥇';
            else if (pos === 2) posText = '🥈';
            else if (pos === 3) posText = '🥉';
            else                posText = `\`#${pos}\``;

            let username;
            if (isRedacted(profile.userId)) {
                username = '██████████';
            } else {
                try {
                    if (isGlobal) {
                        const user = await interaction.client.users.fetch(profile.userId);
                        username = user?.username || 'Unknown';
                    } else {
                        const member = await interaction.guild.members.fetch(profile.userId);
                        username = member?.displayName || 'Unknown';
                    }
                } catch {
                    username = 'Unknown';
                }
            }

            const badgeStr    = badge    ? ` ${badge}`    : '';
            const degBadgeStr = degBadge ? ` ${degBadge}` : '';
            const highlight   = profile.userId === interaction.user.id ? ' ◀️' : '';

            lines.push(
                `${posText} **${username}**${badgeStr}${degBadgeStr} — Lv.**${profile.level}** · \`${profile.xp.toLocaleString()} XP\` · ${tierInfo.name}${degTitle}${highlight}`
            );
        }

        const scope = isGlobal ? '🌐 Global' : '🏠 Server';
        const embed = new EmbedBuilder()
            .setColor(0x1BFFFE)
            .setTitle(`📊 ${scope} Rankings`)
            .setDescription(lines.join('\n'))
            .setFooter({
                text: userPos > 0
                    ? `Your rank: #${userPos} of ${leaderboard.length} users`
                    : `${leaderboard.length} total ranked users`,
                iconURL: interaction.user.displayAvatarURL({ size: 32 })
            })
            .setTimestamp();

        if (!isGlobal) {
            embed.setAuthor({
                name: interaction.guild.name,
                iconURL: interaction.guild.iconURL({ size: 64 }) || undefined
            });
        }

        if (leaderboard.length > maxShow) {
            embed.addFields({ name: '\u200b', value: `*...and ${leaderboard.length - maxShow} more users*` });
        }

        await interaction.editReply({ embeds: [embed] });
    }
};
