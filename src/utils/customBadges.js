/**
 * Custom Profile Badges - Optional per-user custom badges/emojis.
 *
 * Map Discord User IDs to a badge config whose `name` matches an asset in
 * `assets/badges/badge_<name_lowercase>.png` (e.g., penguin, monkey, beast, cat).
 */

const CUSTOM_BADGES = {
    // Example:
    // 'REPLACE_USER_ID': {
    //     name: 'Beast',
    //     emoji: '🐺',
    //     customEmoji: null,
    //     color: '#ff4500',
    //     title: 'Fiery Beast'
    // }
};

// Optional set of Discord User IDs to redact on profile/leaderboard cards
const REDACTED_USERS = new Set();

function isRedacted(userId) {
    return REDACTED_USERS.has(userId);
}

/**
 * Get badge for a user
 * @param {string} userId - Discord user ID
 * @returns {Object|null} Badge config or null if no custom badge
 */
function getBadgeForUser(userId) {
    return CUSTOM_BADGES[userId] || null;
}

/**
 * Get badge emoji (custom or fallback to unicode)
 * @param {string} userId - Discord user ID
 * @returns {string} Emoji string
 */
function getBadgeEmoji(userId) {
    const badge = CUSTOM_BADGES[userId];
    if (!badge) return '';
    return badge.customEmoji || badge.emoji;
}

/**
 * Get all users with custom badges
 * @returns {string[]} Array of user IDs
 */
function getCustomBadgeUsers() {
    return Object.keys(CUSTOM_BADGES).filter(id => !id.startsWith('REPLACE_'));
}

/**
 * Check if user has a custom badge
 * @param {string} userId - Discord user ID
 * @returns {boolean}
 */
function hasCustomBadge(userId) {
    return userId in CUSTOM_BADGES && !userId.startsWith('REPLACE_');
}

module.exports = {
    CUSTOM_BADGES,
    getBadgeForUser,
    getBadgeEmoji,
    getCustomBadgeUsers,
    hasCustomBadge,
    isRedacted
};
