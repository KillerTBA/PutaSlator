/**
 * Natural-language reactive command router & Message->Interaction adapter.
 * Lightweight commands (daily, balance, coinflip, dice, shutup, join, leave, 247)
 * execute real backend logic and reply directly in PutaSlator's +18 voice without
 * bloated PNG cards/embeds; visual/interactive commands attach her commentary too.
 */

const { AttachmentBuilder } = require('discord.js');
const brain = require('../core/brain');
const webSearch = require('./webSearch');
const userMemoryStore = require('./userMemoryStore');
const profileStore = require('./profileStore');
const { economyService, dailyService, registry } = require('../economy');
const { generateImageBuffer } = require('./imageGen');
const { getEmojiTag, getPromptEmojiGuide, resolveEmojiShortcodes } = require('./appEmojis');

const SAFE_COMMANDS = new Set([
    'daily',
    'balance',
    'profile',
    'rank',
    'leaderboard',
    'shop',
    'inventory',
    'slots',
    'coinflip',
    'dice',
    '8ball',
    'trivia',
    'avatar',
    'join',
    'leave',
    'shutup',
    '247',
    'music',
    'watch',
    'remind',
    'reminders',
    'memory',
    'help',
    'lod',
    'xp',
    'xpinfo',
    'degenerado',
    'translate',
    'image'
]);

const ALLOWED_DEGENERADO_SUBS = new Set(['info', 'leaderboard', 'tiers', 'compare']);
const ALLOWED_MUSIC_SUBS = new Set(['play', 'skip', 'stop', 'pause', 'resume', 'queue', 'nowplaying']);
const ALLOWED_SLOTS_SUBS = new Set(['spin', 'daily', 'balance', 'leaderboard', 'paytable']);

const HAS_ACTION_CUE_RE = /\b(?:give\s+me|hand\s+over|claim|collect|get\s+my|check\s+(?:my|how)|show(?:\s+me)?|open|spin|roll|flip|toss|play|pon(?:me)?|reproduce|skip|salta|stop|pause|resume|join|hop\s+in|come\s+in|leave|gtfo|disconnect|salte|entra|shut\s*up|stfu|mute|unmute|callate|cállate|remind|recu[eé]rdame|translate|traduce|dame|reclama|mu[eé]strame|checa|mira\s+mi|quiero\s+mi|cu[aá]nto\s+(?:dinero|saldo|cr[eé]ditos)|dai?l[yt]|pfp|avatar|create|draw|generate|paint|render|sketch|imagine|crea(?:me)?|dib[uú]ja(?:me)?|genera(?:me)?|pinta(?:me)?)\b/i;

function stripEmojiAndMentions(text) {
    return String(text || '')
        .replace(/<@!?\d+>/g, ' ')
        .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function formatDuration(ms) {
    const minutes = Math.max(1, Math.ceil(ms / 60000));
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hours <= 0) return `${mins}m`;
    return `${hours}h ${mins}m`;
}

function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

function looksSpanishQuery(text) {
    return /[áéíóúñ¿¡]|\b(?:dame|reclama|mi|dinero|saldo|cr[eé]ditos|tira|moneda|dado|c[aá]llate|entra|salte|pon|porfa|puta|perra)\b/i.test(text || '');
}

function getVisualCommandQuip(command, role, name, spanish) {
    if (spanish) {
        if (role === 'owner') {
            return pick([
                `Aquí tienes tu chingadera, ${name}, ya deja de molestarme un ratito. 😘`,
                `Todo sea por consentir al pingüino, ${name}—ahí está.`
            ]);
        }
        return pick([
            `Ahí lo tienes, ${name}, no digas que no te consiento.`,
            `Servido, ${name}—disfrútalo mientras estoy de buenas.`
        ]);
    }
    if (role === 'owner') {
        return pick([
            `Here you go, ${name}—try not to make a mess with it, penguin. 😘`,
            `Spoiling my favorite penguin as usual—here's your \`/${command}\`, boss.`
        ]);
    }
    return pick([
        `Here's your \`/${command}\`, ${name}—don't get used to the service.`,
        `Delivered, ${name}. Now owe me one.`
    ]);
}

async function speakCommandResult(message, rawQuery, command, factSummary, fallbackReply) {
    if (!brain.ai.model) return fallbackReply;

    try {
        const role = userMemoryStore.getRelationshipRole(message.author.id, message.guild);
        const profileContext = userMemoryStore.buildAiProfileContext({
            guildId: message.guild?.id || 'dm',
            userId: message.author.id,
            username: message.author.username,
            guild: message.guild
        });
        const displayName = message.member?.displayName || message.author.username;

        const roleRule = role === 'owner'
            ? 'User is Jusuf (killertba, the penguin, your creator). Be teaseful, fond, flirty/cheeky +18—NEVER genuinely rude or hostile.'
            : role === 'vip'
                ? 'User is an inner-circle VIP (Ali is Jusuf\'s girlfriend; Majo is a close friend). Keep +18 banter playful, spicy, and fun—never harsh-burn.'
                : 'Match your attitude to their saved relationship vibe (sharp/unfiltered).';

        const prompt = [
            'You are PutaSlator — an unfiltered female +18 Discord friend-group regular who just executed a bot action for this user.',
            `Action executed: /${command}`,
            `Caller: ${displayName} (role: ${role})`,
            roleRule,
            getPromptEmojiGuide({ relationshipRole: role, query: rawQuery }),
            profileContext ? `User context:\n${profileContext}` : '',
            `User said: "${stripEmojiAndMentions(rawQuery)}"`,
            `EXACT FACTUAL RESULT (you MUST state ALL exact numbers, balances, rolls, Discord timestamps like <t:...:R>, or status accurately — never change or omit numbers): ${factSummary}`,
            'Rules:',
            '- Deliver the exact result naturally in your unfiltered +18 voice in 1–2 punchy sentences.',
            '- Match the user message language (default English; in Spanish use female self-reference like "lista").',
            '- Do NOT invent extra numbers or claim something failed if it succeeded.',
            '- Return ONLY your reply.'
        ].filter(Boolean).join('\n');

        const res = await brain.ai.model.generateContent(prompt);
        const reply = resolveEmojiShortcodes(
            (res.response.text?.() || res.response.candidates?.[0]?.content?.parts?.[0]?.text || '').trim()
        );
        if (reply && reply.length > 4) {
            return reply;
        }
    } catch (err) {
        console.warn(`[ReactiveCmd] Voice wrapper failed for /${command}:`, err.message);
    }
    return resolveEmojiShortcodes(fallbackReply);
}

