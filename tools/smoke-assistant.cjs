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
        PANEL_BRIDGE: {}, SCRIPT_VERSION: source.match(/const SCRIPT_VERSION = '([^']+)'/)[1], panelBrowser: 'msedge',
        location: new URL('https://www.bing.com/'), URL, setTimeout, clearTimeout,
        render: () => {}, tabId: () => 't1234567', loadState: () => state, saveState: s => Object.assign(state, s),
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

// Run the actual userscript without booting a page. No browser, network or disk-backed GM storage.
const fixture = new vm.Script(source.replace('const PANEL_BRIDGE = null;', 'const PANEL_BRIDGE = {};')
    .split('    function boot()')[0] + `
    globalThis.api = {loadState, saveState, blankState, todayStr, tabId, render, cardDone, injectPanel,
        stopRun, pauseRun, startRun, onRewardsPage, panelProgress, connectionHeartbeat,
        flushPanelResult, startTicker};
    panel = fakeUI;
    cfg.notify = false;
    checkMicrosoftSession = async () => '';
    pickWord = async () => 'placeholder';
})();`);

function scenario(cards = [], openTab = () => ({})) {
    const values = new Map(), events = [], fields = {}, timers = new Map();
    let now = new Date(2026, 11, 23, 9).getTime(), claim;
    class Clock extends Date {
        constructor(...args) { super(...(args.length ? args : [now])); }
        static now() { return now; }
    }
    const fakeUI = {
        classList: {add() {}, remove() {}},
        querySelector: k => fields[k] ??= {style: {}}
    };
    const location = new URL('https://rewards.bing.com/dashboard');
    const ctx = vm.createContext({
        URL, URLSearchParams, Date: Clock, location, fakeUI, navigator: {userAgent: 'Edg/123'},
        sessionStorage: {getItem: () => 't1234567'},
        document: {body: {innerText: ''}, title: '', querySelector: () => null,
            querySelectorAll: s => s === '#daily-sets mee-card' ? cards : []},
        GM_getValue: k => structuredClone(values.get(k)),
        GM_setValue: (k,v) => values.set(k, structuredClone(v)),
        GM_deleteValue: k => values.delete(k),
        GM_xmlhttpRequest(opts) {
            const req = JSON.parse(opts.data);
            events.push(req);
            const reply = obj => opts.onload({status: 200, responseText: JSON.stringify(obj)});
            if (req.action === 'claim') claim = reply;
            else reply({ok: true, active: true, updated: true});
        },
        GM_openInTab: openTab,
        setTimeout(fn, ms) {
            if (ms !== 3500) { now += ms; queueMicrotask(fn); }
            return 1;
        },
        clearTimeout() {},
        setInterval(fn, ms) { timers.set(ms, fn); }
    });
    fixture.runInContext(ctx, {timeout: 1500});
    const a = ctx.api;
    function state(patch) {
        a.saveState({...a.blankState(a.todayStr()), ...patch});
    }
    function activity() {
        state({phase: 'activity', panelRun: 1, panelLease: 'a'.repeat(24), panelTab: a.tabId()});
    }
    async function runActivity() {
        activity();
        await a.onRewardsPage();
        await a.flushPanelResult();
        const finish = events.filter(e => e.action === 'finish');
        assert.equal(finish.length, 1);
        return finish[0];
    }
    return {a, ctx, fields, location, events, values, state, activity, runActivity, timers,
        now: () => now, shift: ms => now += ms,
        claim: () => claim({ok: true, started: true, runId: 2, lease: 'b'.repeat(24)})};
}
const card = (text, className = '') => ({innerText: text, className, getAttribute: () => '',
    querySelector: () => ({href: 'https://www.bing.com/fixture-only'})});
