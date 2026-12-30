const fs = require('node:fs');
const path = require('node:path');

const DASHBOARD = 'https://rewards.bing.com/dashboard';
const REWARDS_INFO = 'https://rewards.bing.com/api/getuserinfo';
const BING_INFO = 'https://www.bing.com/rewards/panelflyout/getuserinfo?channel=BingFlyout&partnerId=BingRewards';
const MAX_RESPONSE_BYTES = 2_000_000;

async function closeWithTimeout(resource, timeout = 3000) {
    if (!resource?.close) return;
    let timer;
    try {
        await Promise.race([
            Promise.resolve().then(() => resource.close()).catch(() => {}),
            new Promise(resolve => {
                timer = setTimeout(resolve, timeout);
            }),
        ]);
    } finally {
        if (timer) clearTimeout(timer);
    }
}

function browserArgs() {
    return process.platform === 'win32' && process.env.REWARDS_BROWSER_DIRECT === '1'
        ? ['--no-proxy-server'] : [];
}

function browserProxy() {
    try {
        const value = JSON.parse(process.env.REWARDS_BROWSER_PROXY || 'null');
        if (!value?.url) return undefined;
        const parsed = new URL(value.url);
        if (value.port) parsed.port = String(value.port);
        return {
            server: `${parsed.protocol}//${parsed.hostname}:${parsed.port || (parsed.protocol === 'https:' ? 443 : 80)}`,
            ...(value.username && value.password ? {username: value.username, password: value.password} : {})
        };
    } catch { return undefined; }
}

function networkError(error) {
    const message = String(error?.code || '') + ' ' + (error?.message || '');
    if (/\b(?:ERR_PROXY_AUTH_(?:REQUESTED|UNSUPPORTED)|ERR_INVALID_AUTH_CREDENTIALS|407 Proxy Authentication Required)\b/i.test(message)) {
        return 'proxy_auth';
    }
    if (/\bERR_(?:PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED|NO_SUPPORTED_PROXIES|PROXY_UNABLE_TO_CONNECT_TO_DESTINATION|SOCKS_CONNECTION_(?:FAILED|HOST_UNREACHABLE))\b/i.test(message)) {
        return 'proxy_connection';
    }
    if (/\bERR_(?:CERT_[A-Z_]+|PROXY_CERTIFICATE_INVALID)\b|certificate (?:expired|verify failed)/i.test(message)) {
        return 'certificate';
    }
    if (/\bERR_SSL_[A-Z_]+\b|tls handshake (?:unexpected )?eof|socket disconnected before secure TLS/i.test(message)) {
        return 'tls';
    }
    return error?.name === 'TimeoutError' || /\b(?:ETIMEDOUT|ERR_(?:CONNECTION_)?TIMED_OUT)\b/.test(message)
        ? 'timeout' : 'network';
}

function transientRead(error) {
    const message = String(error?.code || '') + ' ' + (error?.message || '');
    return ['network','tls'].includes(networkError(error)) &&
        /tls handshake (?:unexpected )?eof|socket disconnected before secure TLS|\b(?:ECONNRESET|ERR_CONNECTION_(?:RESET|CLOSED))\b/i.test(message);
}

function loginOutcome(address) {
    const {hostname, pathname} = new URL(address);
    const login = hostname === 'login.live.com' || hostname === 'login.microsoftonline.com';
    if ((login || hostname === 'account.live.com' || hostname === 'rewards.bing.com') &&
        /\/(?:challenge|verify|proofs)(?:\/|$)/i.test(pathname)) return 'verification';
    return login ? 'needs_login' : null;
}