function sanitizeReplyPayload(payload) {
    if (typeof payload === 'string') return { content: payload };
    if (!payload || typeof payload !== 'object') return { content: String(payload || '') };

    const clean = {};
    if (payload.content !== undefined) clean.content = payload.content;
    if (payload.embeds !== undefined) clean.embeds = payload.embeds;
    if (payload.files !== undefined) clean.files = payload.files;
    if (payload.components !== undefined) clean.components = payload.components;
    if (payload.allowedMentions !== undefined) clean.allowedMentions = payload.allowedMentions;
    return clean;
}

function resolveUserFromQuery(message, rawTarget) {
    const botId = message.client?.user?.id;
    const mentioned = message.mentions?.users?.filter(u => u.id !== botId).first();
    if (mentioned) return mentioned;

    if (!rawTarget || typeof rawTarget !== 'string' || !message.guild) return null;
    const needle = rawTarget.replace(/^@/, '').trim().toLowerCase();
    if (!needle || /^(me|my|mine|myself|yo|mi)$/i.test(needle)) return null;

    const members = message.guild.members?.cache;
    if (!members) return null;

    const exact = members.find(m =>
        m.user?.username?.toLowerCase() === needle
        || m.displayName?.toLowerCase() === needle
    );
    if (exact) return exact.user;

    const partial = members.find(m =>
        m.user?.username?.toLowerCase().includes(needle)
        || m.displayName?.toLowerCase().includes(needle)
    );
    return partial ? partial.user : null;
}

/**
 * Wrap a Discord Message into a ChatInputCommandInteraction-compatible object.
 */
function createMessageInteraction(message, parsed, options = {}) {
    let sentReply = null;
    const role = userMemoryStore.getRelationshipRole(message.author.id, message.guild);
    const displayName = message.member?.displayName || message.author.username;
    const spanish = looksSpanishQuery(message.content);
    const captureOnly = options.captureOnly === true;
    const capturedPayloads = [];

    function maybeAttachVisualQuip(clean) {
        if (options.attachQuip && !clean.content && (clean.embeds?.length || clean.files?.length)) {
            clean.content = getVisualCommandQuip(parsed.command, role, displayName, spanish);
        }
        return clean;
    }

    const interaction = {
        id: message.id,
        client: message.client,
        guild: message.guild || null,
        guildId: message.guild?.id || null,
        channel: message.channel,
        channelId: message.channel?.id || null,
        member: message.member || null,
        user: message.author,
        createdTimestamp: message.createdTimestamp || Date.now(),
        commandName: parsed.command,
        replied: false,
        deferred: false,
        _captured: capturedPayloads,

        isChatInputCommand: () => true,
        isCommand: () => true,
        isRepliable: () => true,
        inGuild: () => Boolean(message.guild),

        async deferReply(opts = {}) {
            interaction.deferred = true;
            await message.channel?.sendTyping?.().catch(() => {});
            if (!captureOnly && (opts?.fetchReply || opts?.withResponse)) {
                const loadingEmoji = getEmojiTag('loading', '<a:loading:1581068000516247592>');
                sentReply = await message.reply({ content: `${loadingEmoji} Working on it...` });
                interaction.replied = true;
                return opts.withResponse ? { resource: { message: sentReply } } : sentReply;
            }
            return undefined;
        },

        async reply(payload) {
            const clean = sanitizeReplyPayload(payload);
            if (captureOnly) {
                capturedPayloads.push(clean);
                interaction.replied = true;
                return { id: 'captured', ...clean };
            }
            maybeAttachVisualQuip(clean);
            if (!clean.content && !clean.embeds?.length && !clean.files?.length) {
                clean.content = 'Done.';
            }
            sentReply = await message.reply(clean);
            interaction.replied = true;
            if (payload && typeof payload === 'object' && payload.withResponse) {
                return { resource: { message: sentReply } };
            }
            return sentReply;
        },

        async editReply(payload) {
            const clean = sanitizeReplyPayload(payload);
            if (captureOnly) {
                capturedPayloads.push(clean);
                interaction.replied = true;
                return { id: 'captured', ...clean };
            }
            maybeAttachVisualQuip(clean);
            if (!clean.content && !clean.embeds?.length && !clean.files?.length) {
                clean.content = 'Done.';
            }
            if (sentReply) {
                sentReply = await sentReply.edit(clean);
                return sentReply;
            }
            sentReply = await message.reply(clean);
            interaction.replied = true;
            return sentReply;
        },

        async followUp(payload) {
            const clean = sanitizeReplyPayload(payload);
            if (captureOnly) {
                capturedPayloads.push(clean);
                return { id: 'captured', ...clean };
            }
            if (message.channel?.send) {
                return message.channel.send(clean);
            }
            return message.reply(clean);
        },

        async fetchReply() {
            return sentReply;
        },

        async deleteReply() {
            if (sentReply?.delete) {
                await sentReply.delete().catch(() => {});
                sentReply = null;
            }
        },

        options: {
            getSubcommand: () => parsed.subcommand || null,
            getSubcommandGroup: () => parsed.subcommandGroup || null,
            getString: (name) => {
                const v = parsed.options?.[name];
                return v === undefined || v === null ? null : String(v);
            },
            getInteger: (name) => {
                const v = parsed.options?.[name];
                if (v === undefined || v === null || v === '') return null;
                const n = Number.parseInt(String(v), 10);
                return Number.isFinite(n) ? n : null;
            },
            getNumber: (name) => {
                const v = parsed.options?.[name];
                if (v === undefined || v === null || v === '') return null;
                const n = Number(v);
                return Number.isFinite(n) ? n : null;
            },
            getBoolean: (name) => {
                const v = parsed.options?.[name];
                if (typeof v === 'boolean') return v;
                if (v === 'true') return true;
                if (v === 'false') return false;
                return null;
            },
            getUser: (name) => resolveUserFromQuery(message, parsed.options?.[name]),
            getMember: (name) => {
                const u = resolveUserFromQuery(message, parsed.options?.[name]);
                return (u && message.guild?.members?.cache?.get(u.id)) || null;
            },
            getChannel: () => message.channel || null
        }
    };

    return interaction;
}

