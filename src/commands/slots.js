/**
 * 🎰 /slots Command — Animated Slot Machine with Economy Integration
 *
 * Uses Discord message edits to animate a 3x3 emoji grid.
 * Reels spin by rapidly editing the message with random symbols,
 * then lock one column at a time (left → right) before revealing the result.
 *
 * Subcommands:
 *   /slots spin [bet]     - Main spin with animation
 *   /slots daily          - Free spin (once per day)
 *   /slots balance        - Win/loss stats
 *   /slots leaderboard    - Top 10 winners today
 *   /slots paytable       - Symbol multiplier reference
 */

const {
    SlashCommandBuilder, EmbedBuilder, ActionRowBuilder,
    ButtonBuilder, ButtonStyle, Collection
} = require('discord.js');
const { economyService } = require('../economy');
const slotEngine = require('../utils/slotEngine');
const slotStore = require('../utils/slotStore');

// ─── Cooldown tracking ──────────────────────────────────────
const cooldowns = new Collection();
const COOLDOWN_MS = 3000;
const MIN_BET = 1;
const MAX_BET = 10000;
const SPIN_FRAMES = 6;         // Number of "spinning" edits
const FRAME_DELAY_MS = 350;    // Delay between each edit

// ─── Personality Messages ───────────────────────────────────
const loseMessages = [
    "The house always wins. 😈 Try again, champ.",
    "Your coins just evaporated. Poof. 💨",
    "That's rough. The casino sends its regards. 🎩",
    "RIP your coins. The dealer is smiling. 😏",
    "The slots have spoken, and they said NO.",
    "Another sacrifice to the casino gods. ⚰️",
    "Maybe gambling isn't your thing... just kidding, spin again. 🎰",
    "The house feasts on your misfortune. 🍽️"
];

const nearMissMessages = [
    "SO CLOSE! Two {symbol}s! One away from {mult}x payout...",
    "Almost! Two {symbol}s lined up — the third chickened out.",
    "AGONIZING! Two {symbol}s and then... nothing. Cruel.",
    "Two {symbol}s?! One more and you'd be rich. Spin again? 👀"
];

const winMessages = [
    "WHAT?! How did you do that?! 🎉",
    "The dealer is sweating. You actually won. 💦",
    "Don't get used to it. But congrats... for now. 🎊",
    "Take your coins before we change our minds. 😤",
    "You're making the house nervous. Good. 💰"
];

const bigWinMessages = [
    "HOLY SHIT! The bank is shaking! 🏦💥",
    "THIS IS INSANE! Someone call security! 🚨",
    "The casino manager is crying. 😭",
    "LEGENDARY WIN! You absolute madlad! 🔥🔥🔥"
];

const jackpotMessages = [
    "IMPOSSIBLE. THE BANK HAS BEEN ROBBED. 💎💎💎",
    "JACKPOT! SOMEONE STOP THIS PERSON! 🚨🚨🚨",
    "THE DIAMOND GODS HAVE CHOSEN YOU! 💎👑💎"
];

const streakWinMessages = [
    "🔥 {count} wins in a row!",
    "🔥 {count}-win streak! DON'T STOP NOW!",
    "🔥 {count} consecutive wins! ON FIRE!"
];

const streakLossMessages = [
    "💀 {count} losses in a row...",
    "💀 {count}L streak. One more to turn it around...",
    "💀 {count} straight losses. Big wins happen after big losses... probably."
];

const brokeMessages = [
    "Your wallet is crying. Go earn more coins first. 💸",
    "Broke already? Try `/daily`. We'll be here. Waiting. 😈",
    "Empty pockets. The slots don't accept IOUs. 🚫"
];

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

// ─── 3x3 Grid Builder ──────────────────────────────────────

/**
 * Build the 3x3 slot grid display string.
 * Each column is a reel. The middle row is the payline.
 * @param {Object[][]} grid - 3x3 array: grid[row][col], each a symbol object
 * @param {Object} opts - { phase: 'spinning'|'result', isWin }
 */
