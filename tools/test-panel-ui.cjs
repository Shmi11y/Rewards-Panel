'use strict';
// Render the installed panel against synthetic local responses. No tasks or external requests.
const assert = require('node:assert/strict');
const path = require('node:path');
const root = process.cwd();
const html = require('node:fs').readFileSync(path.join(root, 'panel/index.html'));
const {chromium} = require(path.join(root, 'app/node_modules/patchright'));
const origin = 'http://127.0.0.1:18872';
const first = 'sam1@example.test', second = 'sam2@example.test';
const accounts = [first,second].map((email,i) => ({
    email, alias: 'Demo '+i, group:'Demo', geo:'auto', active:i===0, enabled:true,
    loggedIn:true, sessionHours:1, points:null, balance:100+i,
}));
const actions = [{time:'08:00:00', title:'Fixture', points:7, balance:101}];
const now = Math.floor(Date.now()/1000);
const run = {id:1,source:'daily',mode:'automatic',startedAt:now-120,finishedAt:now-60,points:7,
    status:'success',pointsOutcome:'increased',accounts:[{email:first,status:'success',points:7}]};
const schedule = {mode:'daily',participation:'automatic',times:['09:30'],groups:{'09:30':'Demo'},
    supportsBoot:true,daemonAlive:true,retry:1,weekdaysOnly:true,catchUpMode:'latest',catchUpMinutes:90};
const status = {app:{platform:'windows',browser:'chromium',root:'Demo',home:'Demo',nodeOk:true,entryOk:true},
    schedule,running:false,log:{gained:7,actionCount:1,actions,activityByTime:[],errors:[]},
    riskAcknowledged:true,guidance:{modeSelected:true},recentRuns:[run],latestRun:run,
    noticeCount:0,noticeMuted:[],accounts:{active:first,items:accounts,totalPoints:7},
    env:{email:first},cacheBytes:0};
const lines = [
    {lvl:'info',text:'[sam****] [INFO] first'},
    {lvl:'warn',text:'[abc****] [WARN] second'},
    {lvl:'error',text:'[abc****] [ERROR] third'},
];
const prefs = {theme:'light',finish:'minimal',onlyActive:false};
const config = {clusters:1, headless:true, 'workers.doDailySet':true};
const loginDiagnostic = '最近一次登录异常\n浏览器：Microsoft Edge\n阶段：打开 Rewards\n错误：ERR_NAME_NOT_RESOLVED';
const responses = {
    '/api/status':status, '/api/actions':{actions}, '/api/runs':{runs:[run]},
    '/api/prefs':prefs, '/api/config':{items:config}, '/api/logs':{lines},
    '/api/ui':{ok:true}, '/api/notifications':{notifications:[],unread:0,muted:[]},
    '/api/selftest':{checks:[]}, '/api/update/status':{state:'idle'}, '/api/update/rollback':{},
    '/api/feedback/tickets':{ok:true,tickets:[]},
    '/api/accounts/login':{ok:true,job:'fixture'},
    '/api/login-status':{state:'failed',msg:'无法解析 Rewards 域名'},
};

async function testLoginRecovery(page) {
    const login = page.locator('#accGrid [data-act=login]').first();
    const startPath = '**/api/accounts/login', pollPath = '**/api/login-status?*';
    let starts = 0, polls = 0;
    const start = route=>route.fulfill({json:{ok:true,job:'reconnect-'+(++starts)}});
    const poll = route=>{
        if (starts>1) return route.fulfill({json:{state:'unknown'}});
        if (++polls<=4) return route.fulfill({status:503});
        return route.fulfill({json:{state:'saved',balanceSaved:true,msg:'登录已恢复'}});
    };
    await page.route(startPath,start);
    await page.route(pollPath,poll);
    try {
        await login.dblclick();
        await page.waitForSelector('#toast:has-text("正在重连")');
        assert.equal(starts,1);
        await page.waitForSelector('#toast:has-text("登录已恢复")');
        assert.equal(polls,5);
        await login.click();
        await page.waitForSelector('#toast:has-text("找不到本次登录记录")');
        assert.equal(starts,2);
        assert(await page.isHidden('#accountLoginFeedback'));
        console.log('PASS duplicate login clicks, recovery after four failed polls and missing job notice');
    } finally {
        await page.unroute(startPath,start);
        await page.unroute(pollPath,poll);
    }
}

