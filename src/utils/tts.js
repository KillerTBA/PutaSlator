/**
 * 🎤 PutaSlator TTS Engine
 * 
 * Uses Microsoft Edge Read Aloud API via msedge-tts (free, no API key).
 * Same 400+ Neural voices as Azure Speech, but completely free.
 * 
 * Supports: 100+ accents, speed control, male/female voices.
 */

const { Readable } = require('stream');
const { spawn } = require('child_process');

// ═══════════════════════════════════════════════════════════════════
// VOICE MAP — 100+ Countries/Languages, 400+ Neural Voices
// ═══════════════════════════════════════════════════════════════════
const VOICE_MAP = {
    // ENGLISH VARIANTS
    'American': {
        female: ['en-US-AriaNeural', 'en-US-JennyNeural', 'en-US-MichelleNeural', 'en-US-AnaNeural', 'en-US-AshleyNeural', 'en-US-CoraNeural', 'en-US-ElizabethNeural', 'en-US-MonicaNeural', 'en-US-SaraNeural'],
        male: ['en-US-GuyNeural', 'en-US-DavisNeural', 'en-US-JasonNeural', 'en-US-BrandonNeural', 'en-US-ChristopherNeural', 'en-US-EricNeural', 'en-US-JacobNeural', 'en-US-RogerNeural', 'en-US-SteffanNeural', 'en-US-TonyNeural']
    },
    'British': {
        female: ['en-GB-SoniaNeural', 'en-GB-LibbyNeural', 'en-GB-MaisieNeural', 'en-GB-HollieNeural'],
        male: ['en-GB-RyanNeural', 'en-GB-ThomasNeural', 'en-GB-AlfieNeural', 'en-GB-NoahNeural', 'en-GB-OliverNeural', 'en-GB-ElliotNeural']
    },
    'Australian': {
        female: ['en-AU-NatashaNeural', 'en-AU-AnnetteNeural', 'en-AU-CarlyNeural', 'en-AU-FreyaNeural', 'en-AU-KimNeural'],
        male: ['en-AU-WilliamNeural', 'en-AU-DarrenNeural', 'en-AU-DuncanNeural', 'en-AU-KenNeural', 'en-AU-NeilNeural', 'en-AU-TimNeural']
    },
    'Canadian': { female: ['en-CA-ClaraNeural'], male: ['en-CA-LiamNeural'] },
    'Indian': { female: ['en-IN-NeerjaNeural', 'en-IN-NeerjaExpressiveNeural'], male: ['en-IN-PrabhatNeural'] },
    'Irish': { female: ['en-IE-EmilyNeural'], male: ['en-IE-ConnorNeural'] },
    'Scottish': { female: ['en-GB-SoniaNeural'], male: ['en-GB-RyanNeural'] },
    'South African': { female: ['en-ZA-LeahNeural'], male: ['en-ZA-LukeNeural'] },
    'New Zealand': { female: ['en-NZ-MollyNeural'], male: ['en-NZ-MitchellNeural'] },
    'Singaporean': { female: ['en-SG-LunaNeural'], male: ['en-SG-WayneNeural'] },
    'Filipino English': { female: ['en-PH-RosaNeural'], male: ['en-PH-JamesNeural'] },
    'Hong Kong English': { female: ['en-HK-YanNeural'], male: ['en-HK-SamNeural'] },
    'Kenyan': { female: ['en-KE-AsiliaNeural'], male: ['en-KE-ChilembaNeural'] },
    'Nigerian': { female: ['en-NG-EzinneNeural'], male: ['en-NG-AbeoNeural'] },
    'Tanzanian': { female: ['en-TZ-ImaniNeural'], male: ['en-TZ-ElimuNeural'] },

    // SPANISH VARIANTS
    'Spanish': {
        female: ['es-ES-ElviraNeural', 'es-ES-AbrilNeural', 'es-ES-EstrellaNeural', 'es-ES-IreneNeural', 'es-ES-LaiaNeural', 'es-ES-LiaNeural', 'es-ES-TristanaNeural', 'es-ES-VeraNeural'],
        male: ['es-ES-AlvaroNeural', 'es-ES-ArnauNeural', 'es-ES-DarioNeural', 'es-ES-EliasNeural', 'es-ES-NilNeural', 'es-ES-SaulNeural', 'es-ES-TeoNeural']
    },
    'Mexican': {
        female: ['es-MX-DaliaNeural', 'es-MX-BeatrizNeural', 'es-MX-CandelaNeural', 'es-MX-CarlotaNeural', 'es-MX-CecilioNeural', 'es-MX-LarissaNeural', 'es-MX-MarinaNeural', 'es-MX-NuriaNeural', 'es-MX-RenataNeural'],
        male: ['es-MX-JorgeNeural', 'es-MX-GerardoNeural', 'es-MX-LibertoNeural', 'es-MX-LucianoNeural', 'es-MX-PelayoNeural', 'es-MX-YagoNeural']
    },
    'Argentine': { female: ['es-AR-ElenaNeural', 'es-AR-TomasNeural'], male: ['es-AR-TomasNeural'] },
    'Colombian': { female: ['es-CO-SalomeNeural'], male: ['es-CO-GonzaloNeural'] },
    'Chilean': { female: ['es-CL-CatalinaNeural'], male: ['es-CL-LorenzoNeural'] },
    'Peruvian': { female: ['es-PE-CamilaNeural'], male: ['es-PE-AlexNeural'] },
    'Venezuelan': { female: ['es-VE-PaolaNeural'], male: ['es-VE-SebastianNeural'] },
    'Cuban': { female: ['es-CU-BelkysNeural'], male: ['es-CU-ManuelNeural'] },

    // EUROPEAN LANGUAGES
    'French': {
        female: ['fr-FR-DeniseNeural', 'fr-FR-BrigitteNeural', 'fr-FR-CelesteNeural', 'fr-FR-CoralieNeural', 'fr-FR-EloiseNeural', 'fr-FR-JacquelineNeural', 'fr-FR-JosephineNeural', 'fr-FR-YvetteNeural'],
        male: ['fr-FR-HenriNeural', 'fr-FR-AlainNeural', 'fr-FR-ClaudeNeural', 'fr-FR-JeromeNeural', 'fr-FR-MauriceNeural', 'fr-FR-YvesNeural']
    },
    'French Canadian': { female: ['fr-CA-SylvieNeural'], male: ['fr-CA-JeanNeural', 'fr-CA-AntoineNeural', 'fr-CA-ThierryNeural'] },
    'German': {
        female: ['de-DE-KatjaNeural', 'de-DE-AmalaNeural', 'de-DE-ElkeNeural', 'de-DE-GiselaNeural', 'de-DE-KlarissaNeural', 'de-DE-LouisaNeural', 'de-DE-MajaNeural', 'de-DE-TanjaNeural'],
        male: ['de-DE-ConradNeural', 'de-DE-BerndNeural', 'de-DE-ChristophNeural', 'de-DE-FlorianNeural', 'de-DE-KasperNeural', 'de-DE-KillianNeural', 'de-DE-KlausNeural', 'de-DE-RalfNeural']
    },
    'Austrian': { female: ['de-AT-IngridNeural'], male: ['de-AT-JonasNeural'] },
    'Swiss German': { female: ['de-CH-LeniNeural'], male: ['de-CH-JanNeural'] },
    'Italian': {
        female: ['it-IT-ElsaNeural', 'it-IT-IsabellaNeural', 'it-IT-FabiolaNeural', 'it-IT-FiammaNeural', 'it-IT-ImeldaNeural', 'it-IT-IrmaNeural', 'it-IT-PalmiraNeural', 'it-IT-PierinaNeural'],
        male: ['it-IT-DiegoNeural', 'it-IT-BenignoNeural', 'it-IT-CalimeroNeural', 'it-IT-CataldoNeural', 'it-IT-GianniNeural', 'it-IT-LisandroNeural', 'it-IT-RinaldoNeural']
    },
    'Portuguese': { female: ['pt-PT-RaquelNeural', 'pt-PT-FernandaNeural'], male: ['pt-PT-DuarteNeural'] },
    'Brazilian': {
        female: ['pt-BR-FranciscaNeural', 'pt-BR-BrendaNeural', 'pt-BR-ElzaNeural', 'pt-BR-GiovannaNeural', 'pt-BR-LeilaNeural', 'pt-BR-LeticiaNeural', 'pt-BR-ManuelaNeural', 'pt-BR-NicolauNeural', 'pt-BR-ThalitaNeural', 'pt-BR-YaraNeural'],
        male: ['pt-BR-AntonioNeural', 'pt-BR-DonatoNeural', 'pt-BR-FabioNeural', 'pt-BR-HumbertoNeural', 'pt-BR-JulioNeural', 'pt-BR-ValerioNeural']
    },
    'Dutch': { female: ['nl-NL-FennaNeural', 'nl-NL-ColetteNeural'], male: ['nl-NL-MaartenNeural'] },
    'Belgian Dutch': { female: ['nl-BE-DenaNeural'], male: ['nl-BE-ArnaudNeural'] },
    'Polish': { female: ['pl-PL-ZofiaNeural', 'pl-PL-AgnieszkaNeural'], male: ['pl-PL-MarekNeural'] },
    'Russian': { female: ['ru-RU-SvetlanaNeural', 'ru-RU-DariyaNeural'], male: ['ru-RU-DmitryNeural'] },
    'Ukrainian': { female: ['uk-UA-PolinaNeural'], male: ['uk-UA-OstapNeural'] },
    'Czech': { female: ['cs-CZ-VlastaNeural'], male: ['cs-CZ-AntoninNeural'] },
    'Slovak': { female: ['sk-SK-ViktoriaNeural'], male: ['sk-SK-LukasNeural'] },
    'Hungarian': { female: ['hu-HU-NoemiNeural'], male: ['hu-HU-TamasNeural'] },
    'Romanian': { female: ['ro-RO-AlinaNeural'], male: ['ro-RO-EmilNeural'] },
    'Bulgarian': { female: ['bg-BG-KalinaNeural'], male: ['bg-BG-BorislavNeural'] },
    'Croatian': { female: ['hr-HR-GabrijelaNeural'], male: ['hr-HR-SreckoNeural'] },
    'Serbian': { female: ['sr-RS-SophieNeural'], male: ['sr-RS-NicholasNeural'] },
    'Slovenian': { female: ['sl-SI-PetraNeural'], male: ['sl-SI-RokNeural'] },
    'Greek': { female: ['el-GR-AthinaNeural'], male: ['el-GR-NestorasNeural'] },
    'Turkish': { female: ['tr-TR-EmelNeural'], male: ['tr-TR-AhmetNeural'] },
    'Swedish': { female: ['sv-SE-SofieNeural', 'sv-SE-HilleviNeural'], male: ['sv-SE-MattiasNeural'] },
    'Norwegian': { female: ['nb-NO-PernilleNeural', 'nb-NO-IselinNeural'], male: ['nb-NO-FinnNeural'] },
    'Danish': { female: ['da-DK-ChristelNeural'], male: ['da-DK-JeppeNeural'] },
    'Finnish': { female: ['fi-FI-NooraNeural', 'fi-FI-SelmaNeural'], male: ['fi-FI-HarriNeural'] },
    'Icelandic': { female: ['is-IS-GudrunNeural'], male: ['is-IS-GunnarNeural'] },
    'Estonian': { female: ['et-EE-AnuNeural'], male: ['et-EE-KertNeural'] },
    'Latvian': { female: ['lv-LV-EveritaNeural'], male: ['lv-LV-NilsNeural'] },
    'Lithuanian': { female: ['lt-LT-OnaNeural'], male: ['lt-LT-LeonasNeural'] },

    // ASIAN LANGUAGES
    'Japanese': {
        female: ['ja-JP-NanamiNeural', 'ja-JP-AoiNeural', 'ja-JP-MayuNeural', 'ja-JP-ShioriNeural'],
        male: ['ja-JP-KeitaNeural', 'ja-JP-DaichiNeural', 'ja-JP-NaokiNeural']
    },
    'Chinese Mandarin': {
        female: ['zh-CN-XiaoxiaoNeural', 'zh-CN-XiaohanNeural', 'zh-CN-XiaomengNeural', 'zh-CN-XiaomoNeural', 'zh-CN-XiaoqiuNeural', 'zh-CN-XiaoruiNeural', 'zh-CN-XiaoshuangNeural', 'zh-CN-XiaoxuanNeural', 'zh-CN-XiaoyanNeural', 'zh-CN-XiaoyiNeural', 'zh-CN-XiaoyouNeural', 'zh-CN-XiaozhenNeural'],
        male: ['zh-CN-YunxiNeural', 'zh-CN-YunjianNeural', 'zh-CN-YunxiaNeural', 'zh-CN-YunyangNeural', 'zh-CN-YunyeNeural', 'zh-CN-YunzeNeural']
    },
    'Chinese Cantonese': { female: ['zh-HK-HiuMaanNeural', 'zh-HK-HiuGaaiNeural'], male: ['zh-HK-WanLungNeural'] },
    'Chinese Taiwanese': { female: ['zh-TW-HsiaoChenNeural', 'zh-TW-HsiaoYuNeural'], male: ['zh-TW-YunJheNeural'] },
    'Korean': {
        female: ['ko-KR-SunHiNeural', 'ko-KR-JiMinNeural', 'ko-KR-SeoHyeonNeural', 'ko-KR-SoonBokNeural', 'ko-KR-YuJinNeural'],
        male: ['ko-KR-InJoonNeural', 'ko-KR-BongJinNeural', 'ko-KR-GookMinNeural', 'ko-KR-HyunsuNeural']
    },
    'Vietnamese': { female: ['vi-VN-HoaiMyNeural'], male: ['vi-VN-NamMinhNeural'] },
    'Thai': { female: ['th-TH-PremwadeeNeural', 'th-TH-AcharaNeural'], male: ['th-TH-NiwatNeural'] },
    'Indonesian': { female: ['id-ID-GadisNeural'], male: ['id-ID-ArdiNeural'] },
    'Malay': { female: ['ms-MY-YasminNeural'], male: ['ms-MY-OsmanNeural'] },
    'Filipino': { female: ['fil-PH-BlessicaNeural'], male: ['fil-PH-AngeloNeural'] },
    'Hindi': { female: ['hi-IN-SwaraNeural'], male: ['hi-IN-MadhurNeural'] },
    'Bengali': { female: ['bn-IN-TanishaaNeural'], male: ['bn-IN-BashkarNeural'] },
    'Tamil': { female: ['ta-IN-PallaviNeural'], male: ['ta-IN-ValluvarNeural'] },
    'Telugu': { female: ['te-IN-ShrutiNeural'], male: ['te-IN-MohanNeural'] },
    'Marathi': { female: ['mr-IN-AarohiNeural'], male: ['mr-IN-ManoharNeural'] },
    'Gujarati': { female: ['gu-IN-DhwaniNeural'], male: ['gu-IN-NiranjanNeural'] },
    'Kannada': { female: ['kn-IN-SapnaNeural'], male: ['kn-IN-GaganNeural'] },
    'Malayalam': { female: ['ml-IN-SobhanaNeural'], male: ['ml-IN-MidhunNeural'] },
    'Urdu': { female: ['ur-PK-UzmaNeural'], male: ['ur-PK-AsadNeural'] },
    'Nepali': { female: ['ne-NP-HemkalaNeural'], male: ['ne-NP-SagarNeural'] },
    'Sinhala': { female: ['si-LK-ThiliniNeural'], male: ['si-LK-SameeraNeural'] },

    // MIDDLE EASTERN LANGUAGES
    'Arabic': { female: ['ar-SA-ZariyahNeural'], male: ['ar-SA-HamedNeural'] },
    'Arabic Egyptian': { female: ['ar-EG-SalmaNeural'], male: ['ar-EG-ShakirNeural'] },
    'Arabic UAE': { female: ['ar-AE-FatimaNeural'], male: ['ar-AE-HamdanNeural'] },
    'Hebrew': { female: ['he-IL-HilaNeural'], male: ['he-IL-AvriNeural'] },
    'Persian': { female: ['fa-IR-DilaraNeural'], male: ['fa-IR-FaridNeural'] },

    // AFRICAN LANGUAGES
    'Swahili': { female: ['sw-KE-ZuriNeural', 'sw-TZ-RehemaNeural'], male: ['sw-KE-RafikiNeural', 'sw-TZ-DaudiNeural'] },
    'Afrikaans': { female: ['af-ZA-AdriNeural'], male: ['af-ZA-WillemNeural'] },
    'Zulu': { female: ['zu-ZA-ThandoNeural'], male: ['zu-ZA-ThembaNeural'] },
    'Amharic': { female: ['am-ET-MekdesNeural'], male: ['am-ET-AmehaNeural'] }
};

