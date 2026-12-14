/**
 * ⚙️ Bot Configuration - Central place for all settings
 * 
 * All hardcoded values should be defined here for easy tuning
 */

module.exports = {
    // 🎵 Music Settings
    music: {
        maxDurationMinutes: 30,          // Maximum song length
        retryAttempts: 2,                // Retries on stream failure
        retryDelayMs: 1000,              // Delay between retries
    },

    // 🗣️ TTS Settings
    tts: {
        defaultVoice: 'female',           // Default voice gender ('female' or 'male')
        defaultAccent: 'Japanese',       // Default accent
        defaultStyle: 'Normal',          // Default speaking style
        defaultSpeed: 'Normal',          // Default speed
        maxMessageLength: 500,           // Max characters per TTS
    },

    // 🎭 Voice Channel Settings
    voice: {
        autoDisconnectDelaySec: 30,      // Delay before leaving empty channel
        joinTimeoutMs: 15000,            // Timeout for joining VC
        entranceDelay: 1000,             // Delay before entrance message
    },

    // 🧠 AI Settings
    ai: {
        model: 'gemini-2.0-flash',       // Gemini model to use
        chatHistoryLimit: 20,            // Max messages in chat history
        chatHistoryPruneMinutes: 30,     // Prune chats older than this
    },

    // 🚦 Rate Limits (ms)
    rateLimits: {
        trivia: 10000,                   // /trivia cooldown
        music: 3000,                     // /music play cooldown
        translate: 2000,                 // Translation cooldown
    },

    // 📊 XP Settings
    xp: {
        messageXp: { min: 5, max: 15 },  // XP per message
        voiceXpPerMinute: 3,             // XP per minute in VC
        dailyBaseXp: 50,                 // Base daily reward
        dailyStreakBonus: 10,            // % bonus per streak day
        maxStreakDays: 7,                // Max streak multiplier
        messageCooldownSec: 30,          // Cooldown between message XP
    },

    // 🎯 Leveling Formula
    leveling: {
        // XP needed = base * (level ^ exponent)
        base: 100,
        exponent: 1.5,
    },

    // ⏰ Reminders
    reminders: {
        maxDurationHours: 24,            // Max reminder duration
    },

    // 🔧 System
    system: {
        dataAutoSaveMs: 30000,           // Auto-save interval
        voiceTrackingIntervalMs: 60000,  // Voice time tracking interval
        cleanupIntervalMs: 60000,        // Cache cleanup interval
    },

    // 🎨 UI Colors (hex)
    colors: {
        success: '#10b981',
        error: '#ef4444',
        warning: '#f59e0b',
        info: '#3b82f6',
        purple: '#9b59b6',
    },

    // 🔎 Runtime Validation
    runtime: {
        strict: true                    // Validate environment and report issues
    }
};