async function testBalanceResults(page) {
    const path = '**/api/balance/sync';
    const select = email=>{
        status.accounts.active=email;
        for (const row of accounts) row.active=row.email===email;
    };
    let attempt=0;
    const sync = route=>{
        attempt++;
        if (attempt===1) {
            select(second);
            status.balanceSync={state:'failed',syncId:'other',reason:'needs_login',message:'Other account'};
        } else if (attempt===2) {
            status.balanceSync={state:'ready',syncId:'replaced',balance:900};
        } else {
            status.balanceSync={state:'ready',syncId:'current',balance:101};
        }
        return route.fulfill({json:{ok:true,syncId:'current'}});
    };
    await page.route(path,sync);
    try {
        for (const expected of ['账号已切换','同步状态已变化','余额同步完成']) {
            await page.click('#syncBalance');
            await page.waitForSelector('#toast:has-text("'+expected+'")',{timeout:5000});
        }
        assert.equal(attempt,3);
        console.log('PASS balance results stay bound to the requested account and sync job');
    } finally {
        select(first);
        delete status.balanceSync;
        await page.unroute(path,sync);
    }
}

async function testLoginFeedback(page) {
    const preview = async () => {
        await page.click('#prepareFeedback');
        await page.waitForSelector('#feedbackPreview');
        return page.inputValue('#feedbackDraft');
    };
    await page.locator('#accGrid [data-act=login]').first().click();
    await page.click('#accountLoginFeedback button');
    assert.equal(await page.inputValue('#feedbackType'),'登录问题');
    assert.equal(await page.inputValue('#feedbackDescription'),'登录失败：无法解析 Rewards 域名');
    assert(await page.isVisible('#feedbackLoginHint'));
    assert(!await page.isChecked('#feedbackIncludeReport'));
    const draft=await preview();
    assert(draft.includes(loginDiagnostic));
    assert(!draft.includes(first));
    assert(await page.isDisabled('#hubSend'));
    await page.check('#hubConsent');
    await page.fill('#feedbackDraft',draft.replace(loginDiagnostic,'').trimEnd());
    assert(!await page.isChecked('#hubConsent'));
    assert(await page.isDisabled('#hubSend'));
    assert(await page.isHidden('#openFeedbackIssue'));
    await page.click('#checkFeedbackLinks');
    await page.waitForSelector('#openFeedbackIssue');
    assert(!(await page.inputValue('#feedbackDraft')).includes('最近一次登录异常'));
    await page.check('#feedbackIncludeReport');
    assert.equal((await preview()).split('最近一次登录异常').length-1,1);
    await page.uncheck('#feedbackIncludeReport');
    await page.selectOption('#feedbackType','余额问题');
    assert(await page.isHidden('#feedbackLoginHint'));
    assert(!(await preview()).includes('最近一次登录异常'));
    await page.selectOption('#feedbackType','登录问题');
    await page.fill('#feedbackRunId','1');
    assert(await page.isHidden('#feedbackLoginHint'));
    const runDraft=await preview();
    assert(runDraft.includes('运行编号：1') && !runDraft.includes('最近一次登录异常'));
    await page.click('#feedbackDialog form[method=dialog] button');
    responses['/api/login-status']={state:'failed',confirmationPending:true,msg:'服务返回 HTTP 503，请稍后重试'};
    await page.locator('#accGrid [data-act=login]').first().click();
    await page.waitForSelector('#accountLoginFeedback:has-text("面板未确认登录")');
    const failure = await page.textContent('#accountLoginFeedback');
    assert(failure.includes('本次未保存') && failure.includes('503') && !failure.includes('登录失败'));
    responses['/api/login-status']={state:'saved',balanceSaved:false,deferSync:true,msg:'登录成功，余额待确认'};
    await page.locator('#accGrid [data-act=login]').first().click();
    await page.waitForSelector('#toast:has-text("登录成功，余额待确认")');
    assert(await page.isHidden('#accountLoginFeedback'));
}

