/**
 * Install process/runtime guards used by startup.
 */

let timeoutGuardInstalled = false;

/**
 * Prevent noisy TimeoutNegativeWarning logs from dependency jitter.
 * Node already coerces negative delays to 1ms; this applies the same rule
 * before calling the native timer so no warning is emitted.
 */
function installNegativeTimeoutGuard() {
    if (timeoutGuardInstalled) return;
    timeoutGuardInstalled = true;

    const originalSetTimeout = global.setTimeout;
    const originalSetInterval = global.setInterval;
    global.setTimeout = function patchedSetTimeout(callback, delay, ...args) {
        let safeDelay = delay;
        if (typeof safeDelay === 'number' && Number.isFinite(safeDelay) && safeDelay < 0) {
            safeDelay = 1;
        }
        return originalSetTimeout(callback, safeDelay, ...args);
    };

    global.setInterval = function patchedSetInterval(callback, delay, ...args) {
        let safeDelay = delay;
        if (typeof safeDelay === 'number' && Number.isFinite(safeDelay) && safeDelay < 0) {
            safeDelay = 1;
        }
        return originalSetInterval(callback, safeDelay, ...args);
    };
}

module.exports = {
    installNegativeTimeoutGuard
};
