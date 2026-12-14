/**
 * 🎵 AI Music Search Helper - Connected to Brain
 */

const brain = require('../core/brain');
const logger = require('./logger');

/**
 * Check if query is natural language
 */
function isNaturalLanguageQuery(query) {
    const patterns = [
        /something\s+(chill|relaxing|happy|sad|upbeat)/i,
        /play\s+(some|a|any)\s+\w+/i,
        /music\s+(for|to)\s+\w+/i,
        /\w+\s+vibes?$/i,
        /^(chill|relax|party|workout|study)/i
    ];
    return patterns.some(p => p.test(query));
}

/**
 * Convert natural language to song search
 */
async function processNaturalQuery(query) {
    if (!brain.ai.model) return { processed: false, query };

    try {
        const prompt = `Convert this music request to a specific MODERN song name + artist.
Request: "${query}"
IMPORTANT: Pick songs from 2024-2026 that are popular right now. NO old songs from 90s/2000s.
Example: "something chill" → "Espresso Sabrina Carpenter"
Example: "party vibes" → "APT Rose Blackpink Bruno Mars"
Respond with ONLY song and artist, nothing else.`;

        const result = await brain.ai.model.generateContent(prompt);
        const suggestion = result.response.text().trim();

        if (suggestion && suggestion.length > 3 && suggestion.length < 100) {
            logger.music(`"${query}" → "${suggestion}"`);
            return { processed: true, originalQuery: query, query: suggestion };
        }
    } catch (error) {
        logger.error('MusicAI', 'Error:', error.message);
    }

    return { processed: false, query };
}

/**
 * Suggest related songs
 */
async function suggestRelated(currentSong) {
    if (!brain.ai.model) return null;

    try {
        const prompt = `Based on "${currentSong}", suggest 3 similar songs.
Format: 1. Song - Artist (one per line)`;

        const result = await brain.ai.model.generateContent(prompt);
        return result.response.text().trim().split('\n')
            .filter(l => l.trim())
            .slice(0, 3)
            .map(l => l.replace(/^\d+\.\s*/, '').trim());
    } catch {
        return null;
    }
}

module.exports = { isNaturalLanguageQuery, processNaturalQuery, suggestRelated };
