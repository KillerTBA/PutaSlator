/**
 * Translation-specific circuit breaker for Vertex agent calls.
 * Keeps auto-translation responsive during provider outages.
 */

const BREAKER_OPEN_MS = 15 * 60 * 1000;

let state = 'closed'; // closed | open | half_open
let disabledUntil = 0;
let probeInFlight = false;
let lastFailureClass = null;

function normalizeReason(reason) {
    const text = String(reason || '').toLowerCase();
    if (/deadline_exceeded|deadline exceeded|timeout|timed out|local_rpc_timeout/.test(text)) return 'timeout';
    if (/unavailable|econnreset|etimedout|socket hang up|network|transport|cancelled/.test(text)) return 'transport';
    return 'other';
}

function shouldUseAgent() {
    const now = Date.now();

    if (state === 'open') {
        if (now < disabledUntil) {
            return false;
        }
        // Cooldown elapsed: allow exactly one probe.
        state = 'half_open';
        probeInFlight = false;
    }

    if (state === 'half_open') {
        if (probeInFlight) return false;
        probeInFlight = true;
        return true;
    }

    return true;
}

function markAgentSuccess() {
    state = 'closed';
    disabledUntil = 0;
    probeInFlight = false;
    lastFailureClass = null;
}

function markAgentFailure(reason) {
    const failureClass = normalizeReason(reason);
    lastFailureClass = failureClass;

    if (failureClass === 'timeout' || failureClass === 'transport') {
        state = 'open';
        disabledUntil = Date.now() + BREAKER_OPEN_MS;
        probeInFlight = false;
        return;
    }

    // In half-open, any failure should re-open to avoid flapping.
    if (state === 'half_open') {
        state = 'open';
        disabledUntil = Date.now() + BREAKER_OPEN_MS;
        probeInFlight = false;
    }
}

function getDisableUntil() {
    return disabledUntil;
}

function getState() {
    return {
        state,
        disabledUntil,
        probeInFlight,
        lastFailureClass
    };
}

module.exports = {
    shouldUseAgent,
    markAgentSuccess,
    markAgentFailure,
    getDisableUntil,
    getState
};
