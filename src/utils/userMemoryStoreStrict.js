const { createStore } = require('./dataStore');
const { hashId } = require('./privacyIds');

const memoryStore = createStore('user-memory', 1500);
const cursorStore = createStore('user-memory-cursors', 1500);

const PROFANITY_WORDS = new Set([
    'fuck', 'fucking', 'shit', 'bitch', 'ass', 'asshole', 'cunt', 'dick', 'pussy',
    'motherfucker', 'retard', 'puta', 'puto', 'mierda', 'pendejo', 'pendeja', 'chingar',
    'chinga', 'verga', 'cabron'
]);

function hashToken(kind, value) {
    const hashed = hashId(kind, value);
    return hashed ? hashed.hash : null;
}

function buildKey(guildId, userId) {
    const userHmac = hashToken('user_id', userId);
    if (!userHmac) return null;
    const guildHmac = hashToken('guild_id', guildId || 'dm') || 'dm';
    return `live:${guildHmac}:${userHmac}`;
}

function cleanText(text) {
    if (!text || typeof text !== 'string') return '';
    return text.replace(/\s+/g, ' ').trim();
}

function detectLanguageHint(text) {
    const input = cleanText(text).toLowerCase();
    if (!input) return 'other';

    const hasSpanishChars = /[áéíóúñ¿¡]/i.test(input);
    const englishHits = (input.match(/\b(the|and|what|you|your|with|this|that|are|is|fuck|shit)\b/gi) || []).length;
    const spanishHits = (input.match(/\b(que|como|para|pero|hola|puta|pendejo|mierda|gracias|eres|estoy|tengo)\b/gi) || []).length;

    if ((englishHits > 0 && spanishHits > 0) || (hasSpanishChars && englishHits > 0)) return 'mixed';
    if (spanishHits > englishHits || hasSpanishChars) return 'spanish';
    if (englishHits > 0) return 'english';
    return 'other';
}

function countProfanity(text) {
    const input = cleanText(text).toLowerCase();
    if (!input) return 0;
    const tokens = input.replace(/[^a-z0-9áéíóúñü_\-\s]/gi, ' ').split(/\s+/).filter(Boolean);
    let count = 0;
    for (const token of tokens) {
        if (PROFANITY_WORDS.has(token)) count += 1;
    }
    return count;
}

function buildProfile(guildId, userId) {
    const now = Date.now();
    return {
        schema: 3,
        key: buildKey(guildId, userId),
        guild_hmac: hashToken('guild_id', guildId || 'dm'),
        user_hmac: hashToken('user_id', userId),
        firstSeen: now,
        lastSeen: now,
        stats: {
            messages: 0,
            mentions: 0,
            aiExchanges: 0,
            importedExchanges: 0,
            roastTargeted: 0
        },
        languageHints: {
            english: 0,
            spanish: 0,
            mixed: 0,
            other: 0
        },
        signals: {
            profanity: 0,
            questions: 0,
            totalChars: 0
        }
    };
}

function getProfile({ guildId, userId }) {
    const key = buildKey(guildId, userId);
    if (!key) return null;
    let profile = memoryStore.get(key);
    if (!profile) {
        profile = buildProfile(guildId, userId);
        memoryStore.set(key, profile);
    }
    return profile;
}

function updateSignals(profile, text) {
    const input = cleanText(text);
    if (!input) return;

    profile.signals.totalChars += input.length;
    profile.signals.profanity += countProfanity(input);
    if (input.includes('?')) profile.signals.questions += 1;

    const lang = detectLanguageHint(input);
    profile.languageHints[lang] = (profile.languageHints[lang] || 0) + 1;
}

function observeMessage({ guildId, userId, content, mentionedBot = false, timestamp = Date.now() }) {
    const profile = getProfile({ guildId, userId });
    if (!profile) return null;

    profile.lastSeen = timestamp;
    profile.stats.messages += 1;
    if (mentionedBot) profile.stats.mentions += 1;
    updateSignals(profile, content);
    memoryStore.set(profile.key, profile);
    return profile;
}

