/**
 * 🌐 Browser Manager
 * 
 * Centralized Puppeteer instance management to prevent memory leaks.
 * Handles automatic restarting after N pages and consistent launch args.
 */

const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');
const os = require('os');

let browserInstance = null;
let pageCount = 0;
let launchPromise = null; // Prevent concurrent launches
const MAX_PAGES_PER_BROWSER = 50;

const BROWSER_USER_DATA_DIR = path.join(os.homedir(), '.putaslator_browser_profile');

function cleanupOrphanedProfiles() {
    try {
        const tempDir = os.tmpdir();
        const entries = fs.readdirSync(tempDir);
        let cleaned = 0;
        for (const entry of entries) {
            if (entry.startsWith('puppeteer_dev_chrome_profile-')) {
                try {
                    fs.rmSync(path.join(tempDir, entry), { recursive: true, force: true });
                    cleaned++;
                } catch (e) { /* in use, skip */ }
            }
        }
        if (cleaned > 0) console.log(`[BrowserManager] Cleaned up ${cleaned} orphaned Puppeteer profile(s)`);
    } catch (e) {
        console.warn('[BrowserManager] Could not clean orphaned profiles:', e.message);
    }
}

cleanupOrphanedProfiles();

async function launchBrowser() {
    const maxRetries = 3;
    let lastError = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        console.log(`[BrowserManager] Launching browser (attempt ${attempt}/${maxRetries})...`);
        try {
            const instance = await puppeteer.launch({
                headless: true,
                userDataDir: BROWSER_USER_DATA_DIR,
                args: [
                    '--no-sandbox',
                    '--disable-setuid-sandbox',
                    '--disable-dev-shm-usage',
                    '--disable-gpu',
                    '--disable-extensions'
                ],
                timeout: 30000
            });
            pageCount = 0;
            console.log('[BrowserManager] Browser launched successfully');
            return instance;
        } catch (error) {
            lastError = error;
            console.error(`[BrowserManager] Launch failed (attempt ${attempt}):`, error.message);
            if (attempt < maxRetries) {
                const waitTime = attempt * 1000;
                console.log(`[BrowserManager] Retrying in ${waitTime}ms...`);
                await new Promise(r => setTimeout(r, waitTime));
            }
        }
    }

    console.error('[BrowserManager] All launch attempts failed');
    throw lastError;
}

async function getBrowser() {
    if (browserInstance && pageCount < MAX_PAGES_PER_BROWSER) {
        return browserInstance;
    }

    // If already launching, wait for that instead of launching again
    if (launchPromise) {
        await launchPromise;
        return browserInstance;
    }

    // Recycle if needed
    if (browserInstance) {
        console.log('[BrowserManager] Recycling browser instance (Page limit reached)');
        try { await browserInstance.close(); } catch (e) { }
        browserInstance = null;
    }

    // Single launch, all concurrent callers wait on this one promise
    launchPromise = launchBrowser().then(instance => {
        browserInstance = instance;
        launchPromise = null;
        return instance;
    }).catch(err => {
        launchPromise = null;
        throw err;
    });

    return launchPromise;
}

async function getNewPage() {
    const browser = await getBrowser();
    pageCount++;
    return browser.newPage();
}

async function closeBrowser() {
    if (browserInstance) {
        console.log('[BrowserManager] Shutting down browser...');
        await browserInstance.close();
        browserInstance = null;
    }
}

module.exports = {
    getBrowser,
    getNewPage,
    closeBrowser
};
