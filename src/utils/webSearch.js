/**
 * Live Web Search via Tavily API for @PutaSlator smart replies.
 */

const TAVILY_ENDPOINT = 'https://api.tavily.com/search';

const EXPLICIT_SEARCH_REGEX = /^(?:please\s+)?(?:search(?:\s+the\s+web|\s+online|\s+for)?|look\s+up|google|find\s+out|check\s+(?:online|the\s+web)|busca(?:me)?|búscame|investiga|googlea|checa\s+en\s+internet)\b/i;

const REALTIME_CUE_REGEX = /\b(?:latest|newest|current|currently|right\s+now|today|tonight|yesterday|this\s+(?:week|month|year)|breaking|news|score|scores|standings|price|cost|stock|crypto|bitcoin|btc|eth|weather|forecast|temperature|release(?:\s+date)?|came\s+out|come\s+out|coming\s+out|patch(?:\s+notes)?|update|updated|winner|who\s+won|did\s+.{1,35}\s+win|when\s+(?:does|is|was|will)|(?:is|are|was|did|has|have)(?:\s+.{1,45})?\s+(?:out|released|dropped|launched|available|playable|modded|cracked|banned|dead|cancelled|canceled|delayed)|ya\s+sali[oó]|est[aá]\s+disponible|sali[oó]\s+para|hay\s+mods|cu[aá]nto\s+(?:cuesta|vale)|precio|clima|temperatura|noticias|cu[aá]ndo\s+(?:sale|es|fue)|qui[eé]n\s+gan[oó]|qu[eé]\s+pas[oó]|hoy|ayer|202[4-9])\b/i;

const FACTUAL_QUESTION_REGEX = /^(?:who|what|where|when|which|is|are|does|did|has|have|how\s+(?:much|many|old|tall|far|long)|qui[eé]n|qu[eé]|d[oó]nde|cu[aá]l|cu[aá]nt[oa]s?|tell\s+me\s+about|explain|dime\s+(?:sobre|qu[eé]\s+es))\b/i;

const INTERNAL_CHAT_ONLY_REGEX = /\b(?:who\s+are\s+you|what\s+are\s+you|qui[eé]n\s+eres|qu[eé]\s+eres|you\s+remember|remember\s+about|te\s+acuerdas|memory|my\s+profile|commands?|help\s+me|roast|insult|your\s+(?:name|personality|opinion|problem)|fuck\s+you|bitch|puta|love\s+you)\b/i;

const SELF_OR_BOT_PRONOUN_REGEX = /\b(?:you|your|yours|me|my|mine|we|us|our|tu|tú|tus|yo|mi|mis|nos|putaslator|that|this|those|these|ese|esa|eso|esos|esas|este|esta|esto|aquel|aquella)\b/i;

function cleanQueryText(rawText) {
    return String(rawText || '')
        .replace(/<@!?\d+>/g, ' ')
        .replace(/<a?:([a-zA-Z0-9_]+):\d+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function extractSearchQuery(rawText) {
    let q = cleanQueryText(rawText);
    q = q
        .replace(/^(?:please\s+)?(?:search(?:\s+the\s+web|\s+online|\s+for)?|look\s+up|google|find\s+out|check\s+(?:online|the\s+web)|busca(?:me)?|búscame|investiga|googlea|checa\s+en\s+internet)\s*[:,-]?\s*/i, '')
        .replace(/[?!.]+$/g, '')
        .trim();
    return q;
}

/**
 * Decide whether a @PutaSlator message warrants a live Tavily search.
 */
function shouldSearchWeb(rawText) {
    if (!process.env.TAVILY_API_KEY) return false;
    const text = cleanQueryText(rawText);
    if (text.length < 4) return false;

    if (EXPLICIT_SEARCH_REGEX.test(text)) {
        return extractSearchQuery(text).length >= 2;
    }

    if (INTERNAL_CHAT_ONLY_REGEX.test(text) && !REALTIME_CUE_REGEX.test(text)) {
        return false;
    }

    if (REALTIME_CUE_REGEX.test(text)) {
        return true;
    }

    if (FACTUAL_QUESTION_REGEX.test(text) && text.split(/\s+/).length >= 3 && !SELF_OR_BOT_PRONOUN_REGEX.test(text)) {
        return true;
    }

    return false;
}

/**
 * Run a fast Tavily web search and return a compact prompt context string.
 */
async function searchWebTavily(rawText, options = {}) {
    const apiKey = process.env.TAVILY_API_KEY;
    if (!apiKey) return '';

    const query = extractSearchQuery(rawText);
    if (!query || query.length < 2) return '';

    const maxResults = options.maxResults || 4;
    const timeoutMs = options.timeoutMs || 6000;

    try {
        const res = await fetch(TAVILY_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                api_key: apiKey,
                query: query.slice(0, 350),
                search_depth: 'basic',
                max_results: maxResults,
                include_answer: true
            }),
            signal: AbortSignal.timeout(timeoutMs)
        });

        if (!res.ok) {
            const errBody = await res.text().catch(() => '');
            console.warn(`[WebSearch] Tavily HTTP ${res.status}: ${errBody.slice(0, 140)}`);
            return '';
        }

        const data = await res.json();
        const lines = [];
        lines.push(`Search query: "${query}" | Current UTC date: ${new Date().toISOString().slice(0, 10)}`);

        if (data?.answer) {
            lines.push(`Direct answer summary: ${String(data.answer).trim().slice(0, 500)}`);
        }

        const results = Array.isArray(data?.results) ? data.results.slice(0, maxResults) : [];
        for (const item of results) {
            const title = String(item?.title || '').trim();
            const url = String(item?.url || '').trim();
            const snippet = String(item?.content || '').replace(/\s+/g, ' ').trim().slice(0, 260);
            if (!snippet && !title) continue;
            lines.push(`- ${title || 'Source'}${url ? ` (${url})` : ''}: ${snippet}`);
        }

        const formatted = lines.join('\n').slice(0, 1800);
        if (results.length > 0 || data?.answer) {
            console.log(`[WebSearch] 🔍 Tavily hit for "${query}" -> ${results.length} results`);
            return formatted;
        }
        return '';
    } catch (err) {
        console.warn(`[WebSearch] Tavily error for "${query}": ${err.message}`);
        return '';
    }
}

module.exports = {
    shouldSearchWeb,
    extractSearchQuery,
    searchWebTavily
};
