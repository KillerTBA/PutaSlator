/**
 * 🗄️ DataStore - Robust JSON-based persistence for PutaSlator
 * 
 * Features:
 * - Auto-save with debouncing (prevents excessive disk writes)
 * - Auto-load on require
 * - Separate files for each data type
 * - Graceful error handling
 * - In-memory cache for fast access
 * 
 * Usage:
 *   const dataStore = require('./dataStore');
 *   dataStore.voiceSettings.set('guildId', { accent: 'en-US', ... });
 *   dataStore.warnings.get('guildId');
 */

const fs = require('fs');
const path = require('path');

// Data directory - relative to project root
const DATA_DIR = path.join(__dirname, '../../data');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    console.log('[DataStore] Created data directory:', DATA_DIR);
}

/**
 * Creates a persistent Map-like store backed by JSON file
 * @param {string} filename - Name of the JSON file (without .json extension)
 * @param {number} saveDelay - Debounce delay in ms (default: 1000)
 */
function createStore(filename, saveDelay = 1000) {
    const filePath = path.join(DATA_DIR, `${filename}.json`);
    let data = new Map();
    let saveTimeout = null;
    let isDirty = false;

    // Load existing data
    function load() {
        try {
            if (fs.existsSync(filePath)) {
                const raw = fs.readFileSync(filePath, 'utf8');
                const parsed = JSON.parse(raw);

                // Handle both array format [[key, value], ...] and object format {key: value}
                if (Array.isArray(parsed)) {
                    data = new Map(parsed);
                } else if (typeof parsed === 'object') {
                    data = new Map(Object.entries(parsed));
                }

                console.log(`[DataStore] Loaded ${data.size} entries from ${filename}.json`);
            }
        } catch (error) {
            console.error(`[DataStore] Failed to load ${filename}.json:`, error.message);
            // Keep empty map on error
        }
    }

    // Save data to file (debounced)
    function scheduleSave() {
        isDirty = true;

        if (saveTimeout) {
            clearTimeout(saveTimeout);
        }

        saveTimeout = setTimeout(() => {
            saveNowAsync();
        }, saveDelay);
    }

    // Force immediate save (Synchronous - for shutdown)
    function saveNowSync() {
        if (!isDirty) return;

        try {
            const serialized = JSON.stringify(Array.from(data.entries()), null, 2);
            const tempPath = `${filePath}.tmp`;

            // Atomic write: 1. Write to temp
            fs.writeFileSync(tempPath, serialized, 'utf8');
            // 2. Rename temp to actual (atomic operation)
            fs.renameSync(tempPath, filePath);

            isDirty = false;
            console.log(`[DataStore] Saved ${data.size} entries to ${filename}.json (Sync)`);
        } catch (error) {
            console.error(`[DataStore] Failed to save ${filename}.json:`, error.message);
        }
    }

    // Async save (Non-blocking - for runtime)
    let isSaving = false; // Lock to prevent concurrent saves
    async function saveNowAsync() {
        if (!isDirty || isSaving) return;

        isSaving = true;
        try {
            const serialized = JSON.stringify(Array.from(data.entries()), null, 2);
            const tempPath = `${filePath}.tmp`;

            try {
                // Try atomic write: 1. Write to temp, 2. Rename
                await fs.promises.writeFile(tempPath, serialized, 'utf8');
                await fs.promises.rename(tempPath, filePath);
            } catch (atomicError) {
                // Fallback: Direct overwrite (less safe but works)
                console.log(`[DataStore] Atomic save failed, using direct write for ${filename}.json`);
                await fs.promises.writeFile(filePath, serialized, 'utf8');
                // Clean up temp file if it exists
                try { await fs.promises.unlink(tempPath); } catch (e) { /* ignore */ }
            }

            isDirty = false;
            // console.log(`[DataStore] Saved ${data.size} entries to ${filename}.json (Async)`);
        } catch (error) {
            console.error(`[DataStore] Failed to save ${filename}.json (Async):`, error.message);
        } finally {
            isSaving = false;
        }
    }

    // Initialize by loading existing data
    load();

    // Return a Map-like interface with auto-save
    return {
        get(key) {
            return data.get(key);
        },

        set(key, value) {
            data.set(key, value);
            scheduleSave();
            return this;
        },

        has(key) {
            return data.has(key);
        },

        delete(key) {
            const result = data.delete(key);
            if (result) scheduleSave();
            return result;
        },

        clear() {
            data.clear();
            scheduleSave();
        },

        keys() {
            return data.keys();
        },

        values() {
            return data.values();
        },

        entries() {
            return data.entries();
        },

        forEach(callback) {
            data.forEach(callback);
        },

        get size() {
            return data.size;
        },

        // Get all data as plain object
        toObject() {
            return Object.fromEntries(data);
        },

        // Get underlying Map (for iteration)
        get map() {
            return data;
        },

        // Force save immediately (Sync)
        save() {
            saveNowSync();
        },

        // Force save immediately (Async)
        async saveAsync() {
            await saveNowAsync();
        },

        // Reload from disk
        reload() {
            load();
        },

        // Get or set with default value
        getOrDefault(key, defaultValue) {
            if (data.has(key)) {
                return data.get(key);
            }
            data.set(key, defaultValue);
            scheduleSave();
            return defaultValue;
        },

        // Update a specific property in an object value
        update(key, updates) {
            const current = data.get(key) || {};
            data.set(key, { ...current, ...updates });
            scheduleSave();
            return data.get(key);
        },

        // Push to an array stored at key
        push(key, item) {
            const arr = data.get(key) || [];
            arr.push(item);
            data.set(key, arr);
            scheduleSave();
            return arr;
        },

        // Remove from array stored at key
        remove(key, predicate) {
            const arr = data.get(key) || [];
            const filtered = arr.filter(item => !predicate(item));
            data.set(key, filtered);
            scheduleSave();
            return filtered;
        }
    };
}

