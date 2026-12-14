const { EmbedBuilder } = require('discord.js');
const axios = require('axios');
const { improveTranslation } = require('./geminiLLM.js');
const { isUnusableAgentText } = require('./unusableAgentReply');
const translationAgentHealth = require('./translationAgentHealth');
const brain = require('../core/brain');
const logger = require('./logger');
const { METRIC_CODE, SUBSYSTEM, ENGINE_CODE } = require('./privacyEnums');
const AGENT_TRANSLATE_DEFAULT_TIMEOUT_MS = 7000;
const AUTO_TRANSLATE_VERTEX_TIMEOUT_MS = 1800;
const COMMAND_TRANSLATE_VERTEX_TIMEOUT_MS = 2500;
const COMMAND_TRANSLATE_POLISH_TIMEOUT_MS = 2200;
const COMMAND_TRANSLATE_DIRECT_TIMEOUT_MS = 2200;
const AUTO_TRANSLATE_SLA_MS = 5500;
const AUTO_TRANSLATE_DEEPL_TIMEOUT_MS = 1400;
const AUTO_TRANSLATE_GEMINI_TIMEOUT_MS = 2500;
const AUTO_TRANSLATE_MIN_REMAINING_MS = 120;
const SUPPORTED_AUTO_LANGS = new Set(['en', 'es']);
const NOISY_SLANG_TOKENS = new Set([
    'jaja', 'jajaja', 'jajajaja',
    'haha', 'hahaha',
    'hmm', 'ah', 'oh', 'eh',
    'pa', 'q', 'k', 'xq', 'tb', 'tmb', 'bn',
    'va', 'vale', 'oki', 'ps', 'pos'
]);

const ES_EN_SHORT_DICT = {
    pinche: 'fucking',
    perra: 'bitch',
    pendejo: 'asshole',
    pendeja: 'asshole',
    culero: 'asshole',
    cabron: 'bastard',
    cabrón: 'bastard',
    verga: 'fuck',
    chingada: 'fucking',
    chingado: 'fucked',
    mamon: 'jerk',
    mamón: 'jerk',
    puta: 'whore',
    puto: 'motherfucker'
};

const EN_ES_SHORT_DICT = {
    fucking: 'pinche',
    fuckin: 'pinche',
    bitch: 'perra',
    asshole: 'pendejo',
    bastard: 'cabron',
    fuck: 'verga',
    jerk: 'mamon',
    whore: 'puta',
    motherfucker: 'puto',
    motherfuckers: 'putos'
};

function baseLangCode(code) {
    return String(code || '').toLowerCase().split('-')[0];
}

function normalizeAccentFold(text) {
    return String(text || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
}

function normalizeForComparison(text) {
    return normalizeAccentFold(text)
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function preserveTokenCase(original, replacement) {
    if (!original) return replacement;
    if (original === original.toUpperCase()) return replacement.toUpperCase();
    if (original[0] === original[0].toUpperCase() && original.slice(1) === original.slice(1).toLowerCase()) {
        return replacement.charAt(0).toUpperCase() + replacement.slice(1);
    }
    return replacement;
}

function dictionaryTranslateShort(text, sourceLang, targetLang) {
    const sourceBase = baseLangCode(sourceLang);
    const targetBase = baseLangCode(targetLang);
    const dict = sourceBase === 'es' && targetBase === 'en'
        ? ES_EN_SHORT_DICT
        : sourceBase === 'en' && targetBase === 'es'
            ? EN_ES_SHORT_DICT
            : null;

    if (!dict) return null;

    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0 || words.length > 8) return null;

    let hits = 0;
    const translated = words.map(word => {
        const match = word.match(/^([^A-Za-zÁÉÍÓÚáéíóúÑñ]*)([A-Za-zÁÉÍÓÚáéíóúÑñ]+)([^A-Za-zÁÉÍÓÚáéíóúÑñ]*)$/);
        if (!match) return word;

        const [, lead, core, trail] = match;
        const mapped = dict[core.toLowerCase()];
        if (!mapped) return word;

        hits++;
        return `${lead}${preserveTokenCase(core, mapped)}${trail}`;
    });

    // STRICT: dictionary must translate ALL content words to avoid Spanglish.
    // Only use dictionary when every word was either translated or is trivial.
    const hitRatio = hits / words.length;
    if (hitRatio < 0.8) return null;

    return translated.join(' ');
}

function stripSlangNoteWhenDictionary(translation, selectedEngine) {
    if (selectedEngine !== 'dictionary') return translation;
    return String(translation || '')
        .replace(/\s*\[Slang:[^\]]+\]\s*$/i, '')
        .trim();
}

function formatEngineLabel(engine) {
    const key = String(engine || '').toLowerCase().trim();
    const map = {
        vertex: 'Vertex',
        deepl_raw: 'DeepL',
        gemini: 'Gemini polish',
        dictionary: 'Dictionary',
        command_fallback: 'Command fallback',
        no_translation: 'No translation'
    };
    return map[key] || (key ? key : 'unknown');
}

