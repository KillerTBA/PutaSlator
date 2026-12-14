/**
 * @fileoverview Type definitions for PutaSlator
 * 
 * This file provides JSDoc type definitions for better IDE support
 * across the codebase. It's not executable JavaScript.
 */

/**
 * @typedef {Object} VoiceSettings
 * @property {string} accent - The accent to use (e.g., 'Japanese', 'Spanish')
 * @property {string} style - Speaking style (e.g., 'Normal', 'Excited', 'Whisper')
 * @property {string} speed - Speaking speed (e.g., 'Normal', 'Fast', 'Slow')
 * @property {string} voice - Voice gender ('female' or 'male')
 */

/**
 * @typedef {Object} UserProfile
 * @property {string} userId - Discord user ID
 * @property {string} guildId - Discord guild ID
 * @property {number} xp - Total XP
 * @property {number} level - Current level
 * @property {number} messages - Total messages sent
 * @property {number} voiceMinutes - Total voice time in minutes
 * @property {number} commandsUsed - Total commands used
 * @property {number} dailyStreak - Current daily streak
 * @property {number|null} lastDaily - Timestamp of last daily claim
 * @property {number|null} lastVoiceUpdate - Timestamp of last voice update
 * @property {number} joinedAt - Timestamp when profile was created
 */

/**
 * @typedef {Object} Warning
 * @property {string} reason - Reason for warning
 * @property {string} moderator - Moderator who issued warning
 * @property {number} timestamp - When warning was issued
 */

/**
 * @typedef {Object} Reminder
 * @property {string} id - Unique reminder ID
 * @property {string} message - Reminder message
 * @property {number} triggerTime - When to trigger
 * @property {string} channelId - Channel to send reminder in
 * @property {number} createdAt - When reminder was created
 */

/**
 * @typedef {Object} SongInfo
 * @property {string} title - Song title
 * @property {string} url - Song URL
 * @property {string} duration - Formatted duration (e.g., "3:45")
 * @property {number} durationSeconds - Duration in seconds
 */

/**
 * @typedef {Object} TwentyFourSevenMode
 * @property {string} channelId - Voice channel ID
 * @property {boolean} enabled - Whether 24/7 mode is enabled
 */

/**
 * @typedef {Object} Config
 * @property {Object} music - Music settings
 * @property {number} music.maxDurationMinutes - Max song duration
 * @property {Object} tts - TTS settings
 * @property {Object} voice - Voice channel settings
 * @property {Object} ai - AI settings
 * @property {Object} rateLimits - Rate limit cooldowns in ms
 * @property {Object} xp - XP settings
 * @property {Object} colors - UI colors
 */

module.exports = {};
