/**
 * login.js — 在独立浏览器配置里登录一个账号，并把会话写进 sessions.db
 *
 * 用法：
 *   node.exe login.js --email a@b.com [--profile <dir>] [--timeout 900]
 *
 * 依赖环境变量（由面板注入）：
 *   REWARDS_APP_ROOT            应用根
 *   REWARDS_DATA_DIR            数据目录（存 sessions.db）
 *   PLAYWRIGHT_BROWSERS_PATH    内置 chromium 目录
 *
 * 结束时在标准输出打印一行 JSON，供面板解析。
 */
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const ROOT = process.env.REWARDS_APP_ROOT || path.resolve(__dirname);
const DATA_DIR = process.env.REWARDS_DATA_DIR || path.join(ROOT, 'data');
const PATCHRIGHT = path.join(ROOT, 'app', 'node_modules', 'patchright');
const { chromium } = require(PATCHRIGHT);
const { readDashboard, probeRewards, probeBingLogin, httpError, loginOutcome, browserArgs, browserProxy, networkError, transientRead, recordLoginStep } = require('./panel/balance-browser.cjs');

const DB_PATH = path.join(DATA_DIR, 'sessions', 'sessions.db');

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  if (i > -1 && process.argv[i + 1]) return process.argv[i + 1];
  return fallback;
}

const EMAIL = (arg('email', '') || '').trim();
const PROFILE = arg('profile', path.join(DATA_DIR, 'login-profile'));
const TIMEOUT_MS = Number(arg('timeout', '900')) * 1000;