// ============================================
// 🎤 Voice Settings Store
// Stores: { guildId: { accent, style, speed, voice } }
// ============================================
const voiceSettings = createStore('voice-settings');

// ============================================
// 👤 Personal User Voice Settings Store
// Stores: { userId: { accent, speed, voice } }
// ============================================
const userVoiceSettings = createStore('user-voice-settings');

// ============================================
// ⚠️ Warnings Store  
// Stores: { guildId: { odId.odId: [ { reason, timestamp, moderatorId } ] } }
// ============================================
const warnings = createStore('warnings');

// ============================================
// ⏰ Reminders Store
// Stores: { odId.odId: [ { id, message, triggerTime, channelId } ] }
// ============================================
const reminders = createStore('reminders');

// ============================================
// 🎵 24/7 Mode Store
// Stores: { guildId: { channelId, enabled } }
// ============================================
const twentyFourSeven = createStore('247-mode');

// ============================================
// 🔁 Voice Recovery Store (restart rejoin state)
// Stores: { guildId: { channelId, selfDeaf, selfMute, savedAt } }
// ============================================
const voiceRecovery = createStore('voice-recovery');

// ============================================
// 🎙️ Voice Listener Store
// Stores: { guildId: { enabled, userId, textChannelId } }
// ============================================
const voiceListen = createStore('voice-listen');

// ============================================
// 🎶 Music Queue Store (for reconnecting after restart)
// Stores: { guildId: { channelId, currentTrack, queue } }
// ============================================
const musicQueue = createStore('music-queue');

// Save all stores on process exit
function saveAll() {
    console.log('[DataStore] Saving all stores before exit...');
    voiceSettings.save();
    userVoiceSettings.save();
    warnings.save();
    reminders.save();
    twentyFourSeven.save();
    voiceRecovery.save();
    voiceListen.save();
    musicQueue.save();
}

// Handle graceful shutdown
process.on('SIGINT', () => {
    saveAll();
    process.exit(0);
});

process.on('SIGTERM', () => {
    saveAll();
    process.exit(0);
});

process.on('exit', () => {
    saveAll();
});

module.exports = {
    voiceSettings,
    userVoiceSettings,
    warnings,
    reminders,
    twentyFourSeven,
    voiceRecovery,
    voiceListen,
    musicQueue,
    saveAll,
    createStore  // Export for custom stores
};
