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
const responses = {
    '/api/status':status, '/api/actions':{actions}, '/api/runs':{runs:[run]},
    '/api/prefs':prefs, '/api/config':{items:config}, '/api/logs':{lines},
    '/api/ui':{ok:true}, '/api/notifications':{notifications:[],unread:0,muted:[]},
};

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
    await click('header [data-nav=accounts]');
    check((await text('#accSummary')).includes('+7'),'combined points');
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
    assert.deepEqual(errors,[]);
    assert.deepEqual(failures,[]);
    console.log('PASS panel accounts, history, log filters and export, schedules, settings, delayed writes and glass surfaces');
}

(async()=>{
    const browser=await chromium.launch({headless:true});
    try { await test(await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'})); }
    finally { await browser.close(); }
})().catch(error=>{ console.error(error); process.exitCode=1; });