async function closeWithTimeout(resource, timeout = 3000) {
  if (!resource?.close) return;
  let timer;
  try {
    await Promise.race([
      Promise.resolve().then(() => resource.close()).catch(() => {}),
      new Promise(resolve => {
        timer = setTimeout(resolve, timeout);
        timer?.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function saveSession(email, storageState) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec(`CREATE TABLE IF NOT EXISTS sessions (
      email TEXT NOT NULL, platform TEXT NOT NULL, storage_state TEXT,
      fingerprint TEXT, updated_at INTEGER NOT NULL, PRIMARY KEY (email, platform))`);
    const stmt = db.prepare(`INSERT INTO sessions (email, platform, storage_state, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(email, platform)
      DO UPDATE SET storage_state = excluded.storage_state, updated_at = excluded.updated_at`);
    const payload = JSON.stringify(storageState);
    const now = Date.now();
    // Both rows must change together. Closing an uncommitted transaction rolls it back.
    db.exec('BEGIN IMMEDIATE');
    for (const p of ['desktop', 'mobile']) stmt.run(email, p, payload, now);
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const transient = reason => ['network', 'timeout', 'unconfirmed'].includes(reason);

async function openLoginPage(page, diagnostic) {
  for (let attempt = 0; attempt < 2; attempt++) {
    diagnostic.stage = 'rewards';
    try {
      const response = await page.goto('https://rewards.bing.com/', {waitUntil:'commit', timeout:20000});
      const reason = httpError(response?.status());
      recordLoginStep(diagnostic.trace, 'rewards', reason, response?.status());
      if (loginOutcome(page.url()) !== 'verification') return reason;
      return null;
    } catch (error) {
      if (page.isClosed()) return null;
      const reason = networkError(error);
      recordLoginStep(diagnostic.trace, 'rewards', reason, undefined, error);
      const current = new URL(page.url());
      if (!['about:', 'chrome-error:'].includes(current.protocol)) {
        // Do not replace a live account picker, SSO redirect or challenge.
        if (current.protocol === 'https:' && current.hostname !== 'rewards.bing.com') return null;
        return transient(reason) ? null : reason;
      }
      diagnostic.stage = 'signin';
      try {
        const response = await page.goto('https://login.live.com/', {waitUntil:'commit', timeout:15000});
        const fallback = httpError(response?.status());
        recordLoginStep(diagnostic.trace, 'signin', fallback, response?.status());
        return loginOutcome(page.url()) === 'verification' ? null : fallback;
      } catch (failure) {
        const fallback = networkError(failure);
        recordLoginStep(diagnostic.trace, 'signin', fallback, undefined, failure);
        if (page.isClosed() || !['about:', 'chrome-error:'].includes(new URL(page.url()).protocol)) return null;
        if (!attempt && transientRead(error) && transient(fallback)) {
          const before = page.url();
          await delay(750);
          if (page.isClosed() || page.url() !== before) return null;
          continue;
        }
        return fallback;
      }
    }
  }
}

// Confirm on the first-party dashboard when the landing page has no membership
// card. Leave the user's tab alone and close the temporary view afterwards.
async function checkDashboardTab(ctx, trace, allowApi = false) {
  let tab;
  try {
    tab = await ctx.newPage();
    const response = await tab.goto('https://rewards.bing.com/dashboard', {waitUntil:'domcontentloaded', timeout:9000});
    const status = response?.status();
    const outcome = loginOutcome(tab.url());
    const error = httpError(status) || (outcome === 'verification' ? outcome : null);
    recordLoginStep(trace, 'dashboard', error, status);
    if (error) return {error};
    if (status !== 200 || outcome) return {error:'unconfirmed'};
    for (let i = 0; i < 4; i++) {
      if (i) await delay(500);
      if (tab.isClosed()) break;
      if (loginOutcome(tab.url()) === 'verification') return {error:'verification'};
      if (await hasLoginPrompt(tab)) return {error:'unconfirmed'};
      const card = await readDashboard(tab);
      if (card) return {...card, dashboardLogin:true};
    }
    if (allowApi && !tab.isClosed() && !await hasLoginPrompt(tab)) {
      const result = await probeRewards(tab, 6000, false, trace);
      if (!tab.isClosed() && !await hasLoginPrompt(tab)) return result;
    }
    return {error:'unconfirmed'};
  } catch (error) {
    recordLoginStep(trace, 'dashboard', networkError(error), undefined, error);
    return {error:networkError(error)};
  } finally {
    await closeWithTimeout(tab);
  }
}

async function hasLoginPrompt(page) {
  const selector = 'input[type=password]:visible, input[name=loginfmt]:visible, input[autocomplete=one-time-code]:visible, iframe[src*="captcha" i]:visible';
  return (await page.locator(selector).count().catch(() => 1)) > 0;
}

async function waitForLogin(page, ctx, deadline, trace = [], fromSignIn = false) {
  // Keep checking the visible UI between requests, including after the last
  // network attempt. A slow page should not cause a burst of repeated fetches.
  const gaps = [3000, 5000, 8000, 12000, 12000];
  let attempts = 0, nextRequest = 0, lastUrl, reason = 'unconfirmed';
  let triedDashboard = false, triedBing = false;
  while (!page.isClosed() && Date.now() < deadline) {
    await delay(Math.min(2000, deadline - Date.now()));
    if (page.isClosed() || Date.now() >= deadline) break;
    const address = new URL(page.url());
    const samePage = () => !page.isClosed() && page.url() === address.href;
    if (address.href !== lastUrl) {
      lastUrl = address.href;
      attempts = nextRequest = 0;
      reason = 'unconfirmed';
    }
    const outcome = loginOutcome(address);
    if (outcome === 'verification') reason = 'verification';
    // A standalone Microsoft sign-in may finish on the account home page
    // instead of redirecting to Rewards. Never treat that redirect as success.
    const landed = fromSignIn && address.origin === 'https://account.microsoft.com' && address.pathname === '/';
    if ((!landed && address.origin !== 'https://rewards.bing.com') || outcome) continue;
    if (await hasLoginPrompt(page) || !samePage()) {
      reason = 'unconfirmed';
      attempts = nextRequest = 0;
      continue;
    }
    const cookies = await ctx.cookies();
    const hint = cookies.some(c => /ESTSAUTH|ESTSAUTHPERSISTENT|__Host-MSAAUTH|RPSSecAuth/i.test(c.name));
    if (!samePage() || !hint) continue;
    if (landed) {
      // A direct Microsoft sign-in may still be propagating. Retry a broken
      // connection only once; don't idle here for the entire login timeout.
      if (Date.now() < nextRequest) continue;
      const result = await checkDashboardTab(ctx, trace, true);
      if (await hasLoginPrompt(page) || !samePage()) continue;
      if (!['network', 'timeout'].includes(result.error) || attempts > 0) return result;
      reason = result.error;
      attempts++;
      nextRequest = Date.now() + 5000;
      continue;
    }
    const card = await readDashboard(page);
    if (!samePage()) continue;
    // A cookie, a redirect or a successful HTTP status alone is never proof.
    if (card) return {...card, dashboardLogin:true};
    if (Date.now() < nextRequest) continue;
    if (attempts >= gaps.length) break;

    let result = await probeRewards(page, 8000, false, trace);
    if (!samePage()) continue;
    if (transient(result.error)) {
      const rendered = await readDashboard(page);
      if (!samePage()) continue;
      if (rendered) return {...rendered, dashboardLogin:true};
    }
    const connectionFailed = ['network', 'timeout'].includes(result.error);
    if (attempts >= 1 && (connectionFailed || result.unreadable)) {
      let alternate;
      if (!triedDashboard && !/^\/dashboard\/?$/i.test(address.pathname)) {
        triedDashboard = true;
        alternate = await checkDashboardTab(ctx, trace);
      } else if (connectionFailed && !triedBing) {
        triedBing = true;
        alternate = await probeBingLogin(ctx, trace);
      }
      if (!samePage()) continue;
      if (alternate && !transient(alternate.error)) result = alternate;
    }
    if (!result.error) {
      if (await hasLoginPrompt(page) || !samePage()) continue;
      return result;
    }
    reason = result.error;
    if (!transient(reason)) break;
    nextRequest = Date.now() + gaps[attempts++];
  }
  return {error:reason};
}

async function main(diagnostic) {
  if (!EMAIL) {
    console.log(JSON.stringify({ ok: false, error: 'missing --email' }));
    process.exit(2);
  }
  fs.mkdirSync(PROFILE, { recursive: true });
  console.log(JSON.stringify({ ok: true, stage: 'launching' }));

  const channel = process.env.REWARDS_LOGIN_BROWSER;
  const options = {
    headless: false,
    viewport: { width: 1280, height: 860 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    args: ['--disable-blink-features=AutomationControlled', '--no-first-run', '--no-default-browser-check', ...browserArgs()],
    ...(browserProxy() ? {proxy: browserProxy()} : {}),
  };
  const candidates = process.platform === 'win32'
    ? [...new Set([channel, 'msedge', 'chrome', 'chromium'].filter(c => ['msedge', 'chrome', 'chromium'].includes(c)))]
    : ['chromium'];
  let ctx;
  for (const browser of candidates) {
    try {
      ctx = await chromium.launchPersistentContext(PROFILE, browser === 'chromium' ? options : {...options, channel:browser});
      diagnostic.browser = browser;
      break;
    } catch { /* Try the next installed browser only if startup failed. */ }
  }
  if (!ctx) {
    console.log(JSON.stringify({ok:false, diagnostic, error:'无法启动登录浏览器，请检查所选浏览器，或在「参与模式」下载备用 Chromium'}));
    process.exit(2);
  }
  const page = ctx.pages()[0] || (await ctx.newPage());

  const openingError = await openLoginPage(page, diagnostic);
  if (openingError) {
    console.log(JSON.stringify({ok:false, reason:openingError, diagnostic}));
    await closeWithTimeout(ctx);
    process.exit(3);
  }

  const fromSignIn = diagnostic.stage === 'signin';
  diagnostic.stage = 'confirm';
  const confirmed = await waitForLogin(page, ctx, Date.now() + TIMEOUT_MS, diagnostic.trace, fromSignIn);
  if (confirmed.error) {
    const failure = page.isClosed() ? {error:'登录窗口已关闭'} : {reason:confirmed.error};
    await closeWithTimeout(ctx);
    console.log(JSON.stringify({ok:false, ...failure, diagnostic}));
    process.exit(3);
  }

  diagnostic.stage = 'save';
  const confirmedUrl = page.url();
  const state = await ctx.storageState();
  if (page.isClosed() || await hasLoginPrompt(page) || page.url() !== confirmedUrl) {
    await closeWithTimeout(ctx);
    console.log(JSON.stringify({ok:false, reason:'unconfirmed', diagnostic}));
    process.exit(3);
  }
  try {
    saveSession(EMAIL, state);
  } catch {
    console.log(JSON.stringify({ok:false, diagnostic, error:'无法保存登录会话，请检查数据目录权限或数据库占用。'}));
    await closeWithTimeout(ctx);
    process.exit(3);
  }
  // A confirmed session survives a missing or unverified dashboard balance.
  // Save it first. An optional same-origin read must not turn a saved login into a failure.
  let points = confirmed.points;
  let balanceReason;
  if (confirmed.dashboardLogin && points == null && !page.isClosed() && page.url() === confirmedUrl) {
    try {
      const info = await probeRewards(page, 4000);
      points = info.points ?? null;
      balanceReason = info.error;
    } catch { /* The session is already committed. */ }
  }
  console.log(JSON.stringify({ok:true, stage:'saved', cookies:state.cookies.length, points, balanceReason}));
  await new Promise(r => setTimeout(r, 1500));
  await closeWithTimeout(ctx);
  process.exit(0);
}

if (require.main === module) {
  const diagnostic = {stage:'launch', trace:[]};
  main(diagnostic).catch(e => {
    const reason = networkError(e);
    console.log(JSON.stringify(reason === 'network'
      ? {ok:false, diagnostic, error:'登录窗口意外关闭或页面加载失败，请重试。'} : {ok:false, reason, diagnostic}));
    process.exit(1);
  });
}

module.exports = {saveSession, openLoginPage, waitForLogin};
