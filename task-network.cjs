'use strict';

const delays = [3000, 8000, 15000];
const handshake = /tls handshake (?:unexpected )?eof|unexpected\s*eof|socket disconnected before secure TLS/i;
function transient(error) {
    const message = String(error?.message || error);
    if (error?.status || error?.response || /certificate|cert_|unauthorized|forbidden|proxy authentication|status code 4\d\d/i.test(message)) return false;
    return handshake.test(message) || /ECONNRESET|ETIMEDOUT|EPIPE|connection reset|timed out|socket hang up/i.test(message + ' ' + error?.code);
}

// Only wrap the pinned engine's read-only dashboard lookup. Keep its existing
// primary + flyout pair and never replay a task or change routes on failure.
function installRecovery(BrowserFunc, wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
    const read = BrowserFunc.prototype.getDashboardData;
    BrowserFunc.prototype.getDashboardData = async function (...args) {
        const deadline = Date.now() + 60000;
        for (let attempt = 0; ; attempt++) {
            try {
                return await read.apply(this, args);
            } catch (error) {
                if (!transient(error)) throw error;
                // The engine otherwise sticks to flyout for the rest of the session.
                this.useFlyoutDashboardFallback = false;
                const delay = delays[attempt];
                if (!delay || Date.now() + delay > deadline) throw error;
                this.bot.logger.warn(this.bot.isMobile, 'GET-DASHBOARD-DATA',
                    '仪表板连接中断，' + delay / 1000 + ' 秒后重新检查主接口（' + (attempt + 1) + '/3）');
                await wait(delay);
            }
        }
    };
}

function directAccounts(accounts) {
    return accounts.map(account => ({...account, proxy: {
        ...account.proxy, url: '', port: 0, username: '', password: '', proxyHttp: false
    }}));
}

// Install after the account guards so each attempt still checks pauses.
// Only retry a failed handshake, never an ambiguous POST timeout or HTTP response.
function installMobileRecovery(Http, Login, endpoint, emit, wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
    const request = Http.prototype.request;
    const login = Login.prototype.getAppAccessToken;
    const failures = new WeakMap();
    Http.prototype.request = async function (config, ...args) {
        if (config?.url !== endpoint || config.method !== 'POST') return request.call(this, config, ...args);
        let client = this;
        for (let attempt = 0; ; attempt++) {
            try {
                const response = await request.call(client, {...config, retries: 0}, ...args);
                failures.delete(this);
                return response;
            } catch (error) {
                const text = String(error?.message || error);
                const tls = transient(error) && /tls handshake (?:unexpected )?eof/i.test(text);
                if (!tls || attempt >= 2) {
                    const status = error?.status ?? error?.response?.status;
                    const reason = tls ? 'tls' : status === 407 ? 'proxy'
                        : /certificate|CERT_/i.test(text) ? 'certificate'
                        : status >= 400 && status < 500 && ![408,429].includes(status) ? 'authorization'
                        : 'network';
                    failures.set(this, reason);
                    throw error;
                }
                await wait(delays[attempt]);
                client = new Http(this.account, this.defaultHeaders);
            }
        }
    };
    Login.prototype.getAppAccessToken = async function (page, email) {
        const http = this.bot.http;
        failures.delete(http);
        const value = await login.call(this, page, email);
        if (!value) {
            const workers = this.bot.config.workers;
            const tasks = ['doDailyCheckIn','doAppPromotions','doReadToEarn'].filter(key => workers[key]);
            if (this.bot.config.experimental?.edgeBrowsing) tasks.push('edgeBrowsing');
            emit({type:'mobile_unavailable', email, reason:failures.get(http) || 'unconfirmed', tasks});
        }
        return value;
    };
}

async function probe() {
    const { Impit } = require('./app/node_modules/impit');
    const client = new Impit({browser: 'chrome', timeout: 6500, followRedirects: false});
    const checks = await Promise.all(['rewards.bing.com', 'www.bing.com', 'login.live.com', 'login.microsoftonline.com'].map(async host => {
        try {
            const response = await client.fetch('https://' + host + '/', {method: 'HEAD', redirect: 'manual'});
            if (response.status === 407) return host + ' · 代理要求身份验证（HTTP 407）';
            return host + ' · HTTPS 已连接，站点返回 HTTP ' + response.status;
        } catch (error) {
            const text = String(error);
            return host + ' · ' + (/407|proxy authentication/i.test(text) ? '代理要求身份验证'
                : /proxy connection|tunnel connection|SOCKS/i.test(text) ? '代理连接失败'
                : handshake.test(text) ? 'TLS 握手中断' : /certificate/i.test(text)
                ? '证书验证失败' : /timeout|timed out/i.test(text) ? '连接超时' : '连接失败');
        }
    }));
    console.log(JSON.stringify(checks));
}

if (require.main === module) probe().catch(() => { process.exitCode = 1; });
module.exports = {installRecovery, directAccounts, installMobileRecovery};
