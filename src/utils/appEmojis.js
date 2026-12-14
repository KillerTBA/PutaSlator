/**
 * Caches Discord Application Emojis (Developer Portal emojis) for PutaSlator
 * and resolves :shortcode: names in AI/command replies to real Discord tags.
 */

const SLOT_ASSET_NAMES = new Set([
    's7', 'sbar', 'sbell', 'scherry', 'scookie', 'sdiamon', 'sgrape', 'semon', 'swatermelon', 'swin'
]);

const SEED_EMOJIS = [
    ['loading', '1581068000516247592', true],
    ['puta_crown', '1579299281943134329', true],
    ['puta_boob', '1579299139324354671', true],
    ['slapass', '1447021813350662265', true],
    ['whip', '1579299280152174692', true],
    ['lick', '1579299300574371881', true],
    ['shypeek', '1579299265711177878', true],
    ['pepe_popcorn', '1579299247143002172', true],
    ['catlickmeme', '1579299119703265291', true],
    ['cat_angry', '1579299148224532581', true],
    ['UmaruSigh', '1579299278067597382', true],
    ['pengulove', '1581065224981713109', true],
    ['pengucuddle', '1581065384457543711', true],
    ['penguhearteyes', '1581065388110782584', true],
    ['pengusimp', '1581065198352207984', true],
    ['fancypengu', '1581065267172085780', true],
    ['pengurich', '1581065284582645811', true],
    ['moneyrainpengu', '1581065101857783920', true],
    ['pengulaugh', '1581065106912182442', true],
    ['penguevillaugh', '1581065110703841352', true],
    ['pengubonk', '1581065369613770762', true],
    ['penguangry', '1581065176818651328', true],
    ['pengushy', '1581065374055530516', true],
    ['penguslurp', '1581065259110760458', true],
    ['penguvibes', '1581065393361916063', true],
    ['penguclown', '1581065412785868971', true],
    ['penguskillissue', '1581065150759178361', true],
    ['pengutablesmash', '1581065192467337286', true],
    ['pengupopopolice', '1581065094287335454', true],
    ['popcornpengu', '1581065213493383248', true],
    ['penguhmmthink', '1581065287153885267', false],
    ['pengunoted', '1581065367302971504', true],
    ['pengucrying', '1581065157730377738', true],
    ['pengupray', '1581065160217600170', true],
    ['confusedpengu', '1581065087865720863', false]
];

const CURATED_PENGU = [
    'pengulove', 'pengucuddle', 'penguhearteyes', 'pengusimp', 'fancypengu',
    'pengurich', 'moneyrainpengu', 'pengulaugh', 'penguevillaugh', 'pengubonk',
    'penguangry', 'pengushy', 'penguslurp', 'penguvibes', 'penguclown',
    'penguskillissue', 'pengutablesmash', 'pengupopopolice', 'popcornpengu',
    'penguhmmthink', 'pengunoted', 'pengucrying', 'pengupray', 'confusedpengu',
    'penguhype', 'pengulol', 'penguevilfire', 'penguclap', 'breakdancepengu'
];

const CURATED_SPICY = [
    'puta_crown', 'puta_boob', 'slapass', 'whip', 'lick',
    'shypeek', 'pepe_popcorn', 'catlickmeme', 'cat_angry', 'UmaruSigh'
];

const byLowerName = new Map();
let refreshStarted = false;
let refreshPromise = null;

for (const [name, id, animated] of SEED_EMOJIS) {
    byLowerName.set(name.toLowerCase(), {
        id,
        name,
        animated,
        tag: animated ? `<a:${name}:${id}>` : `<:${name}:${id}>`
    });
}