function buildGrid(grid, opts = {}) {
    const { phase = 'spinning', isWin = false } = opts;

    const rows = grid.map((row, ri) => {
        const cells = row.map(sym => sym.emoji).join(' : ');
        const marker = ri === 1 ? '  **<**' : '';
        return cells + marker;
    });

    const divider = '`─────────────────`';
    const header = phase === 'spinning'
        ? '`[ 🎰  S P I N N I N G  🎰 ]`'
        : isWin
            ? '`[ 🎰  W I N N E R !  🎰 ]`'
            : '`[ 🎰  S L O T S  🎰 ]`';

    return [
        header,
        divider,
        rows[0],
        rows[1],
        rows[2],
        divider
    ].join('\n');
}

/**
 * Generate a random 3x3 grid of symbols (for spinning frames).
 * Each column has 3 symbols, all random.
 */
function randomGrid() {
    return [
        [slotEngine.weightedPick(), slotEngine.weightedPick(), slotEngine.weightedPick()],
        [slotEngine.weightedPick(), slotEngine.weightedPick(), slotEngine.weightedPick()],
        [slotEngine.weightedPick(), slotEngine.weightedPick(), slotEngine.weightedPick()]
    ];
}

/**
 * Build the final 3x3 grid with the result reels on the middle row (payline).
 * Top and bottom rows are random "above/below" symbols.
 */
function buildResultGrid(finalReels) {
    return [
        [slotEngine.weightedPick(), slotEngine.weightedPick(), slotEngine.weightedPick()],
        finalReels, // middle row = payline
        [slotEngine.weightedPick(), slotEngine.weightedPick(), slotEngine.weightedPick()]
    ];
}

/**
 * Build a partially-locked grid for the locking animation.
 * Locked columns keep their final symbols; unlocked columns are random.
 * @param {Object[]} finalReels - the 3 final payline symbols
 * @param {number} lockedCount - how many reels (from left) are locked (0-3)
 */
function buildPartialGrid(finalReels, lockedCount) {
    const grid = [[], [], []]; // 3 rows

    for (let col = 0; col < 3; col++) {
        if (col < lockedCount) {
            // Locked: use final symbol for payline, random above/below
            grid[0][col] = slotEngine.weightedPick();
            grid[1][col] = finalReels[col];
            grid[2][col] = slotEngine.weightedPick();
        } else {
            // Still spinning: all random
            grid[0][col] = slotEngine.weightedPick();
            grid[1][col] = slotEngine.weightedPick();
            grid[2][col] = slotEngine.weightedPick();
        }
    }

    return grid;
}

// ─── Main Command ───────────────────────────────────────────
module.exports = {
    data: new SlashCommandBuilder()
        .setName('slots')
        .setDescription('🎰 Pull the slot machine lever!')
        .addSubcommand(sub => sub
            .setName('spin')
            .setDescription('🎰 Spin the slot machine!')
            .addIntegerOption(opt => opt
                .setName('bet')
                .setDescription(`Bet amount (${MIN_BET}-${MAX_BET} credits)`)
                .setMinValue(MIN_BET)
                .setMaxValue(MAX_BET)))
        .addSubcommand(sub => sub
            .setName('daily')
            .setDescription('🎁 Claim your daily free spin'))
        .addSubcommand(sub => sub
            .setName('balance')
            .setDescription('📊 View your slot machine stats'))
        .addSubcommand(sub => sub
            .setName('leaderboard')
            .setDescription('🏆 Top slot winners today'))
        .addSubcommand(sub => sub
            .setName('paytable')
            .setDescription('📜 View symbol payouts')),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        switch (sub) {
            case 'spin': return handleSpin(interaction, false);
            case 'daily': return handleDaily(interaction);
            case 'balance': return handleBalance(interaction);
            case 'leaderboard': return handleLeaderboard(interaction);
            case 'paytable': return handlePaytable(interaction);
        }
    }
};

