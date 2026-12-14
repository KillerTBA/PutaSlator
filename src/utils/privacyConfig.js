const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '../..');

function parseIntEnv(name, fallback) {
    const raw = process.env[name];
    if (raw === undefined) return fallback;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function parseBoolEnv(name, fallback = false) {
    const raw = process.env[name];
    if (raw === undefined) return fallback;
    const value = String(raw).trim().toLowerCase();
    return value === '1' || value === 'true' || value === 'yes' || value === 'on';
}

const PRIVACY_MODE = String(process.env.PRIVACY_MODE || 'strict').trim().toLowerCase();
const STRICT_PRIVACY = false; // PRIVACY_MODE === 'strict'; // Temporarily disabled for debugging 4:45 PM crashes

const LOGS_DIR = path.resolve(ROOT_DIR, 'logs');
const PRIVACY_LOG_DIR = path.resolve(LOGS_DIR, 'privacy');
const LEGACY_HOLD_DIR = path.resolve(
    ROOT_DIR,
    process.env.PRIVACY_LEGACY_HOLD_DIR || 'legacy_plaintext_hold'
);

module.exports = {
    ROOT_DIR,
    LOGS_DIR,
    PRIVACY_LOG_DIR,
    LEGACY_HOLD_DIR,
    PRIVACY_MODE,
    STRICT_PRIVACY,
    PERSIST_ERRORS: parseBoolEnv('PRIVACY_PERSIST_ERRORS', true),
    PERSIST_METRICS: parseBoolEnv('PRIVACY_PERSIST_METRICS', true),
    LEGACY_GRACE_DAYS: parseIntEnv('PRIVACY_LEGACY_GRACE_DAYS', 7),
    LEGACY_POST_GRACE_ACTION: String(process.env.PRIVACY_POST_GRACE_ACTION || 'purge_seal_report').toLowerCase(),
    MAX_EVENT_BYTES: parseIntEnv('PRIVACY_MAX_EVENT_BYTES', 6144),
    WRITER_FSYNC_INTERVAL_MS: parseIntEnv('PRIVACY_WRITER_FSYNC_INTERVAL_MS', 5000),
    WRITER_RETRY_LIMIT: parseIntEnv('PRIVACY_WRITER_RETRY_LIMIT', 3),
    WRITER_RETRY_BASE_MS: parseIntEnv('PRIVACY_WRITER_RETRY_BASE_MS', 30),
    CONSOLE_VERBOSE: parseBoolEnv('PRIVACY_CONSOLE_VERBOSE', false),
    ERROR_MESSAGE_HASH_ENABLED: parseBoolEnv('PRIVACY_ERROR_MESSAGE_HASH', false),
    LEGACY_AUTO_RUN: parseBoolEnv('PRIVACY_LEGACY_AUTO_RUN', true),
    SELF_TEST_ENABLED: parseBoolEnv('PRIVACY_SELF_TEST_ENABLED', true)
};