// A sign-in URL can be a short-lived intermediate document, even after DOMContentLoaded.
async function waitForReturn(page, deadline) {
    const until = Math.min(deadline, Date.now() + 20000);
    let formSince = 0, formUrl = '';
    while (Date.now() < until) {
        const address = new URL(page.url());
        const outcome = loginOutcome(address);
        if (outcome === 'verification') return outcome;
        if (address.protocol === 'https:' && ['rewards.bing.com', 'www.bing.com'].includes(address.hostname)) {
            return null;
        }
        if (outcome === 'needs_login') {
            const visible = selector => page.locator(selector).first().isVisible().catch(() => false);
            if (await visible('input[autocomplete="one-time-code"]:visible, #idTxtBx_SAOTCC_OTC:visible')) {
                return 'verification';
            }
            const form = await visible('input[type="email"]:visible, input[type="password"]:visible, input[name="loginfmt"]:visible');
            if (form && (!formSince || formUrl !== address.href)) {
                formSince = Date.now();
                formUrl = address.href;
            }
            if (!form) formSince = 0;
        } else {
            formSince = 0;
        }
        await new Promise(resolve => setTimeout(resolve, 300));
    }
    // A visible form can still be completing single sign-on. Give the redirect
    // the entire window before deciding that user interaction is necessary.
    const finalUrl = new URL(page.url());
    if (loginOutcome(finalUrl) === 'verification') return 'verification';
    if (finalUrl.protocol === 'https:' && ['rewards.bing.com', 'www.bing.com'].includes(finalUrl.hostname)) return null;
    return formSince && Date.now() - formSince >= 8000 && finalUrl.href === formUrl ? 'needs_login' : 'timeout';
}

function httpError(status) {
    if (status === 407) return 'proxy_auth';
    if (status === 429) return 'rate_limited';
    if (status === 403) return 'forbidden';
    if (status === 408 || status === 504) return 'timeout';
    return status >= 500 ? 'network' : null;
}

// Only fixed categories cross the login worker boundary. Never return browser
// messages, request URLs, headers or document content in a diagnostic.
function recordLoginStep(trace, stage, reason, status, error) {
    if (!trace) return;
    const step = {stage};
    if (reason) step.reason = reason;
    if (Number.isInteger(status) && status >= 100 && status <= 599) step.status = status;
    if (error) {
        const message = String(error.code || '') + ' ' + (error.message || '');
        const code = /\b(?:ERR_(?:CONNECTION_(?:CLOSED|REFUSED|RESET|TIMED_OUT)|NAME_(?:NOT_RESOLVED|RESOLUTION_FAILED)|PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED|INTERNET_DISCONNECTED|NETWORK_CHANGED|ADDRESS_UNREACHABLE|EMPTY_RESPONSE|TIMED_OUT|FAILED|ABORTED|HTTP2_PROTOCOL_ERROR|QUIC_PROTOCOL_ERROR|SSL_PROTOCOL_ERROR|CERT_(?:DATE_INVALID|COMMON_NAME_INVALID|AUTHORITY_INVALID))|EAI_AGAIN|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET)\b/.exec(message);
        if (code) step.code = code[0];
        else if (reason === 'tls' && /handshake (?:unexpected )?eof/i.test(message)) step.code = 'TLS_HANDSHAKE_EOF';
    }
    const previous = trace.at(-1);
    if (previous && previous.stage === stage && previous.status === step.status &&
            previous.reason === reason && previous.code === step.code) return;
    trace.push(step);
    if (trace.length > 12) trace.shift();
}

// Return only known categories across the browser boundary, never response text.
async function probeRewards(page, timeout = 8000, forBalance = false, trace) {
    return probeUserInfo(page, REWARDS_INFO, timeout, forBalance, trace);
}

// Keep the interactive page untouched. An interactive caller can retain a
// redirected challenge for the user to finish in the same browser.
async function probeBingLogin(context, trace) {
    let tab;
    try {
        tab = await context.newPage();
        const response = await tab.goto('https://www.bing.com/', {waitUntil:'domcontentloaded', timeout:10000});
        const status = response?.status();
        const error = !response ? 'network' : httpError(status);
        recordLoginStep(trace, 'bing', error, status);
        if (error) return {error};
        if (loginOutcome(tab.url()) === 'verification') return {error:'verification'};
        if (response.status() !== 200) return {error:'unconfirmed'};
        return await probeUserInfo(tab, BING_INFO, 8000, false, trace);
    } catch (error) {
        recordLoginStep(trace, 'bing', networkError(error), undefined, error);
        return {error:networkError(error)};
    } finally {
        if (!await context.keepLoginPage?.(tab)) await closeWithTimeout(tab);
    }
}

