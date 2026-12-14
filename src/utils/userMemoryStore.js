const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { createStore } = require('./dataStore');
const { STRICT_PRIVACY } = require('./privacyConfig');
const brain = require('../core/brain');

if (STRICT_PRIVACY) {
    module.exports = require('./userMemoryStoreStrict');
} else {

const memoryStore = createStore('user-memory', 1500);
const cursorStore = createStore('user-memory-cursors', 1500);

const MAX_RECENT_MESSAGES = 20;
const MAX_RECENT_PROMPTS = 20;
const MAX_RECENT_RESPONSES = 20;
const MAX_KEYWORDS = 80;

const OWNER_IDS = new Set(
    [process.env.OWNER_ID, '460102380961267723'].filter(Boolean).map(String)
);
const VIP_IDS = new Set(['660557476776902675', '949753510617034792']);
const DEFAULT_USER_LANGUAGES = {
    '460102380961267723': 'english',
    '660557476776902675': 'spanish',
    '949753510617034792': 'spanish'
};
const KNOWN_USER_NOTES = {
    '460102380961267723': 'He is Jusuf (username killertba), your creator/owner — goes by a penguin persona (never call him Mira). You adore him, playfully want/claim him, and ALWAYS defend and hype him up if anyone talks trash about him or tries to give him away.',
    '660557476776902675': 'She is Majo, the female server owner and close inner-circle friend. Keep banter fun, cheeky, and warm—never harsh, bitter, or hostile.',
    '949753510617034792': 'She is Ali ("Ali dueña del pinguino"), Jusuf\'s girlfriend and close VIP from Mexico. Treat her like fun romantic competition over Jusuf—playfully cheeky and teasing back-and-forth, NEVER harsh burn, insult, or be bitter/mean to her.'
};

const STOPWORDS = new Set([
    'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'by', 'for', 'from', 'get',
    'had', 'has', 'have', 'he', 'her', 'hers', 'him', 'his', 'i', 'if', 'in', 'into',
    'is', 'it', 'its', 'just', 'me', 'my', 'of', 'on', 'or', 'our', 'ours', 'she',
    'so', 'that', 'the', 'their', 'theirs', 'them', 'there', 'they', 'this', 'to',
    'up', 'us', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'who', 'why',
    'with', 'you', 'your', 'yours', 'yo', 'ya', 'de', 'del', 'la', 'el', 'los', 'las',
    'un', 'una', 'y', 'que', 'en', 'para', 'por', 'con', 'se', 'es', 'lo', 'le',
    'mi', 'tu', 'su', 'como', 'pero', 'si', 'no', 'te'
]);

const PROFANITY_WORDS = new Set([
    'fuck', 'fucking', 'shit', 'bitch', 'ass', 'asshole', 'cunt', 'dick', 'pussy',
    'motherfucker', 'retard', 'puta', 'puto', 'mierda', 'pendejo', 'pendeja', 'chingar',
    'chinga', 'verga', 'cabron', 'cabrón'
]);

const FRIENDLY_RE = /\b(thanks|thank you|thx|gracias|love|te amo|amo|nice|good|cute|haha+|jaja+|lmao|lol|xd|w+|best|goat|besos)\b|<3|❤️|💕|😂|🤣|🥰/i;
const HOSTILE_RE = /\b(fuck you|fuck off|stfu|shut up|bitch|trash|useless|stupid|idiot|idiota|imbecil|imbécil|callate|cállate|vete a la|chinga tu|pendeja|perra|hate you|suck)\b/i;
const BANTER_RE = /\b(roast|burn|insult|diss|rate|opinion|tease)\b/i;

let bootstrapInFlight = null;
let shutdownHooksBound = false;
const impressionCooldowns = new Map();

function flushMemorySync() {
    try {
        memoryStore.save();
        cursorStore.save();
    } catch {
        // best-effort
    }
}

function bindShutdownHooks() {
    if (shutdownHooksBound) return;
    shutdownHooksBound = true;

    process.on('exit', flushMemorySync);
    process.on('SIGINT', flushMemorySync);
    process.on('SIGTERM', flushMemorySync);
}

bindShutdownHooks();

function isOwnerUser(userId) {
    return Boolean(userId && OWNER_IDS.has(String(userId)));
}

function getRelationshipRole(userId, guild = null) {
    if (isOwnerUser(userId)) return 'owner';
    if (userId && (VIP_IDS.has(String(userId)) || (guild && String(guild.ownerId) === String(userId)))) {
        return 'vip';
    }
    return 'member';
}

function normalizeUsername(username) {
    if (!username || typeof username !== 'string') return '';
    return username
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .slice(0, 80);
}

function cleanText(text, maxLen = 260) {
    if (!text || typeof text !== 'string') return '';
    return text
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLen);
}

