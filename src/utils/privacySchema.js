const {
    EVENT_CODE_SET,
    SUBSYSTEM_SET,
    ENGINE_CODE_SET,
    METRIC_CODE_SET,
    ERR_CODE_SET,
    isValidLangPair
} = require('./privacyEnums');

const BANNED_KEYS = new Set([
    'message',
    'content',
    'prompt',
    'response',
    'translation',
    'original',
    'text',
    'query',
    'url',
    'stack'
]);

const ALLOWED_STRING_FIELDS = new Set([
    'ts',
    'event_code',
    'subsystem',
    'error_class',
    'stack_hash',
    'frame_top',
    'err_code',
    'metric_code',
    'unit',
    'engine_code',
    'lang_pair',
    'hmac_key_id',
    'guild_hmac',
    'channel_hmac',
    'user_hmac',
    'message_hmac',
    'error_message_hmac'
]);

const ERROR_REQUIRED = [
    'ts',
    'event_code',
    'subsystem',
    'error_class',
    'stack_hash',
    'frame_top',
    'hmac_v',
    'hmac_key_id'
];

const ERROR_ALLOWED = new Set([
    ...ERROR_REQUIRED,
    'err_code',
    'errno',
    'retry_count',
    'queue_depth',
    'guild_hmac',
    'channel_hmac',
    'user_hmac',
    'message_hmac',
    'error_message_hmac'
]);

const METRIC_REQUIRED = [
    'ts',
    'metric_code',
    'subsystem',
    'value',
    'hmac_v',
    'hmac_key_id'
];

const METRIC_ALLOWED = new Set([
    ...METRIC_REQUIRED,
    'unit',
    'engine_code',
    'lang_pair',
    'latency_ms',
    'queue_depth',
    'guild_hmac',
    'channel_hmac',
    'user_hmac',
    'message_hmac'
]);

function fail(error) {
    return { ok: false, error };
}

function pass() {
    return { ok: true };
}

function validateCommonObject(payload, allowedKeys, requiredKeys) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return fail('payload must be an object');
    }

    for (const key of requiredKeys) {
        if (!(key in payload)) {
            return fail(`missing required key: ${key}`);
        }
    }

    for (const key of Object.keys(payload)) {
        if (!allowedKeys.has(key)) {
            return fail(`unexpected key: ${key}`);
        }
    }

    return pass();
}

function deepScanForForbidden(payload, pathPrefix = '') {
    if (payload === null || payload === undefined) return pass();

    if (Array.isArray(payload)) {
        return fail(`arrays are not allowed in persisted payloads (${pathPrefix || 'root'})`);
    }

    if (typeof payload === 'object') {
        for (const [key, value] of Object.entries(payload)) {
            const keyLower = key.toLowerCase();
            const pathNow = pathPrefix ? `${pathPrefix}.${key}` : key;

            if (BANNED_KEYS.has(keyLower)) {
                return fail(`banned key detected: ${pathNow}`);
            }

            const scanned = deepScanForForbidden(value, pathNow);
            if (!scanned.ok) return scanned;
        }
        return pass();
    }

    if (typeof payload === 'string') {
        const field = pathPrefix.split('.').pop() || '';
        if (!ALLOWED_STRING_FIELDS.has(field)) {
            return fail(`non-allowlisted string field: ${pathPrefix}`);
        }
        if (/https?:\/\//i.test(payload)) {
            return fail(`url-like value not allowed: ${pathPrefix}`);
        }
    }

    return pass();
}

function validateTs(value) {
    if (typeof value !== 'string') return false;
    return !Number.isNaN(Date.parse(value));
}

function validateHash(value, maxLen = 128) {
    if (typeof value !== 'string') return false;
    if (!/^[a-f0-9]+$/i.test(value)) return false;
    return value.length >= 16 && value.length <= maxLen;
}

