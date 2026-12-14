/**
 * Per-user custom profile card theme registry & color palette utilities.
 * Add entries keyed by Discord userId to give specific users bespoke themes/presets.
 */
const USER_PROFILE_THEMES = {
    ...(process.env.OWNER_ID ? {
        [process.env.OWNER_ID]: {
            preset: "arctic-sovereign",
            eyebrow: "OWNER · ARCTIC SOVEREIGN",
            badgeTitleOverride: "Arctic Sovereign",
            accent: "#00FFAB",
            accentSecondary: "#38BDF8",
            accentTertiary: "#A78BFA",
            watermark: "PUTASLATOR // OWNER",
            verified: true
        }
    } : {}),
    ...(process.env.CLIENT_ID ? {
        [process.env.CLIENT_ID]: {
            preset: "velvet-prime",
            eyebrow: "VELVET LOUNGE · CORE SYSTEM",
            badgeTitleOverride: "Velvet Sovereign",
            accent: "#C084FC",
            accentSecondary: "#FDE68A",
            accentTertiary: "#F59E0B",
            watermark: "PUTASLATOR // PRIME",
            verified: true,
            isApp: true
        }
    } : {})
};

function getUserProfileTheme(userId) {
    if (!userId) return null;
    return USER_PROFILE_THEMES[String(userId)] || null;
}

function hexToRgb(hex) {
    const m = String(hex || "").replace("#", "").match(/^([0-9a-f]{6})$/i);
    if (!m) return { r: 0, g: 255, b: 171 };
    const n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        else if (max === g) h = ((b - r) / d + 2) / 6;
        else h = ((r - g) / d + 4) / 6;
    }
    return { h: h * 360, s: s * 100, l: l * 100 };
}

function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360;
    s = Math.max(0, Math.min(100, s)) / 100;
    l = Math.max(0, Math.min(100, l)) / 100;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => {
        const k = (n + h / 30) % 12;
        const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
        return Math.round(255 * color).toString(16).padStart(2, "0");
    };
    return `#${f(0)}${f(8)}${f(4)}`;
}

function derivePalette(baseHex, explicitTheme) {
    if (explicitTheme?.accent && explicitTheme?.accentSecondary && explicitTheme?.accentTertiary) {
        return {
            c1: explicitTheme.accent,
            c2: explicitTheme.accentSecondary,
            c3: explicitTheme.accentTertiary
        };
    }
    const { r, g, b } = hexToRgb(baseHex);
    const { h, s, l } = rgbToHsl(r, g, b);
    const c1 = hslToHex(h, Math.max(s, 72), Math.max(l, 62));
    const c2 = hslToHex(h + 28, Math.max(s, 78), Math.min(82, Math.max(l + 10, 68)));
    const c3 = hslToHex(h - 30, Math.max(s, 70), Math.min(78, Math.max(l + 4, 62)));
    return { c1, c2, c3 };
}

module.exports = {
    USER_PROFILE_THEMES,
    getUserProfileTheme,
    derivePalette
};