async function testFeedbackCenter(page) {
    // All responses simulate the local Python proxy, never the public service.
    const code='FP-TEST-1234', row='#feedbackTickets button[data-ticket="'+code+'"]';
    const submit=[], reads=[], replies=[], messages=[], progress=[];
    let offline=false, detailRequests=0;
    const clean='复测仍然失败 [已隐藏]', author='请复测 <b>当前版本</b>';
    const ticket={code,kind:'bug',type:'任务失败',summary:'Rewards · 任务失败',status:'open',
        createdAt:now*1000,updatedAt:now*1000,unreadCount:0,lastSeen:0,
        authorReadAt:null,authorLastSeen:0,progressId:0,progressUnread:false,lastProgressSeen:0};
    const fixed=()=>{
        ticket.updatedAt+=1000;
        Object.assign(ticket,{status:'fixed',progressId:ticket.updatedAt,progressUnread:true});
    };
    const hiddenBadge=selector=>page.$eval(selector,el=>el.hidden);
    const path=origin+'/api/feedback/*';
    const handler=route=>{
        const req=route.request(), action=new URL(req.url()).pathname.split('/').pop();
        const send=json=>route.fulfill({json});
        if(action==='tickets') return send({ok:true,tickets:submit.length?[ticket]:[]});
        const data=req.postDataJSON();
        if(action==='submit'){
            submit.push(data);
            return send({ok:true,stored:true,ticketCode:code});
        }
        if(action==='ticket'){
            detailRequests++;
            if(offline) return send({ok:false,msg:'暂时无法同步反馈，请稍后刷新。'});
            return send({ok:true,ticket:{...ticket,description:submit[0].description},
                messages,lastSeen:ticket.lastSeen,unreadCount:ticket.unreadCount,attachmentsEnabled:false,
                authorReadAt:ticket.authorReadAt,authorLastSeen:ticket.authorLastSeen});
        }
        if(action==='progress'){
            progress.push({code:data.code,progressId:data.progressId});
            if(data.code!==code || data.progressId!==ticket.progressId) return send({ok:false});
            ticket.lastProgressSeen=data.progressId;
            ticket.progressUnread=false;
            return send({ok:true,ticket});
        }
        if(action==='read'){
            reads.push({code:data.code,messageId:data.messageId});
            ticket.lastSeen=data.messageId;
            ticket.unreadCount=messages.filter(m=>m.author==='admin' && m.id>ticket.lastSeen).length;
            return send({ok:true,lastSeen:ticket.lastSeen,unreadCount:ticket.unreadCount});
        }
        if(action==='reply'){
            replies.push(data);
            if(replies.length===1) return send({ok:false,body:clean,msg:'请复核脱敏后的内容'});
            if(replies.length===2) return send({ok:false,msg:'发送过于频繁，请稍后再试'});
            ticket.status='open';
            ticket.updatedAt+=1000;
            messages.push({id:101,author:'user',body:data.body,created_at:ticket.updatedAt});
            return send({ok:true,messageId:101,status:ticket.status,createdAt:ticket.updatedAt});
        }
        return route.fallback();
    };
    await page.route(path,handler);
    try {
        await page.click('header [data-nav=about]');
        await page.click('[data-quick=feedback]');
        await page.fill('#feedbackDescription','今日任务未完成');
        await page.click('#prepareFeedback');
        await page.waitForSelector('#feedbackPreview');
        assert(await page.isDisabled('#hubSend'));
        await page.check('#hubConsent');
        await page.dblclick('#hubSend');
        await page.waitForSelector('#hubResult:has-text("'+code+'")');
        assert.equal(submit.length,1);
        assert.equal(submit[0].consent,true);
        await page.click('#feedbackNew');
        assert.equal(await page.inputValue('#feedbackDescription'),'');
        assert(!await page.isDisabled('#feedbackDescription'));
        assert(!await page.isChecked('#hubConsent'));
        assert(await page.isHidden('#feedbackPreview'));
        await page.click('#feedbackMineTab');
        await page.waitForSelector(row+':has-text("待处理")');
        await page.waitForSelector(row+':has-text("等待作者查看")');
        Object.assign(ticket,{status:'in_progress',authorReadAt:ticket.createdAt+250,updatedAt:ticket.createdAt+250});
        await page.click('#feedbackRefresh');
        await page.waitForSelector(row+':has-text("正在处理"):has-text("作者已读")');
        assert(await hiddenBadge('#feedbackTabBadge'));
        // A status-only fix must survive list refresh without inventing a message.
        fixed();
        const firstFix={code,progressId:ticket.progressId};
        await page.click('#feedbackRefresh');
        await page.waitForSelector(row+':has-text("已修复")');
        await page.waitForSelector('#feedbackTabProgress:not([hidden])');
        assert(!await hiddenBadge('#feedbackInboxProgress'));
        assert(await hiddenBadge('#feedbackInboxBadge'));
        assert(await hiddenBadge('#feedbackTabBadge'));
        await page.click('#feedbackRefresh');
        await page.waitForSelector('#feedbackRefresh:enabled');
        assert.deepEqual(progress,[]);
        await page.click(row);
        await page.waitForSelector('#feedbackTicketTitle:has-text("作者已读"):has-text("已修复")');
        await page.waitForSelector('#feedbackTabProgress[hidden]',{state:'attached'});
        assert.deepEqual(progress,[firstFix]);
        assert.deepEqual(reads,[]);
        assert(await hiddenBadge('#feedbackInboxProgress'));
        assert(!(await page.textContent('#feedbackThread')).includes('作者回复'));
        await page.click('#feedbackDialog form[method=dialog] button');
        await page.click('[data-about=support]');
        await page.click('#openFeedback');
        await page.click('#feedbackMineTab');
        Object.assign(ticket,{status:'closed',unreadCount:2,updatedAt:ticket.createdAt+2000,
            progressId:0,authorLastSeen:79});
        messages.push({id:60,author:'admin',body:'已经收到，我来排查。',created_at:ticket.createdAt+500},
            {id:65,author:'admin',body:author,created_at:ticket.createdAt+1000},
            {id:79,author:'user',body:'已收到回复',created_at:ticket.updatedAt});
        await page.click('#feedbackRefresh');
        await page.waitForSelector(row+':has-text("已关闭")');
        await page.waitForSelector('#feedbackTabBadge:not([hidden])');
        assert(!await page.$eval('#feedbackInboxBadge',el=>el.hidden));
        assert.deepEqual(reads,[]);
        // Opening a ticket alone must not mark an off-screen author reply read.
        const marker='#feedbackThread [data-author-id="65"]';
        const earlier='#feedbackThread [data-author-id="60"]';
        const hidden=await page.addStyleTag({content:earlier+'{display:none!important}'});
        await page.click(row);
        await page.waitForSelector(marker,{state:'attached'});
        await page.$eval(marker,el=>el.scrollIntoView({block:'center'}));
        // Seeing the later reply cannot move Echo's cursor past a hidden one.
        await page.waitForTimeout(650);
        const thread=await page.textContent('#feedbackThread');
        assert(thread.includes('今日任务未完成') && thread.includes(author) && thread.includes('已收到回复'));
        assert.deepEqual(reads,[]);
        // Headless Chromium keeps tabs foregrounded. Simulate a hidden panel
        // while the reply comes into view, including a full dwell interval.
        await page.addScriptTag({content:"Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))"});
        const hiddenRequests=detailRequests;
        await page.addScriptTag({content:"window.dispatchEvent(new Event('online'));window.dispatchEvent(new Event('focus'))"});
        await hidden.evaluate(el=>el.remove());
        await page.$eval(earlier,el=>el.scrollIntoView({block:'center'}));
        await page.waitForTimeout(650);
        assert.deepEqual(reads,[]);
        assert.equal(detailRequests,hiddenRequests);
        await page.addScriptTag({content:"delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'))"});
        await page.waitForSelector('#feedbackTabBadge[hidden]',{state:'attached'});
        assert.equal(detailRequests,hiddenRequests+1);
        assert.deepEqual(reads,[{code,messageId:65}]);
        assert(await page.$eval('#feedbackInboxBadge',el=>el.hidden));
        const reply=async()=>{
            await page.check('#feedbackReplyConsent');
            await page.dblclick('#feedbackReplySend');
        };
        await page.fill('#feedbackReply','复测仍然失败 '+first);
        assert(await page.isDisabled('#feedbackReplySend'));
        await reply();
        await page.waitForFunction(value=>document.getElementById('feedbackReply').value===value,clean);
        assert(!await page.isChecked('#feedbackReplyConsent'));
        await reply();
        await page.waitForSelector('#feedbackReplyStatus:has-text("频繁")');
        assert.equal(await page.inputValue('#feedbackReply'),clean);
        await reply();
        await page.waitForSelector('#feedbackThread:has-text("复测仍然失败")');
        assert.equal(await page.inputValue('#feedbackReply'),'');
        assert.equal(replies.length,3);
        assert(replies.every(item=>item.consent && item.code===code));
        assert.equal(replies[2].body,clean);
        await page.waitForSelector('#feedbackThread:has-text("追评待阅"):has-text("追评已读")');
        assert((await page.textContent('#feedbackTicketTitle')).includes('作者已读'));
        // Recover from an offline refresh without touching the live draft. Trigger
        // the button programmatically so that a click itself does not steal focus.
        const draft='继续复测时发现新的情况';
        await page.fill('#feedbackReply',draft);
        await page.$eval('#feedbackReply',el=>el.setSelectionRange(2,5));
        const refreshDetail=async()=>{
            await page.waitForSelector('#feedbackRefresh:enabled');
            await Promise.all([
                page.waitForResponse(r=>new URL(r.url()).pathname==='/api/feedback/ticket'),
                page.$eval('#feedbackRefresh',el=>el.click()),
            ]);
            await page.waitForSelector('#feedbackRefresh:enabled');
            assert.deepEqual(await page.$eval('#feedbackReply',el=>
                [el.value,el.selectionStart,el.selectionEnd,document.activeElement===el]),[draft,2,5,true]);
        };
        offline=true;
        await refreshDetail();
        assert((await page.textContent('#feedbackThread')).includes(clean));
        offline=false;
        // Neither updatedAt nor the message count changes when the author reads.
        ticket.authorLastSeen=101;
        await refreshDetail();
        await page.waitForFunction(()=>!document.getElementById('feedbackThread').textContent.includes('追评待阅'));
        assert.equal((await page.textContent('#feedbackThread')).split('追评已读').length-1,2);
        assert.deepEqual(reads,[{code,messageId:65}]);
        await page.click('#feedbackBack');
        await page.waitForSelector(row+':has-text("待处理")');
        // This time a fix and a reply arrive together. Viewing the progress
        // must not clear the reply until its body scrolls into the viewport.
        fixed();
        ticket.unreadCount=1;
        messages.push({id:112,author:'admin',body:'复测问题也已修复',created_at:ticket.updatedAt});
        await page.click('#feedbackRefresh');
        await page.waitForSelector(row+':has-text("已修复")');
        await page.waitForSelector('#feedbackTabProgress:not([hidden])');
        assert.equal(await page.textContent('#feedbackTabBadge'),'1');
        assert(!await hiddenBadge('#feedbackInboxProgress'));
        assert(!await hiddenBadge('#feedbackInboxBadge'));
        const longThread=await page.addStyleTag({content:'#feedbackThread .original{min-height:680px!important}'});
        await page.click(row);
        await page.waitForSelector('#feedbackTabProgress[hidden]',{state:'attached'});
        assert.deepEqual(progress,[firstFix,{code,progressId:ticket.progressId}]);
        assert(!await hiddenBadge('#feedbackTabBadge'));
        assert.deepEqual(reads,[{code,messageId:65}]);
        assert.equal(await page.inputValue('#feedbackReply'),draft);
        await page.click('#feedbackJumpUnread');
        await page.waitForSelector('#feedbackTabBadge[hidden]',{state:'attached'});
        assert.deepEqual(reads,[{code,messageId:65},{code,messageId:112}]);
        await longThread.evaluate(el=>el.remove());
        assert.equal(page.context().pages().length,1);
        await page.click('#feedbackDialog form[method=dialog] button');
        console.log('PASS feedback submission, unread visibility, author ID, reply redaction, retry and reopening');
        console.log('PASS author read receipts, independent fix alerts, unread jump, offline drafts and follow-up reads');
    } finally {
        await page.unroute(path,handler);
    }
}