function validateErrorEvent(payload) {
    const shape = validateCommonObject(payload, ERROR_ALLOWED, ERROR_REQUIRED);
    if (!shape.ok) return shape;

    const deep = deepScanForForbidden(payload);
    if (!deep.ok) return deep;

    if (!validateTs(payload.ts)) return fail('invalid ts');
    if (!EVENT_CODE_SET.has(payload.event_code)) return fail('invalid event_code');
    if (!SUBSYSTEM_SET.has(payload.subsystem)) return fail('invalid subsystem');
    if (!validateHash(payload.stack_hash, 64)) return fail('invalid stack_hash');
    if (typeof payload.error_class !== 'string' || payload.error_class.length > 80) return fail('invalid error_class');
    if (typeof payload.frame_top !== 'string' || payload.frame_top.length > 180) return fail('invalid frame_top');
    if (!Number.isInteger(payload.hmac_v) || payload.hmac_v <= 0) return fail('invalid hmac_v');
    if (typeof payload.hmac_key_id !== 'string' || payload.hmac_key_id.length > 80) return fail('invalid hmac_key_id');

    if (payload.err_code !== undefined) {
        if (typeof payload.err_code !== 'string') return fail('invalid err_code');
        if (!ERR_CODE_SET.has(payload.err_code) && !/^[A-Z0-9_]+$/.test(payload.err_code)) {
            return fail('err_code is not allowlisted');
        }
    }

    for (const key of ['guild_hmac', 'channel_hmac', 'user_hmac', 'message_hmac', 'error_message_hmac']) {
        if (payload[key] !== undefined && !validateHash(payload[key], 128)) {
            return fail(`invalid ${key}`);
        }
    }

    for (const numKey of ['errno', 'retry_count', 'queue_depth']) {
        if (payload[numKey] !== undefined) {
            if (!Number.isFinite(payload[numKey])) return fail(`invalid ${numKey}`);
        }
    }

    return pass();
}

function validateMetricEvent(payload) {
    const shape = validateCommonObject(payload, METRIC_ALLOWED, METRIC_REQUIRED);
    if (!shape.ok) return shape;

    const deep = deepScanForForbidden(payload);
    if (!deep.ok) return deep;

    if (!validateTs(payload.ts)) return fail('invalid ts');
    if (!METRIC_CODE_SET.has(payload.metric_code)) return fail('invalid metric_code');
    if (!SUBSYSTEM_SET.has(payload.subsystem)) return fail('invalid subsystem');
    if (!Number.isFinite(payload.value)) return fail('invalid value');
    if (!Number.isInteger(payload.hmac_v) || payload.hmac_v <= 0) return fail('invalid hmac_v');
    if (typeof payload.hmac_key_id !== 'string' || payload.hmac_key_id.length > 80) return fail('invalid hmac_key_id');

    if (payload.engine_code !== undefined && !ENGINE_CODE_SET.has(payload.engine_code)) {
        return fail('invalid engine_code');
    }
    if (payload.lang_pair !== undefined && !isValidLangPair(payload.lang_pair)) {
        return fail('invalid lang_pair');
    }
    if (payload.unit !== undefined && (typeof payload.unit !== 'string' || payload.unit.length > 32)) {
        return fail('invalid unit');
    }

    for (const key of ['guild_hmac', 'channel_hmac', 'user_hmac', 'message_hmac']) {
        if (payload[key] !== undefined && !validateHash(payload[key], 128)) {
            return fail(`invalid ${key}`);
        }
    }

    for (const numKey of ['latency_ms', 'queue_depth']) {
        if (payload[numKey] !== undefined) {
            if (!Number.isFinite(payload[numKey])) return fail(`invalid ${numKey}`);
        }
    }

    return pass();
}

module.exports = {
    BANNED_KEYS,
    ALLOWED_STRING_FIELDS,
    deepScanForForbidden,
    validateErrorEvent,
    validateMetricEvent
};
