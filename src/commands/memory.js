const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const userMemoryStore = require('../utils/userMemoryStore');
const brain = require('../core/brain');

const ROLE_LABELS = {
    owner: 'Owner (Teaseful & loyal)',
    vip: 'Inner Circle (Warm & sassy)',
    member: 'Member'
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('memory')
        .setDescription('View or delete the live bot memory and personality profile saved for you.')
        .addStringOption(option => option
            .setName('action')
            .setDescription('What to do with your saved memory')
            .setRequired(true)
            .addChoices(
                { name: 'View my memory', value: 'view' },
                { name: 'Delete my memory', value: 'forget' }
            ))
        .addUserOption(option => option
            .setName('user')
            .setDescription('(Owner only) Inspect another user\'s live memory profile')
            .setRequired(false)),

    async execute(interaction) {
        const requestedUser = interaction.options.getUser('user');
        const isOwner = userMemoryStore.isOwnerUser(interaction.user.id);
        const targetUser = (requestedUser && isOwner) ? requestedUser : interaction.user;

        if (requestedUser && !isOwner && requestedUser.id !== interaction.user.id) {
            return interaction.reply({
                content: 'Only the bot owner can inspect another user\'s memory profile.',
                ephemeral: true
            });
        }

        const args = {
            guildId: interaction.guild?.id || 'dm',
            userId: targetUser.id,
            username: targetUser.username,
            guild: interaction.guild
        };
        const action = interaction.options.getString('action');

        if (action === 'forget') {
            const deleted = userMemoryStore.clearProfile(args);
            for (const key of brain.ai.chatHistory.keys()) {
                if (key === `${targetUser.id}:${args.guildId}`
                    || key.startsWith(`mention_${targetUser.id}_`)) {
                    brain.ai.chatHistory.delete(key);
                }
            }
            return interaction.reply({
                content: deleted
                    ? `Saved bot memory for <@${targetUser.id}> has been deleted.`
                    : `No saved bot memory found for <@${targetUser.id}>.`,
                ephemeral: true
            });
        }

        const profile = userMemoryStore.getProfileSnapshot(args);
        const rel = profile?.relationship || {};
        const rx = rel.reactions || {};

        const prompts = (profile?.recentPrompts || []).slice(-6);
        const responseByTime = new Map((profile?.recentResponses || []).map(r => [r.t, r.text]));
        const history = prompts.length
            ? prompts.map(item => {
                const date = item.t ? new Date(item.t).toISOString().slice(0, 10) : 'date unknown';
                const reply = responseByTime.get(item.t);
                return `• **${date}** — ${String(item.text || '').slice(0, 180)}${reply ? `\n  ↳ *${String(reply).slice(0, 180)}*` : ''}`;
            }).join('\n')
            : 'No saved bot-directed exchanges yet.';

        const roleLabel = ROLE_LABELS[rel.role] || 'Member';
        const embed = new EmbedBuilder()
            .setColor(rel.role === 'owner' ? 0x3b82f6 : rel.role === 'vip' ? 0xec4899 : 0x5865f2)
            .setTitle(`PutaSlator Live Memory — ${targetUser.displayName || targetUser.username}`)
            .setDescription(history.slice(0, 3900))
            .addFields(
                {
                    name: 'Relationship & Attitude',
                    value: `${roleLabel} • Attitude: \`${rel.attitude || 'guarded'}\``,
                    inline: false
                },
                {
                    name: 'How She Views You',
                    value: String(rel.botView || 'Still getting a read on you.').slice(0, 1000),
                    inline: false
                },
                {
                    name: 'How You React',
                    value: `${rel.userReaction || 'No reaction pattern yet.'}\n*(friendly: ${rx.friendly || 0} • banter: ${rx.banter || 0} • provoked: ${rx.provoked || 0} • curious: ${rx.curious || 0})*`.slice(0, 1000),
                    inline: false
                },
                {
                    name: 'Profile Stats',
                    value: `Chats: ${profile?.stats?.aiExchanges || 0} • Messages: ${profile?.stats?.messages || 0} • Language: ${profile?.dominantLanguage || 'unknown'}\nTopics: ${(profile?.topKeywords || []).slice(0, 8).join(', ') || 'none yet'}`.slice(0, 1000),
                    inline: false
                }
            )
            .setFooter({ text: 'Live memory updates as you talk with @PutaSlator. Use /memory action:Delete my memory to erase.' });

        return interaction.reply({ embeds: [embed], ephemeral: true });
    }
};
