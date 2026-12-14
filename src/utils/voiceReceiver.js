/**
 * 🎙️ Voice Receiver — Live Multi-Target Voice Transcription + DeepL Translation
 *
 * Flow per target user utterance:
 *   DAVE-decrypted Opus packets → per-packet opusscript decode → 48kHz stereo PCM
 *   → pure-JS 16kHz mono WAV → GTX 1080 faster-whisper (large-v3-turbo int8)
 *   → DeepL translation (per-user source/targets + 2-utterance sliding context)
 *   → compact color-coded embed in text channel (no speaker TTS)
 */

const path = require('path');
const axios = require('axios');
const { EmbedBuilder } = require('discord.js');
const { EndBehaviorType, VoiceConnectionStatus, getVoiceConnection } = require('@discordjs/voice');
const { voiceListen } = require('./dataStore');
const MEXICAN_SLANG = require('../data/mexicanSlang.json');

const DEFAULT_TARGETS = process.env.VOICE_LISTEN_USER_ID
    ? {
        [process.env.VOICE_LISTEN_USER_ID]: {
            sttLang: 'es',
            targetLangs: ['EN-US'],
            color: '#ec4899',
            flag: '🇲🇽'
        }
    }
    : {};

const STT_URL = process.env.STT_URL || 'http://127.0.0.1:8765/transcribe';
const STT_TIMEOUT_MS = Number(process.env.STT_TIMEOUT_MS || 15000);
const DEEPL_TIMEOUT_MS = Number(process.env.VOICE_DEEPL_TIMEOUT_MS || 5000);

// 48kHz * 2ch * 2bytes = 192,000 bytes/sec
const MIN_AUDIO_BYTES = 57600;       // ~0.3s (ignore clicks/pops)
const MAX_AUDIO_BYTES = 192000 * 30; // ~30s safety cap
const MAX_UTTERANCE_MS = 25000;      // flush continuous monologues at 25s
const SILENCE_END_MS = 850;          // natural pause before closing utterance
const USER_COOLDOWN_MS = 100;

const activeListeners = new Map();   // guildId -> Map<userId, Readable>
const userCooldowns = new Map();     // `${guildId}-${userId}` -> timestamp
const hookedConnections = new WeakSet();
const fallbackChannels = new Map();  // guildId -> TextBasedChannel
const recentUserContext = new Map(); // `${guildId}-${userId}` -> string[]
const guildQueues = new Map();       // guildId -> Promise
let lastSttErrorLogAt = 0;

let OpusScript = null;
function getOpusScript() {
    if (OpusScript) return OpusScript;
    const candidates = [
        path.resolve(__dirname, '../../node_modules/opusscript'),
        path.resolve(__dirname, '../../node_modules/@discordjs/voice/node_modules/opusscript'),
        'opusscript'
    ];
    for (const candidate of candidates) {
        try {
            OpusScript = require(candidate);
            return OpusScript;
        } catch {
            // try next candidate
        }
    }
    return null;
}

const DEFAULT_LANG_META = {
    es: { targetLangs: ['EN-US'], color: '#ec4899', flag: '🇲🇽' },
    en: { targetLangs: ['ES'], color: '#3b82f6', flag: '🇺🇸' },
    ar: { targetLangs: ['EN-US', 'ES'], color: '#10b981', flag: '🇸🇦' }
};

function normalizeTargetSpec(userId, spec = {}) {
    const sttLang = String(spec.sttLang || 'es').toLowerCase().trim();
    const meta = DEFAULT_LANG_META[sttLang] || { targetLangs: ['EN-US'], color: '#5865F2', flag: '🌐' };

    let targetLangs;
    if (Array.isArray(spec.targetLangs) && spec.targetLangs.length > 0) {
        targetLangs = spec.targetLangs.map((t) => String(t).toUpperCase().trim()).filter(Boolean);
    } else if (spec.targetLang) {
        targetLangs = [String(spec.targetLang).toUpperCase().trim()];
    } else {
        targetLangs = [...meta.targetLangs];
    }

    return {
        userId,
        sttLang,
        targetLangs,
        color: spec.color || meta.color,
        flag: spec.flag || meta.flag
    };
}

