async function resolveDisplayName(interaction, user) {
    const targetUser = user || interaction?.user;
    if (!targetUser) return 'Unknown User';

    if (!interaction?.guild) {
        return targetUser.globalName || targetUser.username || 'Unknown User';
    }

    const isSelf = targetUser.id === interaction.user?.id;
    if (isSelf && interaction.member && interaction.member.displayName) {
        return interaction.member.displayName;
    }

    const cachedMember = interaction.guild.members.cache.get(targetUser.id);
    if (cachedMember?.displayName) {
        return cachedMember.displayName;
    }

    const fetchedMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
    return fetchedMember?.displayName || targetUser.globalName || targetUser.username || 'Unknown User';
}

async function resolveDisplayAvatar(interaction, user, options = {}) {
    const targetUser = user || interaction?.user;
    const avatarOptions = {
        extension: 'png',
        size: 256,
        ...options
    };

    if (!targetUser) {
        return 'https://cdn.discordapp.com/embed/avatars/0.png';
    }

    if (!interaction?.guild) {
        return targetUser.displayAvatarURL(avatarOptions);
    }

    const isSelf = targetUser.id === interaction.user?.id;
    if (isSelf && interaction.member?.displayAvatarURL) {
        return interaction.member.displayAvatarURL(avatarOptions);
    }

    const cachedMember = interaction.guild.members.cache.get(targetUser.id);
    if (cachedMember?.displayAvatarURL) {
        return cachedMember.displayAvatarURL(avatarOptions);
    }

    const fetchedMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
    return fetchedMember?.displayAvatarURL(avatarOptions) || targetUser.displayAvatarURL(avatarOptions);
}

module.exports = {
    resolveDisplayName,
    resolveDisplayAvatar
};
