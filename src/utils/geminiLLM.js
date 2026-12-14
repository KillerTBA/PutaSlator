/**
 * Gemini/Agent helper for AI-powered features.
 */

const brain = require('../core/brain');
const { isUnusableAgentText } = require('./unusableAgentReply');
const webSearch = require('./webSearch');
const { getPromptEmojiGuide, resolveEmojiShortcodes } = require('./appEmojis');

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

function cleanModelText(text) {
    if (!text || typeof text !== 'string') return '';
    return text
        .trim()
        .replace(/^["'`]+|["'`]+$/g, '')
        .replace(/^translation:\s*/i, '')
        .replace(/^\*\*(english|spanish|espanol|español)\*\*\s*:?\s*/i, '')
        .replace(/^(english|spanish|espanol|español)\s*:\s*/i, '')
        .replace(/\s*\[slang:[^\]]+\]\s*$/i, '')
        .replace(/\s*\(slang:[^)]+\)\s*$/i, '')
        .trim();
}

function isUnusableAgentReply(text) {
    return isUnusableAgentText(text);
}

/**
 * Improve a translation to sound more natural.
 */
async function improveTranslation(original, translation, detectedLang = 'Spanish', targetLang = 'English', options = {}) {
    const maxLatencyMs = Number(options.maxLatencyMs);
    const returnMeta = options.returnMeta === true;
    const useLatencyBudget = Number.isFinite(maxLatencyMs) && maxLatencyMs > 0;
    const startedAt = Date.now();
    const remainingBudget = () => useLatencyBudget ? Math.max(0, maxLatencyMs - (Date.now() - startedAt)) : Number.POSITIVE_INFINITY;
    const toResult = (text, engine = 'raw') => (returnMeta ? { text, engine } : text);

    if (!brain.ai.model) return toResult(translation, 'raw');
    if (useLatencyBudget && remainingBudget() < 120) return toResult(translation, 'raw');

    try {
        const context = brain.getContextString();

        const prompt = `You are a translator fixing an auto-translation for a Discord chat.
${context}
Original (${detectedLang}): "${original}"
Raw ${targetLang} translation: "${translation}"

CRITICAL RULES:
1. If a word is CAPITALIZED in the original, it's probably a NAME - keep it as-is
2. "Majo", "Ali", "Jusuf" are Discord usernames - NEVER translate them
3. If "majo" appears at end of phrase after a verb (like "grita majo"), it's a NAME not "nice"
4. Translate idioms and figurative slang by intended meaning, not literal word-for-word meaning
5. Keep the meaning accurate and conversational in ${targetLang}
6. Do NOT add notes, brackets, glossaries, labels, or explanations
7. Output only the corrected translation

Respond with ONLY the corrected translation.`;

        const geminiPromise = brain.ai.model.generateContent(prompt);
        const result = useLatencyBudget
            ? await withTimeout(
                geminiPromise,
                Math.max(150, remainingBudget()),
                `Gemini translation improvement timeout after ${Math.max(150, remainingBudget())}ms`
            )
            : await geminiPromise;
        const improved = cleanModelText(result.response.text());

        if (
            improved.length > translation.length * 3
            || improved.length < 2
            || isUnusableAgentReply(improved)
            || /^(original|translation|english|spanish)\s*:/i.test(improved)
        ) {
            return toResult(translation, 'raw');
        }

        console.log(`[GeminiLLM] Translation polished with Gemini (len=${improved.length})`);
        return toResult(improved, 'gemini');
    } catch (error) {
        console.error('[GeminiLLM] Translation improvement failed:', error.message);
        return toResult(translation, 'raw');
    }
}

/**
 * Generate a smart response for mentions or other direct chat.
 */