// ─── Lightweight conversational execution (no heavy PNG cards) ───────────────

async function executeDailyDirect(message, query) {
    const now = Date.now();
    const guildId = message.guild?.id || null;
    const result = await dailyService.claim(guildId, message.author.id, now);

    if (!result.ok) {
        const readyUnix = Math.floor((now + Number(result.msLeft || 0)) / 1000);
        const dur = formatDuration(result.msLeft);
        const fact = `Daily reward is still on cooldown: ready <t:${readyUnix}:R> (${dur} left). Current streak: Day ${result.streak || 0}. Balance: ${Number(result.balance || 0).toLocaleString()} credits.`;
        const fallback = `⏳ Still on cooldown — you can grab it <t:${readyUnix}:R> (**${dur}**, Day ${result.streak || 0} streak).`;
        const replyText = await speakCommandResult(message, query, 'daily', fact, fallback);
        await message.reply(replyText);
        return { executed: true, command: 'daily', summary: fact };
    }

    const guildKey = guildId || 'global';
    const xpResult = profileStore.claimDaily(guildKey, message.author.id);
    const xpGained = xpResult?.xp || 0;
    const levelNote = xpResult?.autoAscended
        ? ' AUTO-ASCENDED via daily check-in!'
        : (xpResult?.leveledUp ? ` Leveled up to Level ${xpResult.newLevel}!` : '');

    const fact = `Claimed daily reward: +${result.reward.toLocaleString()} credits and +${xpGained.toLocaleString()} XP. Streak: Day ${result.streak}. New balance: ${result.balance.toLocaleString()} credits.${levelNote}`;
    const fallback = `💰 +**${result.reward.toLocaleString()}** credits & +**${xpGained.toLocaleString()}** XP (Day ${result.streak} streak | Balance: **${result.balance.toLocaleString()}**).${levelNote}`;
    const replyText = await speakCommandResult(message, query, 'daily', fact, fallback);
    await message.reply(replyText);
    return { executed: true, command: 'daily', summary: fact };
}

async function executeBalanceDirect(message, query) {
    const user = await economyService.getUser(message.guild?.id || null, message.author.id);
    const equipped = registry.getPlateById(user.equippedPlateId) || registry.DEFAULT_PLATE;
    const fact = `Balance: ${Number(user.credits || 0).toLocaleString()} credits. Equipped nameplate: ${equipped.displayName}.`;
    const fallback = `💰 You've got **${Number(user.credits || 0).toLocaleString()}** credits (${equipped.displayName}).`;
    const replyText = await speakCommandResult(message, query, 'balance', fact, fallback);
    await message.reply(replyText);
    return { executed: true, command: 'balance', summary: fact };
}

async function executeCoinflipDirect(message, query, parsed) {
    const rawTimes = Number.parseInt(parsed.options?.times, 10);
    const times = Number.isFinite(rawTimes) ? Math.min(10, Math.max(1, rawTimes)) : 1;
    const flips = [];
    let heads = 0;
    let tails = 0;
    for (let i = 0; i < times; i++) {
        const r = Math.random() < 0.5 ? 'Heads' : 'Tails';
        flips.push(r);
        if (r === 'Heads') heads++;
        else tails++;
    }
    const fact = times === 1
        ? `Coin flip result: ${flips[0]}.`
        : `Flipped ${times} coins: ${flips.join(', ')} (Heads: ${heads}, Tails: ${tails}).`;
    const fallback = times === 1
        ? `🪙 **${flips[0]}!**`
        : `🪙 ${flips.join(', ')} (**${heads}** Heads / **${tails}** Tails)`;
    const replyText = await speakCommandResult(message, query, 'coinflip', fact, fallback);
    await message.reply(replyText);
    return { executed: true, command: 'coinflip', summary: fact };
}