function recordAIExchange({
    guildId,
    userId = null,
    prompt = '',
    response = '',
    source = 'live',
    timestamp = Date.now()
}) {
    const profile = getProfile({ guildId, userId });
    if (!profile) return null;

    profile.lastSeen = timestamp;
    profile.stats.aiExchanges += 1;
    if (source === 'logs') profile.stats.importedExchanges += 1;
    updateSignals(profile, prompt);
    updateSignals(profile, response);
    memoryStore.set(profile.key, profile);
    return profile;
}

function recordRoastTarget({ guildId = null, userId = null, timestamp = Date.now() }) {
    const profile = getProfile({ guildId, userId });
    if (!profile) return null;
    profile.lastSeen = timestamp;
    profile.stats.roastTargeted += 1;
    memoryStore.set(profile.key, profile);
    return profile;
}

function dominantLanguage(profile) {
    const hints = profile.languageHints || {};
    const entries = Object.entries(hints).sort((a, b) => b[1] - a[1]);
    if (!entries[0] || entries[0][1] <= 0) return 'unknown';
    return entries[0][0];
}

function buildAiProfileContext({ guildId, userId }) {
    const profile = getProfile({ guildId, userId });
    if (!profile) return '';

    const avgLength = profile.stats.messages > 0
        ? Math.round((profile.signals.totalChars || 0) / profile.stats.messages)
        : 0;

    return [
        'User profile (privacy mode):',
        `- Seen messages: ${profile.stats.messages || 0}`,
        `- Bot mentions: ${profile.stats.mentions || 0}`,
        `- Prior bot exchanges: ${profile.stats.aiExchanges || 0}`,
        `- Dominant language: ${dominantLanguage(profile)}`,
        `- Avg message length: ${avgLength}`,
        `- Profanity signal count: ${profile.signals.profanity || 0}`
    ].join('\n');
}

function clearRecentConversation({ guildId, userId } = {}) {
    const key = buildKey(guildId, userId);
    if (!key) return false;
    const profile = memoryStore.get(key);
    if (!profile) return false;
    profile.stats.aiExchanges = 0;
    memoryStore.set(key, profile);
    memoryStore.save?.();
    return true;
}

function clearProfile({ guildId, userId } = {}) {
    const key = buildKey(guildId, userId);
    if (!key) return false;
    memoryStore.delete(key);
    memoryStore.save?.();
    return true;
}

function buildJoinProfileContext({ guildId, userId }) {
    const profile = getProfile({ guildId, userId });
    if (!profile || (!profile.stats.aiExchanges && profile.stats.messages < 3)) return '';
    return [
        'Safe profile signals only. Do not reveal private details or invent facts.',
        'Prior bot exchanges: ' + (profile.stats.aiExchanges || 0),
        'Dominant language: ' + dominantLanguage(profile),
        'Message count: ' + (profile.stats.messages || 0)
    ].join('\n');
}

async function bootstrapFromLogs() {
    // Strict mode intentionally skips importing legacy content-bearing logs.
    await memoryStore.saveAsync();
    await cursorStore.saveAsync();
    return {
        files: 0,
        scanned: 0,
        imported: 0,
        roastImported: 0,
        skipped: 0
    };
}

function getProfileSnapshot({ guildId, userId }) {
    const profile = getProfile({ guildId, userId });
    if (!profile) return null;

    return {
        key: profile.key,
        guild_hmac: profile.guild_hmac,
        user_hmac: profile.user_hmac,
        stats: profile.stats,
        lastSeen: profile.lastSeen,
        dominantLanguage: dominantLanguage(profile)
    };
}

module.exports = {
    observeMessage,
    recordAIExchange,
    recordRoastTarget,
    buildAiProfileContext,
    buildJoinProfileContext,
    clearRecentConversation,
    clearProfile,
    bootstrapFromLogs,
    getProfileSnapshot
};
