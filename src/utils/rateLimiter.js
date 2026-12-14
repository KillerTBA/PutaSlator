/**
 * 🚦 Rate Limiter - Prevents API abuse
 * 
 * Simple per-user rate limiting to prevent spamming AI calls
 */

// Track last call time per user per feature
const rateLimits = new Map();

/**
 * Check if a user can make a call (and update their timestamp if allowed)
 * @param {string} userId - Discord user ID
 * @param {string} feature - Feature name (e.g., 'roast', 'musicAI', 'translate')
 * @param {number} cooldownMs - Cooldown in milliseconds (default: 3 seconds)
 * @returns {boolean|number} - true if allowed, or remaining ms if on cooldown
 */
function checkRateLimit(userId, feature, cooldownMs = 3000) {
    const key = `${userId}:${feature}`;
    const now = Date.now();
    const lastCall = rateLimits.get(key) || 0;
    const elapsed = now - lastCall;

    if (elapsed < cooldownMs) {
        return cooldownMs - elapsed; // Return remaining cooldown time
    }

    // Update timestamp and allow the call
    rateLimits.set(key, now);
    return true;
}

/**
 * Reset rate limit for a user/feature (e.g., after error)
 */
function resetRateLimit(userId, feature) {
    const key = `${userId}:${feature}`;
    rateLimits.delete(key);
}

/**
 * Clean up old entries (run periodically)
 */
function cleanupRateLimits(maxAgeMs = 60000) {
    const now = Date.now();
    for (const [key, timestamp] of rateLimits.entries()) {
        if (now - timestamp > maxAgeMs) {
            rateLimits.delete(key);
        }
    }
}

// Cleanup every minute
setInterval(() => cleanupRateLimits(), 60000);

module.exports = {
    checkRateLimit,
    resetRateLimit,
    cleanupRateLimits
};
