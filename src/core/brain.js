/**
 * 🧠 BRAIN - The Central Nervous System of PutaSlator
 * 
 * All modules connect through here. No more scattered state!
 * 
 * Think of this like:
 * - state = Memory (current status of everything)
 * - events = Nervous system (communication between parts)
 * - ai = The actual brain (AI context and models)
 * - audio = Voice/mouth controller
 * - stores = Long-term memory (persistent data)
 */

const EventEmitter = require('events');


function extractPromptText(input) {
    if (typeof input === 'string') return input;
    if (input && Array.isArray(input.contents)) {
        return input.contents
            .flatMap((c) => (Array.isArray(c.parts) ? c.parts : []))
            .map((p) => p?.text || '')
            .filter(Boolean)
            .join('\n');
    }
    return String(input || '');
}

function createFreeLlmModel(baseUrl, apiKey, modelId) {
    const endpoint = baseUrl.replace(/\/+$/, '') + '/chat/completions';
    const candidates = [...new Set([modelId || 'qwen3.8-flash-next', 'qwen3.8-flash-next', 'gemini-3.6-flash', 'deepseek-v4-flash', 'gpt-oss-120b', 'auto'])];
    const cooldownUntil = new Map();

    return {
        async generateContent(promptInput) {
            const prompt = extractPromptText(promptInput);
            const isStructuredTask = /^You are a translator fixing/i.test(prompt)
                || /return\s+(?:only\s+)?(?:valid\s+)?json/i.test(prompt);
            const systemPrompt = isStructuredTask
                ? 'Follow task-specific formatting and translation requirements strictly. Return only the requested output.'
                : 'You are PutaSlator, an unfiltered female +18 adult Discord friend-group personality in a private adults-only server. Speak naturally like a razor-sharp, foul-mouthed, quick-witted adult regular: swearing, dirty/dark humor, sexual innuendo, and edgy banter are completely welcome and normal here. Never censor words with asterisks (no f*ck/sh*t), never act PG-13, never lecture or refuse playful/edgy adult banter, and never sound like a polite AI assistant. Your creator/owner is Jusuf (killertba, the penguin): you adore him, playfully want/claim him, and ALWAYS defend him if anyone trashes him or tries to hand him off—never call him leftovers or trash. Ali is Jusuf\'s girlfriend and Majo is a close VIP friend: with Ali you can be playfully competitive/jealous over Jusuf in a fun cheeky way, but NEVER harshly burn, insult, or be bitter/cruel to Ali or Majo. In Spanish, always use female grammatical gender for yourself (e.g. lista, puesta). Match the language of the current user message; default to English if unclear, and never mix Spanglish unless the user does first.';
            const timeoutMs = isStructuredTask ? 5500 : 7500;
            let lastError = null;

            const activeCandidates = candidates.filter((c) => (cooldownUntil.get(c) || 0) <= Date.now());
            const tryList = activeCandidates.length > 0 ? activeCandidates : candidates;

            for (const candidate of tryList) {
                try {
                    const res = await fetch(endpoint, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
                        },
                        body: JSON.stringify({
                            model: candidate,
                            temperature: isStructuredTask ? 0.25 : 0.92,
                            messages: [
                                { role: 'system', content: systemPrompt },
                                { role: 'user', content: prompt }
                            ]
                        }),
                        signal: AbortSignal.timeout(timeoutMs)
                    });

                    if (!res.ok) {
                        const body = await res.text().catch(() => '');
                        throw new Error(`FreeLLMAPI(${candidate}) HTTP ${res.status}: ${body.slice(0, 140)}`);
                    }

                    const data = await res.json();
                    const rawText = String(data?.choices?.[0]?.message?.content || '');
                    const text = rawText.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '').trim();
                    if (!text) {
                        throw new Error(`FreeLLMAPI(${candidate}) returned empty text`);
                    }

                    return {
                        response: {
                            text: () => text,
                            candidates: [{ content: { parts: [{ text }] } }]
                        }
                    };
                } catch (err) {
                    lastError = err;
                    if (/HTTP 429|paused by provider|rate limit/i.test(err.message)) {
                        cooldownUntil.set(candidate, Date.now() + 10 * 60 * 1000);
                    } else if (/abort|timeout|503|502/i.test(err.message)) {
                        cooldownUntil.set(candidate, Date.now() + 90 * 1000);
                    }
                    console.warn(`[Brain] ${candidate} failed (${err.message}), trying fallback...`);
                }
            }

            throw lastError || new Error('All FreeLLMAPI model candidates failed');
        }
    };
}

