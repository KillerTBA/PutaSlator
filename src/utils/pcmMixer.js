const { Readable } = require('stream');

/**
 * V6 - Chunked PCM Mixer with Backpressure
 *
 * Fixes the V5.2 problems that caused glitchy audio on long songs:
 *   - Chunked buffer storage (array of Buffers + read offset) instead of one
 *     monolithic Buffer. Append and consume are O(1).
 *   - Backpressure: pauses the source stream when buffered PCM exceeds a high
 *     watermark (~10s) and resumes it below a low watermark (~3s). This stops
 *     ffmpeg/yt-dlp from dumping a whole song into RAM and forces the whole
 *     pipeline to pace itself to realtime playback.
 *   - Memory bounded to ~2 MB regardless of song length (previously grew
 *     unbounded and caused increasing per-frame latency = audio stutter).
 *
 * Public API unchanged: setMusicStream, setTTSStream, clearMusic, clearTTS,
 * padSilence, and the 'musicIdle' event all behave as before.
 */
class PCMMixer extends Readable {
    constructor(options = {}) {
        super();
        this.sampleRate = options.sampleRate || 48000;
        this.channels = options.channels || 2;
        this.bitDepth = options.bitDepth || 16;

        this.bytesPerSample = this.bitDepth / 8;
        this.blockAlign = this.channels * this.bytesPerSample;
        this.frameSize = (this.sampleRate * this.blockAlign) / 50; // 20ms

        const bytesPerSecond = this.sampleRate * this.blockAlign;
        const pauseSeconds = options.pauseSeconds || 10;
        const resumeSeconds = options.resumeSeconds || 3;

        this.music = {
            chunks: [],
            offset: 0,
            bytes: 0,
            paused: false,
            pauseAt: bytesPerSecond * pauseSeconds,
            resumeAt: bytesPerSecond * resumeSeconds,
        };
        this.tts = {
            chunks: [],
            offset: 0,
            bytes: 0,
            paused: false,
            pauseAt: bytesPerSecond * pauseSeconds,
            resumeAt: bytesPerSecond * resumeSeconds,
        };

        this.musicVolume = 0.50;
        this.ttsVolume = 1.0;
        this.duckingVolume = 0.15;
        this.ducking = false;

        this.currentMusicStream = null;
        this.currentTTSStream = null;

        console.log('[PCMMixer] Initialized (V6 chunked + backpressure)');
    }

    _resetState(state) {
        state.chunks = [];
        state.offset = 0;
        state.bytes = 0;
        state.paused = false;
    }

    _attachSource(stream, state, name) {
        stream.on('data', (chunk) => {
            state.chunks.push(chunk);
            state.bytes += chunk.length;
            if (!state.paused && state.bytes >= state.pauseAt) {
                state.paused = true;
                try { stream.pause(); } catch (e) { /* noop */ }
            }
        });
        stream.on('error', (err) => {
            console.error(`[PCMMixer] ${name} stream error:`, err);
        });
    }

    _consumeInto(state, destBuf, size) {
        // destBuf is zero-initialized (Buffer.alloc). Any underrun stays as silence.
        let written = 0;
        while (written < size && state.chunks.length > 0) {
            const head = state.chunks[0];
            const available = head.length - state.offset;
            const toCopy = Math.min(size - written, available);
            head.copy(destBuf, written, state.offset, state.offset + toCopy);
            written += toCopy;
            state.offset += toCopy;
            state.bytes -= toCopy;
            if (state.offset >= head.length) {
                state.chunks.shift();
                state.offset = 0;
            }
        }
        return written;
    }

    _maybeResume(stream, state) {
        if (state.paused && state.bytes <= state.resumeAt && stream) {
            state.paused = false;
            try { stream.resume(); } catch (e) { /* noop */ }
        }
    }

