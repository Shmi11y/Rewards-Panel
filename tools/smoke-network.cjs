'use strict';
const assert = require('node:assert/strict');
const {installRecovery, directAccounts} = require('./task-network.cjs');
const BrowserFunc = require('./app/dist/browser/BrowserFunc.js').default;
const waits = [];
installRecovery(BrowserFunc, async ms => waits.push(ms));

async function mobileRecovery() {
    const {installMobileRecovery} = require('./task-network.cjs');
    const {default: Http} = require('./app/dist/util/Http.js');
    const {Login} = require('./app/dist/browser/auth/Login.js');
    const {Impit} = require('./app/node_modules/impit');
    const {URLs} = require('./app/dist/constants/urls.js');
    const url = URLs.auth.oauthToken;
    assert.equal(new URL(url).hostname, 'login.microsoftonline.com');
    const events = [], clients = [], sleeps = [];
    let responses = [];
    const original = Impit.prototype.fetch;
    const request = Http.prototype.request;
    const getToken = Login.prototype.getAppAccessToken;
    Impit.prototype.fetch = async function (endpoint, init) {
        assert.equal(endpoint, url);
        assert.equal(init.method, 'POST');
        clients.push(this);
        const result = responses.shift();
        if (result instanceof Error) throw result;
        return new Response(result === 200 ? '{"access_token":"fixture"}' : '{}', {status:result});
    };
    try {
        installMobileRecovery(Http, Login, url, event => events.push(event), async ms => sleeps.push(ms));
        const login = new Login({http:new Http({url:'', proxyHttp:false}),
            config:{workers:{doDailyCheckIn:true}}, logger:{debug(){}, info(){}, warn(){}, error(){}}});
        const page = {request:{get:async () => ({url:()=>URLs.auth.oauthRedirect+'?code=fixture',status:()=>200})}};
        const attempt = () => login.getAppAccessToken(page,'test@example.invalid');
        const eof = new Error('Connect, UnexpectedEof, tls handshake eof');
        responses = [eof,eof,200];
        assert.equal(await attempt(), 'fixture');
        assert.deepEqual(sleeps, [3000,8000]);
        assert.equal(new Set(clients).size, 3);
        assert.equal(events.length, 0);
        for (const [failure, reason, attempts] of [[eof,'tls',3], [407,'proxy',1], [403,'authorization',1],
            [new Error('certificate expired'),'certificate',1], [new Error('timed out'),'network',1]]) {
            responses = Array(attempts).fill(failure);
            clients.length = 0;
            assert.equal(await attempt(), '');
            assert.equal(clients.length, attempts);
            const event = events.pop();
            assert.equal(event.reason, reason);
            assert.deepEqual(event.tasks, ['doDailyCheckIn']);
        }
    } finally {
        Impit.prototype.fetch = original;
        Http.prototype.request = request;
        Login.prototype.getAppAccessToken = getToken;
    }
}