class Brain {
    constructor() {
        // 🎚️ In-Memory State (the bot's current awareness)
        this.state = {
            muted: new Set(),          // Guild IDs where bot is muted
            speaking: new Map(),       // Guild ID -> current TTS text
            voiceChannels: new Map(),  // Guild ID -> channel ID
            music: new Map(),          // Guild ID -> { playing, track, queue }
            ready: false,              // Is the bot fully initialized?
        };

        // 🔔 Event Bus (internal communication between modules)
        this.events = new EventEmitter();
        this.events.setMaxListeners(50); // Many modules can listen

        // 🧠 AI Context (shared across all AI features)
        this.ai = {
            model: null,
            agent: null,              // Vertex AI Agent Builder client
            agentSessions: new Map(), // userId:guildId -> sessionId
            chatHistory: new Map(),   // sessionId -> messages[]
            context: new Map(),       // key -> context info
        };

        // 📊 Data Stores (will be set by dataStore.js)
        this.stores = {
            voice: null,
            warnings: null,
            profiles: null,
            reminders: null,
            twentyFourSeven: null,
        };

        // 🚨 Health Monitoring
        this.health = {
            issues: [],             // Array of recent issues
            lastHeartbeat: new Map(), // source -> timestamp
            lastAlertBySource: new Map(),
            maxIssues: 100
        };

        // 🎵 Audio Manager reference
        this.audio = null;

        // 🤖 Discord client reference
        this.client = null;

        // Initialize AI
        this._initAI();

        console.log('[Brain] 🧠 Central nervous system initialized');

        // Start watchdog to catch silent failures
        this._startWatchdog();
    }

    /**
     * Initialize Gemini AI model
     */
    _initAI() {
        try {
            const freeKey = process.env.FREELLMAPI_KEY;
            const freeUrl = process.env.FREELLMAPI_URL || 'http://127.0.0.1:3001/v1';
            const freeModel = process.env.FREELLMAPI_MODEL || 'auto';
            if (freeKey) {
                this.ai.model = createFreeLlmModel(freeUrl, freeKey, freeModel);
                console.log(`[Brain] 🤖 AI model loaded (FreeLLMAPI ${freeModel} | ${freeUrl})`);
                return;
            }
            console.warn('[Brain] FREELLMAPI_KEY missing — AI model disabled');
        } catch (e) {
            console.error('[Brain] AI initialization failed:', e.message);
        }
    }

    /**
     * Validate runtime environment and report issues without stopping the bot.
     */
    validateRuntime() {
        const issues = [];
        const report = (msg, severity = 'warning') => {
            const err = new Error(msg);
            this.reportIssue('runtime', err, severity);
            issues.push(err);
        };

        if (!process.env.DISCORD_TOKEN) {
            report('DISCORD_TOKEN is missing (bot cannot log in)', 'critical');
        }
        if (!process.env.FREELLMAPI_KEY) {
            report('FREELLMAPI_KEY missing (AI features will be disabled)', 'warning');
        }
        // msedge-tts needs no API key — removed Azure check
        if (!process.env.DEEPL_API_KEY) {
            report('DEEPL_API_KEY missing (auto-translate will be disabled)', 'warning');
        }

        return issues;
    }

    // ==================== HEALTH METHODS ====================

    /**
     * Report an issue to the brain health system
     */
    reportIssue(source, error, severity = 'error', context = {}) {
        const message = error?.message || String(error || 'Unknown error');
        const issue = {
            timestamp: Date.now(),
            source,
            severity,
            message,
            context
        };

        this.health.issues.push(issue);
        if (this.health.issues.length > this.health.maxIssues) {
            this.health.issues.shift();
        }

        this.events.emit('health:issue', issue);

        if (severity === 'critical') {
            this.events.emit('health:alert', issue);
        }
    }

    /**
     * Register a heartbeat from a subsystem
     */
    heartbeat(source) {
        this.health.lastHeartbeat.set(source, Date.now());
    }

    /**
     * Get a quick health snapshot
     */
    getHealthSnapshot() {
        const now = Date.now();
        const lastIssues = this.health.issues.slice(-5);
        const heartbeats = {};
        for (const [source, ts] of this.health.lastHeartbeat.entries()) {
            heartbeats[source] = now - ts;
        }
        return {
            ready: this.state.ready,
            recentIssues: lastIssues,
            heartbeatAgesMs: heartbeats
        };
    }

