const { Events, AttachmentBuilder } = require('discord.js');
const { getVoiceConnection } = require('@discordjs/voice');
// TTS handled by utils/tts.js (msedge-tts)
const { generateSpeech, VOICE_MAP } = require('../utils/tts.js');
const { getSettings, getUserSettings } = require('../utils/voiceSettings.js');
const { cleanMessageText } = require('../utils/textCleaner.js');
const { evaluate } = require('mathjs');
const audioPlayerManager = require('../utils/audioPlayerManager.js');
const axios = require('axios');
const { detectAndTranslate, createTranslationEmbed } = require('../utils/autoTranslate.js');
const profileStore = require('../utils/profileStore.js');
const { generateResponse } = require('../utils/geminiLLM.js');
const brain = require('../core/brain');
const userMemoryStore = require('../utils/userMemoryStore');
const commandReactive = require('../utils/commandReactive');
const logger = require('../utils/logger');
const { economyService, renderer: economyRenderer } = require('../economy');

function sanitizeRoastTarget(rawTarget) {
    if (!rawTarget || typeof rawTarget !== 'string') return null;

    const cleaned = rawTarget
        .replace(/^(?:\s*(?:for|about|on|at|of)\s+)+/i, '')
        .replace(/^["'`]+|["'`]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    if (!cleaned) return null;

    const words = cleaned.split(' ');
    if (cleaned.length > 48 || words.length > 5) return null;
    if (/[.!?]/.test(cleaned) && words.length > 3) return null;

    return cleaned;
}

function hasSpeakableContent(text) {
    if (!text || typeof text !== 'string') return false;

    const stripped = text
        .replace(/<a?:[a-zA-Z0-9_]+:[0-9]+>/g, '')
        .replace(/[\p{P}\p{S}\s]+/gu, '')
        .trim();

    return stripped.length > 0;
}

// Specific text channels that get TTS even without being in VC
const TTS_TEXT_CHANNELS = [
    '1197081593483890718'  // EL RINCON DE MAJO text channel
];

// Message deduplication: Prevent double processing of the same message
const processedMessages = new Set();
const MESSAGE_CACHE_TTL = 5000; // 5 seconds

module.exports = {
    name: Events.MessageCreate,
    async execute(message) {
        // Ignore bots and messages without content
        if (message.author.bot || !message.content) return;

        // DEDUPLICATION CHECK: Skip if already processed
        if (processedMessages.has(message.id)) {
            console.log(`[MessageCreate] Skipping duplicate message ${message.id}`);
            return;
        }
        processedMessages.add(message.id);
        setTimeout(() => processedMessages.delete(message.id), MESSAGE_CACHE_TTL);

        // LOG MESSAGE
        const locationLabel = message.guild
            ? `${message.guild.name}/#${message.channel?.name || 'unknown'}`
            : `DM/@${message.author.username}`;
        logger.info('Message', `[${locationLabel}] ${message.author.tag}: ${message.content}`);

        // ==========================================
        // 📊 PROFILE TRACKING: Award XP for message
        // ==========================================
        if (message.guild) {
            // PutaSlator earns XP for every message it sees (it's working!)
            profileStore.trackMessage(message.guild.id, '1447015412259750079');
            // Extra XP when @mentioned
            if (message.mentions.has(message.client.user)) {
                profileStore.trackCommand(message.guild.id, '1447015412259750079');
            }

            const xpResult = profileStore.trackMessage(message.guild.id, message.author.id);
            if (xpResult?.leveledUp && !xpResult.autoAscended) {
                let xpTag = '';
                if (xpResult.eventActive) {
                    xpTag = ` 🔥 ${xpResult.eventLabel}!`;
                } else if (xpResult.weekendMult > 1) {
                    xpTag = ` 🔥 ${xpResult.weekendMult}x XP WEEKEND!`;
                } else if (xpResult.degMult && xpResult.degMult > 1) {
                    xpTag = ` 💀 ${xpResult.degMult}x Degenerado Boost!`;
                }
                try {
                    const equippedPlateId = await economyService.getEquippedPlateId(message.guild.id, message.author.id);
                    const cleanXpTag = xpTag
                        ? xpTag.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').trim()
                        : '';
                    const levelUpCard = await economyRenderer.renderLevelUpCard({
                        userId: message.author.id,
                        username: message.member?.displayName || message.author.username,
                        handle: message.author.username,
                        level: xpResult.newLevel,
                        prevLevel: xpResult.oldLevel || Math.max(1, Number(xpResult.newLevel) - 1),
                        plateId: equippedPlateId,
                        avatarUrl: message.author.displayAvatarURL({ extension: 'png', size: 256 }),
                        xpTag: cleanXpTag
                    });
                    const attachment = new AttachmentBuilder(levelUpCard, { name: 'level-up.png' });
                    await message.channel.send({
                        content: `<@${message.author.id}> reached Level ${xpResult.newLevel}.${xpTag}`,
                        files: [attachment]
                    });
                } catch {
                    message.channel.send({
                        content: `<@${message.author.id}> reached Level ${xpResult.newLevel}.${xpTag}`
                    }).catch(() => { });
                }
            }

            // ── Auto-Ascend announcement ──
            if (xpResult?.autoAscended) {
                const asc = xpResult.autoAscended;
                const name = message.member?.displayName || message.author.username;
                const degeneradoStore = require('../utils/degeneradoStore');
                const { renderDegeneradoAscendCard } = require('../utils/degeneradoCardRenderer');

                (async () => {
                    try {
                        const equippedPlateId = await economyService.getEquippedPlateId(message.guild.id, message.author.id).catch(() => null);
                        const envMult = profileStore.getXpMultiplier();
                        const cardBuf = await renderDegeneradoAscendCard({
                            userId: message.author.id,
                            username: name,
                            handle: message.author.username,
                            avatarUrl: message.author.displayAvatarURL({ extension: 'png', size: 256 }),
                            equippedPlateId,
                            prevDegLevel: asc.prevDegLevel ?? Math.max(0, asc.newDegLevel - 1),
                            newDegLevel: asc.newDegLevel,
                            multiplier: asc.multiplier,
                            envMult,
                            quote: 'Hit Lv. 100 and auto-ascended — server XP reset to Lv. 1!',
                            isAuto: true,
                        });
                        const file = new AttachmentBuilder(cardBuf, { name: 'degenerado-auto-ascend.png' });
                        await message.channel.send({
                            content: `${asc.badge} **AUTO-ASCEND!** <@${message.author.id}> reached **${asc.title}** (**${asc.multiplier}x XP**)!`,
                            files: [file],
                        });
                    } catch {
                        const ascEmbed = new (require('discord.js').EmbedBuilder)()
                            .setColor('#ff0000')
                            .setTitle(`${asc.badge} AUTO-ASCEND — DEGENERADO ${degeneradoStore.toRoman(asc.newDegLevel)}`)
                            .setDescription(`<@${message.author.id}> hit **Lv. 100** and **auto-ascended**!\n\nXP reset to **Lv. 1** — now earning **${asc.multiplier}x XP** permanently.`)
                            .addFields(
                                { name: 'Título', value: asc.title, inline: true },
                                { name: 'Multiplicador', value: `${asc.multiplier}x XP`, inline: true },
                                { name: 'Nivel Degenerado', value: `${asc.newDegLevel} / ${degeneradoStore.MAX_LEVEL}`, inline: true },
                            )
                            .setTimestamp();
                        message.channel.send({ embeds: [ascEmbed] }).catch(() => {});
                    }
                })();

                // TTS announcement
                try {
                    const { getVoiceConnection } = require('@discordjs/voice');
                    const { generateSpeech } = require('../utils/tts');
                    const { getSettings } = require('../utils/voiceSettings');
                    const audioPlayerManager = require('../utils/audioPlayerManager');

                    const conn = getVoiceConnection(message.guild.id);
                    if (conn) {
                        const lines = [
                            `${name} ha alcanzado nivel 100 y ha ascendido automáticamente a ${asc.title}. ${asc.multiplier} veces XP. Dios nos ayude.`,
                            `Atención. ${name} se ha corrompido hasta ${asc.title}. ${asc.multiplier} veces XP. El caos continúa.`,
                            `${name} ha trascendido. Ahora es ${asc.title} con ${asc.multiplier} veces XP. No hay vuelta atrás.`,
                        ];
                        const line = lines[Math.floor(Math.random() * lines.length)];
                        const settings = getSettings(message.guild.id);
                        const stream = await generateSpeech(line, settings);
                        audioPlayerManager.play(message.guild.id, conn, stream, true);
                    }
                } catch (e) {
                    console.error('[AutoAscend] TTS failed:', e.message);
                }
            }
        }

        const earlyMentionRegex = new RegExp(`<@!?${message.client.user.id}>`);
        const earlyRealMention = message.mentions.has(message.client.user) && earlyMentionRegex.test(message.content);
        let repliedMessage = null;
        let isReplyToBot = Boolean(message.reference?.messageId && message.mentions?.repliedUser?.id === message.client.user.id);
        if (message.reference?.messageId) {
            repliedMessage = message.channel.messages?.cache?.get(message.reference.messageId) || null;
            if (!repliedMessage) {
                repliedMessage = await message.fetchReference().catch(() => null);
            }
            if (repliedMessage?.author?.id === message.client.user.id) {
                isReplyToBot = true;
            }
        }
        const isBotSystemCard = Boolean(
            repliedMessage
            && (
                (!repliedMessage.content?.trim() && repliedMessage.embeds?.length > 0)
                || /reached Level \d+/i.test(repliedMessage.content || '')
            )
        );
        const isReplyToBotChat = isReplyToBot && !isBotSystemCard;
        const isDirectMessage = !message.guild;
        // Track messages intentionally directed at the bot (DMs, mentions, or direct replies to bot chat)
        if (isDirectMessage || earlyRealMention || isReplyToBotChat) {
            userMemoryStore.observeMessage({
                guildId: message.guild?.id || 'dm',
                userId: message.author.id,
                username: message.author.username,
                content: message.content,
                mentionedBot: true,
                timestamp: Date.now(),
                guild: message.guild
            });
        }

        // ==========================================
        // AUTO-TRANSLATE: Detect foreign languages in guild channels
        // Only active when bot is in a voice channel
        // Only for messages in the same category as the VC
        // ==========================================

        let detectedLangForTTS = null;

        if (message.guild) try {
            // Check if bot is in a voice channel
            const connection = getVoiceConnection(message.guild.id);

            // Only auto-translate if bot is in VC
            if (connection && connection.joinConfig && connection.joinConfig.channelId && message.channel) {
                const voiceChannel = message.guild.channels.cache.get(connection.joinConfig.channelId);

                // Check if message is from same category as VC
                let shouldTranslate = false;
                if (voiceChannel) {
                    const vcCategoryId = voiceChannel.parentId;
                    const msgCategoryId = message.channel?.parentId;
                    const isVoiceTextChat = message.channel?.id === voiceChannel.id;

                    if (vcCategoryId) {
                        // VC is in a category - translate if message is in same category
                        shouldTranslate = (msgCategoryId === vcCategoryId) || isVoiceTextChat;
                    } else {
                        // VC has no category - only translate in VC's built-in text
                        shouldTranslate = isVoiceTextChat;
                    }
                }

                if (shouldTranslate) {
                    // Only process text messages, skip commands
                    const content = message.content.trim();
                    if (!content.startsWith('/') && !content.startsWith('!') && !message.mentions.has(message.client.user) && !isReplyToBotChat) {
                        const result = await detectAndTranslate(content);

                        if (!result.isEnglish && result.translation && result.detectedLanguage) {
                            console.log(`[AutoTranslate] Detected ${result.detectedLanguage}: "${content}" -> "${result.translation}"`);

                            // Save detected language for TTS later
                            // result.detectedLanguage format is "Language" or "Language (with slang)"
                            detectedLangForTTS = result.detectedLanguage.split('(')[0].trim();

                            const embed = createTranslationEmbed(
                                content,
                                result.translation,
                                result.detectedLanguage,
                                message.author,
                                result.targetLang,
                                result.engine
                            );

                            await message.reply({ embeds: [embed], allowedMentions: { parse: [], repliedUser: false } });
                        }
                    }
                }
            }
        } catch (translateError) {
            console.error('[AutoTranslate] Error processing message:', translateError);
        }
        // ==========================================

        let textToSpeak = '';
        let isSmartResponse = false;

        // Check for REAL mentions or direct replies to bot chat (Smart Assistant Mode)
        // (already computed early so user memory tracking can use it too)
        const isRealMention = isDirectMessage || earlyRealMention || isReplyToBotChat;

        if (isRealMention) {
            isSmartResponse = true;
            const query = message.content.replace(/<@!?[0-9]+>/g, '').trim();

            if (query) {
                const mentionSessionId = `mention_${message.author.id}_${message.guild?.id || 'dm'}`;
                const profileLookup = {
                    guildId: message.guild?.id || 'dm',
                    userId: message.author.id,
                    username: message.author.username,
                    guild: message.guild
                };
                const userProfileContext = userMemoryStore.buildAiProfileContext(profileLookup);
                const authorRole = userMemoryStore.getRelationshipRole(message.author.id, message.guild);
                let recentContext = '';
                try {
                    const recent = await message.channel.messages.fetch({ limit: 6 });
                    recentContext = [...recent.values()]
                        .filter(m => m.id !== message.id && (
                            (!m.author.bot && m.content?.trim())
                            || (m.author.id === message.client.user.id && m.content?.trim() && !/reached Level \d+/i.test(m.content))
                        ))
                        .map(m => `${m.author.id === message.client.user.id ? 'PutaSlator' : m.author.username}: ${m.content.trim()}`)
                        .reverse()
                        .join('\n');
                } catch {
                    recentContext = '';
                }
                if (repliedMessage?.content?.trim()) {
                    const replyTargetLabel = repliedMessage.author?.id === message.client.user.id
                        ? 'PutaSlator'
                        : (repliedMessage.author?.username || 'user');
                    const replyHint = `[Replying directly to ${replyTargetLabel}'s message: "${repliedMessage.content.trim().slice(0, 350)}"]`;
                    recentContext = recentContext ? `${recentContext}\n${replyHint}` : replyHint;
                }

                // Indicate processing
                message.channel.sendTyping().catch(() => { });

                try {
                    const lowerQuery = query.toLowerCase();
                    let handled = false;
                    let interactionType = 'mention_chat';

                    // --- INTENT 0: RESET MENTION MEMORY ---
                    if (!handled && /\b(reset|clear|wipe)\b.*\b(memory|context|chat)\b/i.test(lowerQuery)) {
                        const clearedLocal = userMemoryStore.clearRecentConversation({
                            guildId: message.guild?.id || 'dm',
                            userId: message.author.id,
                            username: message.author.username
                        });
                        brain.ai.chatHistory.delete(mentionSessionId);

                        textToSpeak = clearedLocal
                            ? 'Local memory reset. Start fresh.'
                            : 'No memory context found to reset.';
                        interactionType = 'memory_reset';
                        handled = true;
                    }

                    // --- INTENT 0.5: REACTIVE SLASH COMMANDS ---
                    if (!handled) {
                        const reactiveResult = await commandReactive.tryExecuteFromMessage(message, query);
                        if (reactiveResult?.executed) {
                            userMemoryStore.recordAIExchange({
                                guildId: message.guild?.id || 'dm',
                                userId: message.author.id,
                                username: message.author.username,
                                prompt: query,
                                response: reactiveResult.summary || `[Executed /${reactiveResult.command}]`,
                                source: 'live',
                                contextType: `command_${reactiveResult.command}`,
                                timestamp: Date.now(),
                                guild: message.guild
                            });
                            return;
                        }
                    }

                    // --- INTENT 1: ROAST ---
                    // Only trigger on explicit roast intent to avoid hijacking normal mention chat.
                    const roastPatterns = [
                        /\b(?:roast|insult|burn|destroy|obliterate|flame|diss)\b(?:\s+(?:for|about|on|at))?\s+(.+)/i,
                        /\b(?:what do you think of|opinion on|rate)\s+(.+)/i
                    ];
                    let roastTargetFromText = null;
                    for (const pattern of roastPatterns) {
                        const match = query.match(pattern);
                        if (match?.[1]) {
                            roastTargetFromText = sanitizeRoastTarget(match[1]);
                            if (roastTargetFromText) break;
                        }
                    }
                    const hasRoastIntent = /(?:\b(?:roast|insult|burn|destroy|obliterate|flame|diss|rate)\b)|(?:what do you think of|opinion on)/i.test(lowerQuery);
                    const mentionedUser = message.mentions.users.filter(u => u.id !== message.client.user.id).first();

                    if (roastTargetFromText || (mentionedUser && hasRoastIntent)) {
                        const { generateRoast } = require('../utils/roastGenerator.js');
                        let targetName = 'you';
                        let targetUserId = null;
                        let targetUsername = '';
                        if (mentionedUser) {
                            const member = message.guild?.members?.cache?.get(mentionedUser.id);
                            targetName = member?.displayName || mentionedUser.username;
                            targetUserId = mentionedUser.id;
                            targetUsername = mentionedUser.username;
                        } else if (roastTargetFromText) {
                            targetName = roastTargetFromText;
                            if (/^(me|myself)$/i.test(targetName)) {
                                targetUserId = message.author.id;
                                targetUsername = message.author.username;
                                targetName = message.member?.displayName || message.author.username;
                            }
                        }

                        const ownerId = process.env.OWNER_ID || '460102380961267723';
                        const ownerMember = message.guild?.members?.cache?.get(ownerId);
                        const ownerMatchesName = ownerMember && [ownerMember.displayName, ownerMember.user?.username]
                            .filter(Boolean)
                            .some((n) => n.toLowerCase() === targetName.toLowerCase());
                        const ownerProtected = userMemoryStore.isOwnerUser(targetUserId) || ownerMatchesName || /^(?:jusuf|killertba|ping[uü]ino|penguin|dueño de la chihuahua)$/i.test(targetName.trim());

                        const targetProfileContext = (targetUserId || targetUsername)
                            ? userMemoryStore.buildAiProfileContext({
                                guildId: message.guild?.id || 'dm',
                                userId: targetUserId,
                                username: targetUsername || targetName,
                                guild: message.guild
                            })
                            : '';

                        const targetRole = targetUserId
                            ? userMemoryStore.getRelationshipRole(targetUserId, message.guild)
                            : (/^\s*(?:ali|majo)\b/i.test(targetName) ? 'vip' : 'member');

                        textToSpeak = await generateRoast(targetName, targetRole === 'vip' ? 'playful' : 'savage', {
                            requestText: query,
                            profileContext: targetProfileContext,
                            ownerProtected,
                            targetRole,
                            requesterName: message.member?.displayName || message.author.username
                        });
                        interactionType = 'roast';
                        handled = true;
                    }

                    // --- INTENT 2: COMMANDS/HELP ---
                    if (!handled && /^(?:commands?|help|\/?help|what (?:can you do|are your commands)|how do you work)\??$/i.test(lowerQuery.trim())) {
                        textToSpeak = authorRole === 'owner'
                            ? "Type `/help` or hit `/` to pull up my commands, boss—don't pretend you forgot how your own bot works."
                            : "Hit `/help` or type `/` to see my commands instead of making me explain the menu.";
                        interactionType = 'help';
                        handled = true;
                    }

// Static rude greetings removed — handled by personality-aware AI response

                    // --- INTENT 4: MATH (existing) ---
                    if (!handled) {
                        const mathRegex = /([\d\.]+\s*[\+\-\*\/\^%]\s*[\d\.]+)/;
                        const mathMatch = query.match(mathRegex);

                        if (mathMatch || lowerQuery.startsWith('calc')) {
                            let mathQuery = '';
                            if (mathMatch) {
                                mathQuery = mathMatch[0];
                            } else {
                                mathQuery = query.replace(/^calc(ulate)?\s*/i, '');
                            }

                            const result = evaluate(mathQuery);

                            if (typeof result === 'number' || typeof result === 'string') {
                                textToSpeak = `The answer is ${result}`;
                                interactionType = 'math';
                                handled = true;
                            }
                        }
                    }

                    // --- INTENT 5: AI RESPONSE (fallback) ---
                    if (!handled) {
                        // 🧠 Use Gemini AI for all unhandled queries
                        try {
                            console.log(`[AI] Generating response for: ${query}`);
                            textToSpeak = await generateResponse(
                                query,
                                message.author.username,
                                recentContext,
                                {
                                    sessionId: mentionSessionId,
                                    contextType: 'mention_chat',
                                    harshReality: authorRole === 'member',
                                    userProfileContext,
                                    relationshipRole: authorRole
                                }
                            );
                            console.log(`[AI] Response: ${textToSpeak}`);
                            interactionType = 'mention_chat';
                        } catch (aiError) {
                            console.error('[AI] Error:', aiError.message);
                            textToSpeak = "I'm having trouble thinking right now. Try again?";
                        }
                    }

                    if (textToSpeak) {
                        userMemoryStore.recordAIExchange({
                            guildId: message.guild?.id || 'dm',
                            userId: message.author.id,
                            username: message.author.username,
                            prompt: query,
                            response: textToSpeak,
                            source: 'live',
                            contextType: interactionType,
                            timestamp: Date.now(),
                            guild: message.guild
                        });
                        userMemoryStore.refreshUserImpression(profileLookup).catch(() => {});
                    }

                    // Reply in text
                    try {
                        await message.reply(textToSpeak);
                    } catch (err) {
                        console.error('Failed to reply:', err.message);
                    }
                } catch (intentError) {
                    console.error('[Smart Response] Error:', intentError);
                    try {
                        await message.reply("Something went wrong processing that. Try again?");
                    } catch (e) { }
                }
            }
            // Smart response already replied in text, don't also speak via TTS
            return;
        } else {
            // Standard TTS Mode (Read the user's message)
            // Check if the bot is in a voice channel in this guild
            const connection = getVoiceConnection(message.guild.id);
            if (!connection) return;

            // REMOVED: Voice presence requirement (supports remote workers)
            // Messages from users not in VC will now be read via TTS

            // === CHANNEL FILTERING ===
            // Read messages from: 1) VC's built-in text chat, 2) Allowed text channels
            const voiceChannel = message.guild.channels.cache.get(connection.joinConfig.channelId);
            if (voiceChannel) {
                const isVoiceTextChat = message.channel.id === voiceChannel.id;
                const isAllowedChannel = TTS_TEXT_CHANNELS.includes(message.channel.id);

                if (!isVoiceTextChat && !isAllowedChannel) {
                    return; // Message is NOT from VC text or allowed channel - ignore
                }
            }
            // === END CHANNEL FILTERING ===

            // Clean the message (resolve mentions, emojis, links)
            textToSpeak = cleanMessageText(message);
        }

        if (!textToSpeak) return; // If empty after cleaning (e.g. only an image), ignore
        if (!hasSpeakableContent(textToSpeak)) {
            console.log(`[TTS] Skipping non-speakable content: ${textToSpeak}`);
            return;
        }

        console.log(`[TTS] Processing message: ${textToSpeak} (Original: ${message.content})`);

        // Voice Logic
        const connection = getVoiceConnection(message.guild.id);
        // If smart response, we still need a connection to speak
        if (!connection) return;

        // For smart response, we might want to speak even if the user isn't in the channel? 
        // Allow TTS if user is in VC OR if message is from an allowed text channel
        const isAllowedTextChannel = TTS_TEXT_CHANNELS.includes(message.channel.id);
        const userInVoice = message.member?.voice?.channelId === connection.joinConfig.channelId;

        if (!userInVoice && !isAllowedTextChannel) return;

        try {
            // Get voice settings for this guild and merge with personal user settings (if any)
            const serverSettings = getSettings(message.guild.id);
            const userVoiceSettings = getUserSettings(message.author.id);
            const settings = { ...serverSettings, ...userVoiceSettings };

            // Determine voice to use
            let selectedVoice = settings.voice;

            // DYNAMIC VOICE OVERRIDE:
            // If we detected a language that the current voice probably can't speak (e.g. Arabic with an Italian voice),
            // we override it with a compatible native voice.
            if (detectedLangForTTS) {
                let voiceMapKey = detectedLangForTTS;
                if (detectedLangForTTS === 'Portuguese') voiceMapKey = 'Portuguese';
                if (detectedLangForTTS === 'Spanish') voiceMapKey = 'Mexican';
                if (detectedLangForTTS === 'English') voiceMapKey = null;

                if (voiceMapKey && VOICE_MAP[voiceMapKey]) {
                    const voices = VOICE_MAP[voiceMapKey];
                    const voiceOptions = voices.female || voices.male;

                    if (voiceOptions && voiceOptions.length > 0) {
                        selectedVoice = voiceOptions[0];
                        console.log(`[TTS] 🌍 Language Override: Detected ${detectedLangForTTS}, switching voice to ${selectedVoice}`);
                    }
                }
            }

            // Use Edge TTS
            const ttsOptions = {
                accent: settings.accent,
                style: settings.style,
                intensity: settings.intensity,
                speed: settings.speed,
                voiceName: settings.voice  // 'female' or 'male' - used for gender
            };

            // Only set specificVoice if we detected a language and found a native speaker
            if (selectedVoice && selectedVoice.includes('Neural')) {
                ttsOptions.specificVoice = selectedVoice;
            }

            const audioStream = await generateSpeech(textToSpeak, ttsOptions);

            // Use the AudioPlayerManager to handle queue/interruption
            // interrupt = true means "Skip the queue" (play immediately)
            audioPlayerManager.play(message.guild.id, connection, audioStream, true);

        } catch (error) {
            console.error('[TTS] Error:', error);
        }
    },
};