async function testLoginPage(browser) {
    // All pages and API responses here are static local fixtures.
    const {waitForLogin} = require(path.join(root,'login.js'));
    const context = await browser.newContext({serviceWorkers:'block'});
    const base = 'https://rewards.bing.com';
    let apiCalls = 0;
    const html = '<html><meta charset="utf-8"><body>2,107<br>金牌会员<br>可用积分：2,107<br>兑换</body></html>';
    try {
        await context.route('**/*', async route=>{
            const url = new URL(route.request().url());
            if (url.origin !== base) return route.abort();
            if (url.pathname === '/api/getuserinfo') {
                apiCalls++;
                return route.fulfill({status:503, body:'temporary failure'});
            }
            return route.fulfill({contentType:'text/html;charset=utf-8',body:url.pathname==='/earn'?'Loading':html});
        });
        const page = await context.newPage();
        const fixture = {pages:()=>context.pages(), cookies:async()=>[{name:'RPSSecAuth'}], newPage:()=>context.newPage()};
        await page.goto(base+'/');
        const confirmed = {dashboardLogin:true, points:null};
        assert.deepEqual(await waitForLogin(page,fixture,Date.now()+9000,[]),confirmed);
        assert.equal(apiCalls,0);
        await page.goto(base+'/earn');
        const trace = [];
        assert.deepEqual(await waitForLogin(page,fixture,Date.now()+20000,trace),confirmed);
        assert.equal(apiCalls,2);
        assert.equal(context.pages().length,1);
        assert.equal(page.url(),base+'/earn');
        assert(trace.some(s=>s.stage==='primary' && s.status===503));
        assert(trace.some(s=>s.stage==='dashboard' && s.status===200));
        console.log('PASS real browser home and dashboard confirmation with unavailable API (isolated fixtures)');
    } finally {
        await context.close();
    }
}

