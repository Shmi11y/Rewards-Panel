'use strict';

const { Impit } = require('./app/node_modules/impit');

function proxyUrl(config) {
    if (!config || !config.url) return undefined;
    const parsed = new URL(config.url);
    if (config.port) parsed.port = String(config.port);
    if (config.username && config.password) {
        parsed.username = encodeURIComponent(config.username);
        parsed.password = encodeURIComponent(config.password);
    }
    return parsed.toString();
}

function parseIp(text) {
    const trimmed = String(text || '').trim();
    try {
        const value = JSON.parse(trimmed)?.ip;
        if (typeof value === 'string' && value.trim()) return value.trim();
    } catch {}
    return trimmed.split(/\s+/)[0] || '';
}

async function probe(input = {}) {
    const client = new Impit({
        browser: 'chrome',
        timeout: 6500,
        ...(proxyUrl(input.proxy) ? {proxyUrl: proxyUrl(input.proxy)} : {})
    });
    const endpoints = [
        'https://api.ipify.org?format=json',
        'https://ifconfig.me/ip',
        'https://icanhazip.com/'
    ];
    let lastError = '公共出口 IP 服务暂不可用';
    for (const endpoint of endpoints) {
        try {
            const response = await client.fetch(endpoint, {method: 'GET'});
            if (response.status >= 400) {
                lastError = `公共出口 IP 服务返回 HTTP ${response.status}`;
                continue;
            }
            const ip = parseIp(await response.text());
            if (ip && /^[0-9a-f:.]+$/i.test(ip)) return {ok: true, ip};
            lastError = '公共出口 IP 响应格式无效';
        } catch (error) {
            lastError = /proxy|tunnel|socks/i.test(String(error)) ? '无法通过当前代理读取公共出口 IP' : '公共出口 IP 连接失败';
        }
    }
    return {ok: false, msg: lastError};
}

let body = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { body += chunk; });
process.stdin.on('end', async () => {
    try {
        const input = body.trim() ? JSON.parse(body) : {};
        process.stdout.write(JSON.stringify(await probe(input)));
    } catch {
        process.stdout.write(JSON.stringify({ok: false, msg: '公共出口 IP 检查参数无效'}));
        process.exitCode = 1;
    }
});

module.exports = {parseIp, probe, proxyUrl};