function getListenConfig(guildId) {
    const saved = voiceListen.get(guildId) || {};
    let targets = {};

    if (saved.targets && typeof saved.targets === 'object') {
        for (const [uid, spec] of Object.entries(saved.targets)) {
            if (spec) targets[uid] = normalizeTargetSpec(uid, spec);
        }
    } else {
        for (const [uid, spec] of Object.entries(DEFAULT_TARGETS)) {
            targets[uid] = normalizeTargetSpec(uid, spec);
        }
        if (saved.userId && !targets[saved.userId]) {
            targets[saved.userId] = normalizeTargetSpec(saved.userId, { sttLang: 'es', targetLangs: ['EN-US'] });
        }
    }

    return {
        enabled: saved.enabled !== undefined ? Boolean(saved.enabled) : true,
        textChannelId: saved.textChannelId || null,
        targets
    };
}

function setListenConfig(guildId, patch) {
    const current = getListenConfig(guildId);
    const updated = {
        enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
        textChannelId: patch.textChannelId !== undefined ? patch.textChannelId : current.textChannelId,
        targets: patch.targets !== undefined ? patch.targets : current.targets
    };
    voiceListen.set(guildId, updated);
    voiceListen.save();
    return updated;
}

function setListenTarget(guildId, userId, spec) {
    const current = getListenConfig(guildId);
    const targets = { ...current.targets, [userId]: normalizeTargetSpec(userId, spec) };
    return setListenConfig(guildId, { enabled: true, targets });
}

function removeListenTarget(guildId, userId) {
    const current = getListenConfig(guildId);
    const targets = { ...current.targets };
    delete targets[userId];
    return setListenConfig(guildId, { targets });
}