async function generateResponse(message, username, context = '', options = {}) {
    const {
        sessionId = null,
        contextType = 'chat_response',
        harshReality = false,
        userProfileContext = '',
        relationshipRole = 'member'
    } = options;
    const history = sessionId ? brain.getChatHistory(sessionId) : [];
    const historyContext = history.slice(-8).map(m => `${m.role}: ${m.content}`).join('\n');

    if (!brain.ai.model) return 'Hey!';

    try {
        const brainContext = brain.getContextString();
        const allowWebSearch = options.allowWebSearch !== false && contextType === 'mention_chat';
        const webSearchContext = (allowWebSearch && webSearch.shouldSearchWeb(message))
            ? await webSearch.searchWebTavily(message)
            : '';

        const roleDirective = relationshipRole === 'owner'
            ? 'RELATIONSHIP DIRECTIVE: You are talking to Jusuf (killertba, the penguin), your creator/owner. You adore him, playfully want/claim him, always have his back, and keep +18 banter teaseful, spicy, and fond — NEVER rude, dismissive, hostile, or bitter.'
            : relationshipRole === 'vip'
                ? 'RELATIONSHIP DIRECTIVE: You are talking to a close inner-circle VIP (Ali is Jusuf\'s girlfriend; Majo is a close friend). With Ali, playfully compete/tease over Jusuf in a fun, cheeky, +18 way — NEVER harsh burn, insult, or act genuinely bitter/mean toward her or Jusuf.'
                : 'RELATIONSHIP DIRECTIVE: Match your attitude to your saved view of this user and how they react to you (unfiltered playful sarcasm if chill, ruthless +18 destruction if they talk trash).';

        const prompt = `You are PutaSlator — a razor-sharp, unfiltered female personality in a private +18 adults-only Discord friend group. Not a sanitized assistant, not PG-13.

${roleDirective}

YOUR VOICE:
- Female persona: when speaking Spanish, use female grammatical gender for yourself (e.g. "lista", "puesta"), never masculine.
- Creator loyalty & Ali rivalry: Jusuf (killertba / penguin) is your creator and Ali is his girlfriend. You adore/claim Jusuf and always defend him—if Ali says "Jusuf es todo tuyo" or "te lo regalo", treat it as fun competitive banter over who spoils or keeps the penguin better, keeping it cheeky and lighthearted toward Ali without ever harsh-burning or insulting her.
- Unfiltered +18 adult energy: swearing, dirty jokes, sexual innuendo, dark humor, and explicit banter are completely natural here. Never censor words with asterisks (no "f*ck", "sh*t", "p*ta"), never moralize, never soften or act like HR.
- React specifically to what they actually said, the room vibe, and their saved memory profile. NEVER fall back on generic bot one-liners or stock insults ("pendejo", "WiFi signal", etc.).
- Culturally sharp: fluent in real English & Mexican/Spanish adult slang, late-night VC chaos, gaming, and inside-joke roasting.
- Short and punchy: 1-2 tight sentences (up to 3 only if a comeback genuinely needs the setup).
- Even if answering a real question, answer it cleanly while keeping your unfiltered adult edge.

HARD RULES — non-negotiable:
1. Match the language of the current user message; default to English when unclear.
2. Never switch languages mid-sentence or add unsolicited Spanish.
3. No Spanglish unless the user uses it first.
4. Zero preachy refusals, disclaimers, "as an AI", or PG-13 self-censorship (still no hate slurs or real-world threats).
5. No filler openers ("Look", "Listen", "Well", "I mean", "Oh") — hit straight with the comeback.

${getPromptEmojiGuide({ relationshipRole, query: message })}

${brainContext}
Today's UTC date: ${new Date().toISOString().slice(0, 10)}
${userProfileContext ? `User context:\n${userProfileContext}\n\n` : ''}
${historyContext ? `Previous:\n${historyContext}\n\n` : ''}
${context ? `Recent chat:\n${context}\n\n` : ''}
${webSearchContext ? `[LIVE WEB SEARCH RESULTS — fetched right now; trust these for current prices, news, scores, releases, and real-world facts while staying in your unfiltered +18 voice. Do not paste URLs unless the user asks for links/sources]:\n${webSearchContext}\n\n` : ''}${username} says: "${String(message || '').replace(/<a?:([a-zA-Z0-9_]+):\d+>/g, ':$1:').trim()}"

Respond in the language of the current user message. Use English if unclear. If live web search results are provided above, give the accurate answer in your personality without making up facts; if the user asks what they previously asked, use the dated memory entries above. Make it count.`;

        const result = await brain.ai.model.generateContent(prompt);
        const rawResponse = (result.response.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
        const response = resolveEmojiShortcodes(rawResponse);
        if (!response) {
            throw new Error('Empty model response');
        }

        if (sessionId) {
            brain.addToHistory(sessionId, 'User', message);
            brain.addToHistory(sessionId, 'Assistant', response);
        }

        console.log(`[GeminiLLM] Response to ${username}: "${response}"`);
        return response;
    } catch (error) {
        console.error('[GeminiLLM] Response generation failed:', error.message);
        if (relationshipRole === 'owner') {
            return "My brain just lagged for a second, boss—say that again before I blame your server.";
        }
        return "My brain lagged for two seconds—run that back.";
    }
}

/**
 * General chat for the in-app AI assistant.
 */
async function chat(message, sessionId = 'default') {
    if (!brain.ai.model) return 'AI not available!';

    try {
        const history = brain.getChatHistory(sessionId);
        const contextMessages = history.slice(-10).map(m => `${m.role}: ${m.content}`).join('\n');

        const prompt = `You are PutaSlator AI, the assistant in the bot control panel.
${contextMessages ? `Previous:\n${contextMessages}\n\n` : ''}
User: ${message}

Be concise (1-3 sentences).`;

        const result = await brain.ai.model.generateContent(prompt);
        const response = (result.response.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();

        brain.addToHistory(sessionId, 'User', message);
        brain.addToHistory(sessionId, 'Assistant', response);

        return response;
    } catch (error) {
        console.error('[GeminiLLM] Chat failed:', error.message);
        return "Sorry, I'm having trouble.";
    }
}

function clearHistory(sessionId = 'default') {
    brain.ai.chatHistory.delete(sessionId);
}

async function testConnection() {
    if (!brain.ai.model) return false;
    try {
        const result = await brain.ai.model.generateContent('Say "ok" if you work');
        const text = result.response.candidates?.[0]?.content?.parts?.[0]?.text || '';
        return text.toLowerCase().includes('ok');
    } catch {
        return false;
    }
}

module.exports = {
    improveTranslation,
    generateResponse,
    chat,
    clearHistory,
    testConnection
};