async function refreshAppEmojis() {
    if (refreshPromise) return refreshPromise;
    const token = process.env.DISCORD_TOKEN;
    if (!token) return byLowerName.size;

    refreshPromise = (async () => {
        try {
            let appId = process.env.CLIENT_ID;
            if (!appId) {
                const meRes = await fetch('https://discord.com/api/v10/users/@me', {
                    headers: { Authorization: `Bot ${token}` },
                    signal: AbortSignal.timeout(8000)
                });
                if (meRes.ok) {
                    const me = await meRes.json();
                    appId = me?.id;
                }
            }
            if (!appId) return byLowerName.size;

            const res = await fetch(`https://discord.com/api/v10/applications/${appId}/emojis`, {
                headers: { Authorization: `Bot ${token}` },
                signal: AbortSignal.timeout(8000)
            });
            if (!res.ok) return byLowerName.size;

            const data = await res.json();
            const items = Array.isArray(data?.items) ? data.items : [];
            if (items.length > 0) {
                for (const item of items) {
                    if (!item?.id || !item?.name) continue;
                    const animated = Boolean(item.animated);
                    byLowerName.set(item.name.toLowerCase(), {
                        id: item.id,
                        name: item.name,
                        animated,
                        tag: animated ? `<a:${item.name}:${item.id}>` : `<:${item.name}:${item.id}>`
                    });
                }
                console.log(`[AppEmojis] Cached ${byLowerName.size} application emojis (${items.length} from portal)`);
            }
        } catch (err) {
            console.warn('[AppEmojis] Refresh skipped:', err.message);
        } finally {
            refreshPromise = null;
        }
        return byLowerName.size;
    })();

    return refreshPromise;
}

function ensureRefreshLoop() {
    if (refreshStarted) return;
    refreshStarted = true;
    setTimeout(() => { refreshAppEmojis().catch(() => {}); }, 1000).unref();
    setInterval(() => { refreshAppEmojis().catch(() => {}); }, 15 * 60 * 1000).unref();
}

ensureRefreshLoop();

function getEmojiTag(name, fallback = '') {
    const entry = byLowerName.get(String(name || '').toLowerCase());
    return entry ? entry.tag : fallback;
}

function resolveEmojiShortcodes(text) {
    if (!text || typeof text !== 'string') return text;
    return text.replace(
        /(<a?:([a-zA-Z0-9_]+):(\d+)>)|:([a-zA-Z0-9_]{2,40}):/g,
        (full, existingTag, existingName, _existingId, shortName) => {
            if (existingTag) {
                const cached = byLowerName.get(existingName.toLowerCase());
                return cached ? cached.tag : existingTag;
            }
            const cached = byLowerName.get(shortName.toLowerCase());
            return cached ? cached.tag : full;
        }
    );
}

function getPromptEmojiGuide({ relationshipRole = 'member', query = '' } = {}) {
    const curatedSet = new Set([
        ...CURATED_PENGU.map(n => n.toLowerCase()),
        ...CURATED_SPICY.map(n => n.toLowerCase()),
        'loading'
    ]);

    const extraPortal = [];
    const queryLower = String(query || '').toLowerCase();
    for (const [lower, entry] of byLowerName.entries()) {
        if (SLOT_ASSET_NAMES.has(lower) || curatedSet.has(lower)) continue;
        // Prefer emotes whose name fits keywords in the user's message, plus a small sample
        if (queryLower && lower.length >= 4 && queryLower.includes(lower.replace(/pengu/g, ''))) {
            extraPortal.unshift(entry.name);
        } else if (extraPortal.length < 10) {
            extraPortal.push(entry.name);
        }
    }

    const penguLine = CURATED_PENGU.filter(n => byLowerName.has(n.toLowerCase())).map(n => `:${n}:`).join(' ');
    const spicyLine = CURATED_SPICY.filter(n => byLowerName.has(n.toLowerCase())).map(n => `:${n}:`).join(' ');
    const extraLine = extraPortal.slice(0, 8).map(n => `:${n}:`).join(' ');
    const ownerHint = relationshipRole === 'owner'
        ? 'Since you are talking to Jusuf (your penguin), pengu emotes fit especially well.'
        : 'Pengu emotes also fit well for teasing Jusuf/penguin jokes or chaotic reactions.';

    return [
        'CUSTOM DISCORD EMOTES (optional):',
        `- ${ownerHint} Use at most 1 custom emote (only when it genuinely adds punch—skip if plain text hits harder). Write ONLY exact :name: shortcodes from below (never invent IDs or fake emote names):`,
        `- Pengu pack: ${penguLine}`,
        `- Spicy/Reactions: ${spicyLine}${extraLine ? ` ${extraLine}` : ''}`
    ].join('\n');
}

module.exports = {
    refreshAppEmojis,
    getEmojiTag,
    resolveEmojiShortcodes,
    getPromptEmojiGuide
};
