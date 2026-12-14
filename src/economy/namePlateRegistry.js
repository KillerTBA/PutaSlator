const path = require('path');

const DEFAULT_PLATE = Object.freeze({
    id: 'np_default',
    displayName: 'Base Frame',
    tier: 'Base',
    rarity: 'Standard',
    price: 0,
    previewAssetPath: null,
    description: 'Standard frame issued to all users.'
});

const NAME_PLATES = Object.freeze([
    {
        id: 'np_01_slate',
        displayName: 'Slate Line',
        tier: 'Tier I',
        rarity: 'Common',
        price: 5000,
        previewAssetPath: path.join(__dirname, '../../assets/nameplates/np_01_slate.png'),
        description: 'Clean starter frame with minimal styling.'
    },
    {
        id: 'np_02_ember',
        displayName: 'Ember Arc',
        tier: 'Tier II',
        rarity: 'Common+',
        price: 7500,
        previewAssetPath: path.join(__dirname, '../../assets/nameplates/np_02_ember.png'),
        description: 'Warmer accents and stronger edge contrast.'
    },
    {
        id: 'np_03_cobalt',
        displayName: 'Cobalt Rail',
        tier: 'Tier III',
        rarity: 'Uncommon',
        price: 10500,
        previewAssetPath: path.join(__dirname, '../../assets/nameplates/np_03_cobalt.png'),
        description: 'Sharper corners and tighter visual profile.'
    },
    {
        id: 'np_04_aurora',
        displayName: 'Aurora Grid',
        tier: 'Tier IV',
        rarity: 'Uncommon+',
        price: 14000,
        previewAssetPath: path.join(__dirname, '../../assets/nameplates/np_04_aurora.png'),
        description: 'Layered gradients with subtle depth.'
    },
    {
        id: 'np_05_titan',
        displayName: 'Titan Band',
        tier: 'Tier V',
        rarity: 'Rare',
        price: 18000,
        previewAssetPath: path.join(__dirname, '../../assets/nameplates/np_05_titan.png'),
        description: 'Heavier framing for a more premium look.'
    },
    {
        id: 'np_06_void',
        displayName: 'Void Crest',
        tier: 'Tier VI',
        rarity: 'Rare+',
        price: 23000,
        previewAssetPath: path.join(__dirname, '../../assets/nameplates/np_06_void.png'),
        description: 'Dark high-end frame with edge glow accents.'
    },
    {
        id: 'np_07_prism',
        displayName: 'Prism Trace',
        tier: 'Tier VII',
        rarity: 'Epic',
        price: 29000,
        previewAssetPath: path.join(__dirname, '../../assets/nameplates/np_07_prism.png'),
        description: 'Multilayer trim and polished highlights.'
    },
    {
        id: 'np_08_onyx',
        displayName: 'Onyx Crown',
        tier: 'Tier VIII',
        rarity: 'Epic+',
        price: 36000,
        previewAssetPath: path.join(__dirname, '../../assets/nameplates/np_08_onyx.png'),
        description: 'Dense frame treatment with elite styling.'
    },
    {
        id: 'np_09_nova',
        displayName: 'Nova Apex',
        tier: 'Tier IX',
        rarity: 'Legendary',
        price: 44000,
        previewAssetPath: path.join(__dirname, '../../assets/nameplates/np_09_nova.png'),
        description: 'Luminous frame profile with high prestige.'
    },
    {
        id: 'np_10_sovereign',
        displayName: 'Sovereign Mark',
        tier: 'Tier X',
        rarity: 'Mythic',
        price: 53000,
        previewAssetPath: path.join(__dirname, '../../assets/nameplates/np_10_sovereign.png'),
        description: 'Top-tier showcase frame with maximal detail.'
    },
    {
        id: 'np_13_penguin',
        displayName: 'El Fat Penguin',
        tier: 'Tier EX',
        rarity: 'Owner',
        price: 0,
        previewAssetPath: path.join(__dirname, '../../assets/nameplates/penguin_elite.png'),
        fitMode: 'cover',
        ownerOnly: true,
        description: 'Reserved for El Dueño himself.'
    },
    {
        id: 'np_12_monkey',
        displayName: 'Monkey',
        tier: 'Tier EX',
        rarity: 'Special',
        price: 20000,
        previewAssetPath: path.join(__dirname, '../../assets/nameplates/Monkey2.png'),
        fitMode: 'contain',
        overlayObjectPosition: 'right center',
        description: 'Monke.'
    },
    {
        id: 'np_11_premium',
        displayName: 'PutaSlator Premium',
        tier: 'Tier EX',
        rarity: 'Divine',
        price: 100000,
        previewAssetPath: path.join(__dirname, '../../assets/nameplates/plate_putaslator_premium.png'),
        description: 'Exclusive PutaSlator premium asset for elite rankups.'
    }
]);

const REGISTRY = new Map(NAME_PLATES.map(item => [item.id, Object.freeze(item)]));

function listPlates() {
    return NAME_PLATES;
}

function listPublicPlates() {
    return NAME_PLATES.filter(p => !p.ownerOnly);
}

function getPlateById(plateId) {
    if (!plateId || plateId === DEFAULT_PLATE.id) return DEFAULT_PLATE;
    return REGISTRY.get(plateId) || null;
}

module.exports = {
    DEFAULT_PLATE,
    listPlates,
    listPublicPlates,
    getPlateById
};