async function balanceChecks() {
    const {readRewardsBalance, readSessions} = require('./panel/balance-browser.cjs');
    async function read(status, data, dashboard = 200) {
        const codes = [401,dashboard,401,status];
        const page = {goto: async url => {
            const code = codes.shift();
            return {url:()=>url,status:()=>code,headerValue:async()=>null,
                body:async()=>Buffer.from(JSON.stringify(data))};
        }};
        const trace = [];
        const result = await readRewardsBalance(page,trace);
        assert.deepEqual(trace.map(item=>item.status),[401,dashboard,401,status]);
        return result;
    }
    assert.deepEqual(await read(200,{flyoutResult:{userStatus:{isRewardsUser:true, availablePoints:0}}}),{points:0});
    assert.deepEqual(await read(200,{}),{error:'unconfirmed'});
    assert.deepEqual(await read(401,{}),{error:'needs_login'});
    assert.deepEqual(await read(503,{}),{error:'network'});
    assert.deepEqual(await read(407,{}),{error:'proxy_auth'});
    const valid = {flyoutResult:{userStatus:{isRewardsUser:true, availablePoints:51}}};
    const first = [];
    const direct = await readRewardsBalance({goto:async url=>({
        url:()=>url, status:()=>200, headerValue:async()=>null,
        body:async()=>Buffer.from(JSON.stringify({dashboard:valid.flyoutResult}))
    })}, first);
    assert.deepEqual(direct,{points:51});
    assert.deepEqual(first.map(item=>item.stage),['primary']);
    assert.deepEqual(await read(200,valid,401),{points:51});
    assert.deepEqual(await read(200,valid,503),{points:51});

    const originalNow = Date.now, originalTimer = global.setTimeout;
    let now = 1000;
    const closed = [];
    const browser = {newContext:async ({storageState})=>{
        const id = storageState.cookies[0].value;
        const at = now;
        const login = 'https://login.live.com/sign-in';
        const page = {
            goto:async url=>({
                url:()=>id==='verify'?'https://login.live.com/proofs/check':url.endsWith('/dashboard')?login:url,
                status:()=>200,headerValue:async()=>null,body:async()=>Buffer.from(JSON.stringify(valid))
            }),
            url:()=>id==='slow' && now-at>=9300?'https://rewards.bing.com/callback':login,
            locator:selector=>({first:()=>({isVisible:async()=>selector.includes('password')})}),
            waitForLoadState:async()=>{}
        };
        return {newPage:async()=>page,close:async()=>closed.push(id)};
    }};
    const state = value=>JSON.stringify({cookies:[{value}]});
    try {
        Date.now = ()=>now;
        global.setTimeout = (fn,ms)=>{ now+=ms; queueMicrotask(fn); };
        assert.deepEqual(await readSessions(browser,[state('expired'),state('slow')]),{points:51});
        assert.deepEqual(closed,['expired','slow']);
        closed.length=0;
        assert.equal((await readSessions(browser,[state('verify'),state('slow')])).error,'verification');
        assert.deepEqual(closed,['verify']);
        assert.equal((await readSessions(browser,[state('expired')])).error,'needs_login');
    } finally {
        Date.now = originalNow;
        global.setTimeout = originalTimer;
    }
}

async function test() {
    await mobileRecovery();
    await balanceChecks();
    console.log('Mobile connection recovery and balance fallback passed');
    const proxy = {url: 'http://localhost', port: 8888, username: 'fixture', password: 'fixture', proxyHttp: true};
    const accounts = [{proxy}];
    assert.deepEqual(directAccounts(accounts)[0].proxy, {url:'', port:0, username:'', password:'', proxyHttp:false});
    assert.equal(accounts[0].proxy.url, 'http://localhost');
    const logger = {warn(){}, info(){}, debug(){}, error(){}};
    const calls = [];
    const func = new BrowserFunc({logger, isMobile:true, http:{request: async ({method,url}) => {
        assert.equal(method,'GET');
        calls.push(new URL(url).hostname);
        if (calls.length === 1) throw new Error('UnexpectedEof: tls handshake eof');
        return {data:{dashboard:{}}, headers:{}};
    }}});
    func.useFlyoutDashboardFallback = true;
    await func.getDashboardData([]);
    assert.deepEqual(calls, ['www.bing.com', 'rewards.bing.com']);
    assert.deepEqual(waits, [3000]);
    waits.length = 0;
    func.bot.http.request = async () => { throw new Error('tls handshake eof'); };
    await assert.rejects(func.getDashboardData([]), /tls handshake eof/);
    assert.deepEqual(waits, [3000,8000,15000]);
    assert.equal(func.useFlyoutDashboardFallback, false);
    waits.length = 0;
    for (const message of ['certificate expired', '407 Proxy Authentication Required', 'HTTP 403', 'login required']) {
        func.useFlyoutDashboardFallback = true;
        func.bot.http.request = async () => { throw new Error(message); };
        await assert.rejects(func.getDashboardData([]), error => error.message === message);
    }
    assert.deepEqual(waits, []);
    console.log('Dashboard recovery, retry limits, permanent errors and proxy isolation passed');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
