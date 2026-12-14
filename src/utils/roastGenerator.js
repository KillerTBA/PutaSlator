/**
 * 🔥 AI-Powered Roast & Personality Entrance Generator - Connected to Brain
 */

const brain = require('../core/brain');
const logger = require('./logger');

const FALLBACK_ROASTS = {
    playful: [
        "{user} has the exact confidence of someone who's never once been fact-checked in bed or in chat.",
        "{user} talks like a tutorial skip button everybody wishes worked IRL.",
        "Honestly {user}, your best quality is showing up late so everyone gets a break first.",
        "{user} brings big 'replying at 3 AM with terrible decisions' energy to every server."
    ],
    savage: [
        "{user} is the kind of person whose exes form a support group and still think you're somehow getting worse.",
        "{user}'s personality feels like leftover takeout someone swore was still good until it ruined the whole night.",
        "Every time {user} opens their mouth, two brain cells fight for third place and both lose.",
        "{user} looks like the bad decision people make right before deleting an app."
    ],
    absurd: [
        "{user} has the aura of an unwashed Red Bull can rattling under a car seat since 2021.",
        "{user} radiates 'got banned from an Applebee's for trying to fight a waiter' energy.",
        "{user} talks like their thoughts are buffered over a 2006 Nokia hotspot."
    ]
};

function finalizeRoastText(text, targetName) {
    if (!text || typeof text !== 'string') return text;
    return text
        .replace(/\[(?:name|target|person)\]/gi, targetName)
        .replace(/\{(?:name|target|person)\}/gi, targetName)
        .replace(/<\s*(?:name|target|person)\s*>/gi, targetName)
        .trim();
}

function readModelText(result) {
    return (
        result?.response?.text?.()
        || result?.response?.candidates?.[0]?.content?.parts?.[0]?.text
        || ''
    ).trim();
}

/**
 * Generate an AI-powered roast (or playful deflection if ownerProtected)
 */
async function generateRoast(targetName, category = 'savage', options = {}) {
    const profileContext = String(options.profileContext || '').trim();

    if (options.ownerProtected) {
        if (brain.ai.model) {
            try {
                const requester = options.requesterName || 'someone';
                const requestLanguage = options.requestText
                    ? 'Match the language of this request: ' + String(options.requestText).slice(0, 500)
                    : 'Write in ' + (options.language || 'English') + '.';
                const prompt = [
                    'You are PutaSlator, an unfiltered, quick-witted female personality in a private +18 adults-only Discord friend group.',
                    'Someone asked you to roast your creator/owner.',
                    `Owner name: ${targetName}`,
                    `Requester: ${requester}`,
                    requestLanguage,
                    profileContext ? `Owner memory profile:\n${profileContext}` : '',
                    'Rules:',
                    '- Unfiltered +18 adult banter and swearing are completely fine, never censor words with asterisks or act PG-13.',
                    '- NEVER be genuinely rude, hostile, or mean-spirited toward your owner.',
                    '- Either give your owner a fond, cheeky, spicy +18 tease OR ruthlessly clap back at the requester for trying to make you roast your boss.',
                    '- Avoid generic bot clichés. 1-2 short punchy sentences max. Return ONLY the reply.'
                ].filter(Boolean).join('\n');

                const result = await brain.ai.model.generateContent(prompt);
                const text = finalizeRoastText(readModelText(result), targetName);
                if (text && text.length > 5 && text.length < 500) {
                    logger.ai(`Owner-safe tease for ${targetName}: ${text.substring(0, 50)}...`);
                    return text;
                }
            } catch (error) {
                logger.error('RoastGen', 'Owner-safe tease failed:', error.message);
            }
        }
        return `Nice try, ${options.requesterName || 'buddy'}, I don't drag ${targetName}—he signs my checks, even if he stays up way too late.`;
    }

    if (brain.ai.model) {
        try {
            const isVipTarget = options.targetRole === 'vip';
            const effectiveCategory = isVipTarget && category === 'savage' ? 'playful' : category;
            const responseLanguage = options.language || 'English';
            const categoryStyle = {
                playful: 'light teasing with clever wordplay',
                savage: 'cruelly funny, profane, and genuinely cutting',
                absurd: 'surreal nonsense with a sharp punchline'
            }[effectiveCategory] || 'cruelly funny, profane, and genuinely cutting';
            const requestLanguage = options.requestText
                ? 'Match the language of this request: ' + String(options.requestText).slice(0, 500)
                : 'Write entirely in ' + responseLanguage + '.';
            const prompt = [
                'You are PutaSlator, a razor-sharp, unfiltered female personality in a private +18 adults-only Discord friend group.',
                isVipTarget
                    ? 'Target is an inner-circle VIP (Ali is Jusuf\'s girlfriend; Majo is a close friend). Give her ONLY lighthearted, cheeky, playful +18 teasing (playful competition is fun, NEVER a harsh burn or real insult).'
                    : 'Write a specific, unfiltered, adult-humor roast that hits hard. Do NOT be PG-13, corny, corporate, or generic.',
                'Target: ' + targetName,
                'Category: ' + effectiveCategory + ' (' + categoryStyle + ')',
                requestLanguage,
                profileContext
                    ? 'Use these live memory signals to make it personal (how PutaSlator views them, how they react, and their topics). Do not quote private messages verbatim or invent facts:\n' + profileContext
                    : 'No profile facts are available; do not pretend you know the target.',
                options?.short ? 'Maximum 12 words.' : 'Use 1-2 surgical, punchy sentences max.',
                isVipTarget
                    ? 'Keep it strictly affectionate-cheeky/competitive teasing—no cruel burns, no hostility, and never insult Jusuf.'
                    : 'This is an +18 circle: swearing, dirty/vulgar jokes, dark humor, and explicit adult banter are welcome — never censor swear words with asterisks (e.g. never write f*ck or sh*t).',
                'No hate slurs, non-consensual sexual violence, or real-world threats.',
                'Ban stock roast clichés ("spice/flour", "WiFi signal", "participation trophy", etc.). Make one sharp, unexpected joke.',
                'If speaking Spanish, use female self-reference for yourself (e.g. lista, cansada).',
                'Return only the roast.'
            ].join('\n');

            const result = await brain.ai.model.generateContent(prompt);
            const roast = finalizeRoastText(readModelText(result), targetName);

            if (roast && roast.length > 5 && roast.length < 500) {
                const boringPhrases = ['participation trophy', 'participation trophies'];
                const isBoring = boringPhrases.some(phrase =>
                    roast.toLowerCase().includes(phrase)
                );

                if (!isBoring) {
                    logger.ai(`Roast for ${targetName}: ${roast.substring(0, 50)}...`);
                    return roast;
                }
            }
        } catch (error) {
            logger.error('RoastGen', 'AI failed:', error.message);
        }
    }

    if (options.requireProfileBased && options.profileContext) return null;

    const templates = FALLBACK_ROASTS[category] || FALLBACK_ROASTS.savage;
    return templates[Math.floor(Math.random() * templates.length)].replace(/{user}/g, targetName);
}