// ═══════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════
const ALL_ACCENTS = Object.keys(VOICE_MAP);

const ACCENT_ALIASES = {
    'Chinese': 'Chinese Mandarin',
    'Arabic': 'Arabic Egyptian',
};

// Speed values for msedge-tts prosody rate (percentage string)
const SPEED_MAP = {
    'Super Slow': '-40%',
    'Slow': '-20%',
    'Normal': '+0%',
    'Fast': '+20%',
    'Super Fast': '+40%'
};

/**
 * Get the first voice for an accent + gender combo.
 */
function getVoice(accent, gender = 'female') {
    const resolved = ACCENT_ALIASES[accent] || accent;
    const voiceData = VOICE_MAP[resolved];

    if (!voiceData) {
        console.warn(`[TTS] Unknown accent: ${accent}, using American`);
        return VOICE_MAP['American'][gender]?.[0] || 'en-US-AriaNeural';
    }

    const voices = voiceData[gender] || voiceData['female'];
    return (Array.isArray(voices) && voices.length > 0) ? voices[0] : 'en-US-AriaNeural';
}

// ═══════════════════════════════════════════════════════════════════
// TTS ENGINE — msedge-tts
// ═══════════════════════════════════════════════════════════════════

const EDGE_TTS_PYTHONPATH = '/opt/putaslator-edge-tts';
const EDGE_TTS_ADAPTER = '/root/putaslator/scripts/edge_tts_adapter.py';