    setMusicStream(stream) {
        if (this.currentMusicStream) {
            this.currentMusicStream.removeAllListeners();
            if (typeof this.currentMusicStream.destroy === 'function') {
                try { this.currentMusicStream.destroy(); } catch (e) { /* noop */ }
            }
        }
        this.currentMusicStream = stream;
        this._resetState(this.music);
        console.log('[PCMMixer] Setting music stream');
        this._attachSource(stream, this.music, 'music');
    }

    setTTSStream(stream) {
        if (this.currentTTSStream) {
            this.currentTTSStream.removeAllListeners();
            if (typeof this.currentTTSStream.destroy === 'function') {
                try { this.currentTTSStream.destroy(); } catch (e) { /* noop */ }
            }
        }
        this.currentTTSStream = stream;
        this._resetState(this.tts);
        console.log('[PCMMixer] Setting TTS stream (Ducking enabled)');
        this.ducking = true;
        this._attachSource(stream, this.tts, 'tts');
    }

    clearTTS() {
        this.ducking = false;
        this._resetState(this.tts);
        if (this.currentTTSStream && typeof this.currentTTSStream.destroy === 'function') {
            try { this.currentTTSStream.destroy(); } catch (e) { /* noop */ }
        }
        console.log('[PCMMixer] TTS cleared manually');
    }

    clearMusic() {
        this._resetState(this.music);
        if (this.currentMusicStream && typeof this.currentMusicStream.destroy === 'function') {
            try { this.currentMusicStream.destroy(); } catch (e) { /* noop */ }
        }
        console.log('[PCMMixer] Music buffer cleared (Skip/Stop)');
        this.emit('musicIdle');
    }

    padSilence(frames) {
        const size = frames * this.blockAlign;
        this.push(Buffer.alloc(size));
    }

    _read(size) {
        const outputSize = this.frameSize;

        const hadMusicBefore = this.music.bytes > 0 || this.music.chunks.length > 0;
        const hadTTSBefore = this.tts.bytes > 0 || this.tts.chunks.length > 0;

        // Compute ducking BEFORE consuming so the current frame's music is scaled
        // correctly against whatever TTS is about to be mixed in.
        if (this.tts.bytes > 0 || this.tts.chunks.length > 0) {
            this.ducking = true;
        } else {
            this.ducking = false;
        }
        const currentMusicVol = this.ducking ? this.duckingVolume : this.musicVolume;

        // Assemble per-source frames (zero-padded on underrun = silence).
        const musicFrame = Buffer.alloc(outputSize);
        const ttsFrame = Buffer.alloc(outputSize);
        this._consumeInto(this.music, musicFrame, outputSize);
        this._consumeInto(this.tts, ttsFrame, outputSize);

        // Mix per-sample. Iterate by bytesPerSample (=2) instead of blockAlign
        // because each int16 sample is independent regardless of channel.
        const outBuffer = Buffer.alloc(outputSize);
        for (let i = 0; i < outputSize; i += this.bytesPerSample) {
            const m = musicFrame.readInt16LE(i) * currentMusicVol;
            const t = ttsFrame.readInt16LE(i) * this.ttsVolume;
            let mixed = m + t;
            if (mixed > 32767) mixed = 32767;
            else if (mixed < -32768) mixed = -32768;
            outBuffer.writeInt16LE(Math.floor(mixed), i);
        }

        // Release backpressure if buffers have drained enough.
        this._maybeResume(this.currentMusicStream, this.music);
        this._maybeResume(this.currentTTSStream, this.tts);

        // Emit musicIdle on the transition from "had data" to "empty" so music.js
        // can advance the queue.
        if (hadMusicBefore && this.music.bytes === 0 && this.music.chunks.length === 0) {
            this.emit('musicIdle');
        }

        // Emit ttsIdle on the transition from "had data" to "empty" so audioPlayerManager.js
        // can advance the TTS queue.
        if (hadTTSBefore && this.tts.bytes === 0 && this.tts.chunks.length === 0) {
            this.emit('ttsIdle');
        }

        this.push(outBuffer);
    }
}

module.exports = PCMMixer;
