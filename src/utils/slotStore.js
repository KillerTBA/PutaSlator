/**
 * 🎰 Slot Store — Jackpot pool, streak tracking, spin logs, free spin tracking
 * Uses createStore from dataStore.js for JSON persistence.
 */

const { createStore } = require('./dataStore');

// Persistent stores
const slotJackpot = createStore('slot-jackpot');
const slotStreaks = createStore('slot-streaks');
const slotLog = createStore('slot-log');
const slotPlayers = createStore('slot-players');

const JACKPOT_MIN = 5000;
const JACKPOT_FEED_RATE = 0.05; // 5% of losing bets feed the jackpot
const FREE_SPIN_BET = 100; // Value of a free spin

// ─── Jackpot Pool ───────────────────────────────────────────
function getJackpotPool() {
    return slotJackpot.getOrDefault('pool', JACKPOT_MIN);
}

function feedJackpot(lostAmount) {
    const feed = Math.floor(lostAmount * JACKPOT_FEED_RATE);
    if (feed <= 0) return;
    const current = getJackpotPool();
    slotJackpot.set('pool', current + feed);
}

function claimJackpot() {
    const pool = Math.max(getJackpotPool(), JACKPOT_MIN);
    slotJackpot.set('pool', JACKPOT_MIN);
    return pool;
}

// ─── Streak Tracking ────────────────────────────────────────
function getUserStreak(userId) {
    return slotStreaks.getOrDefault(userId, {
        wins: 0,
        losses: 0,
        totalWins: 0,
        totalLosses: 0,
        totalWagered: 0,
        totalWon: 0,
        biggestWin: 0
    });
}

function recordWin(userId, amount) {
    const streak = getUserStreak(userId);
    streak.wins += 1;
    streak.losses = 0;
    streak.totalWins += 1;
    streak.totalWon += amount;
    if (amount > streak.biggestWin) streak.biggestWin = amount;
    slotStreaks.set(userId, streak);
    return streak;
}

function recordLoss(userId, betAmount) {
    const streak = getUserStreak(userId);
    streak.losses += 1;
    streak.wins = 0;
    streak.totalLosses += 1;
    streak.totalWagered += betAmount;
    slotStreaks.set(userId, streak);
    feedJackpot(betAmount);
    return streak;
}

function recordWager(userId, amount) {
    const streak = getUserStreak(userId);
    streak.totalWagered += amount;
    slotStreaks.set(userId, streak);
}

// ─── Player State (first play, free spins) ──────────────────
function getPlayerState(userId) {
    return slotPlayers.getOrDefault(userId, {
        hasPlayed: false,
        lastFreeSpinDate: null,
        totalSpins: 0
    });
}

function markPlayed(userId) {
    const state = getPlayerState(userId);
    state.hasPlayed = true;
    state.totalSpins += 1;
    slotPlayers.set(userId, state);
}

function isFirstPlay(userId) {
    return !getPlayerState(userId).hasPlayed;
}

function canClaimFreeSpin(userId) {
    const state = getPlayerState(userId);
    if (!state.lastFreeSpinDate) return true;
    const today = new Date().toISOString().slice(0, 10);
    return state.lastFreeSpinDate !== today;
}

function claimFreeSpin(userId) {
    const state = getPlayerState(userId);
    state.lastFreeSpinDate = new Date().toISOString().slice(0, 10);
    state.totalSpins += 1;
    slotPlayers.set(userId, state);
}

// ─── Spin Log ───────────────────────────────────────────────
function logSpin(userId, bet, reelIds, payout) {
    const logs = slotLog.getOrDefault('spins', []);
    logs.push({
        userId,
        bet,
        reels: reelIds,
        payout,
        timestamp: Date.now()
    });
    // Keep last 500 spins
    if (logs.length > 500) logs.splice(0, logs.length - 500);
    slotLog.set('spins', logs);
}

function getTodayLeaderboard() {
    const logs = slotLog.getOrDefault('spins', []);
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayMs = todayStart.getTime();

    const winners = {};
    for (const entry of logs) {
        if (entry.timestamp < todayMs) continue;
        if (entry.payout <= 0) continue;
        if (!winners[entry.userId]) {
            winners[entry.userId] = { userId: entry.userId, totalWon: 0, spins: 0 };
        }
        winners[entry.userId].totalWon += entry.payout;
        winners[entry.userId].spins += 1;
    }

    return Object.values(winners)
        .sort((a, b) => b.totalWon - a.totalWon)
        .slice(0, 10);
}

module.exports = {
    getJackpotPool,
    feedJackpot,
    claimJackpot,
    getUserStreak,
    recordWin,
    recordLoss,
    recordWager,
    getPlayerState,
    markPlayed,
    isFirstPlay,
    canClaimFreeSpin,
    claimFreeSpin,
    logSpin,
    getTodayLeaderboard,
    FREE_SPIN_BET,
    JACKPOT_MIN
};