async function probeUserInfo(page, endpoint, timeout, forBalance, trace) {
    const current = new URL(page.url());
    const unknown = {error:'unconfirmed'};
    if (current.origin !== new URL(endpoint).origin || loginOutcome(current)) return unknown;
    const stage = endpoint === BING_INFO ? 'flyout' : 'primary';
    let failed;
    // Chromium often exposes only TypeError to fetch, even for a TLS failure.
    const onFailure = request => {
        if (request.url() === endpoint && request.resourceType() === 'fetch') {
            failed = {message:request.failure()?.errorText};
        }
    };
    page.on?.('requestfailed', onFailure);
    try {
        const result = await page.evaluate(async ({timeoutMs, url, flyout}) => {
            const target = new URL(url);
            if (location.origin !== target.origin) return null;
            try {
                const response = await fetch(url, {
                    mode:'same-origin', redirect:'follow', cache:'no-store', headers:{Accept:'application/json'},
                    signal:AbortSignal.timeout(timeoutMs)
                });
                if (!response.ok) return {status:response.status};
                if (response.redirected) {
                    const final = new URL(response.url);
                    if (final.origin !== target.origin || final.pathname.replace(/\/$/, '') !== target.pathname) return null;
                }
                let data;
                try {
                    data = await response.json();
                } catch (error) {
                    if (error.name === 'SyntaxError') return {status:response.status, unreadable:true};
                    throw error;
                }
                const user = (flyout ? data?.flyoutResult : data?.dashboard)?.userStatus;
                if (data?.isError || user?.isRewardsUser !== true) return null;
                if (flyout && data.userInfo?.isRewardsUser !== true) return null;
                const points = user.availablePoints ?? (flyout ? data.userInfo.balance : null);
                return {points: Number.isSafeInteger(points) && points >= 0 ? points : null};
            } catch (error) {
                if (error.name === 'TimeoutError' || error.name === 'AbortError') return {error:'timeout'};
                return error.name === 'SyntaxError' ? null : {error:'network'};
            }
        }, {timeoutMs:timeout, url:endpoint, flyout:endpoint === BING_INFO});
        if (page.isClosed?.() || page.url() !== current.href) return unknown;
        if (!result || result.status || result.error) {
            const reason = result?.status === 401 && forBalance ? 'unauthorized'
                : result?.error === 'network' && failed ? networkError(failed)
                : httpError(result?.status) || result?.error || 'unconfirmed';
            recordLoginStep(trace, stage, reason, result?.status, failed);
            if (trace && result?.unreadable && result.status === 200) return {error:reason, unreadable:true};
            return {error:reason};
        }
        return result;
    } catch (error) {
        // A closing tab or a navigation can interrupt evaluate() without any
        // network failure. Let the login worker follow the remaining windows.
        if (page.isClosed?.() || page.url() !== current.href ||
                /Execution context was destroyed|Target page, context or browser has been closed/i.test(error?.message || '')) {
            return unknown;
        }
        recordLoginStep(trace, stage, networkError(error), undefined, error);
        return {error:networkError(error)};
    } finally {
        page.off?.('requestfailed', onFailure);
    }
}

async function confirmRewards(page, timeout) {
    const result = await probeRewards(page, timeout);
    return result.error ? null : result;
}

// The first-party home page can render the same dashboard without changing
// paths. Require the same membership and matching counters on both paths.
function isDashboardAddress({origin, pathname}) {
    return origin === 'https://rewards.bing.com' && /^\/(?:dashboard\/?)?$/i.test(pathname);
}

