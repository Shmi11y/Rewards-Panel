'use strict';
// Simulate a userscript page change while the local panel is disconnected.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('browser-assistant/Rewards-Panel-userscript.user.js', 'utf8');
function section(from, to) {
    const start = source.indexOf(from);
    const end = source.indexOf(to, start);
    assert(start >= 0 && end > start);
    return source.slice(start, end);
}
const script = new vm.Script([
    section('    const canGM =', '    /* ==='),
    section('    async function panelRequest(', '    async function connectionHeartbeat('),
    section('    function go(', '    async function waitCountdown(')
].join('\n'));
const values = new Map(), events = [];
const key = 'pendingPanelResult';
const state = {panelRun: 1, panelLease: 'a'.repeat(24), panelTab: 't1234567', count: 0, runTarget: 30, phase: 'search'};
let response;
function page() {
    const ctx = vm.createContext({
        GM_getValue: k => structuredClone(values.get(k)),
        GM_setValue: (k, v) => values.set(k, structuredClone(v)),
        GM_deleteValue: k => values.delete(k),
        GM_xmlhttpRequest: opts => {
            events.push(JSON.parse(opts.data));
            if (!response) opts.onerror();
            else opts.onload({status: 200, responseText: JSON.stringify(response)});
        },
        PANEL_BRIDGE: {}, SCRIPT_VERSION: '1.2.3', panelBrowser: 'msedge',
        location: new URL('https://www.bing.com/'), URL, setTimeout, clearTimeout,
        tabId: () => 't1234567', loadState: () => state, saveState: s => Object.assign(state, s),
        rndStr: () => String(events.length), cfg: {target: 30}, checkStart: async () => 'timeout'
    });
    script.runInContext(ctx);
    return ctx;
}
async function test() {
    const first = page();
    first.go('https://www.bing.com/search?q=test');
    assert.equal(first.location.hash, '#br-tab=t1234567');
    await first.reportRun('hold', {reason: 'needs_login'}, {...state, panelTab: 't7654321'});
    assert.equal(events.length, 0);
    await first.reportRun('hold', {reason: 'needs_login'});
    assert.equal(values.get(key).payload.reason, 'needs_login');
    response = {ok: false};
    await page().flushPanelResult();
    assert(values.has(key));
    response = {ok: true, updated: true};
    await page().flushPanelResult();
    await page().flushPanelResult();
    assert(!values.has(key));
    assert.equal(events.length, 3);
    assert.deepEqual(events[2], events[0]);
    assert.equal(events[2].lease, state.panelLease);
    response = null;
    await first.reportRun('finish', {status: 'interrupted', reason: 'offline'});
    response = {ok: true, updated: false}; // run already settled
    await page().flushPanelResult();
    assert(!values.has(key));
    response = null;
    await first.reportRun('finish', {status: 'success', reason: 'done'});
    values.get(key).expires = 0;
    await page().flushPanelResult();
    assert(!values.has(key));
    assert.deepEqual(events.map(e => e.action), ['hold','hold','hold','finish','finish','finish']);
    values.set('hold', 'needs_login');
    response = {ok: true, started: true, runId: 2, lease: 'b'.repeat(24)};
    assert.equal(await page().prepareRun('manual', 'search'), false);
    assert.deepEqual(events.slice(-2).map(e => e.action), ['claim', 'finish']);
    assert.equal(events.at(-1).reason, 'timeout');
    assert.equal(state.panelRun, null);
    console.log('Assistant tab ownership, offline result delivery, stale lease and expiry passed');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
