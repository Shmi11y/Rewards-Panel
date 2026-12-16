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

async function probe() {
    const { Impit } = require('./app/node_modules/impit');
    const client = new Impit({browser: 'chrome', timeout: 6500, followRedirects: false});
    const checks = await Promise.all(['rewards.bing.com', 'www.bing.com', 'login.live.com'].map(async host => {
        try {
            const response = await client.fetch('https://' + host + '/', {method: 'HEAD', redirect: 'manual'});
            return host + ' · HTTPS 已连接，站点返回 HTTP ' + response.status;
        } catch (error) {
            const text = String(error);
            return host + ' · ' + (handshake.test(text) ? 'TLS 握手中断' : /certificate/i.test(text)
                ? '证书验证失败' : /timeout|timed out/i.test(text) ? '连接超时' : '连接失败');
        }
    }));
    console.log(JSON.stringify(checks));
}

if (require.main === module) probe().catch(() => { process.exitCode = 1; });
module.exports = {installRecovery, directAccounts};
