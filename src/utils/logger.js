const util = require('util');
const fs = require('fs');
const path = require('path');

function safeStringify(value) {
    if (typeof value === 'string') return value;
    if (value instanceof Error) return `${value.name || 'Error'}: ${value.message}`;
    try {
        return JSON.stringify(value);
    } catch {
        return String(value);
    }
}

function formatMessage(message, args) {
    if (!args || args.length === 0) return String(message || '');
    return util.format(message, ...args.map(safeStringify));
}

function sanitize(text) {
    if (!text) return '';
    return String(text)
        .replace(/AIza[0-9A-Za-z\-_]{33}/g, '[GEMINI_KEY]')
        .replace(/[A-Za-z0-9_-]{24,}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,}/g, '[DISCORD_TOKEN]')
        .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:fx/gi, '[DEEPL_KEY]');
}

const LOG_DIR = path.join(__dirname, '../../logs');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

let _currentLogDate = null;
let _logStream = null;

function getLogStream() {
    const today = new Date().toISOString().slice(0, 10);
    if (_currentLogDate !== today) {
        if (_logStream) { try { _logStream.end(); } catch {} }
        const file = path.join(LOG_DIR, `putaslator-${today}.log`);
        _logStream = fs.createWriteStream(file, { flags: 'a', encoding: 'utf8' });
        _currentLogDate = today;
    }
    return _logStream;
}

function emitConsole(level, tag, message) {
    const clean = sanitize(message);
    try {
        getLogStream().write(`[${new Date().toISOString()}] [${level.toUpperCase()}] [${tag}] ${clean}\n`);
    } catch { /* never crash over logging */ }
    const line = `[${tag}] ${clean}`;
    if (level === 'error') {
        process.stderr.write(`${line}\n`);
    } else {
        process.stdout.write(`${line}\n`);
    }
}

const info = (tag, message, ...args) => emitConsole('info', tag, formatMessage(message, args));
const debug = (tag, message, ...args) => emitConsole('debug', tag, formatMessage(message, args));
const warn = (tag, message, ...args) => emitConsole('warn', tag, formatMessage(message, args));
const error = (tag, message, ...args) => emitConsole('error', tag, formatMessage(message, args));

module.exports = {
    debug,
    info,
    warn,
    error,
    music: (message, ...args) => info('Music', message, ...args),
    tts: (message, ...args) => info('TTS', message, ...args),
    ai: (message, ...args) => info('AI', message, ...args),
    voice: (message, ...args) => info('Voice', message, ...args),
    cmd: (message, ...args) => info('Command', message, ...args),
    persistError: () => ({ accepted: false, reason: 'disabled' }),
    persistMetric: () => ({ accepted: false, reason: 'disabled' }),
    flush: () => {
        if (_logStream) {
            try { _logStream.end(); } catch {}
            _logStream = null;
            _currentLogDate = null;
        }
    },
    sanitize
};
