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
const { isDashboardAddress, readDashboard, probeRewards, probeBingLogin, httpError, loginOutcome, browserArgs, browserProxy, networkError, transientRead, recordLoginStep } = require('./panel/balance-browser.cjs');

const DB_PATH = path.join(DATA_DIR, 'sessions', 'sessions.db');

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  if (i > -1 && process.argv[i + 1]) return process.argv[i + 1];
  return fallback;
}

const EMAIL = (arg('email', '') || '').trim();
const PROFILE = arg('profile', path.join(DATA_DIR, 'login-profile'));
const TIMEOUT_MS = Number(arg('timeout', '900')) * 1000;
// An explicit CLI timeout remains an absolute limit.
const INPUT_PAUSE_MS = process.argv.includes('--timeout') ? 0 : 15 * 60 * 1000;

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
    if (!await ctx.keepLoginPage(tab)) await closeWithTimeout(tab);
  }
}

async function hasLoginPrompt(page) {
  // Only test for visible controls. Never inspect what the user typed.
  const selector = 'input[type=email]:visible, input[type=password]:visible, input[name=loginfmt]:visible, ' +
    'input[autocomplete=one-time-code]:visible, #idTxtBx_SAOTCC_OTC:visible, iframe[src*="captcha" i]:visible';
  const frames = page.frames?.() || [page];
  for (const frame of frames) {
    if (await frame.locator(selector).count().catch(() => 1)) return true;
  }
  return false;
}

const loginOrigins = new Set([
  'https://rewards.bing.com', 'https://login.live.com', 'https://login.microsoftonline.com',
  'https://account.live.com', 'https://account.microsoft.com', 'https://login.microsoft.com',
]);

function loginWindows(first, ctx, diagnostic, fromSignIn) {
  const auxiliary = new WeakSet();
  // Exclude background checks, unless Microsoft redirects one to an
  // interactive step. That page then belongs to the user until they finish.
  const probeContext = {
    async newPage() {
      const tab = await ctx.newPage();
      auxiliary.add(tab);
      return tab;
    },
    async keepLoginPage(tab) {
      if (!tab || tab.isClosed() || !loginOrigins.has(new URL(tab.url()).origin)) return false;
      if (!loginOutcome(tab.url()) && !await hasLoginPrompt(tab)) return false;
      auxiliary.delete(tab);
      return true;
    }
  };
  // Give a newly opened popup time to navigate away from its initial blank
  // document. An unrelated new tab must not keep a cancelled login alive.
  const blankSince = new WeakMap();
  function pages() {
    return ctx.pages().filter(page => {
      if (auxiliary.has(page) || page.isClosed()) return false;
      return page === first || page.url() === 'about:blank' || loginOrigins.has(new URL(page.url()).origin);
    });
  }
  let sawSignIn = fromSignIn;
  async function inspect() {
    const open = pages();
    diagnostic.openPages = open.length;
    diagnostic.originalClosed = first.isClosed();
    diagnostic.inputPending = false;
    const urls = open.map(p => p.url());
    let target, loading = false, stalled = 0;
    for (const [index, page] of open.entries()) {
      const address = new URL(urls[index]);
      if (address.href === 'about:blank') {
        // A popup can host the sign-in form in a frame before its own URL
        // changes. Never count visible input time as a blank-page timeout.
        if (await hasLoginPrompt(page)) {
          blankSince.delete(page);
          diagnostic.inputPending = true;
          return {blocked:'unconfirmed'};
        }
        if (!blankSince.has(page)) blankSince.set(page, Date.now());
        if (Date.now() - blankSince.get(page) >= 30000) stalled++;
        else if (page !== first) loading = true;
        continue;
      }
      blankSince.delete(page);
      if (!loginOrigins.has(address.origin)) continue;
      const outcome = loginOutcome(address);
      if (outcome) sawSignIn = true;
      if (outcome || await hasLoginPrompt(page)) {
        diagnostic.inputPending = true;
        return {blocked:outcome === 'verification' ? 'verification' : 'unconfirmed'};
      }
      const landed = sawSignIn && address.origin === 'https://account.microsoft.com' && address.pathname === '/';
      // Prefer a page capable of showing the membership card over e.g.
      // a newly opened /earn tab. Still check every tab for prompts.
      if (isDashboardAddress(address) ||
          (address.origin === 'https://rewards.bing.com' && (!target || !isDashboardAddress(target.address))) ||
          (landed && !target)) {
        target = {page, address, landed};
      }
    }
    // Locator checks yield to the browser. Recheck the set before accepting
    // anything, especially after the final state snapshot.
    const current = pages();
    if (loading || current.length !== open.length || current.some((p,i) => p !== open[i] || p.url() !== urls[i])) return {};
    if (stalled && stalled === open.length) return {loadTimeout:true};
    return target || {};
  }
  return {inspect, probeContext};
}

