const fs = require('fs');
const path = require('path');
const {
    PRIVACY_LOG_DIR,
    LEGACY_HOLD_DIR,
    MAX_EVENT_BYTES,
    WRITER_FSYNC_INTERVAL_MS,
    WRITER_RETRY_BASE_MS,
    WRITER_RETRY_LIMIT
} = require('./privacyConfig');
const { EVENT_CODE } = require('./privacyEnums');

const TRANSIENT_CODES = new Set(['EAGAIN', 'EBUSY', 'EMFILE', 'ENFILE']);
const WRITER_KIND = new Set(['errors', 'metrics']);

const writers = new Map();
let hooksBound = false;
let violationReporter = null;

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function setViolationReporter(fn) {
    violationReporter = typeof fn === 'function' ? fn : null;
}

function reportViolation(eventCode, meta = {}) {
    if (!violationReporter) return;
    try {
        violationReporter(eventCode, meta);
    } catch {
        // never throw from reporting path
    }
}

function toCanonicalPath(targetPath) {
    const resolved = path.resolve(targetPath);
    try {
        return fs.realpathSync(resolved);
    } catch {
        return resolved;
    }
}

function isDescendantPath(parentPath, childPath) {
    const rel = path.relative(parentPath, childPath);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function isBlockedPath(targetPath) {
    const blockedResolved = path.resolve(LEGACY_HOLD_DIR);
    const targetResolved = path.resolve(targetPath);

    if (isDescendantPath(blockedResolved, targetResolved)) return true;

    const blockedCanonical = toCanonicalPath(blockedResolved);
    const targetCanonical = toCanonicalPath(targetResolved);
    if (isDescendantPath(blockedCanonical, targetCanonical)) return true;

    const targetDir = path.dirname(targetResolved);
    const targetDirCanonical = toCanonicalPath(targetDir);
    if (isDescendantPath(blockedCanonical, targetDirCanonical)) return true;

    return false;
}

function ensureAllowedPath(targetPath) {
    if (isBlockedPath(targetPath)) {
        reportViolation(EVENT_CODE.DENYLIST_WRITE_BLOCKED, {
            target: path.resolve(targetPath)
        });
        throw new Error('denylist_blocked_target_path');
    }
}

function getFilePath(kind, now = new Date()) {
    const datePart = now.toISOString().slice(0, 10);
    return path.join(PRIVACY_LOG_DIR, `${kind}-${datePart}-p${process.pid}.jsonl`);
}

function buildWriterState(kind) {
    return {
        kind,
        filePath: getFilePath(kind),
        fd: null,
        queue: Promise.resolve(),
        dropped: 0,
        lastSyncAt: 0,
        syncTimer: null
    };
}

function getWriter(kind) {
    if (!WRITER_KIND.has(kind)) {
        throw new Error(`unsupported writer kind: ${kind}`);
    }

    let state = writers.get(kind);
    if (!state) {
        state = buildWriterState(kind);
        writers.set(kind, state);
    }

    const expectedPath = getFilePath(kind);
    if (state.filePath !== expectedPath) {
        // rotate by date
        void closeWriter(state);
        state.filePath = expectedPath;
        state.fd = null;
        state.queue = Promise.resolve();
    }

    return state;
}

async function ensureFd(state) {
    if (state.fd) return state.fd;

    ensureAllowedPath(state.filePath);
    await fs.promises.mkdir(path.dirname(state.filePath), { recursive: true });
    ensureAllowedPath(state.filePath);
    state.fd = await fs.promises.open(state.filePath, 'a');

    if (!state.syncTimer) {
        state.syncTimer = setInterval(() => {
            void syncWriter(state);
        }, WRITER_FSYNC_INTERVAL_MS);
        state.syncTimer.unref?.();
    }

    return state.fd;
}

async function syncWriter(state) {
    if (!state?.fd) return;
    try {
        await state.fd.sync();
        state.lastSyncAt = Date.now();
    } catch {
        // best effort sync
    }
}

async function closeWriter(state) {
    if (!state) return;
    if (state.syncTimer) {
        clearInterval(state.syncTimer);
        state.syncTimer = null;
    }
    if (!state.fd) return;

    try {
        await state.fd.sync();
    } catch {
        // ignore
    }
    try {
        await state.fd.close();
    } catch {
        // ignore
    }
    state.fd = null;
}

async function writeLineWithRetry(state, line) {
    let attempt = 0;
    while (attempt <= WRITER_RETRY_LIMIT) {
        try {
            const fd = await ensureFd(state);
            await fd.write(line, null, 'utf8');

            if (!state.lastSyncAt || Date.now() - state.lastSyncAt >= WRITER_FSYNC_INTERVAL_MS) {
                await fd.sync();
                state.lastSyncAt = Date.now();
            }
            return true;
        } catch (error) {
            const code = error?.code || '';
            if (error?.message === 'denylist_blocked_target_path') {
                return false;
            }

            if (!TRANSIENT_CODES.has(code) || attempt >= WRITER_RETRY_LIMIT) {
                state.dropped += 1;
                reportViolation(EVENT_CODE.WRITE_FAILED, {
                    kind: state.kind,
                    code: String(code || 'UNKNOWN'),
                    dropped: state.dropped
                });
                return false;
            }

            attempt += 1;
            await sleep(WRITER_RETRY_BASE_MS * attempt);
        }
    }
    return false;
}

function bindShutdownHooks() {
    if (hooksBound) return;
    hooksBound = true;

    const flush = () => {
        void flushAndCloseAll();
    };

    process.on('beforeExit', flush);
    process.on('SIGINT', flush);
    process.on('SIGTERM', flush);
    process.on('exit', flush);
}

function appendJsonl(kind, payload) {
    bindShutdownHooks();
    const state = getWriter(kind);

    let line;
    try {
        line = `${JSON.stringify(payload)}\n`;
    } catch {
        state.dropped += 1;
        return { accepted: false, reason: 'json_serialize_failed' };
    }

    const bytes = Buffer.byteLength(line, 'utf8');
    if (bytes > MAX_EVENT_BYTES) {
        state.dropped += 1;
        reportViolation(EVENT_CODE.EVENT_DROPPED_TOO_LARGE, {
            kind,
            bytes,
            max: MAX_EVENT_BYTES,
            dropped: state.dropped
        });
        return { accepted: false, reason: 'max_event_bytes' };
    }

    state.queue = state.queue
        .then(() => writeLineWithRetry(state, line))
        .catch(() => false);

    return { accepted: true };
}

async function flushAndCloseAll() {
    const all = Array.from(writers.values());
    for (const state of all) {
        try {
            await state.queue;
        } catch {
            // ignore
        }
        await closeWriter(state);
    }
}

function getWriterStats() {
    const stats = {};
    for (const [kind, state] of writers.entries()) {
        stats[kind] = {
            filePath: state.filePath,
            dropped: state.dropped
        };
    }
    return stats;
}

module.exports = {
    appendJsonl,
    flushAndCloseAll,
    isBlockedPath,
    getWriterStats,
    setViolationReporter
};
