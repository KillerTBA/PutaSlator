/**
 * 🎰 Slot Engine — Weighted reel spin logic, house edge, near-miss system
 */

// Symbol definitions with weights (probability pool out of 1000)
// Emoji IDs are from the Discord dev server custom uploads
const SYMBOLS = [
    { id: 'lemon',      file: 'lemon.webp',      weight: 250, emoji: '<a:semon:1485405794513190983>' },
    { id: 'cherry',     file: 'cherry.webp',      weight: 220, emoji: '<a:scherry:1485405787659571261>' },
    { id: 'watermelon', file: 'watermelon.webp',  weight: 170, emoji: '<a:swatermelon:1485405796014751874>' },
    { id: 'cookie',     file: 'cookie.webp',      weight: 130, emoji: '<a:scookie:1485405790004187306>' },
    { id: 'grape',      file: 'grape.webp',       weight: 100, emoji: '<a:sgrape:1485405792617107546>' },
    { id: 'bell',       file: 'bell.webp',        weight: 60,  emoji: '<a:sbell:1485405786439159928>' },
    { id: 'bar',        file: 'bar.webp',         weight: 35,  emoji: '<a:sbar:1485405785117692034>' },
    { id: 'seven',      file: '7.webp',           weight: 25,  emoji: '<a:s7:1485405783502880901>' },
    { id: 'diamond',    file: 'diamon.webp',       weight: 10,  emoji: '<a:sdiamon:1485405791375589496>' },
];

// Custom win badge emoji
const WIN_EMOJI = '<a:swin:1485405797251940372>';

// Triple-match payouts (ordered lowest to highest)
const TRIPLE_PAYOUTS = {
    lemon:      { mult: 1.5,  name: 'Triple Lemon' },
    cherry:     { mult: 2,    name: 'Triple Cherry' },
    watermelon: { mult: 2.5,  name: 'Triple Watermelon' },
    cookie:     { mult: 3,    name: 'Triple Cookie' },
    grape:      { mult: 4,    name: 'Triple Grape' },
    bell:       { mult: 6,    name: 'Triple Bell' },
    bar:        { mult: 10,   name: 'TRIPLE BAR' },
    seven:      { mult: 25,   name: '🔥 LUCKY SEVENS 🔥' },
    diamond:    { mult: 50,   name: '💎 DIAMOND JACKPOT 💎' },
};

// Cherry is the only symbol with a 2-match payout
const TWO_CHERRY_MULT = 0.8;

// Near-miss high-value symbols (bell and above)
const HIGH_VALUE_IDS = ['bell', 'bar', 'seven', 'diamond'];

/**
 * Weighted random pick from the symbol pool
 * @param {Object} [weightOverrides] - optional { symbolId: newWeight } overrides
 * @returns {Object} picked symbol object
 */
function weightedPick(weightOverrides = null) {
    const pool = SYMBOLS.map(s => ({
        ...s,
        weight: weightOverrides?.[s.id] ?? s.weight
    }));
    const totalWeight = pool.reduce((sum, s) => sum + s.weight, 0);
    let roll = Math.random() * totalWeight;
    for (const sym of pool) {
        roll -= sym.weight;
        if (roll <= 0) return sym;
    }
    return pool[pool.length - 1];
}

/**
 * Generate streak-breaker weight overrides (shifts toward lower symbols)
 */
function getStreakBreakerWeights() {
    const overrides = {};
    for (const sym of SYMBOLS) {
        if (HIGH_VALUE_IDS.includes(sym.id)) {
            overrides[sym.id] = Math.max(1, Math.floor(sym.weight * 0.3));
        } else {
            overrides[sym.id] = Math.floor(sym.weight * 1.4);
        }
    }
    return overrides;
}

/**
 * Generate a near-miss result (two matching high-value in reels 1 & 2)
 */
function generateNearMiss() {
    const highSymbols = SYMBOLS.filter(s => HIGH_VALUE_IDS.includes(s.id));
    const matchSymbol = highSymbols[Math.floor(Math.random() * highSymbols.length)];

    // Reel 3 must be different
    let reel3;
    do {
        reel3 = weightedPick();
    } while (reel3.id === matchSymbol.id);

    return [matchSymbol, matchSymbol, reel3];
}

