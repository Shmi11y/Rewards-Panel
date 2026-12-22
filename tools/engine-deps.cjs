'use strict';

// Only stage dependencies in a fresh engine checkout. Never reinstall over an existing app.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const [mode, dir] = process.argv.slice(2);
if (!dir || !['stage', 'verify'].includes(mode)) throw Error('Usage: engine-deps.cjs stage|verify <engine>');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const manifest = read(path.join(__dirname, 'engine-package.json'));
const lock = read(path.join(__dirname, 'engine-package-lock.json'));
const app = read(path.join(dir, 'package.json'));
for (const key of ['name', 'version', 'dependencies', 'engines']) {
    assert.deepStrictEqual(app[key], manifest[key], 'Engine manifest mismatch: ' + key);
    assert.deepStrictEqual(lock.packages[''][key], manifest[key], 'Engine lock mismatch: ' + key);
}
if (mode === 'stage') {
    for (const entry of ['dist', 'node_modules']) {
        if (fs.existsSync(path.join(dir, entry))) throw Error('Expected a fresh checkout without ' + entry);
    }
    for (const file of ['package.json', 'package-lock.json']) {
        fs.copyFileSync(path.join(__dirname, 'engine-' + file), path.join(dir, file));
    }
} else {
    const installed = read(path.join(dir, 'package-lock.json')).packages;
    let count = 0;
    for (const [folder, spec] of Object.entries(lock.packages)) {
        if (!folder) continue;
        const file = path.join(dir, folder, 'package.json');
        if (installed[folder]?.version !== spec.version || installed[folder]?.integrity !== spec.integrity) {
            throw Error('Engine lock mismatch: ' + folder);
        }
        if ((spec.dev || spec.optional) && !fs.existsSync(file)) continue;
        if (read(file).version !== spec.version) throw Error('Engine version mismatch: ' + folder);
        count++;
    }
    console.log('Verified ' + count + ' installed engine packages against the release lock');
}