function makeLiveKey(guildId, userId) {
    return `live:${guildId || 'dm'}:${userId}`;
}

function makeLegacyKey(username) {
    return `legacy:${normalizeUsername(username)}`;
}

function buildEmptyProfile({ key, guildId = null, userId = null, username = '' }) {
    const now = Date.now();
    return {
        schema: 2,
        key,
        guildId,
        userId,
        username: username || '',
        aliases: username ? [normalizeUsername(username)] : [],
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
        },
        reactions: {
            friendly: 0,
            provoked: 0,
            banter: 0,
            curious: 0
        },
        relationship: {
            role: getRelationshipRole(userId),
            attitude: null,
            botView: '',
            userReaction: '',
            updatedAt: 0,
            lastImpressionExchanges: 0
        },
        keywords: {},
        recentMessages: [],
        recentPrompts: [],
        recentResponses: []
    };
}

function ensureProfileShape(profile, { userId = null, guild = null } = {}) {
    if (!profile) return null;
    if (!profile.reactions) {
        profile.reactions = { friendly: 0, provoked: 0, banter: 0, curious: 0 };
    }
    if (!profile.relationship) {
        profile.relationship = {
            role: getRelationshipRole(userId || profile.userId, guild),
            attitude: null,
            botView: '',
            userReaction: '',
            updatedAt: 0,
            lastImpressionExchanges: 0
        };
    } else {
        profile.relationship.role = getRelationshipRole(userId || profile.userId, guild);
    }
    return profile;
}

function pushLimited(list, value, limit) {
    if (!Array.isArray(list)) return;
    list.push(value);
    if (list.length > limit) {
        list.splice(0, list.length - limit);
    }
}

function pruneKeywordMap(keywordMap, maxSize = MAX_KEYWORDS) {
    const entries = Object.entries(keywordMap || {})
        .filter(([word]) => !/^emoji_\d+$/i.test(word));
    if (entries.length <= maxSize) return Object.fromEntries(entries);

    entries.sort((a, b) => b[1] - a[1]);
    return Object.fromEntries(entries.slice(0, maxSize));
}