function escapeRegex(text) {
    return String(text || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWholeToken(text, token) {
    if (!text || !token) return false;
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegex(token)}(?![\\p{L}\\p{N}_])`, 'iu');
    return pattern.test(String(text || ''));
}

function shouldApplyGeminiPolish(originalText, baseTranslation, budget) {
    if (!originalText || !baseTranslation) return false;
    if (!budget || budget.remaining() <= AUTO_TRANSLATE_MIN_REMAINING_MS) return false;

    const text = String(originalText);
    const translation = String(baseTranslation);
    const wordCount = text.trim().split(/\s+/).filter(Boolean).length;
    const quoteCountOriginal = (text.match(/["“”'`]/g) || []).length;
    const quoteCountTranslation = (translation.match(/["“”'`]/g) || []).length;

    // Preserve quoted statements and named terms exactly.
    if (quoteCountOriginal >= 2 || quoteCountTranslation >= 2) return false;
    // Short messages benefit from polish when they contain slang.
    if (wordCount < 4) return false;
    return true;
}

function createLatencyBudget(totalMs) {
    const startedAt = Date.now();
    return {
        startedAt,
        totalMs,
        elapsed() {
            return Date.now() - startedAt;
        },
        remaining() {
            return Math.max(0, totalMs - (Date.now() - startedAt));
        }
    };
}

function getBoundedTimeout(budget, preferredMs, reserveMs = 120, minMs = 250) {
    if (!budget) return preferredMs;
    const remaining = budget.remaining() - reserveMs;
    if (remaining < minMs) return null;
    return Math.min(preferredMs, remaining);
}

function getTranslationTimeoutMs(budget) {
    return getBoundedTimeout(budget, AUTO_TRANSLATE_VERTEX_TIMEOUT_MS, 120, 250);
}

async function deeplTranslateRequest(text, targetLang, apiKey, timeoutMs) {
    return axios.post(
        'https://api-free.deepl.com/v2/translate',
        { text: [text], target_lang: targetLang },
        {
            headers: {
                'Authorization': `DeepL-Auth-Key ${apiKey}`,
                'Content-Type': 'application/json'
            },
            timeout: timeoutMs
        }
    );
}

async function withTimeout(promise, timeoutMs, timeoutMessage) {
    let timeoutId;
    try {
        return await Promise.race([
            promise,
            new Promise((_, reject) => {
                timeoutId = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
            })
        ]);
    } finally {
        if (timeoutId) clearTimeout(timeoutId);
    }
}

function logAutoTranslateMetrics(metrics, budget) {
    const state = translationAgentHealth.getState();
    const line = [
        'pipeline=auto_translate',
        `total_ms=${budget?.elapsed?.() ?? metrics.total_ms ?? 0}`,
        `deepl_ms=${metrics.deepl_ms || 0}`,
        `vertex_ms=${metrics.vertex_ms || 0}`,
        `gemini_ms=${metrics.gemini_ms || 0}`,
        `engine_selected=${metrics.engine_selected || 'none'}`,
        `breaker_state=${state.state}`
    ].join(' ');
    console.log(`[AutoTranslateMetrics] ${line}`);

    const totalMs = Number(budget?.elapsed?.() ?? metrics.total_ms ?? 0);
    const engineRaw = String(metrics.engine_selected || '').toLowerCase();
    const engineCode = engineRaw.includes('deepl')
        ? ENGINE_CODE.DEEPL
        : engineRaw.includes('vertex') || engineRaw.includes('agent')
            ? ENGINE_CODE.VERTEX
            : engineRaw.includes('gemini')
                ? ENGINE_CODE.GEMINI
                : ENGINE_CODE.NONE;

    logger.persistMetric({
        metric_code: METRIC_CODE.TRANSLATE_TOTAL_MS,
        subsystem: SUBSYSTEM.TRANSLATE,
        value: Number.isFinite(totalMs) ? totalMs : 0,
        unit: 'ms',
        engine_code: engineCode,
        latency_ms: Number.isFinite(totalMs) ? totalMs : undefined
    });
}

/**
 * Try agent-powered context-aware translation
 * Falls back to null if agent unavailable
 */
async function agentTranslate(text, sourceLang, targetLang = 'English', options = {}) {
    if (!brain.ai.agent) return null;

    const useCircuitBreaker = options.useCircuitBreaker === true;
    if (useCircuitBreaker && !translationAgentHealth.shouldUseAgent()) {
        return null;
    }

    const timeoutMs = Number(options.timeoutMs);
    const rpcTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0
        ? timeoutMs
        : AGENT_TRANSLATE_DEFAULT_TIMEOUT_MS;
    const sourceLangLabel = String(sourceLang || '').toLowerCase() === 'auto'
        ? 'the detected source language'
        : sourceLang;
    const agentContext = {
        type: 'translate',
        preserveNames: true,
        keepProfanity: true,
        sourceLang,
        targetLang,
        rpcTimeoutMs,
        allowSearchFallback: options.allowSearchFallback === true,
        expectedFailureClass: options.expectedFailureClass
    };

    try {
        const result = await brain.ai.agent.querySingle(
            `Translate from ${sourceLangLabel} to ${targetLang}: "${text}"`,
            agentContext
        );

        const cleaned = normalizeTranslationOutput(result);
        if (isReasonableTranslationCandidate(cleaned, text) && matchesTargetLanguage(cleaned, targetLang)) {
            if (useCircuitBreaker) translationAgentHealth.markAgentSuccess();
            console.log(`[Agent] Translation success (${sourceLangLabel} -> ${targetLang}, len=${cleaned.length})`);
            return cleaned;
        }

        if (useCircuitBreaker) {
            translationAgentHealth.markAgentFailure(
                agentContext._agentFailureClass || agentContext._agentFailureMessage || 'invalid_translation_output'
            );
        }
    } catch (e) {
        if (useCircuitBreaker) {
            translationAgentHealth.markAgentFailure(e?.message || e);
        }
        console.warn('[Agent] Translation failed:', e.message);
    }

    return null;
}

function normalizeTranslationOutput(text) {
    if (!text || typeof text !== 'string') return null;
    const cleaned = text
        .trim()
        .replace(/^["'`]+|["'`]+$/g, '')
        .replace(/^translation:\s*/i, '')
        .replace(/^\*\*(original|translation|english|spanish|espanol|español)\*\*\s*:?\s*/i, '')
        .replace(/^(english|spanish|espanol|español)\s*:\s*/i, '')
        .replace(/^original:\s*/i, '')
        .replace(/\s*\[slang:[^\]]+\]\s*$/i, '')
        .replace(/\s*\(slang:[^)]+\)\s*$/i, '')
        .replace(/\s+/g, ' ')
        .trim();

    return cleaned || null;
}

function isReasonableTranslationCandidate(candidate, sourceText) {
    if (!candidate || candidate.length < 2) return false;
    if (isUnusableAgentText(candidate)) return false;
    if (/\[(?:slang|note):/i.test(candidate)) return false;
    if (/^(original|translation|english|spanish)\s*:/i.test(candidate)) return false;
    if (!sourceText) return true;
    if (normalizeForComparison(candidate) === normalizeForComparison(sourceText) && sourceText.trim().split(/\s+/).length > 2) {
        return false;
    }
    return candidate.length < sourceText.length * 6;
}

function looksSpanish(text) {
    if (!text) return false;
    const lower = normalizeAccentFold(text);
    if (/[áéíóúñ¿¡]/i.test(String(text))) return true;
    const hits = (lower.match(/\b(el|la|los|las|un|una|que|de|en|para|con|por|es|esta|estoy|gracias|hola|pero|como|muy|si|no|tambien|pais|cuando|digo|puta|puto|pinche|pendejo|pendeja|pendejada|chinga|chingada|verga|madre|mierda|cabron|culo|ese|esta|esto)\b/gi) || []).length;
    return hits >= 1;
}

function matchesTargetLanguage(candidate, targetLang) {
    const target = String(targetLang || '').toLowerCase();
    if (target.includes('spanish') || target === 'es') {
        return looksSpanish(candidate) || !isLikelyEnglish(candidate);
    }
    if (target.includes('english') || target === 'en') {
        return isLikelyEnglish(candidate);
    }
    return true;
}

// Mexican Spanish slang dictionary for better translation
const MEXICAN_SLANG = require('../data/mexicanSlang.json');

/**
 * Detect messages that are just repeated names/words and shouldn't be translated.
 * Catches: "pedro pedro pedro", "pedrooo", "ale ale ale", "Pedro pedro pedrooo", etc.
 */
function isRepetitiveOrNameOnly(text) {
    const words = normalizeAccentFold(text).replace(/[^\p{L}\s]/gu, '').trim().split(/\s+/).filter(w => w.length > 0);
    if (words.length === 0) return false;

    // Normalize: collapse repeated trailing characters (pedrooo -> pedro, aleee -> ale)
    const normalize = (w) => w.replace(/(.)\1{2,}/g, '$1');

    const normalized = words.map(normalize);

    // Case 1: All words are the same after normalization ("pedro pedro pedro", "ale ale ale")
    const unique = new Set(normalized);
    if (unique.size === 1 && words.length >= 1) {
        // Single unique root - it's just a name/word repeated
        // But only skip if it's short enough to be a name (not a real sentence)
        if (words.length <= 8) return true;
    }

    // Case 2: Single word with stretched characters ("pedrooo", "aleee", "majooo")
    if (words.length === 1 && /(.)\1{2,}/.test(words[0])) {
        return true;
    }

    // Case 3: All words share the same root after normalization
    // e.g., "Pedro pedro pedrooo" -> all normalize to "pedro"
    if (unique.size <= 2 && words.length <= 6) {
        // Check if all normalized words start with the same 3+ char prefix
        const shortest = [...unique].sort((a, b) => a.length - b.length)[0];
        if (shortest.length >= 2) {
            const prefix = shortest.substring(0, Math.min(3, shortest.length));
            const allSharePrefix = normalized.every(w => w.startsWith(prefix));
            if (allSharePrefix) return true;
        }
    }

    return false;
}

/**
 * Check if text is LIKELY English to avoid sending to DeepL unnecessarily.
 * This prevents DeepL from mis-detecting short English phrases as other languages.
 */
function isLikelyEnglish(text) {
    const rawText = String(text || '').trim();
    const lowerText = normalizeAccentFold(rawText);

    // Common English words - if text contains multiple of these, it's likely English
    const commonEnglishWords = [
        'the', 'is', 'are', 'was', 'were', 'have', 'has', 'had', 'be', 'been',
        'will', 'would', 'could', 'should', 'can', 'do', 'does', 'did', 'done',
        'this', 'that', 'these', 'those', 'what', 'which', 'who', 'where', 'when', 'why', 'how',
        'not', 'you', 'your', 'my', 'me', 'i', 'we', 'they', 'he', 'she', 'it',
        'for', 'with', 'from', 'but', 'and', 'or', 'because', 'just', 'like', 'know',
        'think', 'want', 'see', 'look', 'make', 'take', 'come', 'go', 'get', 'put',
        'say', 'said', 'tell', 'told', 'ask', 'asked', 'use', 'used', 'try', 'tried',
        'love', 'hate', 'good', 'bad', 'best', 'worst', 'new', 'old', 'first', 'last',
        'now', 'then', 'here', 'there', 'only', 'also', 'very', 'really', 'too', 'much',
        'more', 'most', 'all', 'some', 'any', 'no', 'yes', 'yeah', 'yea', 'nope',
        'about', 'after', 'before', 'back', 'up', 'down', 'out', 'in', 'off', 'on',
        'why', 'fuck', 'shit', 'damn', 'hell', 'ass', 'bitch', 'wtf', 'lmao', 'lol',
        'its', "it's", 'im', "i'm", 'dont', "don't", 'cant', "can't", 'wont', "won't",
        'gonna', 'wanna', 'gotta', 'kinda', 'sorta', 'gimme', 'lemme',
        'hey', 'hi', 'hello', 'bye', 'okay', 'ok', 'sure', 'thanks', 'please',
        'wait', 'stop', 'start', 'still', 'already', 'never', 'always', 'sometimes',
        'right', 'wrong', 'true', 'false', 'maybe', 'probably', 'actually', 'literally'
    ];

    // Split text into words
    const words = lowerText.split(/\s+/).filter(w => w.length > 0);

    // If very short (1-2 words), be more lenient
    if (words.length <= 2) {
        // Check if ANY word is a common English word
        const hasEnglishWord = words.some(word => commonEnglishWords.includes(word.replace(/[^a-z]/g, '')));
        if (hasEnglishWord) return true;

        // If it's only ASCII letters and common punctuation, likely English
        if (/^[a-z0-9\s.,!?'"@#$%&*()\-_+=]+$/i.test(lowerText)) {
            // But exclude things that look like Spanish/foreign
            if (!/[^\x00-\x7F]/.test(rawText)) {
                return true; // Likely English
            }
        }
        return false;
    }

    // Common Spanish words that indicate NON-English
    const spanishIndicators = [
        'es', 'el', 'la', 'los', 'las', 'un', 'una', 'de', 'en', 'que', 'y', 'del',
        'se', 'no', 'por', 'con', 'para', 'su', 'al', 'lo', 'como', 'mas', 'pero',
        'sus', 'le', 'ya', 'muy', 'sin', 'sobre', 'ser', 'tiene', 'tambien', 'me',
        'hasta', 'hay', 'donde', 'quien', 'soy', 'estoy', 'esta', 'estan', 'era',
        'fueron', 'han', 'sido', 'cuando', 'entre', 'asi', 'puede', 'todos', 'este'
    ];

    // Check for Spanish indicators FIRST
    let spanishWordCount = 0;
    for (const word of words) {
        const cleanWord = word.replace(/[^a-z']/gi, '').toLowerCase();
        if (spanishIndicators.includes(cleanWord)) {
            spanishWordCount++;
        }
    }

    // If we found Spanish indicators, NOT English
    if (spanishWordCount >= 1 && words.length <= 5) {
        return false; // Short phrase with Spanish words - send to DeepL
    }

    // For longer messages, count English word matches
    let englishWordCount = 0;
    for (const word of words) {
        const cleanWord = word.replace(/[^a-z']/g, '');
        if (commonEnglishWords.includes(cleanWord)) {
            englishWordCount++;
        }
    }

    // If more than 30% of words are common English words, it's likely English
    const englishRatio = englishWordCount / words.length;
    if (englishRatio >= 0.3) return true;

    // Check for non-ASCII characters (likely foreign)
    const hasNonAscii = /[^\x00-\x7F]/.test(text);
    if (hasNonAscii) return false; // Has foreign characters, send to DeepL

    // Default: if all ASCII and no strong English signals, still send to DeepL
    // but only if it has more than 3 words (short stuff is too error-prone)
    if (words.length > 3) return false;

    return true; // Short ASCII-only messages, skip DeepL
}

function stripDiscordCustomEmojis(value) {
    return String(value || '')
        .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, ' ')
        .replace(/(?<![\w/]):[a-zA-Z][a-zA-Z0-9_]{1,31}:(?!\w)/g, ' ')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/ *\n */g, '\n')
        .trim();
}

/**
 * Detects if text is non-English and translates it.
 * Uses DeepL API for high-quality translations.
 * Enhanced with Mexican slang support!
 * @param {string} rawText - The text to analyze.
 * @returns {Promise<{isEnglish: boolean, detectedLanguage: string|null, translation: string|null, translated?: boolean}>}
 */
async function detectAndTranslate(rawText) {
    // Strip custom Discord emojis & :shortcode: names so they are never sent to DeepL or leaked as :emoji_10:
    const text = stripDiscordCustomEmojis(rawText);
    if (!text || text.length < 3) {
        return { isEnglish: true, detectedLanguage: null, translation: null };
    }

    const coreTextForSkip = text
        .replace(/<@!?\d+>/g, ' ')
        .replace(/[\u{1F600}-\u{1F64F}]|[\u{1F300}-\u{1F5FF}]|[\u{1F680}-\u{1F6FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]/gu, '')
        .replace(/\s+/g, ' ')
        .trim();

    // Skip common short words that don't need translation
    const SKIP_WORDS = [
        'si', 'no', 'ok', 'jaja', 'jajaja', 'jajajaja', 'haha', 'wow', 'bu', 'sip',
        'oki', 'va', 'vale', 'orale', 'arre', 'xd', 'lol', 'gg', 'uwu', 'owo',
        'hmm', 'ah', 'oh', 'eh', 'ay', 'uy', 'ups', 'oops', 'ya', 'pues',
        'yes', 'no', 'ok', 'sure', 'thanks', 'bye', 'hi', 'hey', 'lol', 'brb'
    ];
    if (!coreTextForSkip || coreTextForSkip.length < 4 || SKIP_WORDS.includes(coreTextForSkip.toLowerCase())) {
        return { isEnglish: true, detectedLanguage: null, translation: null };
    }

    // Skip if it's just a URL
    const urlPattern = /^(https?:\/\/[^\s]+)$/i;
    if (urlPattern.test(coreTextForSkip)) {
        return { isEnglish: true, detectedLanguage: null, translation: null };
    }

    // Skip repetitive/name-only messages ("pedro pedro pedro", "pedrooo", "ale ale ale")
    if (isRepetitiveOrNameOnly(coreTextForSkip)) {
        console.log(`[AutoTranslate] Skipping repetitive/name-only message (len=${coreTextForSkip.length})`);
        return { isEnglish: true, detectedLanguage: null, translation: null };
    }

    // Likely-English messages should still be eligible for EN->ES translation.
    // Only skip very short/trivial English inputs to avoid noisy auto-translations.
    const likelyEnglish = isLikelyEnglish(coreTextForSkip);
    const roughWordCount = coreTextForSkip.split(/\s+/).filter(Boolean).length;
    if (likelyEnglish && (roughWordCount < 3 || coreTextForSkip.length < 10)) {
        return { isEnglish: true, detectedLanguage: null, translation: null };
    }

    const slangFound = findSlang(text);
    const budget = createLatencyBudget(AUTO_TRANSLATE_SLA_MS);
    const metrics = { deepl_ms: 0, vertex_ms: 0, gemini_ms: 0, engine_selected: 'none' };

    try {
        const apiKey = process.env.DEEPL_API_KEY;
        if (!apiKey) {
            console.warn('[AutoTranslate] DEEPL_API_KEY is missing! Translations disabled.');
            return { isEnglish: true, detectedLanguage: null, translation: null };
        }

        const detectTimeoutMs = getBoundedTimeout(budget, AUTO_TRANSLATE_DEEPL_TIMEOUT_MS, 220, 350);
        if (!detectTimeoutMs) {
            metrics.engine_selected = 'sla_budget_exhausted';
            logAutoTranslateMetrics(metrics, budget);
            return { isEnglish: true, detectedLanguage: null, translation: null };
        }

        console.log(`[DeepL] Sending request for: "${text}"`);
        const detectStart = Date.now();
        const response = await deeplTranslateRequest(text, 'EN', apiKey, detectTimeoutMs);
        metrics.deepl_ms += Date.now() - detectStart;

        const data = response.data;
        if (!data?.translations?.length) {
            metrics.engine_selected = 'deepl_empty';
            logAutoTranslateMetrics(metrics, budget);
            return { isEnglish: true, detectedLanguage: null, translation: null };
        }

        let translatedText = data.translations[0].text;
        const detectedLangCode = data.translations[0].detected_source_language;
        const detectedLang = baseLangCode(detectedLangCode || 'unknown');

        const suspiciousLangs = ['om', 'gn', 'an', 'nb', 'mi', 'wo', 'sm', 'st', 'tn', 'ts', 'ss', 'rw', 'rn', 'ny', 'mg', 'eo', 'eu', 'cy', 'gd', 'ga', 'lb', 'mt', 'ht', 'haw', 'ceb', 'hmn', 'co', 'fy', 'ig', 'ku', 'la', 'lo', 'mk', 'mn', 'ps', 'sd', 'sn', 'so', 'su', 'tg', 'xh', 'yi', 'yo', 'zu'];
        const wordCount = text.split(/\s+/).length;
        if (suspiciousLangs.includes(detectedLang) && wordCount <= 5) {
            // If it looks Spanish despite suspicious detection, override to 'es'
            if (looksSpanish(text)) {
                console.log(`[AutoTranslate] Suspicious ${detectedLang.toUpperCase()} but looksSpanish=true, forcing es`);
            } else {
                console.log(`[AutoTranslate] Rejecting suspicious detection ${detectedLang.toUpperCase()} (word_count=${wordCount})`);
                metrics.engine_selected = 'suspicious_lang';
                logAutoTranslateMetrics(metrics, budget);
                return { isEnglish: true, detectedLanguage: null, translation: null };
            }
        }

        if (!SUPPORTED_AUTO_LANGS.has(detectedLang)) {
            // Last chance: if DeepL misdetected but text is clearly Spanish, force es->en path
            if (looksSpanish(text) && normalizeForComparison(translatedText) !== normalizeForComparison(text)) {
                console.log(`[AutoTranslate] Unsupported lang ${detectedLang} but looksSpanish=true, using DeepL EN translation`);
                const langName = 'Spanish';
                let finalTranslation = translatedText;
                let selectedEngine = 'deepl_raw';



                metrics.engine_selected = selectedEngine;
                logAutoTranslateMetrics(metrics, budget);
                return {
                    isEnglish: false,
                    detectedLanguage: langName,
                    translation: finalTranslation,
                    translated: true,
                    targetLang: 'English',
                    engine: selectedEngine
                };
            }
            metrics.engine_selected = `unsupported_source_${detectedLang}`;
            logAutoTranslateMetrics(metrics, budget);
            return { isEnglish: true, detectedLanguage: null, translation: null };
        }

        // SPANISH -> ENGLISH
        if (detectedLang === 'es' && normalizeForComparison(translatedText) !== normalizeForComparison(text)) {
            const langName = getLanguageName(detectedLang);
            let finalTranslation = translatedText;
            let selectedEngine = 'deepl_raw';

            const dictCandidate = dictionaryTranslateShort(text, 'es', 'en');
            if (dictCandidate) {
                finalTranslation = dictCandidate;
                selectedEngine = 'dictionary';
            }



            if (slangFound.length > 0) {
                console.log(`[AutoTranslate] Slang detected (count=${slangFound.length})`);
            }
            finalTranslation = stripSlangNoteWhenDictionary(finalTranslation, selectedEngine);

            metrics.engine_selected = selectedEngine;
            logAutoTranslateMetrics(metrics, budget);
            return {
                isEnglish: false,
                detectedLanguage: langName,
                translation: finalTranslation,
                translated: true,
                targetLang: 'English',
                engine: selectedEngine,
                slangNotes: slangFound
            };
        }

        // ENGLISH -> SPANISH
        if (detectedLang === 'en') {
            const englishWords = text.split(/\s+/).length;
            if (englishWords < 3 || text.length < 10) {
                metrics.engine_selected = 'skip_short_english';
                logAutoTranslateMetrics(metrics, budget);
                return { isEnglish: true, detectedLanguage: null, translation: null };
            }

            const esTimeoutMs = getBoundedTimeout(budget, AUTO_TRANSLATE_DEEPL_TIMEOUT_MS, 220, 350);
            if (!esTimeoutMs) {
                metrics.engine_selected = 'sla_budget_exhausted';
                logAutoTranslateMetrics(metrics, budget);
                return { isEnglish: true, detectedLanguage: null, translation: null };
            }

            const esStart = Date.now();
            const esResponse = await deeplTranslateRequest(text, 'ES', apiKey, esTimeoutMs);
            metrics.deepl_ms += Date.now() - esStart;
            const esData = esResponse.data;

            if (esData?.translations?.length) {
                let esTranslation = esData.translations[0].text;
                let selectedEngine = 'deepl_raw';

                const dictCandidate = dictionaryTranslateShort(text, 'en', 'es');
                if (dictCandidate) {
                    esTranslation = dictCandidate;
                    selectedEngine = 'dictionary';
                }



                if (normalizeForComparison(esTranslation) === normalizeForComparison(text)) {
                    metrics.engine_selected = 'same_as_input';
                    logAutoTranslateMetrics(metrics, budget);
                    return { isEnglish: true, detectedLanguage: null, translation: null };
                }

                console.log(`[AutoTranslate] English -> Spanish translation selected via ${selectedEngine}`);
                esTranslation = stripSlangNoteWhenDictionary(esTranslation, selectedEngine);
                metrics.engine_selected = selectedEngine;
                logAutoTranslateMetrics(metrics, budget);
                return {
                    isEnglish: false,
                    detectedLanguage: 'English',
                    translation: esTranslation,
                    translated: true,
                    targetLang: 'Spanish',
                    engine: selectedEngine
                };
            }
        }

        metrics.engine_selected = 'no_translation';
        logAutoTranslateMetrics(metrics, budget);
        return { isEnglish: true, detectedLanguage: null, translation: null };
    } catch (error) {
        console.error('[AutoTranslate] Error:', error.response?.data?.message || error.message);
        metrics.engine_selected = 'error';
        logAutoTranslateMetrics(metrics, budget);
        return { isEnglish: true, detectedLanguage: null, translation: null };
    }
}

/**
 * Find slang words in text
 */
function findSlang(text) {
    const found = [];
    const lowerText = normalizeAccentFold(text);

    for (const [slang, meaning] of Object.entries(MEXICAN_SLANG)) {
        const token = normalizeAccentFold(slang);
        if (!hasWholeToken(lowerText, token)) continue;
        if (NOISY_SLANG_TOKENS.has(token)) continue;
        found.push({ word: token, meaning });
    }

    return found;
}

function inferSourceLanguage(text, targetBase) {
    if (targetBase === 'en' && looksSpanish(text)) return 'es';
    if (targetBase === 'es' && isLikelyEnglish(text)) return 'en';
    return 'auto';
}

async function directModelTranslate(text, targetName, sourceGuess = 'auto') {
    if (!brain.ai.model) return null;

    try {
        const prompt = `You are a Discord translation engine.
Translate this message from ${sourceGuess === 'auto' ? 'its source language' : getLanguageName(sourceGuess)} to ${targetName}.

Rules:
- Preserve names, usernames, @mentions, and proper nouns exactly.
- Translate slang and idioms by intended meaning, not literal word-by-word meaning.
- Preserve profanity intensity; do not sanitize.
- Do not add notes, brackets, glossary entries, or explanations.
- Do not prepend labels like "Translation:" or "${targetName}:".
- Return ONLY the final ${targetName} translation.

Message: "${text}"`;

        const result = await withTimeout(
            brain.ai.model.generateContent(prompt),
            COMMAND_TRANSLATE_DIRECT_TIMEOUT_MS,
            `Direct translation fallback timeout after ${COMMAND_TRANSLATE_DIRECT_TIMEOUT_MS}ms`
        );
        const cleaned = normalizeTranslationOutput(result.response.text());
        if (!isReasonableTranslationCandidate(cleaned, text)) return null;
        if (!matchesTargetLanguage(cleaned, targetName)) return null;
        return cleaned;
    } catch (error) {
        console.error('[Translate] Direct model fallback failed:', error.message);
        return null;
    }
}

/**
 * Translates text to a specific target language using DeepL API.
 * @param {string} text - The text to translate.
 * @param {string} targetLang - Target language code (e.g., 'en', 'es', 'fr').
 * @returns {Promise<string|null>} - Translated text or null on failure.
 */
async function translateTo(rawText, targetLang, options = {}) {
    const text = stripDiscordCustomEmojis(rawText);
    if (!text || text.length < 2) return null;
    const detailed = options?.detailed === true;
    const asResult = (translation, engine, slangNotes = null) => (
        detailed ? { translation, engine, slangNotes } : translation
    );

    try {
        const targetBase = baseLangCode(targetLang);
        if (!SUPPORTED_AUTO_LANGS.has(targetBase)) {
            return null;
        }

        const targetName = getLanguageName(String(targetLang).toLowerCase());
        const impliedSource = sourceGuessFromTarget(targetBase);

        const sourceGuess = inferSourceLanguage(text, targetBase);
        const slangFound = sourceGuess === 'es' || targetBase === 'en' ? findSlang(text) : [];

        if (sourceGuess !== 'auto') {
            const dictCandidate = dictionaryTranslateShort(text, sourceGuess, targetBase);
            if (dictCandidate) {
                return asResult(dictCandidate, 'dictionary', slangFound);
            }
        }

        const apiKey = process.env.DEEPL_API_KEY;
        if (apiKey) {
            // Map language code to DeepL format (e.g. es -> ES)
            const target = targetLang.toUpperCase().split('-')[0];

            const response = await axios.post(
                'https://api-free.deepl.com/v2/translate',
                { text: [text], target_lang: target },
                {
                    headers: {
                        'Authorization': `DeepL-Auth-Key ${apiKey}`,
                        'Content-Type': 'application/json'
                    },
                    timeout: 5000
                }
            );

            if (response.data && response.data.translations && response.data.translations.length > 0) {
                const raw = normalizeTranslationOutput(response.data.translations[0].text);
                if (!raw) {
                    return null;
                }
                const detectedSource = baseLangCode(response.data.translations[0].detected_source_language || sourceGuess);
                if (isReasonableTranslationCandidate(raw, text) && matchesTargetLanguage(raw, targetName)) {
                    return asResult(raw, 'deepl_raw', slangFound);
                }
            }
        }

        return null;
    } catch (error) {
        console.error('[Translate] Error:', error.message);
        return null;
    }
}

/**
 * Converts language code to readable name
 */
function getLanguageName(code) {
    const languages = {
        'en': 'English', 'en-us': 'English', 'en-gb': 'English',
        'es': 'Spanish', 'es-es': 'Spanish', 'es-mx': 'Spanish',
        'fr': 'French', 'fr-fr': 'French',
        'de': 'German', 'de-de': 'German',
        'it': 'Italian', 'it-it': 'Italian',
        'pt': 'Portuguese', 'pt-pt': 'Portuguese', 'pt-br': 'Portuguese',
        'ru': 'Russian',
        'ja': 'Japanese',
        'ko': 'Korean',
        'zh': 'Chinese', 'zh-cn': 'Chinese', 'zh-tw': 'Chinese',
        'ar': 'Arabic',
        'hi': 'Hindi',
        'nl': 'Dutch',
        'pl': 'Polish',
        'tr': 'Turkish',
        'vi': 'Vietnamese',
        'th': 'Thai',
        'id': 'Indonesian',
        'tl': 'Filipino',
        'sv': 'Swedish',
        'no': 'Norwegian',
        'da': 'Danish',
        'fi': 'Finnish',
        'el': 'Greek',
        'cs': 'Czech',
        'ro': 'Romanian',
        'hu': 'Hungarian',
        'uk': 'Ukrainian',
        'he': 'Hebrew',
        'ms': 'Malay',
        'bn': 'Bengali',
        'ta': 'Tamil',
        'ur': 'Urdu',
        'fa': 'Persian',
        'sw': 'Swahili',
        'af': 'Afrikaans',
        'sq': 'Albanian'
    };

    // Handle codes like "es-ES" -> try full match first, then base code
    const lowerCode = code.toLowerCase();
    if (languages[lowerCode]) return languages[lowerCode];

    const baseCode = lowerCode.split('-')[0];
    return languages[baseCode] || baseCode.toUpperCase();
}

function sourceGuessFromTarget(targetBase) {
    if (targetBase === 'en') return 'es';
    if (targetBase === 'es') return 'en';
    return 'auto';
}

/**
 * Creates a compact color-coded embed for the auto-translation.
 */
function createTranslationEmbed(originalText, translatedText, detectedLanguage, author, targetLang = 'English', engine = null, slangNotes = null) {
    const languageEmojis = {
        Spanish: '\u{1F1EA}\u{1F1F8}',
        English: '\u{1F1FA}\u{1F1F8}'
    };
    const globeEmoji = '\u{1F310}';

    let sourceEmoji = globeEmoji;
    for (const [lang, flag] of Object.entries(languageEmojis)) {
        if (detectedLanguage && detectedLanguage.toLowerCase().includes(lang.toLowerCase())) {
            sourceEmoji = flag;
            break;
        }
    }

    const targetEmoji = languageEmojis[targetLang] || globeEmoji;
    const isToSpanish = String(targetLang || '').toLowerCase() === 'spanish';
    const accentColor = isToSpanish ? 0x10B981 : 0x5865F2;
    const cleanTranslation = stripDiscordCustomEmojis(translatedText).replace(/<\s*@\s*!?\s*(\d+)\s*>/g, '<@$1>');

    const lines = [`${sourceEmoji}→${targetEmoji} ${cleanTranslation}`];

    if (slangNotes && slangNotes.length > 0) {
        const uniqueNotes = [];
        const seenWords = new Set();
        for (const note of slangNotes) {
            if (!seenWords.has(note.word)) {
                seenWords.add(note.word);
                uniqueNotes.push(note);
            }
        }
        if (uniqueNotes.length > 0) {
            lines.push(`-# 📖 ${uniqueNotes.map(n => `\`${n.word}\`: ${n.meaning}`).join(' • ')}`);
        }
    }

    let desc = lines.join('\n');
    if (desc.length > 4000) {
        desc = desc.slice(0, 3997) + '...';
    }

    return new EmbedBuilder()
        .setColor(accentColor)
        .setDescription(desc);
}

module.exports = {
    detectAndTranslate,
    translateTo,
    createTranslationEmbed,
    agentTranslate,
    formatEngineLabel
};