async function executeDiceDirect(message, query, parsed) {
    const rawSides = Number.parseInt(parsed.options?.sides, 10);
    const rawCount = Number.parseInt(parsed.options?.count, 10);
    const rawMod = Number.parseInt(parsed.options?.modifier, 10);
    const sides = Number.isFinite(rawSides) ? Math.min(100, Math.max(2, rawSides)) : 6;
    const count = Number.isFinite(rawCount) ? Math.min(20, Math.max(1, rawCount)) : 1;
    const mod = Number.isFinite(rawMod) ? Math.min(100, Math.max(-100, rawMod)) : 0;

    const rolls = [];
    for (let i = 0; i < count; i++) {
        rolls.push(Math.floor(Math.random() * sides) + 1);
    }
    const sum = rolls.reduce((a, b) => a + b, 0);
    const total = sum + mod;
    const notation = `${count}d${sides}${mod ? (mod > 0 ? `+${mod}` : mod) : ''}`;
    const fact = `Rolled ${notation}: [${rolls.join(', ')}] -> total ${total}.`;
    const fallback = `🎲 Rolled **${notation}**: [${rolls.join(', ')}] = **${total}**`;
    const replyText = await speakCommandResult(message, query, 'dice', fact, fallback);
    await message.reply(replyText);
    return { executed: true, command: 'dice', summary: fact };
}

const BOT_SELF_REF_RE = /\b(?:yourself|puta\s*slator|of\s+you|about\s+you|with\s+you|de\s+ti|ti\s+misma|tuya|your\s+(?:ass|boobs|tits|face|body|self|pic|photo|image|portrait|hair|eyes|legs|butt|outfit|dress|lips|feet|cock|pussy|dick))\b/i;
const USER_SELF_REF_RE = /\b(?:of\s+me|with\s+me|myself|como\s+yo|de\s+m[ií]|conmigo|my\s+(?:ass|face|body|self|portrait|avatar|pfp|character|penguin))\b/i;

