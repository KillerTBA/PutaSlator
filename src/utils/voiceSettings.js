/**
 * 🎤 Voice Settings Manager
 * Now with persistence! Settings survive bot restarts.
 */

const { voiceSettings: store, userVoiceSettings: userStore } = require('./dataStore');

// Default settings
const DEFAULTS = {
    accent: 'Japanese',
    style: 'Excited', // Emotion/Pitch
    intensity: 'Normal', // styledegree: Subtle/Normal/Strong/Maximum
    speed: 'Normal',  // Rate
    voice: 'female'   // Gender - TTS will pick appropriate voice for accent
};

module.exports = {
    // Server-wide settings
    getSettings: (guildId) => {
        return store.get(guildId) || { ...DEFAULTS };
    },

    setSettings: (guildId, settings) => {
        const current = store.get(guildId) || { ...DEFAULTS };
        store.set(guildId, { ...current, ...settings });
    },

    // Personal user settings
    getUserSettings: (userId) => {
        return userStore.get(userId) || null; // Return null if not set, so we can fallback to server settings
    },

    setUserSettings: (userId, settings) => {
        const current = userStore.get(userId) || {};
        userStore.set(userId, { ...current, ...settings });
    },

    clearUserSettings: (userId) => {
        userStore.delete(userId);
    },

    // Get default settings
    getDefaults: () => ({ ...DEFAULTS })
};
