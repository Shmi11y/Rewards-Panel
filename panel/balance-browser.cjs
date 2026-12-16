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
    const until = Math.min(deadline, Date.now() + 15000);
    let formSince = 0;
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
            if (form && !formSince) formSince = Date.now();
            if (!form) formSince = 0;
            if (formSince && Date.now() - formSince >= 3000 && page.url() === address.href) return 'needs_login';
        } else {
            formSince = 0;
        }
        await new Promise(resolve => setTimeout(resolve, 300));
    }
    return 'timeout';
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

async function readRewardsBalance(page) {
    const deadline = Date.now() + 55000;
    async function navigate(url, retry = true) {
        const timeout = Math.min(30000, deadline - Date.now());
        if (timeout <= 0) return {error: 'timeout'};
        try {
            const response = await page.goto(url, {waitUntil: 'domcontentloaded', timeout});
            if (!response) return {error: 'network'};
            if (response.status() === 407) return {error: 'proxy_auth'};
            const outcome = loginOutcome(response.url());
            if (outcome === 'verification') return {error: outcome};
            if (outcome === 'needs_login') {
                const error = await waitForReturn(page, deadline);
                if (error) return {error};
                await page.waitForLoadState('domcontentloaded', {timeout: Math.max(1, deadline - Date.now())});
                if (url === DASHBOARD) return {returned: true};
                return retry ? navigate(url, false) : {error: 'no_balance'};
            }
            if (response.status() === 401) return {error: 'needs_login'};
            return {response};
        } catch (error) {
            return {error: networkError(error)};
        }
    }

    // Navigate through Rewards in the browser first so its normal sign-in
    // redirects can establish a Rewards session. Cookie scoping stays with Chromium.
    let result = await navigate(DASHBOARD);
    if (result.error) return result;
    if (!result.returned && result.response.status() >= 500) return {error: 'network'};
    let error = 'no_balance';
    for (const [url, key] of [[REWARDS_INFO, 'dashboard'], [BING_INFO, 'flyoutResult']]) {
        result = await navigate(url);
        if (['needs_login', 'verification', 'proxy_auth', 'proxy_connection', 'certificate'].includes(result.error)) {
            return result;
        }
        if (result.error || result.response.status() >= 500) {
            if (error !== 'timeout') error = result.error || 'network';
            continue;
        }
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
    return {error};
}

async function main() {
    let storageState;
    try {
        storageState = JSON.parse(fs.readFileSync(0, 'utf8'));
        if (!Array.isArray(storageState?.cookies)) return {error: 'session'};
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
        let context;
        try {
            context = await browser.newContext({storageState, acceptDownloads: false});
        } catch {
            return {error: 'session'};
        }
        return await readRewardsBalance(await context.newPage());
    } finally {
        await browser.close();
    }
}

if (require.main === module) {
    main().then(result => process.stdout.write(JSON.stringify(result)),
        () => process.stdout.write(JSON.stringify({error: 'network'})));
}

module.exports = {readRewardsBalance, confirmRewards, loginOutcome};
