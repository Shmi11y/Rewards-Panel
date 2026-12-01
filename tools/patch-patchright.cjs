const fs = require('node:fs');
const path = require('node:path');

const [engine] = process.argv.slice(2);
if (!engine) throw new Error('Usage: node tools/patch-patchright.cjs <engine-directory>');

const core = path.join(engine, 'node_modules', 'patchright-core');
const {version} = JSON.parse(fs.readFileSync(path.join(core, 'package.json'), 'utf8'));
if (version !== '1.61.1') throw new Error(`Review the TLS metadata patch for patchright-core ${version}`);

const bundlePath = path.join(core, 'lib', 'coreBundle.js');
const bundle = fs.readFileSync(bundlePath, 'utf8');
const capture = 'const captureSecurityDetails = (socket) => {';
const start = bundle.indexOf(capture);
if (start === -1 || start !== bundle.lastIndexOf(capture)) {
    throw new Error('Cannot locate the expected Patchright TLS metadata collector');
}
const end = bundle.indexOf('request2.on("socket",', start);
if (end === -1) throw new Error('Cannot locate the end of the Patchright TLS metadata collector');

const collector = bundle.slice(start, end);
const declaration = /^([ \t]*)const peerCertificate = socket\.getPeerCertificate\(\);(\r?\n)/m;
const match = declaration.exec(collector);
if (!match) throw new Error('Cannot locate the Patchright peer certificate read');
const [line, indent, newline] = match;
// Certificate details are optional metadata. TLS validation stays in Node.
const guard = `${indent}if (!peerCertificate?.subject || !peerCertificate.issuer ||${newline}` +
    `${indent}    !peerCertificate.valid_from || !peerCertificate.valid_to)${newline}` +
    `${indent}  return;${newline}`;
if (collector.slice(match.index + line.length).startsWith(guard)) {
    console.log(`Patchright ${version} TLS metadata guard already applied`);
} else {
    if (!collector.slice(match.index + line.length).startsWith(indent + 'securityDetails = {')) {
        throw new Error('Unexpected Patchright TLS metadata code after the certificate read');
    }
    const offset = start + match.index + line.length;
    const staging = fs.mkdtempSync(path.join(path.dirname(bundlePath), '.tls-metadata-'));
    try {
        const target = path.join(staging, 'coreBundle.js');
        fs.writeFileSync(target, bundle.slice(0, offset) + guard + bundle.slice(offset));
        fs.renameSync(target, bundlePath);
    } finally {
        fs.rmSync(staging, {recursive: true, force: true});
    }
    console.log(`Applied Patchright ${version} TLS metadata guard`);
}