function normalizeAccentFold(text) {
    return String(text || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
}

function normalizeForCompare(text) {
    return normalizeAccentFold(text)
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function isVocalNoise(text) {
    const cleaned = normalizeAccentFold(text)
        .replace(/[^\p{L}\s-]/gu, '')
        .trim();
    if (!cleaned || cleaned.length < 2) return true;
    const rawTokens = cleaned.split(/\s+/).map((w) => w.replace(/-/g, '')).filter(Boolean);
    if (rawTokens.length === 0) return true;
    const noiseToken = /^(?:(?:[jh][aeiuo]+){2,}|h+u+m+|h+m+|m+h*m*|u+h{2,}|a+h{2,}|e+h{2,}|o+h{2,}|s+h+)$/i;
    if (rawTokens.every((w) => noiseToken.test(w))) return true;
    if (rawTokens.length >= 2 && rawTokens.every((w) => /^(?:[jh][aeiuo]+)$/i.test(w))) return true;
    return false;
}

function findSlangNotes(text) {
    const lowerText = normalizeAccentFold(text);
    const skip = new Set(['si', 'no', 'va', 'vale', 'oki', 'ps', 'pos', 'pa', 'q', 'k', 'jaja', 'jajaja']);
    const notes = [];
    const seen = new Set();

    for (const [slang, meaning] of Object.entries(MEXICAN_SLANG)) {
        const token = normalizeAccentFold(slang);
        if (skip.has(token) || seen.has(token)) continue;
        const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu');
        if (re.test(lowerText)) {
            seen.add(token);
            notes.push({ word: slang, meaning });
            if (notes.length >= 3) break;
        }
    }
    return notes;
}

/**
 * Downmix + decimate raw PCM (s16le, 48kHz, 2ch) → 16kHz mono WAV buffer.
 */
function pcm48kStereoToWav16kMono(pcmBuffer) {
    const sampleCount = Math.floor(pcmBuffer.length / 12);
    const pcm16k = Buffer.allocUnsafe(sampleCount * 2);

    for (let i = 0; i < sampleCount; i++) {
        const base = i * 12;
        const sum =
            pcmBuffer.readInt16LE(base) +
            pcmBuffer.readInt16LE(base + 2) +
            pcmBuffer.readInt16LE(base + 4) +
            pcmBuffer.readInt16LE(base + 6) +
            pcmBuffer.readInt16LE(base + 8) +
            pcmBuffer.readInt16LE(base + 10);
        const avg = Math.max(-32768, Math.min(32767, Math.round(sum / 6)));
        pcm16k.writeInt16LE(avg, i * 2);
    }

    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + pcm16k.length, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(16000, 24);
    header.writeUInt32LE(32000, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(pcm16k.length, 40);

    return Buffer.concat([header, pcm16k]);
}

/**
 * Send 16kHz mono WAV buffer to local GTX 1080 Whisper STT worker over tunnel.
 */
async function transcribeWithWhisper(wavBuffer, sttLang = 'es') {
    const token = process.env.STT_TOKEN || '';
    const form = new FormData();
    form.append('audio', new Blob([wavBuffer], { type: 'audio/wav' }), 'utterance.wav');
    form.append('language', sttLang);

    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const res = await fetch(STT_URL, {
        method: 'POST',
        headers,
        body: form,
        signal: AbortSignal.timeout(STT_TIMEOUT_MS)
    });

    if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`STT HTTP ${res.status}: ${body.slice(0, 120)}`);
    }

    const data = await res.json();
    const text = String(data?.text || '').trim();
    if (!text || isVocalNoise(text)) return null;
    return {
        text,
        language: data?.language || sttLang,
        elapsedMs: data?.elapsed_ms || 0
    };
}

async function deeplRequest(text, sourceLang, targetLang, contextStr) {
    const apiKey = process.env.DEEPL_API_KEY;
    if (!apiKey) return null;

    const targetBase = targetLang.toUpperCase().split('-')[0];
    const payload = {
        text: [text],
        target_lang: targetLang
    };
    if (sourceLang && sourceLang !== targetBase) {
        payload.source_lang = sourceLang;
    }
    if (contextStr) {
        payload.context = contextStr;
    }

    const endpoint = apiKey.endsWith(':fx')
        ? 'https://api-free.deepl.com/v2/translate'
        : 'https://api.deepl.com/v2/translate';

    const res = await axios.post(endpoint, payload, {
        headers: {
            Authorization: `DeepL-Auth-Key ${apiKey}`,
            'Content-Type': 'application/json'
        },
        timeout: DEEPL_TIMEOUT_MS
    });

    const item = res.data?.translations?.[0];
    const translatedText = String(item?.text || '').trim();
    const detectedLang = String(item?.detected_source_language || sourceLang || '').toUpperCase();

    if (!translatedText || detectedLang === targetBase) return null;
    if (normalizeForCompare(translatedText) === normalizeForCompare(text)) return null;
    return { targetLang, text: translatedText };
}

/**
 * Translate spoken text directly via DeepL into one or more target languages.
 */
async function translateVoiceText(guildId, userId, text, targetSpec) {
    const apiKey = process.env.DEEPL_API_KEY;
    if (!apiKey) return { translations: [], slangNotes: [] };

    const ctxKey = `${guildId}-${userId}`;
    const contextList = recentUserContext.get(ctxKey) || [];
    const contextStr = contextList.length > 0 ? contextList.join(' ') : '';
    const sourceLang = targetSpec.sttLang ? targetSpec.sttLang.toUpperCase() : null;
    const targets = targetSpec.targetLangs || ['EN-US'];

    const results = await Promise.all(
        targets.map((tgt) => deeplRequest(text, sourceLang, tgt, contextStr).catch(() => null))
    );

    recentUserContext.set(ctxKey, [...contextList, text].slice(-2));

    const translations = results.filter(Boolean);
    return {
        translations,
        slangNotes: targetSpec.sttLang === 'es' ? findSlangNotes(text) : []
    };
}

function resolveOutputChannel(guild, connection, guildId) {
    const cfg = getListenConfig(guildId);
    if (cfg.textChannelId) {
        const configured = guild.channels.cache.get(cfg.textChannelId);
        if (configured && typeof configured.send === 'function') {
            return configured;
        }
    }

    const remembered = fallbackChannels.get(guildId);
    if (remembered && typeof remembered.send === 'function') {
        return remembered;
    }

    const voiceChannelId = connection?.joinConfig?.channelId;
    if (voiceChannelId) {
        const voiceChannel = guild.channels.cache.get(voiceChannelId);
        if (voiceChannel && typeof voiceChannel.send === 'function') {
            return voiceChannel;
        }
    }

    return null;
}

const TARGET_FLAG_MAP = {
    EN: '🇺🇸',
    ES: '🇪🇸',
    AR: '🇸🇦'
};

/**
 * Compact color-coded embed supporting 1 or multiple target translations cleanly.
 */
function buildVoiceEmbed(displayName, originalText, translationResult, targetSpec) {
    const srcFlag = targetSpec?.flag || '🎙️';
    const color = targetSpec?.color || '#5865F2';
    const translations = translationResult?.translations || [];
    let desc;

    if (translations.length > 0) {
        const primary = translations[0];
        const lines = [`🎙️ **${displayName}:** ${primary.text}`];
        for (let i = 1; i < translations.length; i++) {
            const t = translations[i];
            const tgtBase = t.targetLang.toUpperCase().split('-')[0];
            const tFlag = TARGET_FLAG_MAP[tgtBase] || '🌐';
            lines.push(`${tFlag} ${t.text}`);
        }

        let subline = `-# ${srcFlag} *"${originalText}"*`;
        if (translationResult.slangNotes?.length > 0) {
            const notes = translationResult.slangNotes
                .map((n) => `\`${n.word}\` (${n.meaning})`)
                .join(', ');
            subline += ` • 📖 ${notes}`;
        }
        lines.push(subline);
        desc = lines.join('\n');
    } else {
        desc = `🎙️ **${displayName}:** ${originalText}`;
    }

    if (desc.length > 4000) {
        desc = desc.slice(0, 3997) + '...';
    }

    return new EmbedBuilder()
        .setColor(color)
        .setDescription(desc);
}

function enqueueGuildWork(guildId, fn) {
    const prev = guildQueues.get(guildId) || Promise.resolve();
    const next = prev.then(fn).catch((err) => {
        console.error(`[VoiceRx] Queue error in ${guildId}:`, err.message);
    });
    guildQueues.set(guildId, next);
    return next;
}

/**
 * Subscribe a target user's audio in a connection.
 */
function subscribeUser(connection, userId, guild) {
    const guildId = guild.id;
    const cfg = getListenConfig(guildId);
    const targetSpec = cfg.targets[userId];

    if (!cfg.enabled || !targetSpec) return;

    const listenersForGuild = activeListeners.get(guildId) || new Map();
    if (listenersForGuild.has(userId)) return;

    const Opus = getOpusScript();
    if (!Opus) {
        console.error('[VoiceRx] opusscript not found — cannot decode audio');
        return;
    }

    const opusStream = connection.receiver.subscribe(userId, {
        end: { behavior: EndBehaviorType.AfterSilence, duration: SILENCE_END_MS }
    });
    listenersForGuild.set(userId, opusStream);
    activeListeners.set(guildId, listenersForGuild);

    const opusDecoder = new Opus(48000, 2);
    const pcmChunks = [];
    let totalBytes = 0;
    let finished = false;
    let hitMaxCap = false;
    let decoderDeleted = false;

    const maxTimer = setTimeout(() => {
        if (finished) return;
        hitMaxCap = true;
        try {
            opusStream.destroy();
        } catch {
            // ignore cleanup errors
        }
    }, MAX_UTTERANCE_MS);

    const cleanup = () => {
        clearTimeout(maxTimer);
        if (listenersForGuild.get(userId) === opusStream) {
            listenersForGuild.delete(userId);
        }
        if (!decoderDeleted) {
            decoderDeleted = true;
            try { opusDecoder.delete(); } catch { }
        }
    };

    opusStream.on('data', (packet) => {
        if (finished || decoderDeleted || totalBytes >= MAX_AUDIO_BYTES) return;
        try {
            const pcm = opusDecoder.decode(packet);
            if (pcm && pcm.length > 0) {
                pcmChunks.push(pcm);
                totalBytes += pcm.length;
            }
        } catch {
            // Skip occasional invalid/DAVE-transition packet without killing the utterance
        }
    });

    opusStream.on('error', (err) => {
        if (finished) return;
        finished = true;
        cleanup();
        console.warn(`[VoiceRx] Opus stream error for ${userId}: ${err.message}`);
    });

    const finalizeUtterance = () => {
        if (finished) return;
        finished = true;
        cleanup();

        if (hitMaxCap && connection.receiver.speaking.users.has(userId)) {
            setImmediate(() => subscribeUser(connection, userId, guild));
        }

        const pcmBuffer = Buffer.concat(pcmChunks);
        if (pcmBuffer.length < MIN_AUDIO_BYTES || pcmBuffer.length > MAX_AUDIO_BYTES) return;

        const coolKey = `${guildId}-${userId}`;
        const lastTime = userCooldowns.get(coolKey) || 0;
        if (Date.now() - lastTime < USER_COOLDOWN_MS) return;
        userCooldowns.set(coolKey, Date.now());

        enqueueGuildWork(guildId, async () => {
            try {
                const liveSpec = getListenConfig(guildId).targets[userId] || targetSpec;
                const wavBuffer = pcm48kStereoToWav16kMono(pcmBuffer);
                const transcription = await transcribeWithWhisper(wavBuffer, liveSpec.sttLang);
                if (!transcription) return;

                const { text, elapsedMs } = transcription;
                console.log(`[VoiceRx] [${userId}/${liveSpec.sttLang}] (${elapsedMs}ms) "${text}"`);

                const outChannel = resolveOutputChannel(guild, getVoiceConnection(guildId) || connection, guildId);
                if (!outChannel) {
                    console.warn(`[VoiceRx] No output text channel found for guild ${guildId}`);
                    return;
                }

                const member = guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null);
                const displayName = member?.displayName || member?.user?.username || `User ${userId}`;

                const translated = await translateVoiceText(guildId, userId, text, liveSpec);
                if (translated?.translations?.length > 0) {
                    const summary = translated.translations.map((t) => `${t.targetLang}: "${t.text}"`).join(' | ');
                    console.log(`[VoiceRx] → ${summary}`);
                }

                const embed = buildVoiceEmbed(displayName, text, translated, liveSpec);
                await outChannel.send({
                    embeds: [embed],
                    allowedMentions: { parse: [] }
                }).catch((sendErr) => {
                    console.error(`[VoiceRx] Failed sending to channel ${outChannel.id}:`, sendErr.message);
                });
            } catch (err) {
                const now = Date.now();
                if (now - lastSttErrorLogAt > 60000) {
                    lastSttErrorLogAt = now;
                    console.error(`[VoiceRx] Error processing audio from ${userId}:`, err.message);
                }
            }
        });
    };

    opusStream.on('end', finalizeUtterance);
    opusStream.on('close', finalizeUtterance);
}