const checks = {
    async emptyDashboard() {
        assert.equal((await scenario().runActivity()).status, 'interrupted');
    },
    async blockedTab() {
        for (const open of [() => { throw Error('blocked'); }, () => null]) {
            const s = scenario([card('sample')], open);
            assert.equal((await s.runActivity()).status, 'failed');
            assert.equal(s.a.loadState().actsKeys.length, 0);
        }
    },
    async negativeLabels() {
        const {a} = scenario();
        for (const label of ['Incomplete', 'Not completed', 'Not yet done', '未完成', 'undone']) {
            assert.equal(a.cardDone(card(label)), false, label);
        }
        assert.equal(a.cardDone(card('', 'card--incomplete')), false);
        for (const label of ['Completed', 'Done', '已完成', '已领取']) assert.ok(a.cardDone(card(label)));
    },
    async controls() {
        const {a, fields, state} = scenario();
        const visible = () => ['start','pause','stop','act'].filter(k=>!fields['[data-act="'+k+'"]'].hidden);
        a.pauseRun('手动暂停');
        assert.equal(a.loadState().paused, false);
        a.render();
        assert.equal(fields['[data-act="pause"]'].disabled, true);
        assert.deepEqual(visible(), ['start','act']);
        state({running: true, phase: 'search'});
        a.render();
        assert.deepEqual(visible(), ['pause','stop']);
        a.pauseRun('手动暂停');
        assert.deepEqual(visible(), ['start','stop']);
        assert.equal(fields['[data-act="start"]'].disabled, false);
        assert.equal(fields['[data-act="start"]'].textContent, '继续');
        assert.equal(fields['[data-act="pause"]'].textContent, '停止');
    },
    async countdown() {
        const {a, fields, state} = scenario();
        state({running: true, count: 30, pendingSearch: true, runStartCount: 0, runTarget: 30, phase: 'search'});
        a.render();
        assert.equal(fields['[data-k="count"]'].textContent, '29/30');
        assert.equal(a.panelProgress(a.loadState()).count, 29);
        assert.notEqual(fields['[data-k="fill"]'].style.width, '100%');
    },
    async activityTimer() {
        const {a, state, fields} = scenario();
        state({count: 30, phase: 'activity'});
        a.render();
        assert.notEqual(fields['[data-k="timer"]'].textContent, '已完成');
    },
    async midnight() {
        const {a, activity, shift, events} = scenario();
        activity();
        shift(86400000);
        a.render();
        await a.connectionHeartbeat();
        assert.ok(events.some(e => e.runId === 1 && e.lease === 'a'.repeat(24)));
        a.stopRun();
        await a.flushPanelResult();
        assert.equal(a.loadState().date, a.todayStr());
        assert.equal(a.loadState().count, 0);
    },
    async noWorker() {
        const {a, activity, timers, values} = scenario();
        activity();
        a.startTicker(() => {});
        assert.ok(timers.has(30000));
        timers.get(30000)();
        assert.equal(values.get('lock').id, a.tabId());
        a.stopRun();
        timers.get(30000)();
        assert.ok(!values.has('lock'));
    },
    async cancelledClaim() {
        const {a, location, claim, events} = scenario();
        const pending = a.startRun();
        await new Promise(resolve => setImmediate(resolve));
        a.stopRun();
        claim();
        await pending;
        await a.flushPanelResult();
        assert.equal(a.loadState().running, false);
        assert.equal(location.pathname, '/dashboard');
        assert.ok(events.some(e => e.runId === 2 && e.status === 'stopped'));
    },
    async retryOnlyFailed() {
        const first = card('first'), second = card('second');
        second.querySelector = () => ({href: 'https://www.bing.com/second'});
        const opened = [];
        const s = scenario([first, second], url => {
            opened.push(url);
            return opened.length === 2 ? null : {};
        });
        assert.equal((await s.runActivity()).status, 'failed');
        assert.equal(s.a.loadState().actsKeys.length, 1);
        s.a.saveState({...s.a.loadState(), phase: 'activity', panelRun: 2, panelLease: 'b'.repeat(24),
            panelTab: s.a.tabId()});
        await s.a.onRewardsPage();
        await s.a.flushPanelResult();
        assert.equal(s.events.at(-1).status, 'success');
        assert.equal(opened.length, 3);
        assert.equal(opened[1], opened[2]);
        assert.equal(s.a.loadState().actsKeys.length, 2);
    },
    async stoppedDuringScan() {
        const s = scenario();
        s.activity();
        const scanning = s.a.onRewardsPage();
        await Promise.resolve();
        s.a.stopRun();
        await scanning;
        await s.a.flushPanelResult();
        assert.equal(s.a.loadState().status, '已停止');
        assert.deepEqual(s.events.filter(e => e.action === 'finish').map(e => e.status), ['stopped']);
    },
    async midnightCompletion() {
        const s = scenario([card('已完成')]);
        s.activity();
        s.shift(86400000);
        await s.a.onRewardsPage();
        await s.a.flushPanelResult();
        assert.equal(s.events.at(-1).runId, 1);
        assert.equal(s.events.at(-1).status, 'success');
        assert.equal(s.a.loadState().date, s.a.todayStr());
        assert.equal(s.a.loadState().phase, 'idle');
    },
    async previousTabAtMidnight() {
        const s = scenario();
        const other = 't7654321';
        s.shift(15 * 3600000 - 1000);
        s.state({phase: 'search', running: true, count: 12, panelRun: 1, panelTab: other});
        s.values.set('lock', {id: other, ts: s.now()});
        s.shift(2000);
        assert.equal(s.a.loadState().panelRun, 1, 'foreign owner still renewing');
        s.shift(181000);
        const fresh = s.a.loadState();
        assert.equal(fresh.running, false, 'abandoned run must not block another day');
        assert.equal(fresh.count, 0);
        assert.equal(fresh.date, s.a.todayStr());
        assert.equal(s.events.length, 0);
    },
    async foreignTab() {
        const s = scenario();
        s.state({running: true, phase: 'search', panelRun: 3, panelTab: 't7654321'});
        s.a.startTicker(() => {});
        s.timers.get(30000)();
        s.a.pauseRun('手动暂停');
        s.a.stopRun();
        assert.equal(s.a.loadState().running, true);
        assert.equal(s.a.loadState().paused, false);
        assert.ok(!s.values.has('lock'));
        assert.equal(s.events.length, 0);
    },
    async uiContract() {
        assert.match(source, /#brh-panel\.mini/);
        assert.match(source, /data-act="stop"/);
        assert.match(source, /data-k="status"/);
        assert.match(source, /data-o="miniMode"/);
        assert.match(source, /aria-label="拖动 Rewards 助手/);
        assert.match(source, /function panelTheme\(\)/);
    },
    async miniDragAndResize() {
        const {a,ctx,values} = scenario();
        const listeners = {}, fields = {}, classes = new Set();
        const listen = (name,cb) => { listeners[name] = cb; };
        const field = key => fields[key] ??= {style:{}, setAttribute(){}, addEventListener:listen,
            classList:{add(){},remove(){}}, focus(){}};
        const el = {style:{}, dataset:{}, querySelector:field, querySelectorAll:()=>[],
            addEventListener:listen, classList:{add(){},remove(){},contains:k=>classes.has(k),
                toggle(k,on){ if(on) classes.add(k); else classes.delete(k); }},
            get offsetWidth(){return classes.has('mini')?68:360;},
            get offsetHeight(){return classes.has('mini')?68:420;},
            getBoundingClientRect(){return {left:parseFloat(this.style.left),top:parseFloat(this.style.top)};}
        };
        ctx.window = {innerWidth:1000,innerHeight:700};
        ctx.addEventListener = listen;
        ctx.GM_addStyle = ()=>{};
        ctx.document.createElement = ()=>el;
        ctx.document.body.appendChild = ()=>{};
        values.set('ui_pos',{left:'1800px', top:'1100px'});
        a.injectPanel();
        const click = (act,detail=1)=>listeners.click({target:{closest:()=>({dataset:{act}})},detail});
        const pos = ()=>[el.style.left,el.style.top];
        assert.deepEqual(pos(), ['640px','280px']);
        click('fold');
        assert.equal(values.get('cfg').miniMode,true);
        assert.deepEqual(pos(), ['932px','632px']);
        const pointer = {pointerId:3,button:0,clientX:950,clientY:650,preventDefault(){}};
        listeners.pointerdown(pointer);
        listeners.pointermove({...pointer,clientX:800,clientY:500});
        listeners.pointerup(pointer);
        click('drag');
        assert.ok(classes.has('mini'));
        assert.deepEqual(pos(), ['782px','482px']);
        assert.equal(values.get('ui_pos').left,'782px');
        listeners.pointerdown(pointer);
        listeners.pointerup(pointer);
        click('drag');
        assert.equal(values.get('cfg').miniMode,false);
        assert.deepEqual(pos(), ['640px','280px']);
        click('fold');
        assert.equal(field('[data-o="miniMode"]').checked,true);
        assert.deepEqual(pos(), ['782px','482px']);
        ctx.window.innerWidth=600;
        listeners.resize();
        assert.deepEqual(pos(), ['532px','482px']);
        listeners.keydown({key:'ArrowLeft',preventDefault(){}});
        assert.equal(values.get('ui_pos').left,'517px');
        click('drag',0);
        assert.deepEqual(pos(), ['240px','280px']);
    },
    async successfulActivity() {
        const s = scenario([card('sample')]);
        assert.equal((await s.runActivity()).status, 'success');
        assert.equal(s.a.loadState().actsKeys.length, 1);
        const done = scenario([card('已完成')], () => { throw Error('unexpected open'); });
        assert.equal((await done.runActivity()).status, 'success');
        assert.equal(done.a.loadState().actsKeys.length, 0);
    }
};
async function regression() {
    await test();
    for (const [name, run] of Object.entries(checks)) {
        try { await run(); console.log('PASS', name); }
        catch (error) { console.error('FAIL', name, error.message); process.exitCode = 1; }
    }
}
regression().catch(error => { console.error(error); process.exitCode = 1; });
