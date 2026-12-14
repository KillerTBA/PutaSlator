#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isMapEntriesArray(value) {
    return Array.isArray(value) && value.every(item => Array.isArray(item) && item.length === 2);
}

function canonicalize(value) {
    if (Array.isArray(value)) {
        return value.map(canonicalize);
    }
    if (isPlainObject(value)) {
        const out = {};
        for (const key of Object.keys(value).sort((a, b) => a.localeCompare(b))) {
            out[key] = canonicalize(value[key]);
        }
        return out;
    }
    return value;
}

function safeStringify(value) {
    return JSON.stringify(canonicalize(value));
}

function uniqueArray(items) {
    const seen = new Set();
    const result = [];
    for (const item of items) {
        const key = safeStringify(item);
        if (!seen.has(key)) {
            seen.add(key);
            result.push(item);
        }
    }
    return result;
}

function toObjectMap(value) {
    if (isMapEntriesArray(value)) {
        return Object.fromEntries(value);
    }
    if (isPlainObject(value)) {
        return value;
    }
    return {};
}

function mergePrimitive(baseValue, incomingValue) {
    if (baseValue === undefined) return incomingValue;
    if (incomingValue === undefined) return baseValue;

    if (typeof baseValue === 'number' && typeof incomingValue === 'number') {
        return Math.max(baseValue, incomingValue);
    }

    if (typeof baseValue === 'boolean' && typeof incomingValue === 'boolean') {
        return baseValue || incomingValue;
    }

    if (typeof baseValue === 'string' && typeof incomingValue === 'string') {
        // Prefer incoming on conflict so pull+merge+push workflows converge.
        return incomingValue;
    }

    return incomingValue;
}

function mergeValue(baseValue, incomingValue) {
    if (baseValue === undefined) return incomingValue;
    if (incomingValue === undefined) return baseValue;

    if (isMapEntriesArray(baseValue) || isMapEntriesArray(incomingValue)) {
        const baseMap = toObjectMap(baseValue);
        const incomingMap = toObjectMap(incomingValue);
        const merged = {};
        const keys = new Set([...Object.keys(baseMap), ...Object.keys(incomingMap)]);
        for (const key of keys) {
            merged[key] = mergeValue(baseMap[key], incomingMap[key]);
        }
        return Object.entries(merged);
    }

    if (Array.isArray(baseValue) && Array.isArray(incomingValue)) {
        // Keep incoming order first, then append unique older items.
        return uniqueArray([...incomingValue, ...baseValue]);
    }

    if (isPlainObject(baseValue) && isPlainObject(incomingValue)) {
        const merged = {};
        const keys = new Set([...Object.keys(baseValue), ...Object.keys(incomingValue)]);
        for (const key of keys) {
            merged[key] = mergeValue(baseValue[key], incomingValue[key]);
        }
        return merged;
    }

    return mergePrimitive(baseValue, incomingValue);
}

function readJson(filePath) {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJson(filePath, data) {
    fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function getJsonFiles(dirPath) {
    if (!fs.existsSync(dirPath)) return [];
    return fs.readdirSync(dirPath).filter(name => name.toLowerCase().endsWith('.json'));
}

function main() {
    const [baseDirArg, incomingDirArg, outDirArg] = process.argv.slice(2);
    if (!baseDirArg || !incomingDirArg) {
        console.error('Usage: node scripts/merge-data.js <baseDir> <incomingDir> [outDir]');
        process.exit(1);
    }

    const baseDir = path.resolve(baseDirArg);
    const incomingDir = path.resolve(incomingDirArg);
    const outDir = path.resolve(outDirArg || baseDirArg);

    if (!fs.existsSync(baseDir)) {
        console.error(`Base dir not found: ${baseDir}`);
        process.exit(1);
    }
    if (!fs.existsSync(incomingDir)) {
        console.error(`Incoming dir not found: ${incomingDir}`);
        process.exit(1);
    }

    fs.mkdirSync(outDir, { recursive: true });

    const files = new Set([...getJsonFiles(baseDir), ...getJsonFiles(incomingDir)]);
    const sortedFiles = Array.from(files).sort((a, b) => a.localeCompare(b));

    for (const fileName of sortedFiles) {
        const basePath = path.join(baseDir, fileName);
        const incomingPath = path.join(incomingDir, fileName);
        const outPath = path.join(outDir, fileName);

        const hasBase = fs.existsSync(basePath);
        const hasIncoming = fs.existsSync(incomingPath);

        if (!hasBase && hasIncoming) {
            fs.copyFileSync(incomingPath, outPath);
            console.log(`${fileName}: copied incoming`);
            continue;
        }

        if (hasBase && !hasIncoming) {
            fs.copyFileSync(basePath, outPath);
            console.log(`${fileName}: kept base`);
            continue;
        }

        const baseDoc = readJson(basePath);
        const incomingDoc = readJson(incomingPath);
        const mergedDoc = mergeValue(baseDoc, incomingDoc);
        writeJson(outPath, mergedDoc);
        console.log(`${fileName}: merged`);
    }
}

main();