async function readDashboard(page) {
    const address = page.url();
    if (!isDashboardAddress(new URL(address))) return null;
    try {
        const snapshot = () => page.evaluate(() => {
            if (location.origin !== 'https://rewards.bing.com' || !/^\/(?:dashboard\/?)?$/i.test(location.pathname)) return null;
            const text = document.body?.innerText?.normalize('NFKC');
            if (!text || /(?:^|\n)\s*(?:登录|登錄|立即登录|sign in|join now|verify your identity|验证你的身份|安全验证)\s*(?:$|\n)/im.test(text)) return null;
            const blocked = 'input[type=password],input[name=loginfmt],input[autocomplete=one-time-code],iframe[src*="captcha" i]';
            if ([...document.querySelectorAll(blocked)].some(node => node.getClientRects().length)) return null;
            // Inline links can share a line with the tier or amount in innerText.
            const labels = '可用积分|可用點數|可用積分|available points|points available|利用可能なポイント';
            const inline = new RegExp('^(' + labels + ')(?:\\s*:\\s*|\\s+)(?=\\d)', 'i');
            const lines = text.split(/[\n\t]+/).flatMap(line => line.trim().replace(inline, '$1\n').split('\n')).map(line => line.trim()
                .replace(/\s*(?:详细信息|詳細資訊|View details|Details)$/i, '')
                .replace(/^([\d,]+)\s*(?:兑换|兌換|Redeem)$/i, '$1')).filter(Boolean);
            const label = new RegExp('^(?:' + labels + ')\\s*:?\\s*$', 'i');
            const index = lines.findIndex(line => label.test(line));
            if (index < 1 || lines.slice(index+1).some(line => label.test(line))) return null;
            const number = line => /^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)$/.test(line)
                ? Number(line.replaceAll(',', '')) : null;
            const value = number(lines[index+1]);
            if (!Number.isSafeInteger(value)) return null;
            const tier = /^(?:(?:金牌|银牌|銀牌|铜牌|銅牌|白金|黄金|黄金级|金级|银级)(?:会员|會員)|(?:gold|silver|bronze|platinum) member|level [12]|等级 [12]|ゴールド メンバー)$/i;
            const member = lines.findIndex(line => tier.test(line));
            if (member < 1 || member >= index) return null;
            const header = lines.slice(0,member).filter(line => number(line) !== null);
            if (header.length !== 1 || number(header[0]) !== value) return null;

            // Both counters can render the same placeholder. Only a matching
            // account balance in the server-rendered payload confirms the value.
            const pending = {value, verified:false};
            if (document.readyState === 'loading' ||
                    [...document.querySelectorAll('[aria-busy="true"]')].some(el => el.getClientRects().length &&
                        el.innerText?.split(/[\n\t]+/).some(line => label.test(line.trim())))) return pending;
            try {
                const chunks = [];
                let size = 0;
                for (const script of document.scripts || []) {
                    const source = script.textContent || '';
                    if (!source.includes('self.__next_f.push(')) continue;
                    if ((size += source.length) > 4000000) return pending;
                    for (const part of source.matchAll(/self\.__next_f\.push\(\[1,\s*("(?:[^"\\]|\\.)*")\]\)/g)) {
                        chunks.push(JSON.parse(part[1]));
                    }
                }
                const data = chunks.join('');
                if (!/"pointsProgress"\s*:/.test(data) || !/"(?:pointsRemaining|lifetimeEarn)"\s*:/.test(data)) return pending;
                const fields = [...data.matchAll(/"availablePoints"\s*:\s*([^,}\]\s]+)/g)];
                if (!fields.length || fields.some(m => m[1] !== String(value))) return pending;
                return {value, verified:true};
            } catch {
                return pending;
            }
        });
        const first = await snapshot();
        if (!Number.isSafeInteger(first?.value) || first.value < 0) return null;
        await new Promise(resolve => setTimeout(resolve, 500));
        if (page.isClosed?.() || page.url() !== address) return null;
        const second = await snapshot();
        if (page.isClosed?.() || page.url() !== address || second?.value !== first.value) return null;
        return {points:first.verified && second.verified ? first.value : null};
    } catch {
        return null; // Navigation or an unsupported layout: use the normal API checks.
    }
}

