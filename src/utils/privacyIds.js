const crypto = require('crypto');
const { STRICT_PRIVACY } = require('./privacyConfig');

let cached = null;

function decodeBase64Key(input) {
    if (!input || typeof input !== 'string') return null;
    try {
        const clean = input.trim();
        if (!clean) return null;
        const decoded = Buffer.from(clean, 'base64');
        if (!decoded || decoded.length === 0) return null;
        return decoded;
    } catch {
        return null;
    }
}

function parseJsonKeyring(raw) {
    if (!raw) return [];
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return [];
    }

    if (!parsed || typeof parsed !== 'object') return [];

    const entries = [];
    for (const [keyId, def] of Object.entries(parsed)) {
        if (!def || typeof def !== 'object') continue;
        const version = Number(def.v);
        const keyBuffer = decodeBase64Key(def.k_b64);
        if (!keyBuffer || !Number.isFinite(version)) continue;
        entries.push({
            keyId: String(keyId),
            version,
            keyBuffer
        });
    }
    return entries;
}

function parseDelimitedKeyring(raw) {
    if (!raw || typeof raw !== 'string') return [];

    const entries = [];
    const parts = raw.split(';').map(p => p.trim()).filter(Boolean);
    for (const part of parts) {
        const [keyId, versionRaw, keyB64] = part.split('|').map(v => (v || '').trim());
        const version = Number(versionRaw);
        const keyBuffer = decodeBase64Key(keyB64);
        if (!keyId || !Number.isFinite(version) || !keyBuffer) continue;
        entries.push({ keyId, version, keyBuffer });
    }
    return entries;
}

function parseLegacySingleKey() {
    const raw = process.env.PRIVACY_HMAC_KEY;
    if (!raw) return [];

    const b64 = decodeBase64Key(raw);
    if (b64) {
        return [{
            keyId: 'legacy_default',
            version: 1,
            keyBuffer: b64
        }];
    }

    if (!STRICT_PRIVACY) {
        return [{
            keyId: 'legacy_default',
            version: 1,
            keyBuffer: Buffer.from(String(raw), 'utf8')
        }];
    }

    return [];
}

function loadKeyring() {
    if (cached) return cached;

    const keys = [
        ...parseJsonKeyring(process.env.PRIVACY_HMAC_KEYRING_JSON),
        ...parseDelimitedKeyring(process.env.PRIVACY_HMAC_KEYRING),
        ...parseLegacySingleKey()
    ];

    const unique = new Map();
    for (const entry of keys) {
        if (!entry || !entry.keyId) continue;
        unique.set(entry.keyId, entry);
    }

    const ordered = Array.from(unique.values());
    const activeId = String(process.env.PRIVACY_HMAC_ACTIVE_KEY_ID || '').trim();

    let active = null;
    if (activeId && unique.has(activeId)) {
        active = unique.get(activeId);
    } else if (ordered.length > 0) {
        active = ordered[0];
    }

    if (!active) {
        if (STRICT_PRIVACY) {
            throw new Error('PRIVACY_HMAC keyring is missing');
        }
        cached = { active: null, ordered: [] };
        return cached;
    }

    if (STRICT_PRIVACY && active.keyBuffer.length < 32) {
        throw new Error('Active PRIVACY_HMAC key must decode to at least 32 bytes');
    }

    cached = { active, ordered };
    return cached;
}

function getActiveKeyMeta() {
    const { active } = loadKeyring();
    if (!active) return null;
    return {
        hmac_v: active.version,
        hmac_key_id: active.keyId
    };
}

function getActiveKeyInfo() {
    const { active } = loadKeyring();
    if (!active) return null;
    return {
        hmac_v: active.version,
        hmac_key_id: active.keyId,
        key_length_bytes: active.keyBuffer.length
    };
}

function hashId(kind, rawId) {
    if (rawId === null || rawId === undefined) return null;
    const source = String(rawId).trim();
    if (!source) return null;

    const { active } = loadKeyring();
    if (!active) return null;

    const digest = crypto
        .createHmac('sha256', active.keyBuffer)
        .update(`${String(kind || 'id')}:${source}`)
        .digest('hex')
        .slice(0, 32);

    return {
        hash: digest,
        hmac_v: active.version,
        hmac_key_id: active.keyId
    };
}

function hashTextForGrouping(value) {
    if (value === null || value === undefined) return null;
    const text = String(value);
    if (!text) return null;
    const { active } = loadKeyring();
    if (!active) return null;

    return crypto
        .createHmac('sha256', active.keyBuffer)
        .update(`msg:${text}`)
        .digest('hex');
}

module.exports = {
    hashId,
    hashTextForGrouping,
    getActiveKeyMeta,
    getActiveKeyInfo,
    loadKeyring
};
