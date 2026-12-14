const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, '../../data/economy.json');
const LOCK_FILE = path.join(__dirname, '../../data/economy.lock');
const LOCK_RETRY_MS = 25;
const LOCK_MAX_ATTEMPTS = 120;
const STALE_LOCK_MS = 15000;

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function nowIso() {
    return new Date().toISOString();
}

function defaultState() {
    return {
        version: 1,
        users: {},
        updatedAt: nowIso()
    };
}

class EconomyRepository {
    constructor(filePath = DATA_FILE, lockPath = LOCK_FILE) {
        this.filePath = filePath;
        this.lockPath = lockPath;
        this.state = null;
        this.writeQueue = Promise.resolve();
    }

    async ensureLoaded() {
        if (this.state) return;
        await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true });
        if (!fs.existsSync(this.filePath)) {
            this.state = defaultState();
            await fs.promises.writeFile(this.filePath, JSON.stringify(this.state, null, 2), 'utf8');
            return;
        }

        try {
            const raw = await fs.promises.readFile(this.filePath, 'utf8');
            const parsed = JSON.parse(raw);
            this.state = parsed && typeof parsed === 'object' ? parsed : defaultState();
        } catch {
            this.state = defaultState();
        }
    }

    async acquireLock() {
        await fs.promises.mkdir(path.dirname(this.lockPath), { recursive: true });
        for (let attempt = 0; attempt < LOCK_MAX_ATTEMPTS; attempt++) {
            try {
                const fd = await fs.promises.open(this.lockPath, 'wx');
                return fd;
            } catch (error) {
                if (error?.code !== 'EEXIST') {
                    throw error;
                }
                try {
                    const stat = await fs.promises.stat(this.lockPath);
                    if (Date.now() - stat.mtimeMs > STALE_LOCK_MS) {
                        await fs.promises.unlink(this.lockPath);
                        continue;
                    }
                } catch (e) { }
                await sleep(LOCK_RETRY_MS);
            }
        }
        throw new Error('economy_lock_timeout');
    }

    async releaseLock(fd) {
        if (fd) {
            try { await fd.close(); } catch (e) { }
        }
        try { await fs.promises.unlink(this.lockPath); } catch (e) { }
    }

    async saveStateLocked() {
        this.state.updatedAt = nowIso();
        const tempPath = `${this.filePath}.tmp`;
        const serialized = JSON.stringify(this.state, null, 2);
        await fs.promises.writeFile(tempPath, serialized, 'utf8');
        await fs.promises.rename(tempPath, this.filePath);
    }

    async read(selector) {
        await this.ensureLoaded();
        return selector(this.state);
    }

    async write(mutator) {
        await this.ensureLoaded();
        let result;
        this.writeQueue = this.writeQueue.then(async () => {
            const lockFd = await this.acquireLock();
            try {
                result = await mutator(this.state);
                await this.saveStateLocked();
            } finally {
                await this.releaseLock(lockFd);
            }
        });
        await this.writeQueue;
        return result;
    }
}

module.exports = {
    EconomyRepository,
    defaultState
};