async function readRewardsBalance(page, trace = [], deadline = Date.now() + 55000, webFirst = false) {
    let retriedConnection = false;
    async function navigate(url, until, retry = true) {
        const timeout = Math.min(30000, until - Date.now());
        if (timeout <= 0) return {error: 'timeout'};
        const step = {stage: url === DASHBOARD ? 'dashboard' : url === REWARDS_INFO ? 'primary' : 'flyout'};
        trace.push(step);
        try {
            // A slow subresource must not block reading an already rendered card.
            const waitUntil = webFirst && url === DASHBOARD ? 'commit' : 'domcontentloaded';
            const response = await page.goto(url, {waitUntil, timeout});
            if (!response) return {error: 'network'};
            step.status = response.status();
            const failure = httpError(step.status);
            if (failure) return {error:failure};
            const outcome = loginOutcome(response.url());
            if (outcome === 'verification') return {error: outcome};
            if (outcome === 'needs_login') {
                step.redirect = true;
                const error = await waitForReturn(page, until);
                if (error) return {error};
                if (waitUntil !== 'commit') {
                    await page.waitForLoadState('domcontentloaded', {timeout: Math.max(1, until - Date.now())});
                }
                if (url === DASHBOARD) return {returned: true};
                return retry ? navigate(url, until, false) : {error: 'no_balance'};
            }
            if (response.status() === 401) return {error: 'unauthorized'};
            return {response};
        } catch (error) {
            const reason = networkError(error);
            step.code = /\b(?:ERR_[A-Z_]+|ETIMEDOUT|ECONNRESET)\b/.exec(error?.message || '')?.[0]
                || (reason === 'tls' && /handshake (?:unexpected )?eof/i.test(error?.message) ? 'TLS_HANDSHAKE_EOF' : undefined);
            if (!retriedConnection && transientRead(error) && until - Date.now() > 3000) {
                retriedConnection = true;
                await new Promise(resolve => setTimeout(resolve, 750));
                return navigate(url, until, retry);
            }
            return {error: reason};
        }
    }

    // Interactive sign-ins already reached the dashboard. A standalone API
    // navigation can send them back through SSO before the page is even tried.
    // Keep the API-first path for older and task-only sessions.
    let error = 'no_balance', rejected = 0, confirmedSession = false;
    for (const [index, url] of [REWARDS_INFO, DASHBOARD, REWARDS_INFO, BING_INFO].entries()) {
        if (webFirst && index === 0) continue;
        // The first API attempt, including retries and SSO, shares a short
        // budget. Leave time for the dashboard even with two saved sessions.
        const remaining = deadline - Date.now();
        if (remaining <= 0) return {error:'timeout'};
        let until = deadline;
        if (index === 0) until = Date.now() + Math.min(10000, Math.floor(remaining / 3));
        if (webFirst && index === 1) until = Math.min(deadline - 6000, Date.now() + 33000);
        const result = await navigate(url, until);
        if (result.error === 'unauthorized') {
            if (index >= 2) rejected++;
            continue;
        }
        // Only the full sign-in wait can establish that the form is persistent.
        if (index === 0 && result.error === 'needs_login') continue;
        if (result.error === 'needs_login' && confirmedSession) return {error:'balance_pending'};
        if (result.error === 'needs_login' && error !== 'no_balance') return {error};
        if (['needs_login', 'verification', 'rate_limited', 'proxy_auth', 'proxy_connection', 'certificate', 'tls'].includes(result.error)) {
            return result;
        }
        // A browser navigation and an authenticated, same-origin read can produce
        // different responses. Use the same confirmation as interactive login.
        if (url === DASHBOARD && (result.returned || result.response?.status() === 200)
                && typeof page.evaluate === 'function' && deadline - Date.now() >= 1000) {
            // DOMContentLoaded can precede the membership card and counter.
            const renderedBy = Math.min(deadline - 1500, Date.now() + (webFirst ? 10000 : 6000));
            for (;;) {
                const dashboard = await readDashboard(page);
                if (dashboard?.points != null) return dashboard;
                if (dashboard) {
                    confirmedSession = true;
                    break;
                }
                if (!page.waitForTimeout || Date.now() + 500 >= renderedBy ||
                        page.isClosed?.() || !isDashboardAddress(new URL(page.url()))) break;
                await page.waitForTimeout(400);
            }
            if (deadline - Date.now() < 1000) return {error:'timeout'};
            const confirmed = await probeRewards(page, Math.min(8000, deadline - Date.now()), true);
            if (confirmed?.points != null) return {points: confirmed.points};
            if (!confirmed.error) confirmedSession = true;
            else if (['rate_limited','proxy_auth','proxy_connection','certificate','tls'].includes(confirmed.error)) return confirmed;
            else if (confirmed.error !== 'unauthorized' && error === 'no_balance') error = confirmed.error;
        }
        if (result.returned) continue;
        if (result.error) {
            if (error !== 'timeout') error = result.error;
            continue;
        }
        if (url === DASHBOARD) continue;
        const key = url === REWARDS_INFO ? 'dashboard' : 'flyoutResult';
        const response = result.response;
        if (response.status() !== 200 || new URL(response.url()).origin !== new URL(url).origin) continue;
        try {
            const size = Number((await response.headerValue('content-length')) || 0);
            if (size > MAX_RESPONSE_BYTES) continue;
            const raw = await response.body();
            if (raw.length > MAX_RESPONSE_BYTES) continue;
            const payload = JSON.parse(raw);
            const user = payload?.[key]?.userStatus;
            if (payload?.isError || !user || user.isRewardsUser === false) continue;
            if (confirmedSession && (user.isRewardsUser !== true ||
                    (key === 'flyoutResult' && payload.userInfo?.isRewardsUser === false))) continue;
            const points = user.availablePoints ?? (key === 'flyoutResult' && user.isRewardsUser === true
                ? payload.userInfo?.balance : undefined);
            if (Number.isSafeInteger(points) && (points > 0 || (points === 0 && user.isRewardsUser === true))) {
                return {points};
            }
        } catch { /* Missing or malformed data is not a balance. */ }
    }
    if (confirmedSession) return {error:'balance_pending'};
    if (rejected === 2 && error === 'no_balance') return {error: 'needs_login'};
    return {error: trace.some(step => step.status === 401) && error === 'no_balance' ? 'unconfirmed' : error};
}