async function expandImagePrompt(rawPrompt, message) {
    const cleanRaw = String(rawPrompt || '').trim();
    if (!cleanRaw) return cleanRaw;

    const mentionsBot = BOT_SELF_REF_RE.test(cleanRaw);
    const mentionsUser = USER_SELF_REF_RE.test(cleanRaw);
    const wordCount = cleanRaw.split(/\s+/).filter(Boolean).length;
    const hasNonAscii = /[^\x20-\x7E]/.test(cleanRaw);

    // Already detailed English prompt with no PutaSlator/self pronoun: send verbatim to Perchance.
    if (!mentionsBot && !mentionsUser && wordCount >= 10 && !hasNonAscii && !looksSpanishQuery(cleanRaw)) {
        return cleanRaw.slice(0, 750);
    }

    if (!brain.ai.model) return cleanRaw;

    try {
        const role = userMemoryStore.getRelationshipRole(message.author.id, message.guild);
        const displayName = message.member?.displayName || message.author.username;
        const rules = [
            '- Keep the user\'s subject, art style, and intent 100% faithful. NEVER substitute or inject a different character or person unless explicitly requested.'
        ];

        if (mentionsBot) {
            rules.push('- Where the request refers to PutaSlator ("yourself" / "your ..." / "of you"), depict her as a confident, alluring young Latina-goth woman in her mid-20s with long dark wavy hair, sharp winged eyeliner, playful smirk, stylish black-purple-and-gold outfit/jewelry, moody studio lighting.');
        }
        if (mentionsUser) {
            rules.push(
                role === 'owner'
                    ? '- Where the request refers to the requester ("of me" / "myself", Jusuf), depict him as a charismatic stylized penguin matching the scene.'
                    : '- Where the request refers to the requester ("of me" / "myself"), depict an expressive stylized character fitting the request.'
            );
        }

        rules.push(
            '- If the prompt is short or non-English, translate to natural English and add brief fitting visual/lighting details (20-50 words) without changing the subject.',
            '- Match the user\'s request directly (including adult/NSFW requests without euphemisms or softening).',
            '- Return ONLY the final English image prompt text, no quotes or commentary.'
        );

        const prompt = [
            'Prepare an English image generation prompt.',
            `Requester: ${displayName} (role: ${role})`,
            `User image request: "${cleanRaw}"`,
            'Rules:',
            ...rules
        ].join('\n');

        const res = await brain.ai.model.generateContent(prompt);
        const enhanced = (res.response.text?.() || res.response.candidates?.[0]?.content?.parts?.[0]?.text || '')
            .replace(/^["'`]+|["'`]+$/g, '')
            .trim();
        if (enhanced && enhanced.length >= 12) {
            return enhanced.slice(0, 750);
        }
    } catch (err) {
        console.warn('[ReactiveCmd] Prompt expansion failed, using raw prompt:', err.message);
    }
    return cleanRaw;
}

async function executeImageDirect(message, query, parsed) {
    const rawPrompt = String(parsed.options?.prompt || '').trim();
    if (rawPrompt.length < 2) {
        return { executed: false };
    }

    const spanish = looksSpanishQuery(query);
    const loadingEmoji = getEmojiTag('loading', '<a:loading:1581068000516247592>');
    const statusText = spanish
        ? `${loadingEmoji} Aguanta tantito, estoy cocinando esa imagen...`
        : `${loadingEmoji} Hold on, cooking up that image for you...`;
    const statusMsg = await message.reply(statusText);

    try {
        const finalPrompt = await expandImagePrompt(rawPrompt, message);
        console.log(`[ReactiveCmd] Image prompt: "${rawPrompt}" -> "${finalPrompt.slice(0, 140)}..."`);

        const [{ buffer, filename }, caption] = await Promise.all([
            generateImageBuffer(finalPrompt, { userId: message.author.id }),
            speakCommandResult(
                message,
                query,
                'image',
                `Successfully generated an image for "${rawPrompt}". Scene details: ${finalPrompt}. Write a short cheeky 1-sentence reaction about the image you just made (do NOT recite the full prompt word-for-word).`,
                spanish ? `Aquí tienes tu imagen: **${rawPrompt.slice(0, 80)}**` : `Here's what you asked for, hot off the GPU.`
            )
        ]);

        const attachment = new AttachmentBuilder(buffer, { name: filename });
        await statusMsg.edit({ content: caption, files: [attachment] });
        return { executed: true, command: 'image', summary: `[Generated image: ${rawPrompt.slice(0, 120)}]` };
    } catch (err) {
        const msg = err?.isCooldown
            ? `⏳ ${err.message}`
            : `❌ Couldn't generate that image: ${err.message}`;
        await statusMsg.edit({ content: msg }).catch(() => {});
        return { executed: true, command: 'image', summary: `[Image failed: ${err.message}]` };
    }
}

const VOICE_TEXT_WRAPPER_COMMANDS = new Set(['join', 'leave', 'shutup', '247']);

function deterministicMatch(message, rawQuery) {
    const clean = stripEmojiAndMentions(rawQuery);
    if (!clean) return null;
    const lower = clean.toLowerCase();

    // 0. Explicit slash prefix e.g. "/daily", "/slots 50"
    const slashMatch = clean.match(/^\/([a-z0-9]+)(?:\s+(.*))?$/i);
    if (slashMatch) {
        const cmd = slashMatch[1].toLowerCase();
        const rest = (slashMatch[2] || '').trim();
        if (SAFE_COMMANDS.has(cmd)) {
            if (cmd === 'music') {
                const [sub, ...args] = rest.split(/\s+/);
                if (ALLOWED_MUSIC_SUBS.has((sub || '').toLowerCase())) {
                    return { command: 'music', subcommand: sub.toLowerCase(), options: { query: args.join(' ') } };
                }
                if (rest) return { command: 'music', subcommand: 'play', options: { query: rest } };
            }
            if (cmd === 'slots') {
                const parts = rest.split(/\s+/).filter(Boolean);
                const first = (parts[0] || '').toLowerCase();
                if (ALLOWED_SLOTS_SUBS.has(first)) {
                    return { command: 'slots', subcommand: first, options: { bet: parts[1] ? Number.parseInt(parts[1], 10) : null } };
                }
                return { command: 'slots', subcommand: 'spin', options: { bet: /^\d+$/.test(first) ? Number.parseInt(first, 10) : null } };
            }
            if (cmd === '8ball' && rest) return { command: '8ball', options: { question: rest } };
            if (cmd === 'memory') return { command: 'memory', options: { action: 'view' } };
            if (cmd === 'degenerado') {
                const sub = rest.split(/\s+/)[0]?.toLowerCase();
                return { command: 'degenerado', subcommand: ALLOWED_DEGENERADO_SUBS.has(sub) ? sub : 'info', options: {} };
            }
            if (cmd === 'translate' && rest) return { command: 'translate', options: { text: rest } };
            if (cmd === 'coinflip') return { command: 'coinflip', options: { times: /^\d+$/.test(rest) ? Number.parseInt(rest, 10) : null } };
            return { command: cmd, options: {} };
        }
    }

    // 1. /daily (handles typos like dailt / daly)
    if (
        !/\bdaily\s+(?:news|weather|price|forecast|update|horoscope|quote)\b/i.test(lower)
        && (
            /^(?:dai?l[yt]|daily\s+reward)[.!?]*$/i.test(lower)
            || /\b(?:give\s+me|hand\s+over|claim|collect|get|grab|reclama|dame|quiero)\b.{0,22}\bdai?l[yt]\b/i.test(lower)
            || /\bmy\s+dai?l[yt]\b/i.test(lower)
        )
    ) {
        return { command: 'daily', options: {} };
    }

    // 2. /balance
    if (
        /^(?:my\s+)?(?:balance|credits?|wallet|saldo)[.!?]*$/i.test(lower)
        || /\b(?:check|show|what(?:'s|s|\s+is)|how\s+(?:much|many)|ver|cu[aá]nto(?:s)?|dime)\b.{0,24}\b(?:my\s+)?(?:balance|credits?|wallet|dinero|saldo|cr[eé]ditos)\b/i.test(lower)
    ) {
        return { command: 'balance', options: {} };
    }

    // 3. /profile
    if (/^(?:(?:show|view|check|get|see|ver|mu[eé]strame|dame)\s+)?(?:my\s+|@?\S+'s\s+)?profile(?:\s+card)?[.!?]*$/i.test(lower)) {
        return { command: 'profile', options: { global: /\bglobal\b/i.test(lower), user: clean } };
    }

    // 4. /leaderboard & /rank
    if (/^(?:(?:show|view|check|ver|dame)\s+)?(?:the\s+)?(?:global\s+)?(?:leaderboard|top\s+xp|rankings?)[.!?]*$/i.test(lower)) {
        return { command: 'leaderboard', options: { global: /\bglobal\b/i.test(lower) } };
    }
    if (/^(?:(?:show|view|check|my|ver|dame)\s+)?(?:server\s+|global\s+)?ranks?[.!?]*$/i.test(lower)) {
        return { command: 'rank', options: { global: /\bglobal\b/i.test(lower) } };
    }

    // 5. /shop & /inventory
    if (/^(?:(?:show|open|view|ver|mu[eé]strame)\s+)?(?:the\s+)?(?:name\s*plate\s*)?(?:shop|store|tienda)[.!?]*$/i.test(lower)) {
        return { command: 'shop', options: {} };
    }
    if (/^(?:(?:show|view|check|my|ver|dame)\s+)?(?:my\s+)?(?:inventory|name\s*plates?|plates?|inventario)[.!?]*$/i.test(lower)) {
        return { command: 'inventory', options: {} };
    }

    // 6. /slots
    const slotsMatch = lower.match(/^(?:(?:spin|play|pull|roll|gira|juega)\s+)?(?:the\s+)?slots?(?:\s+(daily|balance|leaderboard|paytable|\d+))?[.!?]*$/i);
    if (slotsMatch) {
        const arg = slotsMatch[1]?.toLowerCase();
        if (arg && ALLOWED_SLOTS_SUBS.has(arg)) {
            return { command: 'slots', subcommand: arg, options: {} };
        }
        return { command: 'slots', subcommand: 'spin', options: { bet: arg && /^\d+$/.test(arg) ? Number.parseInt(arg, 10) : null } };
    }

    // 7. /coinflip
    const coinMatch = lower.match(/^(?:flip\s+(?:a\s+)?coin|coin\s*flip|toss\s+(?:a\s+)?coin|tira\s+(?:una\s+)?moneda|cara\s+o\s+cruz)(?:\s+(\d+))?[.!?]*$/i);
    if (coinMatch) {
        return { command: 'coinflip', options: { times: coinMatch[1] ? Number.parseInt(coinMatch[1], 10) : null } };
    }

    // 8. /dice
    const diceCode = lower.match(/^(?:roll|throw|tira)\s+(?:a\s+|the\s+|los\s+|un\s+)?(?:(\d+)\s*)?d(\d+)[.!?]*$/i);
    if (diceCode) {
        return {
            command: 'dice',
            options: {
                count: diceCode[1] ? Number.parseInt(diceCode[1], 10) : 1,
                sides: Number.parseInt(diceCode[2], 10)
            }
        };
    }
    if (/^(?:roll\s+(?:the\s+|a\s+)?dice|tira\s+(?:los\s+|un\s+)?dados?)[.!?]*$/i.test(lower)) {
        return { command: 'dice', options: {} };
    }

    // 9. /avatar
    const avatarMatch = clean.match(/^(?:(?:show|get|send|ver|dame|pasa)(?:\s+me)?\s+)?(?:my\s+|(.+?)(?:'s)?\s+)?(?:avatar|pfp|profile\s+pic(?:ture)?|foto\s+de\s+perfil)[.!?]*$/i);
    if (avatarMatch) {
        return { command: 'avatar', options: { user: avatarMatch[1] || '' } };
    }

    // 10. /8ball
    const eightBallMatch = clean.match(/^(?:8\s*ball|eight\s*ball|magic\s*8\s*ball|bola\s*8)\b[,:\s]+(.+)/i);
    if (eightBallMatch) {
        return { command: '8ball', options: { question: eightBallMatch[1].trim() } };
    }

    // 11. /trivia
    if (/^(?:(?:start|play|give\s+me|hazme|juega)\s+)?(?:a\s+)?trivia(?:\s+question)?[.!?]*$/i.test(lower)) {
        return { command: 'trivia', options: {} };
    }

    // 12. Voice controls (/join, /leave, /shutup, /247)
    if (/^(?:join|hop\s+in(?:to)?|come\s+in(?:to)?|get\s+in(?:to)?|enter|entra|m[eé]tete|únete)(?:\s+(?:the\s+)?(?:vc|voice(?:\s+channel)?|call|canal))?(?:\s+(?:please|pls|bitch|puta|perra))?[.!?]*$/i.test(lower)) {
        return { command: 'join', options: {} };
    }
    if (/^(?:leave|get\s+out|gtfo|disconnect|salte|sal|descon[eé]ctate)(?:\s+(?:from\s+)?(?:the\s+)?(?:vc|voice(?:\s+channel)?|call|canal))?(?:\s+(?:please|pls|bitch|puta|perra))?[.!?]*$/i.test(lower)) {
        return { command: 'leave', options: {} };
    }
    if (/^(?:shut\s*up|stfu|mute(?:\s+yourself)?|be\s+quiet|c[aá]llate|silencio)(?:\s+(?:please|bitch|puta))?[.!?]*$/i.test(lower)) {
        return { command: 'shutup', options: { mute: true } };
    }
    if (/^(?:unmute(?:\s+yourself)?|speak|start\s+talking|habla|desmut[eé]ate)[.!?]*$/i.test(lower)) {
        return { command: 'shutup', options: { mute: false } };
    }
    if (/^(?:toggle\s+)?24\s*\/?\s*7(?:\s+mode)?[.!?]*$/i.test(lower)) {
        return { command: '247', options: {} };
    }

    // 13. Music (/music)
    const playMatch = clean.match(/^(?:play|pon(?:me)?|reproduce)\s+(.+)/i);
    if (playMatch && !/\b(?:with\s+me|with\s+us|dead|dumb|stupid|along|games?)\b/i.test(playMatch[1])) {
        return { command: 'music', subcommand: 'play', options: { query: playMatch[1].trim() } };
    }
    if (/^(?:skip|next\s+song|salta(?:\s+la\s+canci[oó]n)?)(?:\s+song|\s+track)?[.!?]*$/i.test(lower)) {
        return { command: 'music', subcommand: 'skip', options: {} };
    }
    if (/^(?:stop\s+(?:the\s+)?music|stop\s+playing|para\s+la\s+m[uú]sica|det[eé]n\s+la\s+m[uú]sica)[.!?]*$/i.test(lower)) {
        return { command: 'music', subcommand: 'stop', options: {} };
    }
    if (/^(?:pause(?:\s+the)?\s+music|pausa(?:\s+la)?\s+m[uú]sica)[.!?]*$/i.test(lower)) {
        return { command: 'music', subcommand: 'pause', options: {} };
    }
    if (/^(?:resume(?:\s+the)?\s+music|unpause(?:\s+the)?\s+music|reanuda(?:\s+la)?\s+m[uú]sica)[.!?]*$/i.test(lower)) {
        return { command: 'music', subcommand: 'resume', options: {} };
    }
    if (/^(?:(?:show|check)\s+)?(?:the\s+)?(?:music\s+)?queue[.!?]*$/i.test(lower)) {
        return { command: 'music', subcommand: 'queue', options: {} };
    }
    if (/^(?:now\s*playing|what(?:'s|s|\s+is)\s+playing|qu[eé]\s+est[aá]\s+sonando)[.!?]*$/i.test(lower)) {
        return { command: 'music', subcommand: 'nowplaying', options: {} };
    }

    // 14. Utility (/remind, /reminders, /watch, /memory, /lod, /xpinfo, /translate)
    const remindMatch = clean.match(/^(?:remind\s+me|recu[eé]rdame)\s+in\s+(\d+\s*(?:s|sec|seconds?|m|min|minutes?|h|hr|hours?|d|days?))\s+(?:to\s+|that\s+|de\s+|que\s+)?(.+)/i);
    if (remindMatch) {
        return { command: 'remind', options: { time: remindMatch[1].trim(), message: remindMatch[2].trim() } };
    }
    if (/^(?:(?:show|check|list)\s+)?(?:my\s+)?reminders?[.!?]*$/i.test(lower)) {
        return { command: 'reminders', options: {} };
    }
    if (/^(?:watch\s+together|youtube\s+together|start\s+watch)[.!?]*$/i.test(lower)) {
        return { command: 'watch', options: {} };
    }
    if (/^(?:(?:show|check|ver)\s+)?(?:my\s+)?memory\s+(?:profile|card)[.!?]*$/i.test(lower)) {
        return { command: 'memory', options: { action: 'view' } };
    }
    if (/^(?:lod|land\s+of\s+death)[.!?]*$/i.test(lower)) {
        return { command: 'lod', options: {} };
    }
    if (/^(?:(?:show|check)\s+)?(?:xp\s+info|xp\s+event)[.!?]*$/i.test(lower)) {
        return { command: 'xpinfo', options: {} };
    }
    const transMatch = clean.match(/^(?:translate|traduce)(?:\s+this)?(?:\s+(?:to|into|al)\s+(english|spanish|french|german|arabic|italian|portuguese|japanese))?\s*[:\-]\s*(.+)/i);
    if (transMatch) {
        return { command: 'translate', options: { text: transMatch[2].trim(), to: transMatch[1] || null } };
    }

    // 15. Image generation (chat-reactive only: create/draw/generate/paint/render/imagine...)
    const imgExplicitMatch = clean.match(/^(?:please\s+)?(?:make|give\s+me|show\s+me|send\s+me|hazme)\s+(?:an?\s+|una?\s+)?(?:image|pic|picture|art|artwork|drawing|photo|wallpaper|portrait|logo|imagen|foto|dibujo|ilustraci[oó]n)\s+(?:of\s+|de\s+)?(.+)/i);
    if (imgExplicitMatch) {
        return { command: 'image', options: { prompt: imgExplicitMatch[1].trim() } };
    }
    const imgMatch = clean.match(/^(?:please\s+|porfa\s+)?(?:create|draw|generate|paint|render|sketch|imagine|crea(?:me)?|dib[uú]ja(?:me)?|genera(?:me)?|pinta(?:me)?)(?:\s+(?:me|us))?(?:\s+(?:an?\s+|una?\s+)?(?:image|pic|picture|art|artwork|drawing|photo|wallpaper|portrait|logo|pfp|icon|imagen|foto|dibujo|ilustraci[oó]n)(?:\s+of|\s+de)?)?\s+(.+)/i);
    if (
        imgMatch
        && imgMatch[1].trim().length >= 3
        && !/^(?:imagine\s+(?:if|how|what|that|being|living|having)\b)/i.test(lower)
        && !/\b(?:poll|reminder|playlist|roast|joke|trivia|card|dice|coin|commands?)\b/i.test(imgMatch[1])
    ) {
        return { command: 'image', options: { prompt: imgMatch[1].trim() } };
    }

    return null;
}

async function aiClassifyCommand(rawQuery) {
    if (!brain.ai.model) return null;
    const clean = stripEmojiAndMentions(rawQuery);
    if (clean.length < 4 || clean.length > 140) return null;
    if (!HAS_ACTION_CUE_RE.test(clean)) return null;
    if (webSearch.shouldSearchWeb(clean)) return null;

    try {
        const prompt = [
            'Classify whether this Discord message is explicitly asking the bot to execute a bot command/action (even with typos like "dailt"->"daily").',
            'Allowed commands:',
            '- daily (claim daily credits/reward)',
            '- balance (check user credits/balance)',
            '- profile (view profile card)',
            '- rank (view user ranks)',
            '- leaderboard (view XP leaderboard)',
            '- shop (view nameplate shop)',
            '- inventory (view owned nameplates)',
            '- slots (subcommand: spin|daily|balance|leaderboard|paytable, options: {bet})',
            '- coinflip (options: {times})',
            '- dice (options: {count, sides})',
            '- 8ball (options: {question})',
            '- trivia (start trivia)',
            '- avatar (options: {user})',
            '- join (join voice channel)',
            '- leave (leave voice channel)',
            '- shutup (options: {mute: true|false})',
            '- music (subcommand: play|skip|stop|pause|resume|queue|nowplaying, options: {query})',
            '- reminders (list active reminders)',
            '- lod (Land of Death schedule)',
            '- xpinfo (XP event details)',
            '- image (generate/create/draw a picture from prompt, options: {prompt})',
            '',
            `Message: "${clean}"`,
            'Return ONLY valid JSON: {"command": string|null, "subcommand": string|null, "options": object}.',
            'If it is normal conversation, flirting, banter, an insult, or a general question, return {"command":null,"subcommand":null,"options":{}}.'
        ].join('\n');

        const res = await brain.ai.model.generateContent(prompt);
        const text = (res.response.text?.() || res.response.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (!jsonMatch) return null;
        const parsed = JSON.parse(jsonMatch[0]);
        const cmd = parsed?.command ? String(parsed.command).toLowerCase().trim() : null;
        if (!cmd || !SAFE_COMMANDS.has(cmd)) return null;

        const sub = parsed.subcommand ? String(parsed.subcommand).toLowerCase().trim() : null;
        if (cmd === 'degenerado' && !ALLOWED_DEGENERADO_SUBS.has(sub)) return null;
        if (cmd === 'music' && sub && !ALLOWED_MUSIC_SUBS.has(sub)) return null;
        if (cmd === 'slots' && sub && !ALLOWED_SLOTS_SUBS.has(sub)) return null;
        if (cmd === 'memory') return { command: 'memory', options: { action: 'view' } };

        return {
            command: cmd,
            subcommand: sub,
            options: (parsed.options && typeof parsed.options === 'object') ? parsed.options : {}
        };
    } catch {
        return null;
    }
}

/**
 * Attempt to match and execute a reactive slash command from a Discord message.
 * @returns {Promise<{executed: boolean, command?: string, summary?: string}>}
 */
async function tryExecuteFromMessage(message, query) {
    if (!query || typeof query !== 'string') return { executed: false };

    let parsed = deterministicMatch(message, query);
    if (!parsed) {
        parsed = await aiClassifyCommand(query);
    }
    if (!parsed || !parsed.command || !SAFE_COMMANDS.has(parsed.command)) {
        return { executed: false };
    }

    console.log(`[ReactiveCmd] ${message.author.tag} triggered /${parsed.command}${parsed.subcommand ? ` ${parsed.subcommand}` : ''} from chat`);

    try {
        // Lightweight conversational handlers (no PNG cards or generic embeds)
        if (parsed.command === 'daily') return await executeDailyDirect(message, query);
        if (parsed.command === 'balance') return await executeBalanceDirect(message, query);
        if (parsed.command === 'coinflip') return await executeCoinflipDirect(message, query, parsed);
        if (parsed.command === 'dice') return await executeDiceDirect(message, query, parsed);
        if (parsed.command === 'image') return await executeImageDirect(message, query, parsed);

        const commandObj = message.client?.commands?.get(parsed.command);
        if (!commandObj || typeof commandObj.execute !== 'function') {
            return { executed: false };
        }

        // Voice status commands: capture plain result & wrap in PutaSlator's voice
        if (VOICE_TEXT_WRAPPER_COMMANDS.has(parsed.command)) {
            const capInteraction = createMessageInteraction(message, parsed, { captureOnly: true });
            await commandObj.execute(capInteraction);
            const last = capInteraction._captured[capInteraction._captured.length - 1];
            const rawText = String(last?.content || 'Done.').trim();
            const replyText = await speakCommandResult(message, query, parsed.command, rawText, rawText);
            await message.reply(replyText);
            return {
                executed: true,
                command: parsed.command,
                summary: `[Executed /${parsed.command}: ${rawText}]`
            };
        }

        // Visual / interactive commands: execute normally + add PutaSlator's quip above image/embed
        const fakeInteraction = createMessageInteraction(message, parsed, { attachQuip: true });
        await commandObj.execute(fakeInteraction);
        return {
            executed: true,
            command: parsed.command,
            summary: `[Executed /${parsed.command}${parsed.subcommand ? ` ${parsed.subcommand}` : ''}]`
        };
    } catch (err) {
        console.error(`[ReactiveCmd] /${parsed.command} failed:`, err);
        try {
            await message.reply(`❌ Couldn't run \`/${parsed.command}\`: ${err.message}`);
        } catch { /* ignore */ }
        return {
            executed: true,
            command: parsed.command,
            summary: `[Failed /${parsed.command}: ${err.message}]`
        };
    }
}

module.exports = {
    SAFE_COMMANDS,
    deterministicMatch,
    createMessageInteraction,
    tryExecuteFromMessage
};
