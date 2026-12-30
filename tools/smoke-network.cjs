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

async function dashboardChecks() {
    const {readDashboard} = require('./panel/balance-browser.cjs');
    const address = 'https://rewards.bing.com/dashboard?form=test';
    let url = address;
    const page = {url:()=>url, evaluate:async (fn,arg)=>fn(arg)};
    const doc = global.document, loc = global.location, oldFetch = global.fetch;
    try {
        global.location = new URL(address);
        const sample = 'Microsoft Rewards\n2,107\nTest\n金牌会员\n详细信息\n还需积分: 19 · 还需完成活动: 2\n可用积分\n2,107\n兑换\n可领取\n0';
        const flight = value => ({textContent:'self.__next_f.push('+JSON.stringify([1,JSON.stringify({
            header:{availablePoints:value},membership:{pointsProgress:1,pointsRemaining:2}
        })])+')'});
        const check = async (text, expected, scripts = [], readyState = 'complete', busy = false) => {
            global.document = {body:{innerText:text},readyState,scripts,querySelectorAll:sel=>
                busy && sel.includes('aria-busy') ? [{innerText:'可用积分',getClientRects:()=>[1]}] : []};
            assert.deepEqual(await readDashboard(page), expected);
        };
        // Matching header and card are session evidence, not two independent balances.
        await check(sample, {points:null});
        const noAPI = {...page, goto:async url=>({url:()=>url,status:()=>url.endsWith('/dashboard')?200:401})};
        const {readRewardsBalance} = require('./panel/balance-browser.cjs');
        global.fetch=async()=>{throw new TypeError('offline')};
        assert.deepEqual(await readRewardsBalance(noAPI),{error:'balance_pending'});
        for (const value of [2107,840,0]){
            global.fetch=async()=>Response.json({dashboard:{userStatus:{isRewardsUser:true,availablePoints:value}}});
            assert.deepEqual(await readRewardsBalance(noAPI),{points:value});
        }
        await check(sample.replaceAll('2,107','0'), {points:null}, [flight(2107)]);
        await check(sample.replaceAll('2,107','840'), {points:null}, [flight(840),flight(2107)]);
        await check(sample, {points:null}, [flight(2107)], 'loading');
        await check(sample, {points:null}, [flight(2107)], 'complete', true);
        await check(sample, {points:null}, [flight(2107.5)]);
        await check(sample, {points:null}, [{textContent:'{"availablePoints":2107}'}]);
        await check(sample, {points:2107}, [flight(2107)]);
        await check(sample.replace('金牌会员\n详细信息','金牌会员 详细信息').replace('2,107\n兑换','2,107兑换'), {points:2107}, [flight(2107)]);
        let tick = 0;
        assert.equal(await readDashboard({...page,evaluate:async()=>tick++}), null);
        const calls = [];
        const result = await require('./panel/balance-browser.cjs').readRewardsBalance({...page,
            goto:async target=>{
                calls.push(target);
                if (target.endsWith('/getuserinfo')) throw new Error('net::ERR_FAILED');
                return {url:()=>target,status:()=>200};
            }
        });
        assert.deepEqual(result,{points:2107});
        assert.equal(calls.length,2);
        await check(sample.replaceAll('2,107','0'), {points:0}, [flight(0)]);
        await check('1,234\nGold member\nAvailable points\n1,234\nRedeem\nPoints to claim\n0',{points:1234},[flight(1234)]);
        for (const invalid of ['登录\n'+sample,sample.replace('金牌会员','游客'),
                sample.replace('可用积分','今日积分'),sample.replace('2,107','3,200'),
                sample.replaceAll('2,107','2,10'),sample.replace('可用积分\n2,107','可用积分\n—'),
                sample+'\n可用积分\n50',sample+'\nVerify your identity']) await check(invalid,null);
        for (url of ['https://rewards.bing.com/verify','https://other.invalid/dashboard','http://rewards.bing.com/dashboard']){
            await check(sample,null);
        }
        url = 'https://rewards.bing.com/?form=home';
        global.location = new URL(url);
        await check(sample, {points:2107}, [flight(2107)]);
        await check(sample.replace('可用积分\n2,107','可用积分：2,107'), {points:null});
        await check('立即登录\n' + sample, null, [flight(2107)]);
        await check(sample.replace('金牌会员', '游客'), null, [flight(2107)]);
        await check(sample.replace('2,107','2,100'), null, [flight(2107)]);
        await check(sample + '\n验证你的身份', null, [flight(2107)]);
    } finally {
        global.fetch=oldFetch;
        if (doc===undefined) delete global.document; else global.document=doc;
        if (loc===undefined) delete global.location; else global.location=loc;
    }
}