async function testLoginPopup(browser) {
    const {waitForLogin} = require(path.join(root,'login.js'));
    const ctx = await browser.newContext({serviceWorkers:'block'});
    const base = 'https://rewards.bing.com';
    const api = base + '/api/getuserinfo';
    const signIn = 'https://login.live.com/';
    const diagnostic = {}, trace = [];
    let pending, saves = 0;
    try {
        await ctx.route('**/*', async route=>{
            const url = route.request().url();
            if (url===api) { pending=route; return; }
            const pages = {
                [base+'/']:'<button onclick="window.open(\''+signIn+'\')">Sign in</button>',
                [signIn]:'<input type="email">',
                [base+'/dashboard']:'2,107<br>Gold member<br>Available points: 2,107<br>Redeem',
            };
            if (!(url in pages)) return route.abort();
            await route.fulfill({contentType:'text/html',body:pages[url]});
        });
        const first = await ctx.newPage();
        await first.goto(base+'/');
        const fixture = {
            pages:()=>ctx.pages(), cookies:async()=>[{name:'RPSSecAuth'}],
            storageState:async()=>{ saves++; return {}; },
        };
        const request = first.waitForRequest(api,{timeout:15000});
        const login = waitForLogin(first,fixture,Date.now()+45000,trace,false,{capture:true,diagnostic});
        await request;
        const [popup] = await Promise.all([first.waitForEvent('popup'),first.click('button')]);
        await popup.fill('input','demo');
        await first.close();
        // A slow browser may observe the prompt before first.close() finishes.
        // Wait for a poll that has observed both sides of the handoff.
        const until = Date.now()+15000;
        while (!(diagnostic.inputPending && diagnostic.originalClosed) && !diagnostic.endReason && Date.now()<until) {
            await popup.waitForTimeout(100);
        }
        assert(diagnostic.inputPending && diagnostic.originalClosed,JSON.stringify(diagnostic));
        assert.equal(diagnostic.openPages,1);
        assert.equal(saves,0);
        assert(!trace.some(step=>step.reason==='network'));
        await popup.fill('input','demo-continued');
        await popup.goto(base+'/dashboard');
        const result = await login;
        assert.equal(result.page,popup);
        assert.equal(result.dashboardLogin,true);
        assert.equal(saves,1);
        assert(!JSON.stringify(diagnostic).includes('demo'));
        console.log('PASS login popup survives original page closure during pending API request and confirms on return');
    } finally {
        await pending?.abort().catch(()=>{});
        await ctx.close();
    }
}