/**
 * Start listening on a connection for configured target users.
 */
function startListening(connection, guild, textChannel = null) {
    if (!connection || !guild) return;

    const guildId = guild.id;
    if (textChannel) {
        fallbackChannels.set(guildId, textChannel);
    }

    const cfg = getListenConfig(guildId);
    const targetSummary = Object.entries(cfg.targets)
        .map(([uid, s]) => `${uid}(${s.sttLang}->${(s.targetLangs || []).join('+')})`)
        .join(', ');
    console.log(`[VoiceRx] 🎙️ Listener ready in ${guild.name} (${guildId}) | enabled=${cfg.enabled} selfDeaf=${Boolean(connection.joinConfig?.selfDeaf)} targets=[${targetSummary}]`);

    if (!hookedConnections.has(connection)) {
        hookedConnections.add(connection);

        connection.receiver.speaking.on('start', (userId) => {
            const currentConn = getVoiceConnection(guildId) || connection;
            if (!currentConn) return;

            const liveCfg = getListenConfig(guildId);
            if (!liveCfg.enabled || !liveCfg.targets[userId]) return;

            subscribeUser(currentConn, userId, guild);
        });

        connection.on(VoiceConnectionStatus.Destroyed, () => {
            stopListening(guildId);
        });
    }

    if (cfg.enabled) {
        for (const uid of Object.keys(cfg.targets)) {
            if (connection.receiver.speaking.users.has(uid)) {
                subscribeUser(connection, uid, guild);
            }
        }
    }
}

/**
 * Stop all listeners for a guild.
 */
function stopListening(guildId) {
    const listenersForGuild = activeListeners.get(guildId);
    if (listenersForGuild) {
        for (const stream of listenersForGuild.values()) {
            try { stream.destroy(); } catch { }
        }
        activeListeners.delete(guildId);
    }
    console.log(`[VoiceRx] Stopped listener for guild ${guildId}`);
}

module.exports = {
    startListening,
    stopListening,
    getListenConfig,
    setListenConfig,
    setListenTarget,
    removeListenTarget,
    translateVoiceText,
    buildVoiceEmbed
};
