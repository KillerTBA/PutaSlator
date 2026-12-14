/**
 * Shared guardrails for unusable agent/search-summary fallback text.
 * These phrases indicate the model returned retrieval boilerplate instead
 * of an actual answer/translation.
 */

function normalizeForPattern(text) {
    if (!text || typeof text !== 'string') return '';
    return text
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

const BAD_PATTERNS = [
    // English fallback boilerplate
    'a summary could not be generated for your search query',
    'no summary could be generated for your search query',
    'here are some search results',
    'rephrase the query and search',
    'please rephrase your query and try again',
    // Spanish fallback boilerplate (including accent-folded matching)
    'no se pudo generar un resumen para tu busqueda',
    'no se pudo generar un resumen para su busqueda',
    'estos son algunos de los resultados de la busqueda',
    'aqui tienes algunos resultados de la busqueda',
    'reformula la consulta y busca',
    'reformula tu consulta y vuelve a buscar',
    'vuelve a formular la consulta y busca'
];

const BAD_REGEXES = [
    /a summary could not be generated for your search query/,
    /no summary could be generated for your search query/,
    /here are some search results/,
    /rephrase (the|your) query (and search|and try again)/,
    /no se pudo generar un resumen para (tu|su) b[^ ]*squeda/,
    /estos son algunos de los resultados de la b[^ ]*squeda/,
    /aqui tienes algunos resultados de la b[^ ]*squeda/,
    /reformula (la|tu) consulta (y busca|y vuelve a buscar)/,
    /vuelve a formular la consulta y busca/
];

function isUnusableAgentText(text) {
    if (!text || typeof text !== 'string') return true;
    const normalized = normalizeForPattern(text);
    return BAD_PATTERNS.some(pattern => normalized.includes(pattern))
        || BAD_REGEXES.some(regex => regex.test(normalized));
}

module.exports = {
    isUnusableAgentText
};
