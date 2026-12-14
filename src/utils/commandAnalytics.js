/**
 * 📊 Command Analytics — Usage tracking for PutaSlator
 *
 * Tracks per-command: total uses, unique users, last used, errors, avg response time.
 * Persisted to data/command_analytics.json via DataStore.
 */

const { createStore } = require('./dataStore');

const store = createStore('command_analytics', 5000); // 5s debounce — analytics not critical path

/**
 * Record a command execution.
 * @param {string} commandName
 * @param {string} userId
 * @param {string} guildId
 * @param {{ duration: number, error: boolean }} meta
 */
function recordUsage(commandName, userId, guildId, { duration = 0, error = false } = {}) {
    const existing = store.get(commandName) || {
        command: commandName,
        totalUses: 0,
        errorCount: 0,
        uniqueUsers: [],
        uniqueGuilds: [],
        totalDurationMs: 0,
        firstUsed: Date.now(),
        lastUsed: null
    };

    existing.totalUses += 1;
    existing.totalDurationMs += duration;
    existing.lastUsed = Date.now();
    if (error) existing.errorCount += 1;
    if (!existing.uniqueUsers.includes(userId)) existing.uniqueUsers.push(userId);
    if (guildId && !existing.uniqueGuilds.includes(guildId)) existing.uniqueGuilds.push(guildId);

    store.set(commandName, existing);
}

/**
 * Get all analytics records sorted by usage descending.
 */
function getAll() {
    const results = [];
    store.forEach((val) => results.push(val));
    return results.sort((a, b) => b.totalUses - a.totalUses);
}

/**
 * Get a single command's analytics.
 */
function get(commandName) {
    return store.get(commandName) || null;
}

/**
 * Reset analytics for a specific command or all commands.
 */
function reset(commandName = null) {
    if (commandName) {
        store.set(commandName, null);
    } else {
        store.forEach((_, key) => store.set(key, null));
    }
}

module.exports = { recordUsage, getAll, get, reset };
