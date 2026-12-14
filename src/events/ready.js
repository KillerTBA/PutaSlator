const { Events, ActivityType } = require('discord.js');
const { restoreReminders } = require('../commands/remind');
const { restore247Mode } = require('../commands/247');
const voiceTracker = require('../utils/voiceTracker');
const brain = require('../core/brain');
const userMemoryStore = require('../utils/userMemoryStore');
const { voiceRewardsService, renderer, dailyService, economyService } = require('../economy');
const { restoreVoiceRecoverySnapshot } = require('../utils/voiceRecovery');

const BOT_SELF_ID = '1447015412259750079';
const DAILY_MS = 24 * 60 * 60 * 1000;

async function scheduleBotDaily() {
    try {
        const user = await economyService.getUser('global', BOT_SELF_ID);
        const lastClaim = user?.daily?.lastClaimAt ? Date.parse(user.daily.lastClaimAt) : null;
        const now = Date.now();
        const elapsed = lastClaim ? now - lastClaim : DAILY_MS;
        const delay = elapsed >= DAILY_MS ? 0 : DAILY_MS - elapsed;

        console.log(`[AutoDaily] Next bot daily claim in ${Math.round(delay / 60000)}m`);

        setTimeout(async function tick() {
            const result = await dailyService.claim('global', BOT_SELF_ID, Date.now());
            if (result.ok) {
                console.log(`[AutoDaily] Claimed! Streak: ${result.streak} | Reward: ${result.reward} | Balance: ${result.balance}`);
            } else {
                console.log(`[AutoDaily] Skipped (cooldown ${Math.round(result.msLeft / 60000)}m left)`);
            }
            setTimeout(tick, DAILY_MS);
        }, delay);
    } catch (err) {
        console.error('[AutoDaily] Scheduler error:', err.message);
    }
}

module.exports = {
	name: Events.ClientReady,
	once: true,
	async execute(client) {
		console.log(`Ready! Logged in as ${client.user.tag}`);

		client.user.setPresence({
			status: 'online',
			activities: [{
				name: 'El Rincon de Majo',
				type: ActivityType.Playing,
				details: 'Translating degenerates',
				state: 'Use /help',
				assets: {
					large_image: 'putaslator_presence',
					large_text: 'PutaSlator',
				}
			}]
		});
		brain.onReady(client);
		setInterval(() => brain.heartbeat('discord'), 30000).unref?.();

		// Restore persisted data
		console.log('[DataStore] Restoring persisted data...');

		// Restore reminders (re-schedule timers)
		restoreReminders(client);

		// Restore 24/7 mode (rejoin voice channels)
		await restore247Mode(client);

		// Restore normal voice sessions captured during restart.
		await restoreVoiceRecoverySnapshot(client);

		// Start voice time tracking for XP
		voiceTracker.startTracking(client);
		voiceRewardsService.start(client);

		// Pre-generate cached shop previews in background.
		if (typeof renderer.prewarmAllPreviews === 'function') renderer.prewarmAllPreviews().catch((error) => {
			console.error('[ShopPreview] Prewarm failed:', error.message);
		});

		// Bootstrap persistent user memory from logs in background.
		userMemoryStore.bootstrapFromLogs({
			maxFiles: parseInt(process.env.USER_MEMORY_BOOTSTRAP_MAX_FILES || '80', 10),
			maxLinesPerFile: parseInt(process.env.USER_MEMORY_BOOTSTRAP_MAX_LINES || '300000', 10)
		}).catch(error => {
			console.error('[UserMemory] Bootstrap failed:', error.message);
		});

		console.log('[DataStore] Restoration complete!');

		// Auto-claim daily for bot's own account to maintain streak
		scheduleBotDaily();

		// Send server count to Electron UI (if running as child process)
		if (process.send) {
			process.send({ type: 'server-count', count: client.guilds.cache.size });

			// Send guilds data for channel selector
			const guildsData = {};
			client.guilds.cache.forEach(guild => {
				const voiceChannels = guild.channels.cache
					.filter(c => c.type === 2) // Voice channels only
					.map(c => ({ id: c.id, name: c.name }));

				if (voiceChannels.length > 0) {
					guildsData[guild.id] = {
						name: guild.name,
						channels: voiceChannels
					};
				}
			});

			process.send({ type: 'guilds-data', data: guildsData });
			console.log(`[IPC] Sent guild data for ${Object.keys(guildsData).length} servers`);
		}
	},
};