async function waitForLogin(first, ctx, deadline, trace = [], fromSignIn = false, options = {}) {
  const {diagnostic = {}, capture = false, pauseMs = 0} = options;
  const {inspect, probeContext} = loginWindows(first, ctx, diagnostic, fromSignIn);
  const disconnected = () => ctx.browser?.()?.isConnected() === false;
  const gaps = [3000, 5000, 8000, 12000, 12000];
  const hardDeadline = deadline + pauseMs;
  let attempts = 0, nextRequest = 0, lastPage, lastUrl, reason = 'unconfirmed';
  let triedDashboard = false, triedBing = false;
  const finish = endReason => {
    diagnostic.endReason = endReason;
    return {error:reason};
  };
  while (Date.now() < deadline) {
    const before = Date.now();
    await delay(Math.min(2000, deadline - before));
    const {page, address, landed, blocked, loadTimeout} = await inspect();
    if (disconnected()) return finish('browser_disconnected');
    if (!diagnostic.openPages) return finish('pages_closed');
    if (loadTimeout) return finish('page_load_timeout');
    if (blocked) {
      // A form or a verification step pauses the normal wait, with a hard
      // upper bound even when someone leaves the browser unattended.
      deadline = Math.min(hardDeadline, deadline + Date.now() - before);
      reason = blocked;
      lastPage = null;
      continue;
    }
    if (!page || Date.now() >= deadline) continue;
    const samePage = () => !page.isClosed() && page.url() === address.href;
    if (!samePage()) continue;
    if (page !== lastPage || address.href !== lastUrl) {
      lastPage = page;
      lastUrl = address.href;
      attempts = nextRequest = 0;
      reason = 'unconfirmed';
    }
    // The original page can disappear, or a new prompt can open while a
    // request is in flight. Discard stale results before deciding or saving.
    const current = async () => samePage() && (await inspect()).page === page && samePage();
    let cookies;
    try {
      cookies = await ctx.cookies();
    } catch (error) {
      if (!samePage() || disconnected()) continue;
      throw error;
    }
    const hint = cookies.some(c => /ESTSAUTH|ESTSAUTHPERSISTENT|__Host-MSAAUTH|RPSSecAuth/i.test(c.name));
    if (!samePage() || !hint) continue;

    let result;
    if (landed) {
      // A Microsoft account redirect is not proof. Only the Rewards
      // dashboard may confirm it. Don't close the window on a failed probe.
      if (attempts >= 2 || Date.now() < nextRequest) continue;
      result = await checkDashboardTab(probeContext, trace, true);
    } else {
      const card = await readDashboard(page);
      if (!samePage()) continue;
      if (card) {
        result = {...card, dashboardLogin:true};
      } else {
        // Exhausting the request budget stops requests, not the interaction.
        // A card may still render or a new login window may open later.
        if (attempts >= gaps.length || Date.now() < nextRequest) continue;
        result = await probeRewards(page, 8000, false, trace);
        if (!await current()) continue;
        if (transient(result.error)) {
          const rendered = await readDashboard(page);
          if (!samePage()) continue;
          if (rendered) result = {...rendered, dashboardLogin:true};
        }
        const connectionFailed = ['network', 'timeout'].includes(result.error);
        if (attempts >= 1 && (connectionFailed || result.unreadable)) {
          let alternate;
          if (!triedDashboard && !/^\/dashboard\/?$/i.test(address.pathname)) {
            triedDashboard = true;
            alternate = await checkDashboardTab(probeContext, trace);
          } else if (connectionFailed && !triedBing) {
            triedBing = true;
            alternate = await probeBingLogin(probeContext, trace);
          }
          if (alternate && !transient(alternate.error)) result = alternate;
        }
      }
    }
    if (!await current()) continue;
    if (result.error) {
      reason = result.error;
      if (!transient(reason)) return finish('confirmation_failed');
      nextRequest = Date.now() + (landed ? 5000 : gaps[attempts]);
      attempts++;
      continue;
    }
    if (!capture) return result;
    let state;
    try {
      state = await ctx.storageState();
    } catch (error) {
      if (!samePage() || disconnected()) continue;
      throw error;
    }
    if (!await current()) continue;
    return {...result, page, confirmedUrl:address.href, state};
  }
  return finish('wait_timeout');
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
  const first = ctx.pages()[0] || (await ctx.newPage());
  const started = Date.now();
  async function fail(failure) {
    diagnostic.elapsedSeconds = Math.max(0, Math.floor((Date.now() - started) / 1000));
    diagnostic.originalClosed = first.isClosed();
    diagnostic.openPages ??= ctx.pages().filter(p => !p.isClosed()).length;
    await closeWithTimeout(ctx);
    console.log(JSON.stringify({ok:false, ...failure, diagnostic}));
    process.exit(3);
  }

  const openingError = await openLoginPage(first, diagnostic);
  if (openingError && !first.isClosed() && ctx.pages().length === 1 && !await hasLoginPrompt(first)) {
    return fail({reason:openingError});
  }
  const fromSignIn = diagnostic.stage === 'signin';
  diagnostic.stage = 'confirm';
  let confirmed;
  try {
    confirmed = await waitForLogin(first, ctx, Date.now() + TIMEOUT_MS, diagnostic.trace, fromSignIn,
      {diagnostic, capture:true, pauseMs:INPUT_PAUSE_MS});
  } catch {
    diagnostic.endReason = 'browser_error';
    return fail({error:'登录窗口意外关闭或页面加载失败，请重试。'});
  }
  if (confirmed.error) {
    const messages = {
      pages_closed:'登录窗口已关闭',
      browser_disconnected:'登录浏览器已断开',
      page_load_timeout:'登录页面加载超时，请重试',
      wait_timeout:'登录等待超时，请重试',
    };
    const error = messages[diagnostic.endReason];
    return fail(error ? {error} : {reason:confirmed.error});
  }
  diagnostic.stage = 'save';
  const {page, confirmedUrl, state} = confirmed;
  try {
    saveSession(EMAIL, state);
  } catch {
    return fail({error:'无法保存登录会话，请检查数据目录权限或数据库占用。'});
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
