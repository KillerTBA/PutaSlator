const { createAudioPlayer, createAudioResource, NoSubscriberBehavior, StreamType } = require('@discordjs/voice');
const PCMMixer = require('./pcmMixer');
const brain = require('../core/brain');

/**
 * @fileoverview Audio Player Manager V5.0 - Simplified Audio Management
 * 
 * Manages per-guild audio state including:
 * - PCM mixer for combining TTS and music
 * - Automatic music ducking when TTS plays
 * - Mute state integration via brain.js
 * 
 * @module utils/audioPlayerManager
 */

/**
 * @typedef {Object} GuildAudioState
 * @property {AudioPlayer} musicPlayer - The Discord.js audio player
 * @property {PCMMixer} mixer - The PCM mixer instance
 * @property {boolean} isMusicPlaying - Whether music is currently playing
 * @property {boolean} isTTSPlaying - Whether TTS is currently playing
 * @property {VoiceConnection|null} connection - The voice connection
 */

/**
 * Manages audio playback for all guilds
 * 
 * @class AudioPlayerManager
 * @example
 * const audioPlayerManager = require('./audioPlayerManager');
 * audioPlayerManager.play(guildId, connection, ttsStream, true);
 */
class AudioPlayerManager {
    constructor() {
        /** @type {Map<string, GuildAudioState>} */
        this.players = new Map();
        /** @type {Map<string, number>} */
        this.ttsCooldowns = new Map();
        /** @type {Map<string, Promise<void>>} */
        this.ttsQueues = new Map();
    }

    /**
     * Get or create the audio state for a guild
     * 
     * @param {string} guildId - Discord guild ID
     * @returns {GuildAudioState} The guild's audio state
     */
    getGuildState(guildId) {
        if (!this.players.has(guildId)) {
            // Create PCM mixer (runs forever, generates silence when empty)
            const mixer = new PCMMixer({
                sampleRate: 48000,
                channels: 2,
                bitDepth: 16
            });

            // Create AudioResource from mixer (NEVER recreated)
            const musicResource = createAudioResource(mixer, {
                inputType: StreamType.Raw,
                inlineVolume: false // Volume handled by mixer
            });

            // Create music player (plays mixer forever)
            const musicPlayer = createAudioPlayer({
                behaviors: { noSubscriber: NoSubscriberBehavior.Play }
            });

            // Debug logging
            mixer.on('close', () => console.log('[Mixer] Closed'));
            mixer.on('error', (err) => {
                // Ignore premature close - expected when muting/unmuting or stopping audio
                if (err.code === 'ERR_STREAM_PREMATURE_CLOSE') {
                    return; // Silent - this is normal behavior
                }
                console.error('[Mixer] Error:', err);
            });
            musicPlayer.on('error', error => {
                // Ignore premature close on player too
                if (error.code === 'ERR_STREAM_PREMATURE_CLOSE') return;
                console.error('[Player] Error:', error);
            });

            // Start playing the mixer immediately
            musicPlayer.play(musicResource);

            const state = {
                musicPlayer,
                mixer,
                isMusicPlaying: false,
                isTTSPlaying: false,
                connection: null,
                ttsQueue: []
            };

            this.players.set(guildId, state);
        }
        return this.players.get(guildId);
    }

    /**
     * Play TTS audio with music ducking. Queues when TTS is already playing
     * so new messages do not interrupt the current one.
     */
    async playTTSWithDucking(guildId, connection, ttsStream) {
        const now = Date.now();
        const cooldownUntil = this.ttsCooldowns.get(guildId) || 0;
        if (now < cooldownUntil) {
            console.log('[AudioPlayer] TTS in cooldown, skipping.');
            return;
        }

        try {
            if (brain.isMuted(guildId)) {
                console.log('[AudioPlayer] 🤐 Bot is muted, skipping TTS');
                return;
            }
        } catch (e) { /* brain not loaded yet */ }

        const state = this.getGuildState(guildId);

        if (state.isTTSPlaying) {
            state.ttsQueue.push({ connection, ttsStream });
            console.log(`[AudioPlayer] TTS busy, queued (${state.ttsQueue.length} pending)`);
            return;
        }

        this._startTTS(guildId, state, connection, ttsStream);
    }

    _startTTS(guildId, state, connection, ttsStream) {
        state.connection = connection;

        if (!connection.state.subscription || connection.state.subscription.player !== state.musicPlayer) {
            connection.subscribe(state.musicPlayer);
        }

        console.log('[AudioPlayer] 🎚️ Ducking music for TTS (via mixer)');
        state.isTTSPlaying = true;

        const { spawn } = require('child_process');
        const ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg';
        const ffmpeg = spawn(ffmpegPath, [
            '-i', 'pipe:0',
            '-f', 's16le',
            '-ar', '48000',
            '-ac', '2',
            'pipe:1'
        ]);

        ttsStream.pipe(ffmpeg.stdin);
        state.mixer.setTTSStream(ffmpeg.stdout);

        const advanceQueue = () => {
            state.isTTSPlaying = false;
            const next = state.ttsQueue.shift();
            if (next) {
                this._startTTS(guildId, state, next.connection, next.ttsStream);
            }
        };

        ffmpeg.stdout.on('end', () => {
            if (state.mixer.tts.bytes === 0 && state.mixer.tts.chunks.length === 0) {
                advanceQueue();
            } else {
                state.mixer.once('ttsIdle', advanceQueue);
            }
        });

        ffmpeg.on('error', (err) => {
            console.error('[AudioPlayer] FFmpeg error:', err.message);
            brain.reportIssue('tts', err, 'error', { guildId });
            this.ttsCooldowns.set(guildId, Date.now() + 30000);
            state.mixer.clearTTS();
            advanceQueue();
        });
    }

    /**
     * Main play method - used for TTS from IPC
     */
    play(guildId, connection, audioStream, interrupt = true) {
        if (interrupt) {
            this.playTTSWithDucking(guildId, connection, audioStream);
        }
        // Non-interrupt music queueing is handled by music.js directly
    }
}

module.exports = new AudioPlayerManager();
