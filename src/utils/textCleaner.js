/**
 * Cleans message text for TTS.
 * - Uses message.cleanContent to resolve mentions (@User, #Channel).
 * - Replaces custom emojis with their names.
 * - Replaces URLs with "Link".
 * - Removes excessive whitespace.
 * 
 * @param {import('discord.js').Message} message 
 * @returns {string}
 */
function cleanMessageText(message) {
    if (!message.cleanContent) return '';

    let text = message.cleanContent;

    // 1. Replace Custom Emojis <:name:id> with "name" (keep reading them!)
    // <:pepe:123456> -> "pepe"
    text = text.replace(/<a?:(\w+):\d+>/g, '$1');

    // 2. Replace URLs with "Link sent"
    text = text.replace(/https?:\/\/\S+/g, 'Link sent');

    // 3. Replace "||spoiler||" with "Spoiler"
    text = text.replace(/\|\|.*?\|\|/g, 'Spoiler');

    // 4. Replace :emoji_name: with "emoji name"
    text = text.replace(/:(\w+):/g, '$1');

    // 5. Remove excessive whitespace
    text = text.replace(/\s+/g, ' ').trim();

    return text;
}

module.exports = { cleanMessageText };