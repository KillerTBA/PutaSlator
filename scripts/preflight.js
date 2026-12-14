const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const failures = [];
const warnings = [];

function ok(message) {
    console.log(`OK: ${message}`);
}

function warn(message) {
    warnings.push(message);
    console.warn(`WARN: ${message}`);
}

function fail(message) {
    failures.push(message);
    console.error(`FAIL: ${message}`);
}

function exists(p) {
    try {
        return fs.existsSync(p);
    } catch {
        return false;
    }
}

function isReadable(p) {
    try {
        fs.accessSync(p, fs.constants.R_OK);
        return true;
    } catch {
        return false;
    }
}

function isWritable(p) {
    try {
        fs.accessSync(p, fs.constants.W_OK);
        return true;
    } catch {
        return false;
    }
}

function commandExists(cmd) {
    const isWin = process.platform === 'win32';
    const checker = isWin ? 'where' : 'which';
    const result = spawnSync(checker, [cmd], { stdio: 'ignore' });
    return result.status === 0;
}

function checkEnv(name, { required = false } = {}) {
    const value = process.env[name];
    if (value && value.trim().length > 0) {
        ok(`${name} set`);
    } else if (required) {
        fail(`${name} is missing`);
    } else {
        warn(`${name} is missing`);
    }
}

function checkNodeVersion(minMajor) {
    const major = parseInt(process.versions.node.split('.')[0], 10);
    if (Number.isNaN(major) || major < minMajor) {
        fail(`Node.js ${minMajor}+ required (current: ${process.versions.node})`);
    } else {
        ok(`Node.js ${process.versions.node}`);
    }
}

function checkFile(p, label) {
    if (!exists(p)) {
        fail(`${label} missing: ${p}`);
        return;
    }
    if (!isReadable(p)) {
        fail(`${label} not readable: ${p}`);
        return;
    }
    ok(`${label} ok`);
}

function checkDir(p, label, mustWrite = false) {
    if (!exists(p)) {
        warn(`${label} missing: ${p}`);
        return;
    }
    if (!isReadable(p)) {
        fail(`${label} not readable: ${p}`);
        return;
    }
    if (mustWrite && !isWritable(p)) {
        fail(`${label} not writable: ${p}`);
        return;
    }
    ok(`${label} ok`);
}

function loadDotEnv() {
    const envPath = path.join(root, '.env');
    if (exists(envPath)) {
        try {
            require('dotenv').config({ path: envPath });
            ok('.env loaded');
        } catch (e) {
            warn(`Failed to load .env: ${e.message}`);
        }
    } else {
        warn('.env not found (using process env only)');
    }
}

function checkFFmpeg() {
    const candidates = [];
    const envPath = process.env.FFMPEG_PATH;
    if (envPath) candidates.push(envPath);

    const rootExe = path.join(root, 'ffmpeg.exe');
    if (exists(rootExe)) candidates.push(rootExe);

    const ffmpegStatic = path.join(root, 'node_modules', 'ffmpeg-static', 'ffmpeg.exe');
    if (exists(ffmpegStatic)) candidates.push(ffmpegStatic);

    const hasPath = candidates.some(p => exists(p));
    if (hasPath || commandExists('ffmpeg')) {
        ok('ffmpeg available');
    } else {
        fail('ffmpeg not found (set FFMPEG_PATH or install ffmpeg)');
    }
}

function checkYtDlp() {
    if (process.platform === 'win32') {
        const ytdlpExe = path.join(root, 'yt-dlp.exe');
        if (exists(ytdlpExe)) {
            ok('yt-dlp.exe found');
        } else {
            warn('yt-dlp.exe missing (music playback will fail)');
        }
    } else if (commandExists('yt-dlp')) {
        ok('yt-dlp found');
    } else {
        warn('yt-dlp not found (music playback will fail)');
    }
}

function checkConfig() {
    try {
        const config = require(path.join(root, 'src', 'config.js'));
        if (!config?.music?.maxDurationMinutes || config.music.maxDurationMinutes <= 0) {
            fail('config.music.maxDurationMinutes must be > 0');
        } else {
            ok('config.music.maxDurationMinutes');
        }
    } catch (e) {
        fail(`Failed to load config: ${e.message}`);
    }
}

function main() {
    console.log('--- Preflight Check ---');

    loadDotEnv();
    checkNodeVersion(18);

    checkEnv('DISCORD_TOKEN', { required: true });
    checkEnv('FREELLMAPI_URL');
    checkEnv('FREELLMAPI_KEY');
    checkEnv('DEEPL_API_KEY');
    checkEnv('STT_URL');

    checkDir(path.join(root, 'node_modules'), 'node_modules');
    checkDir(path.join(root, 'data'), 'data', true);

    checkFFmpeg();
    checkYtDlp();
    checkConfig();

    console.log('--- Preflight Summary ---');
    if (warnings.length > 0) {
        console.warn(`Warnings: ${warnings.length}`);
    } else {
        console.log('Warnings: 0');
    }
    if (failures.length > 0) {
        console.error(`Failures: ${failures.length}`);
        process.exit(1);
    }
    console.log('All critical checks passed.');
}

main();
