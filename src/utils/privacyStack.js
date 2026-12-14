const crypto = require('crypto');
const path = require('path');

function normalizeStackLine(line) {
    const trimmed = String(line || '').trim();
    if (!trimmed) return null;

    const withoutAt = trimmed.startsWith('at ') ? trimmed.slice(3).trim() : trimmed;

    // Format: fn (path:line:col)
    const matchWithFn = withoutAt.match(/^(.*?) \((.*):(\d+):(\d+)\)$/);
    if (matchWithFn) {
        const fn = matchWithFn[1] || 'anonymous';
        const file = path.basename(matchWithFn[2] || 'unknown');
        const lineNo = matchWithFn[3] || '0';
        return `${file}:${lineNo}:${fn}`;
    }

    // Format: path:line:col
    const matchNoFn = withoutAt.match(/^(.*):(\d+):(\d+)$/);
    if (matchNoFn) {
        const file = path.basename(matchNoFn[1] || 'unknown');
        const lineNo = matchNoFn[2] || '0';
        return `${file}:${lineNo}:anonymous`;
    }

    // Keep a heavily reduced fallback without paths.
    return withoutAt.replace(/[A-Za-z]:\\[^ )]+/g, '[path]').replace(/\/[^ )]+/g, '[path]');
}

function extractNormalizedFrames(error, maxFrames = 5) {
    const stackText = String(error?.stack || '').trim();
    if (!stackText) return [];

    const rawLines = stackText.split(/\r?\n/).slice(1);
    const frames = [];
    for (const line of rawLines) {
        const normalized = normalizeStackLine(line);
        if (!normalized) continue;
        frames.push(normalized);
        if (frames.length >= maxFrames) break;
    }
    return frames;
}

function normalizeError(errorLike) {
    const error = errorLike instanceof Error
        ? errorLike
        : new Error(typeof errorLike === 'string' ? 'non_error_throw' : 'unknown_error');

    const frames = extractNormalizedFrames(error, 5);
    const frameTop = frames[0] || 'unknown:0:unknown';
    const stackHash = crypto
        .createHash('sha256')
        .update(frames.join('|') || frameTop)
        .digest('hex');

    const errCode = error && typeof error.code === 'string'
        ? error.code
        : error && typeof error.errno === 'string'
            ? error.errno
            : undefined;

    return {
        errorClass: error?.name || 'Error',
        errCode,
        frameTop,
        stackHash
    };
}

module.exports = {
    normalizeError,
    normalizeStackLine,
    extractNormalizedFrames
};
