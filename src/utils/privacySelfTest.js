const path = require('path');
const { SELF_TEST_ENABLED, STRICT_PRIVACY, ROOT_DIR } = require('./privacyConfig');
const { EVENT_CODE, SUBSYSTEM } = require('./privacyEnums');
const { getActiveKeyInfo } = require('./privacyIds');
const { validateErrorEvent } = require('./privacySchema');
const privacyWriter = require('./privacyWriter');
const { scanForPatterns } = require('./privacyScan');

function runPrivacySelfTest() {
    if (!SELF_TEST_ENABLED) return { ok: true, skipped: true };
    if (!STRICT_PRIVACY) return { ok: true, skipped: true };

    const keyInfo = getActiveKeyInfo();
    if (!keyInfo || !keyInfo.hmac_key_id) {
        throw new Error('privacy self-test failed: missing active HMAC key');
    }
    if (!Number.isFinite(keyInfo.key_length_bytes) || keyInfo.key_length_bytes < 32) {
        throw new Error('privacy self-test failed: active HMAC key is too short');
    }

    const badPayload = {
        ts: new Date().toISOString(),
        event_code: EVENT_CODE.GEN_ERROR,
        subsystem: SUBSYSTEM.SECURITY,
        error_class: 'Error',
        stack_hash: 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
        frame_top: 'file.js:1:test',
        hmac_v: keyInfo.hmac_v,
        hmac_key_id: keyInfo.hmac_key_id,
        content: 'x'
    };
    const rejectResult = validateErrorEvent(badPayload);
    if (rejectResult.ok) {
        throw new Error('privacy self-test failed: schema accepted banned content field');
    }

    const blockedProbePath = path.join(ROOT_DIR, 'legacy_plaintext_hold', 'probe.jsonl');
    if (!privacyWriter.isBlockedPath(blockedProbePath)) {
        throw new Error('privacy self-test failed: denylist path guard inactive');
    }

    if (typeof scanForPatterns !== 'function') {
        throw new Error('privacy self-test failed: internal scanner unavailable');
    }

    return { ok: true, skipped: false };
}

module.exports = {
    runPrivacySelfTest
};