async function balanceChecks() {
    const {readRewardsBalance, readSessions, networkError, browserArgs} = require('./panel/balance-browser.cjs');
    for (const [code, reason] of [
        ['ERR_TUNNEL_CONNECTION_FAILED','proxy_connection'], ['407 Proxy Authentication Required','proxy_auth'],
        ['ERR_CERT_AUTHORITY_INVALID','certificate'], ['ERR_SSL_PROTOCOL_ERROR','tls'],
        ['ERR_TIMED_OUT','timeout']
    ]) assert.equal(networkError(new Error(code)), reason);
    const previous = process.env.REWARDS_BROWSER_DIRECT;
    try {
        process.env.REWARDS_BROWSER_DIRECT='0';
        assert.deepEqual(browserArgs(), []);
        process.env.REWARDS_BROWSER_DIRECT='1';
        assert.deepEqual(browserArgs(), process.platform === 'win32' ? ['--no-proxy-server'] : []);
    } finally {
        if (previous == null) delete process.env.REWARDS_BROWSER_DIRECT;
        else process.env.REWARDS_BROWSER_DIRECT=previous;
    }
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
    assert.deepEqual(await read(401,{},503),{error:'network'});
    assert.deepEqual(await read(403,{}), {error:'forbidden'});
    assert.deepEqual(await read(401,{},403), {error:'forbidden'});
    let limited = 0;
    assert.deepEqual(await readRewardsBalance({goto:async url=>{
        limited++;
        return {url:()=>url,status:()=>429};
    }}), {error:'rate_limited'});
    assert.equal(limited,1);
    const dashboard = 'https://rewards.bing.com/dashboard';
    const {probeRewards,confirmRewards} = require('./panel/balance-browser.cjs');
    const probe = {url:()=>dashboard,evaluate:async(fn,arg)=>fn(arg)};
    const originalFetch = global.fetch, originalLocation = global.location;
    try {
        global.location = new URL(dashboard);
        const {probeBingLogin} = require('./panel/balance-browser.cjs');
        const bing = 'https://www.bing.com/';
        let closed = 0;
        const tab = {url:()=>bing, goto:async()=>({status:()=>200}),evaluate:probe.evaluate,close:async()=>closed++};
        const context = {newPage:async()=>tab};
        global.location = new URL(bing);
        const validUser = {isRewardsUser:true};
        for(const [userInfo,userStatus,expected] of [
            [validUser,{...validUser,availablePoints:0},{points:0}],
            [{...validUser,balance:52},validUser,{points:52}],
            [validUser,validUser,{points:null}],
            [validUser,{availablePoints:20},{error:'unconfirmed'}],
            [{isRewardsUser:false},validUser,{error:'unconfirmed'}]
        ]){
            global.fetch=async()=>Response.json({userInfo,flyoutResult:{userStatus}});
            assert.deepEqual(await probeBingLogin(context),expected);
        }
        tab.url=()=> 'https://login.live.com/proofs/check';
        assert.deepEqual(await probeBingLogin(context),{error:'verification'});
        assert.equal(closed,6);
        global.location = new URL(dashboard);
        for(const [status,error] of [[403,'forbidden'],[407,'proxy_auth'],[429,'rate_limited'],
                [503,'network'],[401,'unconfirmed'],[200,'unconfirmed']]){
            global.fetch=async()=>new Response('not json',{status});
            assert.deepEqual(await probeRewards(probe),{error});
            assert.equal(await confirmRewards(probe),null);
        }
        for(const [name,error] of [['TimeoutError','timeout'],['TypeError','network']]){
            global.fetch=async()=>{throw Object.assign(new Error('private'),{name});};
            assert.deepEqual(await probeRewards(probe),{error});
        }
        for(const url of ['https://rewards.bing.com/api/getuserinfo?locale=en',
                'https://rewards.bing.com/dashboard','https://login.live.com/api/getuserinfo']){
            global.fetch=async(_,options)=>{
                assert.equal(options.mode,'same-origin');
                assert.equal(options.redirect,'follow');
                return {ok:true,redirected:true,url,json:async()=>({dashboard:{userStatus:validUser}})};
            };
            assert.deepEqual(await confirmRewards(probe),url.includes('?locale=')?{points:null}:null);
        }
        for(const userStatus of [{isRewardsUser:true,availablePoints:0},{isRewardsUser:true},{availablePoints:12}]){
            global.fetch=async()=>Response.json({dashboard:{userStatus}});
            assert.deepEqual(await confirmRewards(probe),userStatus.isRewardsUser?{points:userStatus.availablePoints??null}:null);
        }
    } finally {
        global.fetch=originalFetch;
        if(originalLocation===undefined) delete global.location;
        else global.location=originalLocation;
    }
    const page = {
        goto: async url => ({url:()=>url, status:()=>url===dashboard?200:401}),
        url:()=>dashboard, evaluate:async()=>({points:0})
    };
    assert.deepEqual(await readRewardsBalance(page), {points:0});
    page.evaluate=async()=>({status:401});
    assert.deepEqual(await readRewardsBalance(page), {error:'needs_login'});
    page.evaluate=async()=>({status:403});
    assert.deepEqual(await readRewardsBalance(page), {error:'forbidden'});
    page.evaluate=async()=>({error:'timeout'});
    assert.deepEqual(await readRewardsBalance(page), {error:'timeout'});
    page.evaluate=async()=>({points:null});
    assert.deepEqual(await readRewardsBalance(page), {error:'balance_pending'});
    for (const [message,reason] of [['ERR_CERT_DATE_INVALID','certificate'],['ERR_PROXY_CONNECTION_FAILED','proxy_connection']]) {
        let calls=0;
        const stopped=await readRewardsBalance({goto:async()=>{calls++; throw new Error(message);}});
        assert.deepEqual(stopped,{error:reason});
        assert.equal(calls,1);
    }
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
        // A closed connection, slow retry and a sign-in redirect must not
        // consume the entire budget before a usable dashboard can load.
        const start=now;
        let primaryCalls=0, snapshots=0, location='about:blank';
        const slowPage={
            goto:async (url,{timeout})=>{
                location=url;
                if(url===dashboard){
                    if(timeout<8000) throw new Error('ERR_TIMED_OUT');
                    now+=8000;
                    return {url:()=>url,status:()=>200};
                }
                if(++primaryCalls===1){
                    now+=2500;
                    throw new Error('ERR_CONNECTION_CLOSED');
                }
                now+=Math.min(27000,timeout);
                if(timeout<27000) throw new Error('ERR_TIMED_OUT');
                location='https://login.live.com/sign-in';
                return {url:()=>location,status:()=>200};
            },
            url:()=>location,
            locator:()=>({first:()=>({isVisible:async()=>false})}),
            evaluate:async(_,arg)=>arg?{error:'network'}:++snapshots<3?null:{value:2107,verified:true},
            waitForTimeout:async ms=>{now+=ms;}
        };
        const delayedTrace=[];
        assert.deepEqual(await readRewardsBalance(slowPage,delayedTrace,start+55000),{points:2107});
        assert.ok(now-start<55000);
        assert.equal(delayedTrace.at(-1).stage,'dashboard');
        assert.equal(snapshots,4);
        // Dashboard can redirect to the home page before its points card
        // renders. API rejections must not hide an authenticated dashboard.
        let homeReads = 0;
        const homeRedirect = {...slowPage,
            goto:async url=>{
                location=url===dashboard?'https://rewards.bing.com/?lang=en':url;
                return {url:()=>location,status:()=>url===dashboard?200:401};
            },
            evaluate:async(_,arg)=>arg?{status:401}:++homeReads<3?null:{value:2107,verified:true},
        };
        assert.deepEqual(await readRewardsBalance(homeRedirect,[],now+55000,true),{points:2107});
        assert.equal(homeReads,4);
        // A form on the first, shortened attempt is not a final rejection.
        const redirectPage = {...slowPage,
            goto:async url=>{
                location=url===dashboard ? url : 'https://login.live.com/sign-in';
                return {url:()=>location,status:()=>200};
            },
            locator:selector=>({first:()=>({isVisible:async()=>selector.includes('password')})})
        };
        assert.deepEqual(await readRewardsBalance(redirectPage), {points:2107});
        assert.deepEqual(await readRewardsBalance({...redirectPage,goto:async()=>{
            location='https://login.live.com/proofs/check';
            return {url:()=>location,status:()=>200};
        }}),{error:'verification'});
        const webSteps=[];
        let webClosed=0;
        const webBrowser={newContext:async()=>({
            newPage:async()=>({
                goto:async(url,options)=>{
                    webSteps.push([url,options.waitUntil]);
                    return {url:()=>url,status:()=>200};
                },
                url:()=>dashboard,
                evaluate:async()=>({value:2107,verified:true})
            }),
            close:async()=>{webClosed++;}
        })};
        const webState=JSON.stringify({cookies:[{name:'RPSSecAuth',value:'fixture'}]});
        assert.deepEqual(await readSessions(webBrowser,[webState]),{points:2107});
        assert.deepEqual(webSteps,[[dashboard,'commit']]);
        assert.equal(webClosed,1);
        const webFallback=async (status, target=dashboard)=>{
            let calls=0;
            const result=await readRewardsBalance({
                goto:async url=>{
                    calls++;
                    return url===dashboard
                        ? {url:()=>target,status:()=>status}
                        : {url:()=>url,status:()=>200,headerValue:async()=>null,
                            body:async()=>Buffer.from(JSON.stringify({dashboard:valid.flyoutResult}))};
                }
            },[],now+55000,true);
            return {result,calls};
        };
        assert.deepEqual(await webFallback(503),{result:{points:51},calls:2});
        assert.deepEqual(await webFallback(429),{result:{error:'rate_limited'},calls:1});
        assert.deepEqual(await webFallback(200,'https://login.live.com/verify'),{result:{error:'verification'},calls:1});
        let attempts=0;
        const trace=[];
        const recovered=await readRewardsBalance({goto:async url=>{
            if(++attempts===1) throw new Error('tls handshake eof');
            return {url:()=>url,status:()=>200,headerValue:async()=>null,
                body:async()=>Buffer.from(JSON.stringify({dashboard:valid.flyoutResult}))};
        }},trace);
        assert.deepEqual(recovered,{points:51});
        assert.equal(attempts,2);
        assert.equal(trace[0].code,'TLS_HANDSHAKE_EOF');
        attempts=0;
        assert.deepEqual(await readRewardsBalance({goto:async()=>{
            attempts++; throw new Error('tls handshake eof');
        }}),{error:'tls'});
        assert.equal(attempts,2);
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

async function interactiveLoginChecks() {
    const {openLoginPage, waitForLogin} = require('./login.js');
    const home = 'https://rewards.bing.com/';
    const originalNow = Date.now, originalTimer = global.setTimeout;
    let now = 0;
    try {
        Date.now = () => now;
        global.setTimeout = (fn, ms) => { now += ms; queueMicrotask(fn); };
        const opening = async (first, second) => {
            const diagnostic = {trace:[]};
            const steps = [first, second];
            const error = await openLoginPage({
                url:()=> 'about:blank', isClosed:()=>false, goto: async () => {
                    const step = steps.shift();
                    if (typeof step === 'string') throw Error(step + ' https://private.invalid/?redact');
                    return {status:()=>step};
                }
            }, diagnostic);
            assert(!JSON.stringify(diagnostic).includes('private'));
            return {error, ...diagnostic};
        };
        assert.deepEqual(await opening(503), {error:'network', stage:'rewards',
            trace:[{stage:'rewards',status:503,reason:'network'}]});
        const failure = await opening('ERR_NAME_NOT_RESOLVED','ERR_PROXY_CONNECTION_FAILED');
        assert.equal(failure.error,'proxy_connection');
        assert.equal(failure.stage,'signin');
        assert.deepEqual(failure.trace.map(x=>x.code),['ERR_NAME_NOT_RESOLVED','ERR_PROXY_CONNECTION_FAILED']);
        assert.equal((await opening('ERR_NAME_NOT_RESOLVED',429)).error,'rate_limited');

        const run = async ({address=home, card=()=>null, api=()=>({error:'network'}), options={},
                            altCard, blocked=false, hint=true, deadline=60000, fromSignIn=false, tabStatus=200}={}) => {
            now = 0;
            const trace = [], tabs = [];
            let calls = 0, closed = 0, onFailure;
            const page = {
                url:()=>address, isClosed:()=>false, locator:()=>({count:async()=>Number(blocked)}),
                on:(_,cb)=>{onFailure=cb;}, off:()=>{onFailure=null;},
                evaluate:async (_,arg) => {
                    if (!arg) return card(now);
                    calls++;
                    return api({showPrompt:()=>{blocked=true;}, setUrl:url=>{address=url;}, fail:code=>onFailure({
                        resourceType:()=> 'fetch', url:()=>arg.url,
                        failure:()=>({errorText:code + ' private@example.invalid'})
                    })});
                }
            };
            const ctx = {
                pages:()=>[page],
                cookies:async()=>hint ? [{name:'RPSSecAuth'}] : [],
                newPage:async()=>{
                    let target;
                    return {goto:async url=>{tabs.push(url);target=url;return {status:()=>tabStatus};},
                        url:()=>target, isClosed:()=>false, close:async()=>closed++, locator:page.locator,
                        evaluate:async (_,arg)=>arg ? {error:'network'} : altCard};
                }
            };
            const result = await waitForLogin(page,ctx,deadline,trace,fromSignIn,options);
            assert.equal(closed,tabs.length);
            assert(!onFailure);
            return {result,trace,tabs,calls};
        };
        const stable = {value:2107,verified:true};
        const pending = await run({card:()=>({value:0,verified:false})});
        assert.deepEqual(pending.result,{dashboardLogin:true,points:null});
        assert.equal(pending.calls,0);
        const late = await run({address:home+'dashboard',card:ms=>ms>=24000?stable:null});
        assert.deepEqual(late.result,{dashboardLogin:true,points:2107});
        assert(late.calls < 5);
        const elsewhere = await run({address:home+'earn',altCard:stable});
        assert.deepEqual(elsewhere.result,{dashboardLogin:true,points:2107});
        assert.deepEqual(elsewhere.tabs,[home+'dashboard']);
        const landing = await run({address:'https://account.microsoft.com/',fromSignIn:true,altCard:stable});
        assert.deepEqual(landing.result,{dashboardLogin:true,points:2107});
        const offline = await run({address:'https://account.microsoft.com/',fromSignIn:true,tabStatus:503});
        assert.equal(offline.tabs.length,2);
        assert.equal(offline.result.error,'network');
        assert.equal(now,60000);
        const prompt = await run({api:({showPrompt})=>{showPrompt();return {points:99};}});
        assert.equal(prompt.result.error,'unconfirmed');
        assert.equal(prompt.calls,1);
        const broken = await run({api:({fail})=>{fail('ERR_CONNECTION_RESET');return {error:'network'};}});
        assert.equal(broken.result.error,'network');
        assert.equal(broken.calls,5);
        assert.equal(now,60000);
        assert(broken.trace.some(t=>t.stage==='primary' && t.code==='ERR_CONNECTION_RESET'));
        assert(!JSON.stringify(broken.trace).includes('private'));
        const recovered = await run({card:ms=>ms>=52000?stable:null});
        assert.equal(recovered.calls,5);
        assert.deepEqual(recovered.result,{dashboardLogin:true,points:2107});
        const diagnostic = {};
        const typing = await run({blocked:true,deadline:900000,options:{diagnostic,pauseMs:900000}});
        assert.equal(typing.calls,0);
        assert.equal(now,1800000);
        assert.equal(diagnostic.endReason,'wait_timeout');
        assert.equal(diagnostic.inputPending,true);
        assert.equal(diagnostic.openPages,1);
        const lost = {};
        now = 0;
        await waitForLogin({isClosed:()=>true},{pages:()=>[],browser:()=>({isConnected:()=>false})},
            60000,[],false,{diagnostic:lost});
        assert.equal(lost.endReason,'browser_disconnected');
        assert.equal(lost.openPages,0);
        const closed = {};
        await waitForLogin({isClosed:()=>true},{pages:()=>[]},60000,[],false,{diagnostic:closed});
        assert.equal(closed.endReason,'pages_closed');
        assert.equal(closed.originalClosed,true);
        // A second factor can appear between confirmation and saving. Reject
        // the stale snapshot and resume on the new page after verification.
        now = 0;
        let snapshots = 0;
        const first = {
            isClosed:()=>snapshots>0, url:()=>home, locator:()=>({count:async()=>0}),
            evaluate:async()=>stable,
        };
        const popup = {
            ...first, isClosed:()=>false,
            url:()=>now<10000?'https://login.live.com/proofs/check':home+'dashboard',
        };
        const handoff = {
            pages:()=>snapshots?[popup]:[first],
            cookies:async()=>[{name:'RPSSecAuth'}],
            storageState:async()=>({snapshot:++snapshots}),
        };
        const saved = await waitForLogin(first,handoff,20000,[],false,{capture:true});
        assert(now>=10000);
        assert.equal(saved.page,popup);
        assert.deepEqual(saved.state,{snapshot:2});
        // An unrelated tab left behind is not a reason to wait forever.
        const unrelated = {...popup, url:()=> 'https://other.invalid/'};
        now = 0;
        const ended = {};
        await waitForLogin(first,{pages:()=>[unrelated]},20000,[],false,{diagnostic:ended});
        assert.equal(ended.endReason,'pages_closed');
        assert.equal(ended.openPages,0);
        // A slow popup may outlive the original page before the first
        // navigation commits. A later unrelated Rewards tab cannot hide a card.
        now = 0;
        const delayedPopup = {...popup, url:()=>now<12000?'about:blank':home+'dashboard'};
        const slowHandoff = {...handoff, pages:()=>[delayedPopup]};
        assert.equal((await waitForLogin(first,slowHandoff,30000)).points,2107);
        const extra = {...popup, url:()=>home+'earn', evaluate:async()=>null};
        const multiple = {...handoff, pages:()=>[delayedPopup,extra]};
        assert.equal((await waitForLogin(first,multiple,30000)).points,2107);
        now = 0;
        const blank = {...popup, url:()=> 'about:blank'};
        const stalled = {};
        await waitForLogin(first,{pages:()=>[blank]},60000,[],false,{diagnostic:stalled});
        assert.equal(stalled.endReason,'page_load_timeout');
        assert.equal(stalled.openPages,1);
        assert(now>=30000 && now<60000);
        now = 0;
        const framed = {...delayedPopup, url:()=>now<42000?'about:blank':home,
            frames:()=>[{locator:()=>({count:async()=>Number(now<42000)})}]};
        const inFrame = {...handoff,pages:()=>[framed]};
        assert.equal((await waitForLogin(first,inFrame,20000,[],false,{pauseMs:40000})).points,2107);
        // A verification challenge on a helper tab needs user interaction.
        // The worker must leave it open and wait for its return to Rewards.
        for (const entry of ['account','rewards','bing']) {
            now = 0;
            let helper, closedAt=0, challengeAt=0;
            const origin = {...extra,url:()=>entry==='account'?'https://account.microsoft.com/':
                entry==='bing'?home+'dashboard':home+'earn',evaluate:async(_,arg)=>arg?{error:'network'}:null};
            const context = {
                ...handoff, pages:()=>helper?[origin,helper]:[origin],
                newPage:async()=>helper={
                    ...popup,
                    goto:async()=>{challengeAt=now;return {status:()=>200};},
                    url:()=>now<challengeAt+8000?'https://login.live.com/proofs/check':home+'dashboard',
                    close:async()=>{closedAt=now;helper=null;},
                }
            };
            const result = await waitForLogin(origin,context,40000,[],entry==='account');
            assert.equal(result.points,2107,entry);
            assert.equal(closedAt,0,entry);
            assert(now>=challengeAt+8000);
        }
        const expired = await run({api:()=>({status:401})});
        assert.equal(expired.result.error,'unconfirmed');
        assert.equal(expired.tabs.length,0);
        const html = await run({address:home+'earn',api:()=>({status:200,unreadable:true}),altCard:stable});
        assert.equal(html.result.points,2107);
        const negative = await run({address:home+'earn',api:()=>null,altCard:stable});
        assert.equal(negative.result.error,'unconfirmed');
        assert.equal(negative.tabs.length,0);
        for (const [status,error] of [[403,'forbidden'],[429,'rate_limited'],[407,'proxy_auth']]) {
            const stop = await run({api:()=>({status})});
            assert.deepEqual(stop.result,{error});
            assert.equal(stop.calls,1);
            assert.equal(stop.tabs.length,0);
        }
        const moved = await run({api:({setUrl})=>{setUrl(home+'verify');return {points:10};}});
        assert.equal(moved.result.error,'verification');
        for (const options of [{blocked:true,card:()=>stable},{hint:false,card:()=>stable},{address:'https://other.invalid/'},
                               {address:'https://account.microsoft.com/',altCard:stable}]) {
            const invalid = await run(options);
            assert.equal(invalid.result.error,'unconfirmed');
            assert.equal(invalid.calls,0);
        }
    } finally {
        Date.now = originalNow;
        global.setTimeout = originalTimer;
    }
}

async function test() {
    await mobileRecovery();
    await dashboardChecks();
    await interactiveLoginChecks();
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
