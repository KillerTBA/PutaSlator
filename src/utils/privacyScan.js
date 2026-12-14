const fs = require('fs');
const path = require('path');

function defaultPatterns() {
    return [
        'Original:',
        'Translated:',
        'Generating response for:',
        'Response to',
        'prompt',
        'message.content',
        'http://',
        'https://'
    ];
}

function* walkFiles(rootDir) {
    if (!fs.existsSync(rootDir)) return;
    const stack = [rootDir];
    while (stack.length > 0) {
        const current = stack.pop();
        let entries = [];
        try {
            entries = fs.readdirSync(current, { withFileTypes: true });
        } catch {
            continue;
        }

        for (const entry of entries) {
            const fullPath = path.join(current, entry.name);
            if (entry.isDirectory()) {
                stack.push(fullPath);
                continue;
            }
            if (entry.isFile()) {
                yield fullPath;
            }
        }
    }
}

function scanForPatterns(rootPaths, patterns = defaultPatterns(), maxHits = 20) {
    const hits = [];
    const rootList = Array.isArray(rootPaths) ? rootPaths : [rootPaths];

    for (const root of rootList) {
        for (const filePath of walkFiles(root)) {
            // Skip binary-ish files by extension.
            if (/\.(png|jpg|jpeg|gif|mp3|wav|ogg|webm|mp4|zip|gz|exe|dll)$/i.test(filePath)) {
                continue;
            }

            let content = '';
            try {
                content = fs.readFileSync(filePath, 'utf8');
            } catch {
                continue;
            }

            for (const pattern of patterns) {
                if (content.includes(pattern)) {
                    hits.push({ filePath, pattern });
                    if (hits.length >= maxHits) {
                        return hits;
                    }
                }
            }
        }
    }

    return hits;
}

module.exports = {
    scanForPatterns,
    defaultPatterns
};