/**
 * Generate speech with the upstream edge-tts implementation.
 * @param {string} text - Text to speak
 * @param {object} options - { accent, speed, voiceName, specificVoice }
 * @returns {Promise<Readable>} - Audio stream (MP3)
 */
async function generateSpeech(text, options = {}) {
    const rawText = typeof text === 'string' ? text : '';
    const speakable = rawText
        .replace(/<a?:[a-zA-Z0-9_]+:[0-9]+>/g, '')
        .replace(/[\p{P}\p{S}\s]+/gu, '')
        .trim();

    if (!speakable) {
        throw new Error('No speakable text content');
    }

    const gender = options.voiceName || 'female';
    const voice = options.specificVoice || getVoice(options.accent || 'American', gender);
    const rate = SPEED_MAP[options.speed] || SPEED_MAP['Normal'];

    console.log(`[TTS] Generating: "${rawText.substring(0, 40)}..." voice=${voice} rate=${rate}`);

    try {
        const audioBuffer = await new Promise((resolve, reject) => {
            const child = spawn('/usr/bin/python3', [EDGE_TTS_ADAPTER], {
                env: { ...process.env, PYTHONPATH: EDGE_TTS_PYTHONPATH },
                stdio: ['pipe', 'pipe', 'pipe'],
            });
            const chunks = [];
            const errors = [];
            let errorBytes = 0;

            child.stdout.on('data', chunk => chunks.push(chunk));
            child.stderr.on('data', chunk => {
                if (errorBytes < 8192) {
                    errors.push(chunk);
                    errorBytes += chunk.length;
                }
            });
            child.on('error', reject);
            child.on('close', code => {
                if (code !== 0) {
                    const detail = Buffer.concat(errors).toString('utf8').trim();
                    reject(new Error(detail || `edge-tts exited with code ${code}`));
                    return;
                }
                const output = Buffer.concat(chunks);
                if (output.length === 0) {
                    reject(new Error('Empty audio from Edge TTS'));
                    return;
                }
                resolve(output);
            });
            child.stdin.end(JSON.stringify({ text: rawText, voice, rate }));
        });

        console.log(`[TTS] ✅ ${audioBuffer.length} bytes`);
        return Readable.from(audioBuffer);
    } catch (error) {
        console.error(`[TTS] ❌ Failed: ${error.message}`);
        throw error;
    }
}

// ═══════════════════════════════════════════════════════════════════
// EXPORTS
// ═══════════════════════════════════════════════════════════════════
module.exports = {
    generateSpeech,
    VOICE_MAP,
    ALL_ACCENTS,
    getVoice
};
