'use strict';
// Feed synthetic status polls and delayed responses to the actual panel code.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('panel/index.html', 'utf8');
const start = html.indexOf('function renderTaskIp(');
const end = html.indexOf('function renderParticipation(', start);
assert(start > 0 && end > start);
const badge = {dataset: {}, removeAttribute() {}};
const requests = [];
const panel = vm.createContext({
    $: id => { assert.equal(id, 'taskIp'); return badge; },
    AbortSignal, taskIpKey: '', taskIpAt: 0, taskIpRequest: null,
    fetch: url => new Promise(resolve => {
        assert.equal(url, '/api/network/ip');
        requests.push(data => resolve({ok: true, json: async () => data}));
    }),
});
vm.runInContext(html.slice(start, end), panel);

function poll(email, id = 1, status = 'started') {
    panel.STATUS = {
        running: Boolean(id), runningBy: 'process', latestRun: {id},
        progress: {accounts: [{email, status}]},
    };
    panel.refreshTaskIp();
}

async function test() {
    poll('first', 1, 'pending');
    assert.equal(requests.length, 0);
    poll('first');
    poll('second');
    assert.equal(requests.length, 1);
    const first = panel.taskIpRequest;
    requests[0]({ok: true, runId: 1, ip: '192.0.2.1'});
    await first;
    assert.equal(badge.dataset.state, 'loading');
    assert.equal(requests.length, 2);
    requests[1]({ok: true, runId: 1, ip: '192.0.2.2'});
    await panel.taskIpRequest;
    poll('second');
    assert.equal(requests.length, 2);
    assert.ok(badge.textContent.includes('192.0.2.2'));
    poll('second', 2);
    requests[2]({ok: true, runId: 1, ip: '192.0.2.2'});
    await panel.taskIpRequest;
    assert.equal(badge.dataset.state, 'loading');
    poll('second', 2);
    poll('', 0);
    requests[3]({ok: true, runId: 2, ip: '192.0.2.3'});
    await panel.taskIpRequest;
    assert.equal(badge.hidden, true);
    assert.equal(badge.textContent, '');
    console.log('Panel IP pending, account switch, run switch and idle passed');
}

test().catch(error => { console.error(error); process.exitCode = 1; });
