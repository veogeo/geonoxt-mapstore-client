// Adapt query-string 6's CommonJS import to decode-uri-component 0.5.1.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const load = createRequire(path.join(process.cwd(), 'package.json'));
const file = load.resolve('query-string');
const fromQuery = createRequire(file);
const version = load('query-string/package.json').version;
const decoderFile = fromQuery.resolve('decode-uri-component');
let directory = path.dirname(decoderFile);
let decoderPackage;
while (directory !== path.dirname(directory)) {
    const candidate = path.join(directory, 'package.json');
    if (fs.existsSync(candidate)) {
        const data = JSON.parse(fs.readFileSync(candidate, 'utf8'));
        if (data.name === 'decode-uri-component') { decoderPackage = data; break; }
    }
    directory = path.dirname(directory);
}
const decoderVersion = decoderPackage?.version;
if (version !== '6.9.0' || decoderVersion !== '0.5.1' ||
    typeof fromQuery('decode-uri-component').default !== 'function') {
    throw new Error('Review query-string decoder compatibility for the new versions');
}
const source = fs.readFileSync(file, 'utf8');
const expression = /require\((['"])decode-uri-component\1\)(?!\.default)/g;
if ((source.match(/require\((['"])decode-uri-component\1\)\.default/g) || []).length === 1) {
    process.exit(0);
}
const matches = source.match(expression) || [];
if (matches.length !== 1) {
    throw new Error('Expected exactly one query-string decoder import');
}
fs.writeFileSync(file, source.replace(expression, "$&.default"));
