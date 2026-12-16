'use strict';
const assert = require('node:assert/strict');
const {installRecovery, directAccounts} = require('./task-network.cjs');
const BrowserFunc = require('./app/dist/browser/BrowserFunc.js').default;
const waits = [];
installRecovery(BrowserFunc, async ms => waits.push(ms));

async function test() {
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