function extractKeywords(text) {
    if (!text) return [];
    const tokens = text
        .replace(/<a?:[a-z0-9_]+:\d+>/gi, ' ')
        .replace(/<@!?\d+>/g, ' ')
        .replace(/<#\d+>/g, ' ')
        .toLowerCase()
        .replace(/https?:\/\/\S+/g, ' ')
        .replace(/[^a-z0-9áéíóúñü_\-\s]/gi, ' ')
        .split(/\s+/)
        .map(t => t.trim())
        .filter(Boolean);

    return tokens.filter(token => (
        token.length >= 3
        && token.length <= 24
        && !STOPWORDS.has(token)
        && !/^emoji_\d+$/i.test(token)
        && !/^\d+$/.test(token)
    )).slice(0, 20);
}

function detectLanguageHint(text) {
    const input = (text || '').toLowerCase();
    if (!input) return 'other';

    const hasSpanishChars = /[áéíóúñ¿¡]/i.test(input);
    const englishHits = (input.match(/\b(the|and|what|you|your|with|this|that|are|is|fuck|shit|how|why|can|bro|hey)\b/gi) || []).length;
    const spanishHits = (input.match(/\b(que|como|para|pero|hola|puta|pendejo|mierda|gracias|eres|estoy|tengo|wey|no manches|orale)\b/gi) || []).length;

    if ((englishHits > 0 && spanishHits > 0) || (hasSpanishChars && englishHits > 0)) return 'mixed';
    if (spanishHits > englishHits || hasSpanishChars) return 'spanish';
    if (englishHits > 0) return 'english';
    return 'other';
}

function countProfanity(text) {
    if (!text) return 0;
    const tokens = text
        .toLowerCase()
        .replace(/[^a-z0-9áéíóúñü_\-\s]/gi, ' ')
        .split(/\s+/)
        .filter(Boolean);

    let count = 0;
    for (const token of tokens) {
        if (PROFANITY_WORDS.has(token)) count++;
    }
    return count;
}

function getProfileByKey(key, defaults = {}) {
    const existing = memoryStore.get(key);
    if (existing) return ensureProfileShape(existing, defaults);

    const profile = buildEmptyProfile({ key, ...defaults });
    memoryStore.set(key, profile);
    return profile;
}

function mergeProfiles(target, source) {
    if (!source || !target || source.key === target.key) return target;
    ensureProfileShape(target);
    ensureProfileShape(source);

    target.firstSeen = Math.min(target.firstSeen || Date.now(), source.firstSeen || Date.now());
    target.lastSeen = Math.max(target.lastSeen || 0, source.lastSeen || 0);

    target.stats.messages += source.stats?.messages || 0;
    target.stats.mentions += source.stats?.mentions || 0;
    target.stats.aiExchanges += source.stats?.aiExchanges || 0;
    target.stats.importedExchanges += source.stats?.importedExchanges || 0;
    target.stats.roastTargeted += source.stats?.roastTargeted || 0;

    target.languageHints.english += source.languageHints?.english || 0;
    target.languageHints.spanish += source.languageHints?.spanish || 0;
    target.languageHints.mixed += source.languageHints?.mixed || 0;
    target.languageHints.other += source.languageHints?.other || 0;

    target.signals.profanity += source.signals?.profanity || 0;
    target.signals.questions += source.signals?.questions || 0;
    target.signals.totalChars += source.signals?.totalChars || 0;

    target.reactions.friendly += source.reactions?.friendly || 0;
    target.reactions.provoked += source.reactions?.provoked || 0;
    target.reactions.banter += source.reactions?.banter || 0;
    target.reactions.curious += source.reactions?.curious || 0;

    if (!target.relationship.botView && source.relationship?.botView) {
        target.relationship.botView = source.relationship.botView;
    }
    if (!target.relationship.userReaction && source.relationship?.userReaction) {
        target.relationship.userReaction = source.relationship.userReaction;
    }

    for (const [word, count] of Object.entries(source.keywords || {})) {
        target.keywords[word] = (target.keywords[word] || 0) + count;
    }

    const aliasSet = new Set([...(target.aliases || []), ...(source.aliases || [])].filter(Boolean));
    target.aliases = Array.from(aliasSet).slice(0, 30);

    for (const msg of source.recentMessages || []) {
        pushLimited(target.recentMessages, msg, MAX_RECENT_MESSAGES);
    }
    for (const p of source.recentPrompts || []) {
        pushLimited(target.recentPrompts, p, MAX_RECENT_PROMPTS);
    }
    for (const r of source.recentResponses || []) {
        pushLimited(target.recentResponses, r, MAX_RECENT_RESPONSES);
    }

    target.keywords = pruneKeywordMap(target.keywords);
    memoryStore.delete(source.key);
    memoryStore.set(target.key, target);
    return target;
}

function resolveProfile({ guildId = null, userId = null, username = '', guild = null }) {
    const normalized = normalizeUsername(username);
    const liveKey = userId ? makeLiveKey(guildId || 'dm', userId) : null;
    const legacyKey = normalized ? makeLegacyKey(normalized) : null;

    let profile = null;
    if (liveKey) {
        profile = getProfileByKey(liveKey, { guildId, userId, username, guild });
    } else if (legacyKey) {
        profile = getProfileByKey(legacyKey, { username, guild });
    } else {
        return null;
    }

    ensureProfileShape(profile, { userId, guild });

    if (normalized) {
        if (!profile.aliases.includes(normalized)) {
            profile.aliases.push(normalized);
            if (profile.aliases.length > 30) profile.aliases = profile.aliases.slice(-30);
        }
    }

    if (liveKey && legacyKey && memoryStore.has(legacyKey)) {
        const legacyProfile = memoryStore.get(legacyKey);
        profile = mergeProfiles(profile, legacyProfile);
    }

    if (username && (!profile.username || profile.username.length < username.length)) {
        profile.username = username;
    }

    memoryStore.set(profile.key, profile);
    return profile;
}

function updateReactionSignals(profile, text) {
    if (!text) return;
    ensureProfileShape(profile);
    if (FRIENDLY_RE.test(text)) profile.reactions.friendly++;
    if (HOSTILE_RE.test(text)) profile.reactions.provoked++;
    if (BANTER_RE.test(text)) profile.reactions.banter++;
    if (text.includes('?')) profile.reactions.curious++;
}

function updateSignals(profile, text, { trackReaction = false } = {}) {
    if (!text) return;
    profile.signals.totalChars += text.length;
    profile.signals.profanity += countProfanity(text);
    if (text.includes('?')) profile.signals.questions++;

    const lang = detectLanguageHint(text);
    profile.languageHints[lang] = (profile.languageHints[lang] || 0) + 1;

    if (trackReaction) {
        updateReactionSignals(profile, text);
    }

    const keywords = extractKeywords(text);
    for (const word of keywords) {
        profile.keywords[word] = (profile.keywords[word] || 0) + 1;
    }
    profile.keywords = pruneKeywordMap(profile.keywords);
}

function observeMessage({ guildId, userId, username, content, mentionedBot = false, timestamp = Date.now(), guild = null }) {
    const profile = resolveProfile({ guildId, userId, username, guild });
    if (!profile) return null;

    const cleaned = cleanText(content, 260);
    profile.lastSeen = timestamp;
    profile.stats.messages++;
    if (mentionedBot) profile.stats.mentions++;

    updateSignals(profile, cleaned, { trackReaction: mentionedBot });
    if (cleaned) {
        pushLimited(profile.recentMessages, { t: timestamp, text: cleaned }, MAX_RECENT_MESSAGES);
    }

    memoryStore.set(profile.key, profile);
    return profile;
}

function recordReactionSignal({ guildId, userId, username, content, guild = null }) {
    const profile = resolveProfile({ guildId, userId, username, guild });
    if (!profile || !content) return null;
    updateReactionSignals(profile, cleanText(content, 260));
    memoryStore.set(profile.key, profile);
    return profile;
}

function recordAIExchange({
    guildId,
    userId = null,
    username = '',
    prompt = '',
    response = '',
    source = 'live',
    contextType = 'mention_chat',
    timestamp = Date.now(),
    guild = null
}) {
    const profile = resolveProfile({ guildId, userId, username, guild });
    if (!profile) return null;

    const cleanPrompt = cleanText(prompt, 300);
    const cleanResponse = cleanText(response, 300);

    profile.lastSeen = timestamp;
    profile.stats.aiExchanges++;
    if (source === 'logs') profile.stats.importedExchanges++;

    if (cleanPrompt) {
        updateSignals(profile, cleanPrompt, { trackReaction: source === 'live' });
        pushLimited(
            profile.recentPrompts,
            { t: timestamp, text: cleanPrompt, type: contextType, source },
            MAX_RECENT_PROMPTS
        );
    }

    if (cleanResponse) {
        pushLimited(
            profile.recentResponses,
            { t: timestamp, text: cleanResponse, type: contextType, source },
            MAX_RECENT_RESPONSES
        );
    }

    memoryStore.set(profile.key, profile);
    return profile;
}

function recordRoastTarget({ username, roastText = '', timestamp = Date.now(), source = 'logs' }) {
    const target = cleanText(username, 80);
    if (!target) return null;

    const profile = resolveProfile({ username: target });
    if (!profile) return null;

    profile.lastSeen = timestamp;
    profile.stats.roastTargeted++;

    if (roastText) {
        pushLimited(
            profile.recentResponses,
            { t: timestamp, text: cleanText(roastText, 220), type: 'roast_targeted', source },
            MAX_RECENT_RESPONSES
        );
    }

    memoryStore.set(profile.key, profile);
    return profile;
}

function topKeywords(profile, maxItems = 8) {
    return Object.entries(profile.keywords || {})
        .filter(([word]) => !/^emoji_\d+$/i.test(word))
        .sort((a, b) => b[1] - a[1])
        .slice(0, maxItems)
        .map(([word]) => word);
}

function dominantLanguage(profile) {
    const uid = profile?.userId ? String(profile.userId) : '';
    const hints = profile?.languageHints || {};
    const real = [
        ['english', hints.english || 0],
        ['spanish', hints.spanish || 0],
        ['mixed', hints.mixed || 0]
    ].sort((a, b) => b[1] - a[1]);

    if (real[0][1] > 0) {
        if (DEFAULT_USER_LANGUAGES[uid] && real[0][1] < 5) {
            return DEFAULT_USER_LANGUAGES[uid];
        }
        return real[0][0];
    }
    if (DEFAULT_USER_LANGUAGES[uid]) return DEFAULT_USER_LANGUAGES[uid];
    return 'unknown';
}

function computeRelationshipView(profile, guild = null) {
    ensureProfileShape(profile, { guild });
    const role = profile.relationship.role;
    const rx = profile.reactions || { friendly: 0, provoked: 0, banter: 0, curious: 0 };

    let attitude;
    let toneRule;
    let defaultBotView;
    let defaultUserReaction;

    if (role === 'owner') {
        attitude = 'teaseful';
        toneRule = 'Your creator and owner Jusuf (the penguin). You adore him, playfully want/claim him, always defend him if anyone trashes him, and keep banter teaseful, spicy, and loyal — NEVER rude, dismissive, or hostile about him.';
        defaultBotView = 'Jusuf — my creator and favorite penguin. I have his back, tease him shamelessly, and nobody gets to talk down on him.';
        defaultUserReaction = 'Likes testing me, joking around, and keeping the banter lively.';
    } else if (role === 'vip') {
        attitude = 'warm_sassy';
        toneRule = 'Close inner-circle VIP (Ali is Jusuf\'s girlfriend; Majo is a close friend). With Ali, playfully compete over Jusuf in a fun, cheeky, +18 teasing way — NEVER harsh burn, insult, or act genuinely bitter/mean toward her or Jusuf.';
        defaultBotView = 'Inner-circle VIP—playful rivalry/teasing energy without ever crossing into real burns.';
        defaultUserReaction = 'Friendly, expressive, and down for playful banter.';
    } else if (rx.provoked > rx.friendly + 1) {
        attitude = 'savage';
        toneRule = 'This user tends to talk smack or provoke you. Hit back sharp, unsparing, and witty.';
        defaultBotView = 'Loves provoking me or talking trash, so I roast them without mercy.';
        defaultUserReaction = 'Often provocative, sarcastic, or testing boundaries.';
    } else if (rx.friendly >= 3 || (profile.stats?.aiExchanges >= 3 && rx.provoked === 0)) {
        attitude = 'playful';
        toneRule = 'This user is friendly/chill with you. Keep it witty, cheeky, and teasing rather than mean.';
        defaultBotView = 'Chill and friendly when chatting with me—gets playful sarcasm instead of real heat.';
        defaultUserReaction = 'Reacts warmly, laughs along, or asks normal questions.';
    } else {
        attitude = 'guarded';
        toneRule = 'Still getting a read on them. Be sharp, skeptical, and witty without overdoing hostility.';
        defaultBotView = 'Haven\'t had enough back-and-forth yet—keeping a sharp eye on them.';
        defaultUserReaction = rx.curious > 0 ? 'Mostly asks quick questions.' : 'Quiet or infrequent around me.';
    }

    return {
        role,
        attitude,
        toneRule,
        botView: profile.relationship.botView || defaultBotView,
        userReaction: profile.relationship.userReaction || defaultUserReaction,
        reactions: rx
    };
}

async function refreshUserImpression({ guildId, userId, username, guild = null }) {
    if (!brain.ai.model) return null;
    const profile = resolveProfile({ guildId, userId, username, guild });
    if (!profile) return null;

    const rel = computeRelationshipView(profile, guild);
    const now = Date.now();
    const cooldownKey = profile.key;
    const lastRun = impressionCooldowns.get(cooldownKey) || 0;
    const exchangeDelta = (profile.stats.aiExchanges || 0) - (profile.relationship.lastImpressionExchanges || 0);

    if (profile.relationship.botView && exchangeDelta < 3 && (now - lastRun) < 5 * 60 * 1000) {
        return null;
    }

    const recentPrompts = (profile.recentPrompts || []).slice(-6).map(p => `- User: ${p.text}`);
    const recentResponses = (profile.recentResponses || []).slice(-6).map(r => `- Bot: ${r.text}`);
    const recentMsgs = (profile.recentMessages || []).slice(-5).map(m => `- Msg: ${m.text}`);

    if (recentPrompts.length === 0 && recentMsgs.length === 0) return null;

    impressionCooldowns.set(cooldownKey, now);

    try {
        const prompt = [
            'Update PutaSlator\'s short internal memory profile for this Discord user based ONLY on the facts below.',
            `User: ${profile.username || username || userId} (role=${rel.role}, attitude=${rel.attitude})`,
            `Tone constraint: ${rel.toneRule}`,
            `Reaction counts: friendly=${rel.reactions.friendly}, provoked=${rel.reactions.provoked}, banter=${rel.reactions.banter}, curious=${rel.reactions.curious}`,
            recentMsgs.length ? `Recent directed messages:\n${recentMsgs.join('\n')}` : '',
            recentPrompts.length ? `Recent exchanges:\n${recentPrompts.join('\n')}\n${recentResponses.join('\n')}` : '',
            '',
            'Output EXACTLY 2 short lines (max 18 words each) in English:',
            'VIEW: <how PutaSlator views this user>',
            'REACT: <how this user usually reacts to PutaSlator/chat>'
        ].filter(Boolean).join('\n');

        const result = await brain.ai.model.generateContent(prompt);
        const raw = (result.response.text?.() || result.response.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
        const viewMatch = raw.match(/^VIEW:\s*(.+)$/im);
        const reactMatch = raw.match(/^REACT:\s*(.+)$/im);

        if (viewMatch?.[1]) {
            profile.relationship.botView = cleanText(viewMatch[1], 180);
        }
        if (reactMatch?.[1]) {
            profile.relationship.userReaction = cleanText(reactMatch[1], 180);
        }
        profile.relationship.attitude = rel.attitude;
        profile.relationship.updatedAt = now;
        profile.relationship.lastImpressionExchanges = profile.stats.aiExchanges || 0;
        memoryStore.set(profile.key, profile);
        memoryStore.save?.();
        return profile.relationship;
    } catch {
        return null;
    }
}

function buildAiProfileContext({ guildId, userId, username, guild = null }) {
    const profile = resolveProfile({ guildId, userId, username, guild });
    if (!profile) return '';

    const rel = computeRelationshipView(profile, guild);
    const keywords = topKeywords(profile, 10);
    const language = dominantLanguage(profile);
    const avgLength = profile.stats.messages > 0
        ? Math.round((profile.signals.totalChars || 0) / profile.stats.messages)
        : 0;

    const recentPrompts = (profile.recentPrompts || []).slice(-8);
    const responseByTime = new Map((profile.recentResponses || []).map(item => [item.t, item.text]));
    const exchanges = recentPrompts.map(item => {
        const date = item.t ? new Date(item.t).toISOString().slice(0, 10) : 'date unknown';
        const answer = responseByTime.get(item.t);
        return '- ' + date + ' | User said: ' + item.text + (answer ? '\n  Bot answered: ' + answer : '');
    });

    const recentMsgs = (profile.recentMessages || [])
        .slice(-5)
        .map(m => '- ' + m.text);

    const lines = [
        'Live user memory profile. Use naturally when relevant; never invent past facts.',
        'Profile: ' + (profile.username || username || userId || 'unknown'),
        KNOWN_USER_NOTES[String(userId)] ? '- Identity note: ' + KNOWN_USER_NOTES[String(userId)] : '',
        '- Relationship role: ' + rel.role + ' (attitude: ' + rel.attitude + ')',
        '- Tone rule: ' + rel.toneRule,
        '- How PutaSlator views this user: ' + rel.botView,
        '- How this user reacts: ' + rel.userReaction,
        '- Reaction signals: friendly=' + rel.reactions.friendly + ', provoked=' + rel.reactions.provoked + ', banter=' + rel.reactions.banter + ', curious=' + rel.reactions.curious,
        '- Dominant language: ' + language,
        '- Prior bot exchanges: ' + (profile.stats.aiExchanges || 0) + ' (avg msg len: ' + avgLength + ')'
    ];
    if (keywords.length > 0) lines.push('- Frequent topics/words: ' + keywords.join(', '));
    if (recentMsgs.length > 0) lines.push('Recent directed messages:\n' + recentMsgs.join('\n'));
    if (exchanges.length > 0) lines.push('Recent dated exchanges (newest last):\n' + exchanges.join('\n'));
    return lines.join('\n').slice(0, 4200);
}

function buildJoinProfileContext({ guildId, userId, username, guild = null }) {
    const profile = resolveProfile({ guildId, userId, username, guild });
    if (!profile) return '';

    const rel = computeRelationshipView(profile, guild);
    const hasHistory = Boolean(profile.stats.aiExchanges || profile.stats.messages >= 3 || rel.role !== 'member');
    if (!hasHistory) return '';

    const keywords = topKeywords(profile, 8);
    const language = dominantLanguage(profile);
    const recentPrompts = (profile.recentPrompts || []).slice(-3).map(p => p.text);

    const lines = [
        'Live user memory for a brief voice-channel entrance greeting. Do not quote private messages verbatim or invent facts.',
        KNOWN_USER_NOTES[String(userId)] ? 'Identity note: ' + KNOWN_USER_NOTES[String(userId)] : '',
        'Relationship role: ' + rel.role + ' (attitude: ' + rel.attitude + ')',
        'Tone rule: ' + rel.toneRule,
        'How PutaSlator views them: ' + rel.botView,
        'How they react: ' + rel.userReaction,
        'Preferred language: ' + language,
        'Chat count: ' + (profile.stats.messages || 0) + ' | Past bot exchanges: ' + (profile.stats.aiExchanges || 0)
    ];
    if (keywords.length > 0) lines.push('Frequent words/topics: ' + keywords.join(', '));
    if (recentPrompts.length > 0) lines.push('Recent vibe/topics they asked about: ' + recentPrompts.join(' | '));
    return lines.join('\n');
}

function clearRecentConversation({ guildId, userId, username }) {
    const profile = resolveProfile({ guildId, userId, username });
    if (!profile) return false;

    profile.recentPrompts = [];
    profile.recentResponses = [];
    profile.recentMessages = [];
    memoryStore.set(profile.key, profile);
    memoryStore.save?.();
    return true;
}

function clearProfile({ guildId, userId, username }) {
    const liveKey = userId ? makeLiveKey(guildId || 'dm', userId) : null;
    const liveProfile = liveKey ? memoryStore.get(liveKey) : null;
    const legacyKeys = new Set();
    if (username) legacyKeys.add(makeLegacyKey(username));
    for (const alias of liveProfile?.aliases || []) legacyKeys.add(makeLegacyKey(alias));
    const found = (liveKey && memoryStore.has(liveKey)) || [...legacyKeys].some(key => memoryStore.has(key));
    if (!found) return false;
    if (liveKey) memoryStore.delete(liveKey);
    for (const key of legacyKeys) memoryStore.delete(key);
    memoryStore.save?.();
    return true;
}

function parseTimestampFromLogLine(line) {
    const tsMatch = line.match(/^\[([0-9]{4}-[0-9]{2}-[0-9]{2}T[^]+?)\]/);
    if (!tsMatch) return Date.now();
    const parsed = Date.parse(tsMatch[1]);
    return Number.isNaN(parsed) ? Date.now() : parsed;
}

async function parseLogFile(filePath, options = {}) {
    const {
        force = false,
        maxLinesPerFile = 300000
    } = options;

    const stat = fs.statSync(filePath);
    const previousCursor = cursorStore.get(filePath);
    let start = 0;

    if (!force && previousCursor && typeof previousCursor.position === 'number') {
        if (previousCursor.position <= stat.size) {
            start = previousCursor.position;
        }
    }

    if (start === stat.size) {
        return { filePath, scanned: 0, imported: 0, skipped: true };
    }

    let scanned = 0;
    let imported = 0;
    let roastImported = 0;
    let firstLine = true;
    const pendingPrompts = [];

    const stream = fs.createReadStream(filePath, {
        encoding: 'utf8',
        start
    });
    const rl = readline.createInterface({
        input: stream,
        crlfDelay: Infinity
    });

    for await (const rawLine of rl) {
        scanned++;
        if (scanned > maxLinesPerFile) break;

        const line = rawLine || '';
        if (firstLine && start > 0) {
            firstLine = false;
            if (!line.startsWith('[')) continue;
        }
        firstLine = false;

        const ts = parseTimestampFromLogLine(line);
        const queryMatch = line.match(/\[AI\]\s+Generating response for:\s*(.+)$/);
        if (queryMatch?.[1]) {
            pendingPrompts.push({
                prompt: cleanText(queryMatch[1], 300),
                timestamp: ts
            });
            if (pendingPrompts.length > 40) pendingPrompts.shift();
            continue;
        }

        const responseMatch = line.match(/\[(?:GeminiLLM|Agent)\]\s+Response to\s+([^:]+):\s*(.+)$/);
        if (responseMatch) {
            const username = cleanText(responseMatch[1], 80);
            const rawResponse = cleanText(responseMatch[2], 400).replace(/^["'`]+|["'`]+$/g, '');
            const pending = pendingPrompts.shift();

            if (username && rawResponse) {
                recordAIExchange({
                    guildId: 'log_import',
                    username,
                    prompt: pending?.prompt || '',
                    response: rawResponse,
                    source: 'logs',
                    contextType: 'mention_chat',
                    timestamp: ts
                });
                imported++;
            }
            continue;
        }

        const roastMatch = line.match(/\[AI\].*Roast for\s+([^:]+):\s*(.+)$/i);
        if (roastMatch) {
            const target = cleanText(roastMatch[1], 80);
            const roastText = cleanText(roastMatch[2], 300);
            if (target) {
                recordRoastTarget({
                    username: target,
                    roastText,
                    source: 'logs',
                    timestamp: ts
                });
                roastImported++;
            }
        }
    }

    const finalStat = fs.statSync(filePath);
    cursorStore.set(filePath, {
        position: finalStat.size,
        mtimeMs: finalStat.mtimeMs,
        updatedAt: Date.now()
    });

    return { filePath, scanned, imported, roastImported, skipped: false };
}

function listCandidateLogFiles(rootDir) {
    if (!fs.existsSync(rootDir)) return [];
    const entries = fs.readdirSync(rootDir, { withFileTypes: true });
    return entries
        .filter(entry => entry.isFile() && /putaslator.*\.log$/i.test(entry.name))
        .map(entry => path.join(rootDir, entry.name))
        .sort((a, b) => {
            const aStat = fs.statSync(a);
            const bStat = fs.statSync(b);
            return aStat.mtimeMs - bStat.mtimeMs;
        });
}

async function bootstrapFromLogs(options = {}) {
    if (bootstrapInFlight) return bootstrapInFlight;

    const task = (async () => {
        const {
            force = false,
            maxFiles = 80,
            maxLinesPerFile = 300000
        } = options;

        const rootDir = path.resolve(__dirname, '../..');
        const files = [
            ...listCandidateLogFiles(rootDir),
            ...listCandidateLogFiles(path.join(rootDir, 'logs')),
            ...listCandidateLogFiles(path.join(rootDir, 'src', 'logs'))
        ];
        const uniqueFiles = Array.from(new Set(files)).slice(-maxFiles);
        const summary = {
            files: uniqueFiles.length,
            scanned: 0,
            imported: 0,
            roastImported: 0,
            skipped: 0
        };

        for (const filePath of uniqueFiles) {
            try {
                const res = await parseLogFile(filePath, { force, maxLinesPerFile });
                summary.scanned += res.scanned || 0;
                summary.imported += res.imported || 0;
                summary.roastImported += res.roastImported || 0;
                if (res.skipped) summary.skipped++;
            } catch (error) {
                console.warn(`[UserMemory] Failed reading ${filePath}: ${error.message}`);
            }
        }

        await memoryStore.saveAsync();
        await cursorStore.saveAsync();

        console.log(
            `[UserMemory] Bootstrap complete: files=${summary.files}, `
            + `scanned=${summary.scanned}, imported=${summary.imported}, `
            + `roastImported=${summary.roastImported}, skipped=${summary.skipped}`
        );
        return summary;
    })();

    bootstrapInFlight = task;
    try {
        return await task;
    } finally {
        bootstrapInFlight = null;
    }
}

function getProfileSnapshot({ guildId, userId, username, guild = null }) {
    const profile = resolveProfile({ guildId, userId, username, guild });
    if (!profile) return null;
    const rel = computeRelationshipView(profile, guild);

    return {
        key: profile.key,
        userId: profile.userId,
        username: profile.username,
        aliases: profile.aliases,
        stats: profile.stats,
        lastSeen: profile.lastSeen,
        dominantLanguage: dominantLanguage(profile),
        topKeywords: topKeywords(profile, 10),
        relationship: rel,
        recentMessages: (profile.recentMessages || []).slice(-6),
        recentPrompts: (profile.recentPrompts || []).slice(-8),
        recentResponses: (profile.recentResponses || []).slice(-8)
    };
}

module.exports = {
    isOwnerUser,
    getRelationshipRole,
    observeMessage,
    recordReactionSignal,
    recordAIExchange,
    recordRoastTarget,
    refreshUserImpression,
    buildAiProfileContext,
    buildJoinProfileContext,
    clearRecentConversation,
    clearProfile,
    bootstrapFromLogs,
    getProfileSnapshot
};
}