async function readSessions(browser, sessions) {
    const deadline = Date.now() + 55000;
    const trace = [];
    let error = 'session';
    for (const [index, raw] of sessions.entries()) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) return {error: 'timeout', trace};
        let context, webFirst;
        try {
            const storageState = JSON.parse(raw);
            if (!Array.isArray(storageState?.cookies)) continue;
            // Cookie names only select the order. They never establish a valid login.
            webFirst = storageState.cookies.some(c => /ESTSAUTH|__Host-MSAAUTH|RPSSecAuth/i.test(c?.name));
            context = await browser.newContext({storageState, acceptDownloads: false, locale: 'zh-CN'});
        } catch {
            continue;
        }
        try {
            const steps = [];
            // Reserve time for a second, isolated context under one overall timeout.
            const until = index === 0 && sessions.length > 1 ? deadline - 24000 : deadline;
            const result = await readRewardsBalance(await context.newPage(), steps, until, webFirst);
            if (!result.error) return result;
            if (index && steps.length) steps[0].alternate = true;
            trace.push(...steps);
            if (result.error === 'needs_login' && ['timeout', 'unconfirmed', 'no_balance'].includes(error)) break;
            error = result.error;
            if (!['needs_login', 'unconfirmed', 'no_balance', 'timeout'].includes(error)) break;
        } finally {
            await closeWithTimeout(context);
        }
    }
    return {error, trace};
}

async function main() {
    let sessions;
    try {
        const raw = fs.readFileSync(0, 'utf8');
        const input = JSON.parse(raw);
        sessions = Array.isArray(input?.sessions) ? input.sessions.slice(0, 2) : [raw];
    } catch {
        return {error: 'session'};
    }

    let browser;
    try {
        const {chromium} = require(path.join(__dirname, '..', 'app', 'node_modules', 'patchright'));
        const executablePath = process.argv[2];
        const options = {headless: true, timeout: 7000, args: browserArgs(), ...(browserProxy() ? {proxy: browserProxy()} : {})};
        if (executablePath) {
            try {
                browser = await chromium.launch({...options, executablePath});
            } catch { /* Try the bundled browser if available. */ }
        }
        browser ??= await chromium.launch(options);
    } catch {
        return {error: 'browser'};
    }
    try {
        return await readSessions(browser, sessions);
    } finally {
        await closeWithTimeout(browser);
    }
}

if (require.main === module) {
    // A stuck browser transport can retain handles after closeWithTimeout.
    // This helper serves one request. Flush its reply before terminating.
    main().catch(() => ({error: 'network'})).then(result => {
        process.stdout.write(JSON.stringify(result), () => process.exit(0));
    });
}

module.exports = {isDashboardAddress, readDashboard, readRewardsBalance, readSessions, confirmRewards, probeRewards, probeBingLogin, httpError, loginOutcome, browserArgs, browserProxy, networkError, transientRead, recordLoginStep};