/**
 * Spin the reels and determine the outcome
 * @param {Object} options
 * @param {number} options.bet - bet amount
 * @param {number} options.winStreak - current win streak count
 * @param {number} options.lossStreak - current loss streak count
 * @param {boolean} options.isFirstPlay - whether this is the user's first play
 * @returns {Object} { reels: [sym, sym, sym], payout: { mult, name, winAmount }, isNearMiss, nearMissSymbol }
 */
function spin({ bet, winStreak = 0, lossStreak = 0, isFirstPlay = false }) {
    let reels;
    let forceNearMiss = false;

    // First play: 80% chance of small win (cherry or grape triple)
    if (isFirstPlay) {
        const roll = Math.random();
        if (roll < 0.45) {
            // Small triple win
            const sym = SYMBOLS.find(s => s.id === 'cherry');
            reels = [sym, sym, sym];
        } else if (roll < 0.80) {
            // Two-match win
            const sym = SYMBOLS.find(s => s.id === 'cherry');
            const other = SYMBOLS.find(s => s.id === 'lemon');
            reels = [sym, sym, other];
        } else {
            // Near miss
            reels = generateNearMiss();
            forceNearMiss = true;
        }
    } else {
        // Streak breaker: on 3+ win streak, shift weights toward lower symbols
        const overrides = winStreak >= 3 ? getStreakBreakerWeights() : null;

        reels = [
            weightedPick(overrides),
            weightedPick(overrides),
            weightedPick(overrides)
        ];

        // Near-miss system: 35% of losses get forced near-miss
        const isLoss = !(reels[0].id === reels[1].id && reels[1].id === reels[2].id) &&
                       !(reels[0].id === reels[1].id || reels[1].id === reels[2].id || reels[0].id === reels[2].id);

        if (isLoss && Math.random() < 0.35) {
            reels = generateNearMiss();
            forceNearMiss = true;
        }
    }

    // Determine payout
    const result = evaluateResult(reels, bet);
    result.isNearMiss = forceNearMiss;

    if (forceNearMiss && reels[0].id === reels[1].id) {
        const nearSym = reels[0];
        const potentialPayout = TRIPLE_PAYOUTS[nearSym.id];
        result.nearMissSymbol = nearSym;
        result.nearMissMult = potentialPayout ? potentialPayout.mult : 0;
    }

    return result;
}

/**
 * Evaluate the result of a spin
 */
function evaluateResult(reels, bet) {
    const [r1, r2, r3] = reels;

    // Triple match
    if (r1.id === r2.id && r2.id === r3.id) {
        const payout = TRIPLE_PAYOUTS[r1.id];
        let mult = payout.mult;

        // House edge: hidden multiplier on wins below 3x
        if (mult < 3) {
            mult *= 0.85 + Math.random() * 0.10; // 0.85-0.95
            mult = Math.round(mult * 100) / 100;
        }

        const winAmount = Math.floor(bet * mult);
        return {
            reels,
            isWin: true,
            isJackpot: r1.id === 'diamond',
            isBigWin: mult >= 10,
            mult,
            name: payout.name,
            winAmount,
            netGain: winAmount - bet
        };
    }

    // Two-match cherry check
    const cherryCount = reels.filter(r => r.id === 'cherry').length;
    if (cherryCount === 2) {
        const winAmount = Math.floor(bet * TWO_CHERRY_MULT);
        return {
            reels,
            isWin: true,
            isJackpot: false,
            isBigWin: false,
            mult: TWO_CHERRY_MULT,
            name: 'Two Cherries',
            winAmount,
            netGain: winAmount - bet
        };
    }

    // Loss
    return {
        reels,
        isWin: false,
        isJackpot: false,
        isBigWin: false,
        mult: 0,
        name: null,
        winAmount: 0,
        netGain: -bet
    };
}

/**
 * Generate random symbol sequences for spinning animation frames.
 * Returns an array of arrays, each containing 3 symbols for one frame.
 * The last frame is NOT included (that's the real result).
 */
function generateSpinFrames(frameCount = 12) {
    const frames = [];
    for (let i = 0; i < frameCount; i++) {
        frames.push([
            SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)],
            SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)],
            SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)]
        ]);
    }
    return frames;
}

module.exports = {
    SYMBOLS,
    TRIPLE_PAYOUTS,
    HIGH_VALUE_IDS,
    WIN_EMOJI,
    spin,
    evaluateResult,
    generateSpinFrames,
    weightedPick
};
