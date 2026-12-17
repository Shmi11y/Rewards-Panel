const fs = require('node:fs');
const path = require('node:path');

const DASHBOARD = 'https://rewards.bing.com/dashboard';
const REWARDS_INFO = 'https://rewards.bing.com/api/getuserinfo';
const BING_INFO = 'https://www.bing.com/rewards/panelflyout/getuserinfo?channel=BingFlyout&partnerId=BingRewards';
const MAX_RESPONSE_BYTES = 2_000_000;

function networkError(error) {
    const message = error?.message || '';
    if (/\b(?:ERR_PROXY_AUTH_(?:REQUESTED|UNSUPPORTED)|ERR_INVALID_AUTH_CREDENTIALS)\b/i.test(message)) {
        return 'proxy_auth';
    }
    if (/\bERR_(?:PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED|NO_SUPPORTED_PROXIES|PROXY_UNABLE_TO_CONNECT_TO_DESTINATION|SOCKS_CONNECTION_(?:FAILED|HOST_UNREACHABLE))\b/i.test(message)) {
        return 'proxy_connection';
    }
    if (/\bERR_(?:CERT_[A-Z_]+|PROXY_CERTIFICATE_INVALID|SSL_[A-Z_]+)\b/i.test(message)) {
        return 'certificate';
    }
    return error?.name === 'TimeoutError' ? 'timeout' : 'network';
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

// Only confirm an interactive sign-in on Rewards itself. A balance is optional.
async function confirmRewards(page) {
    const current = new URL(page.url());
    if (current.origin !== new URL(DASHBOARD).origin || loginOutcome(current)) return null;
    return page.evaluate(async () => {
        if (location.origin !== 'https://rewards.bing.com') return null;
        const response = await fetch('/api/getuserinfo', {
            mode: 'same-origin', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000)
        });
        if (!response.ok) return null;
        const data = await response.json();
        const user = data?.dashboard?.userStatus;
        if (data?.isError || user?.isRewardsUser !== true) return null;
        const points = user.availablePoints;
        return {points: Number.isSafeInteger(points) && points >= 0 ? points : null};
    }).catch(() => null);
}

async function readRewardsBalance(page, trace = [], deadline = Date.now() + 55000) {
    async function navigate(url, retry = true) {
        const step = {stage: url === DASHBOARD ? 'dashboard' : url === REWARDS_INFO ? 'primary' : 'flyout'};
        trace.push(step);
        const timeout = Math.min(30000, deadline - Date.now());
        if (timeout <= 0) return {error: 'timeout'};
        try {
            const response = await page.goto(url, {waitUntil: 'domcontentloaded', timeout});
            if (!response) return {error: 'network'};
            step.status = response.status();
            if (response.status() === 407) return {error: 'proxy_auth'};
            const outcome = loginOutcome(response.url());
            if (outcome === 'verification') return {error: outcome};
            if (outcome === 'needs_login') {
                step.redirect = true;
                const error = await waitForReturn(page, deadline);
                if (error) return {error};
                await page.waitForLoadState('domcontentloaded', {timeout: Math.max(1, deadline - Date.now())});
                if (url === DASHBOARD) return {returned: true};
                return retry ? navigate(url, false) : {error: 'no_balance'};
            }
            if (response.status() === 401) return {error: 'unauthorized'};
            return {response};
        } catch (error) {
            step.code = /\b(?:ERR_[A-Z_]+|ETIMEDOUT|ECONNRESET)\b/.exec(error?.message || '')?.[0];
            return {error: networkError(error)};
        }
    }

    // A dashboard visit can replace a working Rewards session with a sign-in
    // redirect. Read the saved session first, then use normal browser SSO.
    let error = 'no_balance', rejected = 0;
    for (const [index, url] of [REWARDS_INFO, DASHBOARD, REWARDS_INFO, BING_INFO].entries()) {
        const result = await navigate(url);
        if (result.error === 'unauthorized') {
            if (index >= 2) rejected++;
            continue;
        }
        if (['needs_login', 'verification', 'proxy_auth', 'proxy_connection', 'certificate'].includes(result.error)) {
            return result;
        }
        if (result.returned) continue;
        if (result.error || result.response.status() >= 500) {
            if (error !== 'timeout') error = result.error || 'network';
            continue;
        }
        if (url === DASHBOARD) continue;
        const key = url === REWARDS_INFO ? 'dashboard' : 'flyoutResult';
        const response = result.response;
        if (response.status() !== 200 || new URL(response.url()).origin !== new URL(url).origin) continue;
        const size = Number((await response.headerValue('content-length')) || 0);
        if (size > MAX_RESPONSE_BYTES) continue;
        try {
            const raw = await response.body();
            if (raw.length > MAX_RESPONSE_BYTES) continue;
            const payload = JSON.parse(raw);
            const user = payload?.[key]?.userStatus;
            if (payload?.isError || !user || user.isRewardsUser === false) continue;
            const points = user.availablePoints ?? (key === 'flyoutResult' && user.isRewardsUser === true
                ? payload.userInfo?.balance : undefined);
            if (Number.isSafeInteger(points) && (points > 0 || (points === 0 && user.isRewardsUser === true))) {
                return {points};
            }
        } catch { /* Missing or malformed data is not a balance. */ }
    }
    if (rejected === 2) return {error: 'needs_login'};
    return {error: trace.some(step => step.status === 401) && error === 'no_balance' ? 'unconfirmed' : error};
}

async function readSessions(browser, sessions) {
    const deadline = Date.now() + 55000;
    const trace = [];
    let error = 'session';
    for (const [index, raw] of sessions.entries()) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) return {error: 'timeout', trace};
        let context;
        try {
            const storageState = JSON.parse(raw);
            if (!Array.isArray(storageState?.cookies)) continue;
            context = await browser.newContext({storageState, acceptDownloads: false});
        } catch {
            continue;
        }
        try {
            const steps = [];
            // Reserve time for a second, isolated context under one overall timeout.
            const until = index === 0 && sessions.length > 1 ? deadline - 24000 : deadline;
            const result = await readRewardsBalance(await context.newPage(), steps, until);
            if (!result.error) return result;
            if (index && steps.length) steps[0].alternate = true;
            trace.push(...steps);
            if (result.error === 'needs_login' && ['timeout', 'unconfirmed', 'no_balance'].includes(error)) break;
            error = result.error;
            if (!['needs_login', 'unconfirmed', 'no_balance', 'timeout'].includes(error)) break;
        } finally {
            await context.close();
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
        const options = {headless: true, timeout: 7000};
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
        await browser.close();
    }
}

if (require.main === module) {
    main().then(result => process.stdout.write(JSON.stringify(result)),
        () => process.stdout.write(JSON.stringify({error: 'network'})));
}

module.exports = {readRewardsBalance, readSessions, confirmRewards, loginOutcome};