async function testGlass(page) {
    const surface = selector => page.$eval(selector, async el => {
        // Reduced motion still leaves a short CSS transition until the next paint.
        await Promise.allSettled(el.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished));
        const style = getComputedStyle(el);
        return [style.backgroundColor, style.backgroundImage];
    });
    const transparent = 'rgba(0, 0, 0, 0)';
    const checkOpaque = async selector => {
        const [color, image] = await surface(selector);
        assert.match(color, /^rgb\(/, selector + ' should be opaque');
        assert.equal(image, 'none', selector + ' should have a solid fill');
    };
    await page.click('#configList [data-nav=general]');
    await page.click('.swatch[data-style=liquid]');
    await page.waitForSelector('html[data-finish=liquid]');
    await checkOpaque('#app');
    await page.addScriptTag({content:`
        window.pywebview = {api:{set_backdrop:async (dark, enabled) => enabled}};
        window.dispatchEvent(new Event('pywebviewready'));
    `});
    for (const mode of ['light', 'dark']) {
        if (mode === 'dark') await page.click('#appearance [data-theme=dark]');
        await page.waitForSelector(`html.native-glass[data-theme=${mode}]`);
        for (const selector of ['html', 'body', '#app']) {
            assert.deepEqual(await surface(selector), [transparent, 'none'], mode + ' ' + selector);
        }
        // Chromium can paint a dark root canvas even with transparent CSS backgrounds.
        assert.notEqual(await page.$eval('html', el => getComputedStyle(el).colorScheme), 'dark');
        assert.equal(await page.$eval('body', el => getComputedStyle(el).colorScheme), mode);
        // The status line has no card behind it. It needs the title's contrast.
        const titleColor = await page.$eval('#pageTitle', el => getComputedStyle(el).color);
        for (const selector of ['.brand b', '#pageTitle', '#stateText', '#syncLabel']) {
            assert.equal(await page.$eval(selector, el => getComputedStyle(el).textShadow), 'none', selector);
        }
        for (const selector of ['#stateText', '#syncLabel']) {
            assert.equal(await page.$eval(selector, el => getComputedStyle(el).color), titleColor, selector);
        }
        const [color, image] = await surface('#btnRun');
        assert.match(color, /^rgba\(/, 'translucent start button');
        assert.match(image, /gradient/, 'glass highlights');
    }
    const cdp = await page.context().newCDPSession(page);
    const solidModes = [
        ['prefers-reduced-transparency', 'reduce'], ['prefers-contrast', 'more'], ['forced-colors', 'active'],
    ];
    for (const [name, value] of solidModes) {
        await cdp.send('Emulation.setEmulatedMedia', {features:[{name,value}]});
        await page.waitForSelector('html:not(.native-glass)');
        for (const selector of ['#app', '#btnRun', '.metric', '.trend-card', '.general-layout .card',
            '#trendRange', '#appearance', '#appearance [aria-pressed=true]', '#segMode', '#segProfile', '#segPace']) {
            await checkOpaque(selector);
        }
        for (const selector of ['.dlg', '#feedbackDialog', '.mask']) {
            assert.equal(await page.$eval(selector, el => getComputedStyle(el).backdropFilter), 'none', selector);
        }
        await cdp.send('Emulation.setEmulatedMedia', {features:[]});
        await page.waitForSelector('html.native-glass');
    }
    await page.click('.swatch[data-style=minimal]');
    await page.waitForSelector('html[data-finish=minimal]:not(.native-glass)');
    await cdp.detach();
}

async function test(page) {
    const errors = [], failures = [];
    let scheduleBody, refusePrefs = false, holdSave, saveCount=0, failReload=false;
    const delayedSave = new Promise(resolve => { holdSave=resolve; });
    page.on('pageerror', err => { errors.push(err.message);console.error(err); });
    if(process.env.PANEL_TRACE){
        page.on('requestfailed',req=>console.error('failed',new URL(req.url()).pathname,req.failure()));
        page.on('response',r=>console.log('response', r.status(),new URL(r.url()).pathname));
        page.on('console',msg=>{if(msg.type()==='error') console.error(msg.text().slice(0,200));});
    }
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(60000);
    await page.route('**/*', async route => {
        const req=route.request(), url=new URL(req.url()), p=url.pathname;
        if(url.origin!==origin) return route.abort();
        if(p==='/') return route.fulfill({body:html,contentType:'text/html;charset=utf-8'});
        if(p.startsWith('/assets/')) return route.fulfill({path:path.join(root,p)});
        if(p==='/api/feedback'){
            const selected=url.searchParams.get('run') ? run : null;
            const report=url.searchParams.get('report')==='1' ? '脱敏报告\n'+(selected?'':loginDiagnostic) : '';
            return route.fulfill({json:{platform:'Windows',browser:'msedge',mode:'reminder',run:selected,loginDiagnostic,report}});
        }
        if(p==='/api/feedback/preview') return route.fulfill({json:{ok:true,description:req.postDataJSON().description}});
        if(p==='/api/schedule' && req.method()==='POST') {
            scheduleBody=req.postDataJSON();
            Object.assign(schedule,scheduleBody);
            return route.fulfill({json:{...schedule,ok:true}});
        }
        if(p==='/api/prefs' && req.method()==='POST') {
            if(refusePrefs) return route.fulfill({json:{ok:false,msg:'保存开关失败'}});
            Object.assign(prefs,req.postDataJSON());
            return route.fulfill({json:{ok:true,prefs}});
        }
        if(p==='/api/config/batch') {
            saveCount++;
            if(saveCount===1) await delayedSave;
            Object.assign(config,req.postDataJSON().items);
            return route.fulfill({json:{ok:true}});
        }
        if(p==='/api/config' && failReload) return route.fulfill({json:{items:{},error:'无法读取配置'}});
        if(p==='/api/logs' && url.searchParams.get('source')==='browser')
            return route.fulfill({json:{lines:[],error:'无法读取日志'}});
        if(!responses[p]) errors.push('Missing fixture: '+p);
        return route.fulfill({json:responses[p]||{}});
    });
    const click=q=>page.click(q);
    const text=q=>page.textContent(q);
    const visible=q=>page.waitForSelector(q);
    function check(ok, label) { if(!ok) failures.push(label); }
    await page.goto(origin+'/?desktop=1',{waitUntil:'domcontentloaded'});
    await visible('#sBalanceSub:has-text("Demo")').catch(async error=>{
        console.error((await page.locator('body').innerText()).slice(0,250));
        throw error;
    });
    assert(await page.isHidden('#startupIssue'));
    await testBalanceResults(page);
    await click('header [data-nav=accounts]');
    check((await text('#accSummary')).includes('+7'),'combined points');
    await testLoginRecovery(page);
    await testLoginFeedback(page);
    await page.fill('#accSearch','sam1');
    check((await text('#accSummary')).includes('无法单独合计'),'ambiguous filtered score');
    await page.fill('#accSearch','');
    await click('#accountBulk');
    await page.check('#selectVisibleAccounts');
    check(await page.isVisible('[data-bulk=disable_selected]'),'bulk selection');
    await click('#accountBulk');
    await click('header [data-nav=history]');
    await visible('#runHistoryList [data-run]');
    await page.check('#historyOnlyIssues');
    check((await text('#historyMatchCount')).includes('0 / 1'),'issue filter');
    await click('#clearHistoryFilters');
    await click('#pointsDetail summary');
    await visible('#allRows tr');
    await page.fill('#dSearch','absent');
    check(await page.isVisible('#allEmpty'),'points search');
    await click('#openLiveTaskLogs');
    await visible('#logBox .lg');
    // Check the same event loop turn, before any scheduled refresh can hide a missing handler.
    const count=await page.evaluate(()=>{
        const acc=document.getElementById('logAcc');
        acc.value='abc****';
        acc.dispatchEvent(new Event('change',{bubbles:true}));
        return document.getElementById('logCount').textContent;
    });
    check(count==='2 / 3','live account filter');
    await page.selectOption('#logLevel','warn');
    check(await text('#logCount')==='1 / 3','combined log filters');
    await page.fill('#logSearch','absent');
    check(await page.isDisabled('#logExport'),'empty export');
    await page.fill('#logSearch','');
    const [download]=await Promise.all([page.waitForEvent('download'),click('#logExport')]);
    const stream=await download.createReadStream();
    let content='';
    for await(const part of stream) content+=part.toString('utf8');
    check(content.trim()===lines[1].text,'filtered log download');
    await page.selectOption('#logSource','browser');
    await visible('#logBox:has-text("无法读取日志")');
    check(await page.isDisabled('#logAcc'),'non-task log account selection');
    check((await text('#logBox')).includes('无法读取日志'),'log read errors');
    await click('#backFromLogs');
    await click('#configNav');
    await click('#configList [data-nav=schedule]');
    await page.fill('[data-ti="0"]','25:00');
    await click('#segMode [data-mode=manual]');
    await click('#schSave');
    await visible('#toast:has-text("已关闭定时计划")');
    check(scheduleBody?.mode==='manual' && !('times' in scheduleBody) && !('groups' in scheduleBody),'hidden schedule inputs');
    await click('#segMode [data-mode=daily]');
    await page.fill('[data-ti="0"]','8:15');
    await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/schedule')), click('#schSave')]);
    assert.deepEqual(scheduleBody.times,['08:15']);
    assert.deepEqual(scheduleBody.groups,{'08:15':'Demo'});
    await click('#configList [data-nav=settings]');
    await visible('#taskGrid input');
    await click('#setTabs [data-tab=t2]');
    const setClusters=async n=>{
        await page.fill('#clustersIn',String(n));
        await page.press('#clustersIn','Tab');
    };
    await setClusters(2);
    await click('#configList [data-nav=general]');
    await click('#configList [data-nav=settings]');
    check((await page.inputValue('#clustersIn'))==='2','draft survives tab change');
    const saved=page.waitForResponse(r=>r.url().endsWith('/api/config/batch'));
    await click('#cfgSave');
    const locked=await page.isDisabled('#clustersIn');
    if(!locked) await setClusters(3);
    holdSave();
    await saved;
    await page.waitForSelector('#cfgSave:enabled');
    if(locked) await setClusters(3);
    await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/config/batch')),click('#cfgSave')]);
    check(config.clusters===3 && saveCount===2,'edits during delayed save');
    failReload=true;
    await click('#cfgReload');
    await visible('#toast:has-text("无法读取")');
    check((await page.inputValue('#clustersIn'))==='3' && (await text('#toast')).includes('无法读取'),'failed reload keeps draft');
    refusePrefs=true;
    await click('#onlyActive');
    await visible('#toast:has-text("保存开关失败")');
    check(!(await page.isChecked('#onlyActive')) && (await text('#toast')).includes('保存开关失败'),'preference rollback');
    refusePrefs=false;
    await testGlass(page);
    await testFeedbackCenter(page);
    assert.deepEqual(errors,[]);
    assert.deepEqual(failures,[]);
    console.log('PASS panel accounts, login feedback, history, log filters and export, schedules, settings, delayed writes and glass surfaces');
}

(async()=>{
    const browser=await chromium.launch({headless:true});
    try {
        await Promise.all([testLoginPage(browser),testLoginPopup(browser)]);
        await test(await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'}));
    }
    finally { await browser.close(); }
})().catch(error=>{ console.error(error); process.exitCode=1; });