// ─── Spin Handler ───────────────────────────────────────────
async function handleSpin(interaction, isFreeSpin = false, forcedBet = null) {
    const userId = interaction.user.id;

    // Cooldown check
    const now = Date.now();
    const lastSpin = cooldowns.get(userId);
    if (lastSpin && now - lastSpin < COOLDOWN_MS) {
        const remaining = Math.ceil((COOLDOWN_MS - (now - lastSpin)) / 1000);
        const msg = `⏳ Slow down! Wait ${remaining}s before spinning again.`;
        if (interaction.deferred || interaction.replied) {
            return interaction.followUp({ content: msg, ephemeral: true });
        }
        return interaction.reply({ content: msg, ephemeral: true });
    }
    cooldowns.set(userId, now);

    // Determine bet
    const requestedBet = forcedBet || interaction.options?.getInteger?.('bet') || 100;
    const effectiveBet = isFreeSpin ? slotStore.FREE_SPIN_BET : requestedBet;

    // Balance check (skip for free spins)
    if (!isFreeSpin) {
        const balance = await economyService.getBalance(interaction.guildId, userId);
        if (balance < effectiveBet) {
            const embed = new EmbedBuilder()
                .setColor('#ef4444')
                .setTitle('🚫 Insufficient Funds')
                .setDescription(pick(brokeMessages))
                .addFields({ name: 'Your Balance', value: `🪙 ${balance.toLocaleString()}`, inline: true });
            if (interaction.deferred || interaction.replied) {
                return interaction.editReply({ embeds: [embed], components: [] });
            }
            return interaction.reply({ embeds: [embed] });
        }

        // Deduct bet
        await economyService.spendCredits(interaction.guildId, userId, effectiveBet);
    }

    // First play check
    const isFirst = slotStore.isFirstPlay(userId);
    if (isFirst) slotStore.markPlayed(userId);

    // Get streak
    const streak = slotStore.getUserStreak(userId);

    // Compute final result
    const result = slotEngine.spin({
        bet: effectiveBet,
        winStreak: streak.wins,
        lossStreak: streak.losses,
        isFirstPlay: isFirst
    });

    // ─── Animation: send initial spinning frame, then edit ───
    const spinGrid = randomGrid();
    const spinContent = buildGrid(spinGrid, { phase: 'spinning' });
    const spinEmbed = new EmbedBuilder()
        .setColor('#6b21a8')
        .setDescription(spinContent)
        .setFooter({ text: `${interaction.user.username} is spinning... | Bet: ${effectiveBet.toLocaleString()}` });

    try {
        if (interaction.deferred) {
            await interaction.editReply({ embeds: [spinEmbed], components: [] });
        } else {
            await interaction.reply({ embeds: [spinEmbed] });
        }
    } catch (err) {
        console.error('[Slots] Initial reply error:', err);
        return;
    }

    // Animate: random spinning frames
    for (let f = 0; f < SPIN_FRAMES; f++) {
        await sleep(FRAME_DELAY_MS);

        // Progressively lock reels: after 60% of frames start locking
        let grid;
        const lockPhase = f - Math.floor(SPIN_FRAMES * 0.5);
        if (lockPhase >= 2) {
            grid = buildPartialGrid(result.reels, 2);
        } else if (lockPhase >= 1) {
            grid = buildPartialGrid(result.reels, 1);
        } else {
            grid = randomGrid();
        }

        const frameContent = buildGrid(grid, { phase: 'spinning' });
        const frameEmbed = new EmbedBuilder()
            .setColor('#6b21a8')
            .setDescription(frameContent)
            .setFooter({ text: `${interaction.user.username} is spinning... | Bet: ${effectiveBet.toLocaleString()}` });

        try {
            await interaction.editReply({ embeds: [frameEmbed], components: [] });
        } catch (e) { /* message deleted, bail */ return; }
    }

    // Final lock: all 3 reels
    await sleep(FRAME_DELAY_MS);

    // ─── Process result ─────────────────────────────────────
    let newBalance;
    if (result.isWin) {
        let winAmount = result.winAmount;

        if (result.isJackpot) {
            const jackpotBonus = slotStore.claimJackpot();
            winAmount += jackpotBonus;
            result.winAmount = winAmount;
            result.jackpotBonus = jackpotBonus;
        }

        winAmount = Math.min(winAmount, 50000);
        result.winAmount = winAmount;

        const addResult = await economyService.addCredits(interaction.guildId, userId, winAmount);
        newBalance = addResult.balance;
        slotStore.recordWin(userId, winAmount);
    } else {
        if (!isFreeSpin) {
            slotStore.recordLoss(userId, effectiveBet);
        }
        newBalance = await economyService.getBalance(interaction.guildId, userId);
    }

    slotStore.logSpin(userId, effectiveBet, result.reels.map(r => r.id), result.winAmount);
    const updatedStreak = slotStore.getUserStreak(userId);

    // ─── Final result display ───────────────────────────────
    const finalGrid = buildResultGrid(result.reels);
    const gridDisplay = buildGrid(finalGrid, { phase: 'result', isWin: result.isWin });

    // Result line
    let resultLine;
    const diamondEmoji = slotEngine.SYMBOLS.find(s => s.id === 'diamond').emoji;
    if (result.isJackpot) {
        resultLine = `| ::: ${diamondEmoji} J A C K P O T ${diamondEmoji} ::: |`;
    } else if (result.isWin) {
        resultLine = `| ::: ${slotEngine.WIN_EMOJI} W I N ${slotEngine.WIN_EMOJI} ::: |`;
    } else {
        resultLine = '`| ::: L O S T ::: |`';
    }

    // Flavor text
    let flavor;
    if (result.isJackpot) {
        flavor = pick(jackpotMessages);
        if (result.jackpotBonus) flavor += `\nJackpot Bonus: **+🪙 ${result.jackpotBonus.toLocaleString()}**`;
    } else if (result.isBigWin) {
        flavor = pick(bigWinMessages);
    } else if (result.isWin) {
        flavor = pick(winMessages);
    } else if (result.isNearMiss && result.nearMissSymbol) {
        flavor = pick(nearMissMessages)
            .replace('{symbol}', result.nearMissSymbol.emoji)
            .replace('{mult}', result.nearMissMult);
    } else {
        flavor = pick(loseMessages);
    }

    // Streak flavor
    if (updatedStreak.wins >= 2) {
        flavor += '\n' + pick(streakWinMessages).replace('{count}', updatedStreak.wins);
    } else if (updatedStreak.losses >= 3) {
        flavor += '\n' + pick(streakLossMessages).replace('{count}', updatedStreak.losses);
    }

    if (isFirst) flavor = "The house is feeling generous... this once. 😈\n\n" + flavor;
    if (isFreeSpin) flavor = "🎁 **FREE SPIN!**\n\n" + flavor;

    // Summary line
    const summaryLine = result.isWin
        ? `**${interaction.user.username}** bet **${effectiveBet.toLocaleString()}** credit(s) and won **${result.winAmount.toLocaleString()}**! (${result.mult}x)`
        : `**${interaction.user.username}** used **${effectiveBet.toLocaleString()}** credit(s) and lost everything.`;

    const fullDescription = [
        gridDisplay,
        resultLine,
        '',
        flavor,
        '',
        summaryLine
    ].join('\n');

    const color = result.isJackpot ? '#ffd700' : result.isBigWin ? '#22c55e' : result.isWin ? '#4ade80' : '#5865F2';

    const resultEmbed = new EmbedBuilder()
        .setColor(color)
        .setDescription(fullDescription)
        .addFields(
            { name: '🏦 Balance', value: `🪙 ${newBalance.toLocaleString()}`, inline: true },
            { name: result.isWin ? '💰 Net' : '💸 Lost', value: result.isWin ? `+${(result.winAmount - effectiveBet).toLocaleString()}` : `-${effectiveBet.toLocaleString()}`, inline: true },
            { name: '🎰 Streak', value: updatedStreak.wins > 0 ? `🔥 ${updatedStreak.wins}W` : updatedStreak.losses > 0 ? `💀 ${updatedStreak.losses}L` : '—', inline: true }
        )
        .setFooter({ text: `Jackpot Pool: 🪙 ${slotStore.getJackpotPool().toLocaleString()} | PutaSlator Casino` });

    // Buttons
    const buttons = buildButtons(effectiveBet, result.isWin);

    try {
        await interaction.editReply({ embeds: [resultEmbed], components: [buttons] });
    } catch (e) {
        console.error('[Slots] Final edit error:', e);
    }

    // Button collector
    setupButtonCollector(interaction, effectiveBet, userId);
}