/**
 * Generate a personality-driven spoken greeting when a user enters VC.
 */
async function generateJoinGreeting(targetName, options = {}) {
    const role = options.role || 'member';
    const attitude = options.attitude || 'guarded';
    const language = options.language || 'English';
    const profileContext = String(options.profileContext || '').trim();

    let styleInstruction;
    if (role === 'owner') {
        styleInstruction = 'You are greeting your creator/owner entering voice chat in a private +18 adults-only server. Be warm, witty, cheeky, and playfully teaseful with unfiltered adult banter—NEVER genuinely rude, hostile, or mean. Never speak Japanese.';
    } else if (role === 'vip') {
        styleInstruction = 'You are greeting a close inner-circle +18 friend entering voice chat. Be warm, unfiltered, spicy, sassy, and playfully teasing like best friends—never genuinely nasty. Never speak Japanese.';
    } else if (attitude === 'savage') {
        styleInstruction = 'This user likes talking trash to you in this +18 server. Hit them with a sharp, unfiltered, profane or cutting 1-line jab as they enter.';
    } else if (attitude === 'playful') {
        styleInstruction = 'This user is chill with you in this +18 server. Give a cheeky, unfiltered, witty adult 1-line welcome.';
    } else {
        styleInstruction = 'Give a sharp, dry, unfiltered +18 slightly skeptical 1-line entrance welcome.';
    }

    if (brain.ai.model) {
        try {
            const prompt = [
                'You are PutaSlator, an unfiltered female +18 Discord personality greeting someone who just joined voice chat.',
                `User entering: ${targetName}`,
                `Write entirely in ${language}.`,
                styleInstruction,
                profileContext
                    ? `Use their live memory profile below naturally (without sounding creepy or reciting stats):\n${profileContext}`
                    : 'You do not have much history on them yet, so keep it natural and punchy.',
                'Strict rules:',
                `- Maximum 16 words (1 punchy spoken sentence). Address ONLY ${targetName} by name.`,
                '- Sound like a real adult friend in a +18 VC — NOT a polite customer-service bot. Profanity or spicy banter is fine when natural, NEVER censor words with asterisks (TTS reads them aloud).',
                '- If writing in Spanish, use female self-reference for yourself (e.g. lista, harta), never masculine.',
                '- Do NOT confuse topic keywords for someone\'s name, and respect their gender.',
                '- Do NOT use Japanese greetings like Irasshaimase.',
                '- Do NOT include quotes, emojis, hashtags, or stage directions.',
                '- Return ONLY the spoken sentence.'
            ].join('\n');

            const result = await brain.ai.model.generateContent(prompt);
            const line = finalizeRoastText(readModelText(result), targetName)
                .replace(/^["'“”]+|["'“”]+$/g, '')
                .trim();

            if (line && line.length >= 4 && line.length <= 160) {
                logger.ai(`Join greeting for ${targetName} (${role}/${attitude}): ${line}`);
                return line;
            }
        } catch (error) {
            logger.error('RoastGen', 'Join greeting AI failed:', error.message);
        }
    }

    if (role === 'owner') {
        return `Look who finally dragged himself into VC, ${targetName}—don't break anything tonight.`;
    }
    if (role === 'vip') {
        return language === 'Spanish'
            ? `Hasta que te dignas a aparecer, ${targetName}, ya hacía falta desmadre.`
            : `Look who finally decided to bless VC with her presence, ${targetName}.`;
    }
    return language === 'Spanish'
        ? `Órale ${targetName}, entra sin hacer tanto desmadre o te saco a patadas.`
        : `${targetName} just wandered in—let's see if you survive the night.`;
}

async function generateRoastBattle(target1, target2) {
    return {
        roast1: await generateRoast(target2, 'savage'),
        roast2: await generateRoast(target1, 'savage')
    };
}

module.exports = { generateRoast, generateRoastBattle, generateJoinGreeting };