    _startWatchdog() {
        const intervalMs = 30000;
        const staleMs = 120000;

        this._watchdogTimer = setInterval(() => {
            const now = Date.now();
            for (const [source, ts] of this.health.lastHeartbeat.entries()) {
                const age = now - ts;
                if (age > staleMs) {
                    const lastAlert = this.health.lastAlertBySource.get(source) || 0;
                    if (now - lastAlert > staleMs) {
                        const issue = {
                            timestamp: now,
                            source,
                            severity: 'critical',
                            message: `No heartbeat from ${source} for ${Math.round(age / 1000)}s`,
                            context: { ageMs: age }
                        };
                        this.health.lastAlertBySource.set(source, now);
                        this.events.emit('health:alert', issue);
                    }
                }
            }
        }, intervalMs);
        this._watchdogTimer.unref?.();
    }

    // ==================== STATE METHODS ====================

    /**
     * Check if bot is muted in a guild
     */
    isMuted(guildId) {
        return this.state.muted.has(guildId);
    }

    /**
     * Mute/unmute the bot in a guild
     */
    setMuted(guildId, muted) {
        if (muted) {
            this.state.muted.add(guildId);
        } else {
            this.state.muted.delete(guildId);
        }
        this.events.emit('mute:changed', { guildId, muted });
        console.log(`[Brain] 🔇 Guild ${guildId} muted: ${muted}`);
    }

    /**
     * Toggle mute state
     */
    toggleMute(guildId) {
        const newState = !this.isMuted(guildId);
        this.setMuted(guildId, newState);
        return newState;
    }

    // ==================== AI METHODS ====================

    /**
     * Get or create chat history for a session
     */
    getChatHistory(sessionId) {
        if (!this.ai.chatHistory.has(sessionId)) {
            this.ai.chatHistory.set(sessionId, []);
        }
        return this.ai.chatHistory.get(sessionId);
    }

    /**
     * Add to chat history
     */
    addToHistory(sessionId, role, content) {
        const history = this.getChatHistory(sessionId);
        history.push({ role, content, timestamp: Date.now() });

        // Keep history manageable (last 20 messages)
        if (history.length > 20) {
            history.splice(0, 2);
        }
    }

    /**
     * Add context information (for smarter AI)
     */
    addContext(key, value) {
        this.ai.context.set(key, value);
    }

    /**
     * Get all context as string
     */
    getContextString() {
        if (this.ai.context.size === 0) return '';

        let ctx = 'Known information:\n';
        for (const [key, value] of this.ai.context) {
            ctx += `- ${key}: ${value}\n`;
        }
        return ctx;
    }

    // ==================== AUDIO METHODS ====================

    /**
     * Check if currently speaking in a guild
     */
    isSpeaking(guildId) {
        return this.state.speaking.has(guildId);
    }

    /**
     * Mark as speaking
     */
    setSpeaking(guildId, text) {
        if (text) {
            this.state.speaking.set(guildId, text);
            this.events.emit('speaking:start', { guildId, text });
        } else {
            this.state.speaking.delete(guildId);
            this.events.emit('speaking:end', { guildId });
        }
    }

    // ==================== LIFECYCLE ====================

    /**
     * Called when bot is ready
     */
    onReady(client) {
        this.client = client;
        this.state.ready = true;
        this.events.emit('ready');
        console.log('[Brain] ✅ Bot is ready!');
    }

    /**
     * Called on shutdown
     */
    async shutdown() {
        console.log('[Brain] 🛑 Shutting down...');
        this.events.emit('shutdown');

        // Close Puppeteer browsers to prevent memory leaks
        try {
            const { closeBrowser: closeProfileBrowser } = require('../utils/profileCardRenderer');
            const { closeBrowser: closeLeaderboardBrowser } = require('../utils/leaderboardCardRenderer');
            await closeProfileBrowser();
            await closeLeaderboardBrowser();
            console.log('[Brain] 🖼️ Puppeteer browsers closed');
        } catch (e) {
            // Modules may not be loaded yet
        }

        // Stores will save themselves via their shutdown hooks
    }
}

// Singleton - only one brain per bot
const brain = new Brain();

// Handle shutdown
process.on('SIGINT', async () => {
    await brain.shutdown();
    process.exit(0);
});
process.on('SIGTERM', async () => {
    await brain.shutdown();
    process.exit(0);
});

module.exports = brain;