// ─── Daily Free Spin ────────────────────────────────────────
async function handleDaily(interaction) {
    const userId = interaction.user.id;

    if (!slotStore.canClaimFreeSpin(userId)) {
        const embed = new EmbedBuilder()
            .setColor('#6b21a8')
            .setTitle('🎰 Daily Free Spin')
            .setDescription("You already used your free spin today! Come back tomorrow. 😈")
            .setFooter({ text: 'Resets at midnight' });
        return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    slotStore.claimFreeSpin(userId);
    await handleSpin(interaction, true, slotStore.FREE_SPIN_BET);
}

// ─── Balance / Stats ────────────────────────────────────────
async function handleBalance(interaction) {
    const userId = interaction.user.id;
    const balance = await economyService.getBalance(interaction.guildId, userId);
    const streak = slotStore.getUserStreak(userId);
    const playerState = slotStore.getPlayerState(userId);

    const winRate = (streak.totalWins + streak.totalLosses) > 0
        ? ((streak.totalWins / (streak.totalWins + streak.totalLosses)) * 100).toFixed(1)
        : '0.0';

    const embed = new EmbedBuilder()
        .setColor('#6b21a8')
        .setTitle('📊 Slot Machine Stats')
        .setDescription(`Stats for **${interaction.user.username}**`)
        .addFields(
            { name: '🪙 Balance', value: balance.toLocaleString(), inline: true },
            { name: '🎰 Total Spins', value: playerState.totalSpins.toLocaleString(), inline: true },
            { name: '📈 Win Rate', value: `${winRate}%`, inline: true },
            { name: '✅ Wins', value: streak.totalWins.toLocaleString(), inline: true },
            { name: '❌ Losses', value: streak.totalLosses.toLocaleString(), inline: true },
            { name: '💰 Total Won', value: `🪙 ${streak.totalWon.toLocaleString()}`, inline: true },
            { name: '🏆 Biggest Win', value: `🪙 ${streak.biggestWin.toLocaleString()}`, inline: true },
            { name: '🔥 Streak', value: streak.wins > 0 ? `${streak.wins}W` : streak.losses > 0 ? `${streak.losses}L` : '—', inline: true },
            { name: '🎁 Free Spin', value: slotStore.canClaimFreeSpin(userId) ? '✅ Available' : '❌ Used', inline: true }
        )
        .setFooter({ text: `Jackpot Pool: 🪙 ${slotStore.getJackpotPool().toLocaleString()} | PutaSlator Casino` });

    if (interaction.deferred || interaction.replied) {
        return interaction.editReply({ embeds: [embed], components: [] });
    }
    await interaction.reply({ embeds: [embed] });
}

// ─── Leaderboard ────────────────────────────────────────────
async function handleLeaderboard(interaction) {
    const leaders = slotStore.getTodayLeaderboard();

    let leaderText = '';
    if (leaders.length === 0) {
        leaderText = 'No winners today yet. Be the first! 🎰';
    } else {
        leaderText = leaders.map((entry, i) => {
            const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `**${i + 1}.**`;
            return `${medal} <@${entry.userId}> — 🪙 ${entry.totalWon.toLocaleString()} (${entry.spins} spins)`;
        }).join('\n');
    }

    const embed = new EmbedBuilder()
        .setColor('#ffd700')
        .setTitle('🏆 Slot Machine Leaderboard — Today')
        .setDescription(leaderText)
        .setFooter({ text: `Jackpot Pool: 🪙 ${slotStore.getJackpotPool().toLocaleString()} | Resets daily` });

    await interaction.reply({ embeds: [embed] });
}

// ─── Paytable ───────────────────────────────────────────────
async function handlePaytable(interaction) {
    const rows = slotEngine.SYMBOLS.map(sym => {
        const payout = slotEngine.TRIPLE_PAYOUTS[sym.id];
        const mult = payout ? payout.mult + 'x' : '—';
        const rarity = sym.weight >= 200 ? 'Common' : sym.weight >= 100 ? 'Uncommon' : sym.weight >= 30 ? 'Rare' : 'Ultra Rare';
        return `${sym.emoji} **${capitalize(sym.id)}** — 3x: **${mult}** *(${rarity})*`;
    }).join('\n');

    const embed = new EmbedBuilder()
        .setColor('#ffd700')
        .setTitle('📜 Slot Machine Paytable')
        .setDescription(rows)
        .addFields(
            { name: '🍒 Special', value: 'Two Cherries = **0.8x**', inline: false },
            { name: '💎 Jackpot', value: `Triple Diamond wins the Jackpot Pool (🪙 ${slotStore.getJackpotPool().toLocaleString()})`, inline: false },
            { name: '💰 Bets', value: `${MIN_BET} – ${MAX_BET} credits`, inline: false }
        )
        .setFooter({ text: 'The house always wins. Usually. 😈' });

    await interaction.reply({ embeds: [embed] });
}

// ─── Buttons ────────────────────────────────────────────────
function buildButtons(bet, isWin) {
    const row = new ActionRowBuilder();

    row.addComponents(
        new ButtonBuilder()
            .setCustomId(`slots_spin_${bet}`)
            .setLabel(`🎰 Spin Again (${bet})`)
            .setStyle(ButtonStyle.Primary)
    );

    if (!isWin) {
        row.addComponents(
            new ButtonBuilder()
                .setCustomId(`slots_revenge_${bet}`)
                .setLabel(`🔥 Revenge (${bet})`)
                .setStyle(ButtonStyle.Danger)
        );
    }

    row.addComponents(
        new ButtonBuilder()
            .setCustomId('slots_stats')
            .setLabel('📊')
            .setStyle(ButtonStyle.Secondary)
    );

    return row;
}

// ─── Button Collector ───────────────────────────────────────
function setupButtonCollector(interaction, bet, userId) {
    const filter = i => i.user.id === userId && i.customId.startsWith('slots_');
    const collector = interaction.channel?.createMessageComponentCollector({
        filter,
        time: 30000,
        max: 1
    });

    if (!collector) return;

    collector.on('collect', async (btn) => {
        try {
            if (btn.customId === 'slots_stats') {
                await btn.deferReply({ ephemeral: true });
                return handleBalance(btn);
            }

            const parts = btn.customId.split('_');
            const btnBet = parseInt(parts[2]) || bet;

            await btn.deferUpdate();
            await handleSpin(btn, false, btnBet);
        } catch (err) {
            console.error('[Slots] Button error:', err);
        }
    });

    collector.on('end', async (collected) => {
        if (collected.size === 0) {
            try {
                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId('slots_expired')
                        .setLabel('🎰 Expired')
                        .setStyle(ButtonStyle.Secondary)
                        .setDisabled(true)
                );
                await interaction.editReply({ components: [row] });
            } catch (e) { }
        }
    });
}

// ─── Helpers ────────────────────────────────────────────────
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
