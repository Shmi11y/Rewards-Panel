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
const { readDashboard, probeRewards, probeBingLogin, httpError, loginOutcome, browserArgs, browserProxy, networkError, transientRead } = require('./panel/balance-browser.cjs');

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

async function main() {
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
      break;
    } catch { /* Try the next installed browser only if startup failed. */ }
  }
  if (!ctx) {
    console.log(JSON.stringify({ok:false, error:'无法启动登录浏览器，请检查所选浏览器，或在「参与模式」下载备用 Chromium'}));
    process.exit(2);
  }
  const page = ctx.pages()[0] || (await ctx.newPage());

  for (let attempt = 0; attempt < 2; attempt++) {
    let reason;
    try {
      // Commit the navigation before waiting for the full document. A slow
      // TUN route can otherwise leave the first visible tab on about:blank
      // while the user thinks the login window failed to open.
      const response = await page.goto('https://rewards.bing.com/', { waitUntil: 'commit', timeout: 20000 });
      reason = httpError(response?.status());
      if (!reason || loginOutcome(page.url()) === 'verification') break;
    } catch (error) {
      if (page.isClosed()) break;
      const current = new URL(page.url());
      if (['about:', 'chrome-error:'].includes(current.protocol)) {
        // Keep an interactive page available when Rewards itself is slow to
        // answer. The login host often becomes reachable first through TUN.
        try {
          await page.goto('https://login.live.com/', { waitUntil: 'commit', timeout: 15000 });
          reason = undefined;
          break;
        } catch { /* fall through to the normal redacted error */ }
      }
      // Never interrupt an interactive redirect, account picker or verification page.
      if (current.protocol === 'https:' && current.hostname !== 'rewards.bing.com') break;
      reason = networkError(error);
      if (attempt === 0 && transientRead(error) && ['about:', 'chrome-error:'].includes(current.protocol)) {
        await new Promise(resolve => setTimeout(resolve, 750));
        if (page.isClosed() || page.url() !== current.href) break;
        continue;
      }
      if (!['proxy_connection', 'proxy_auth', 'certificate', 'tls'].includes(reason)
          && !['about:', 'chrome-error:'].includes(current.protocol)) break;
    }
    console.log(JSON.stringify({ok:false, reason}));
    await closeWithTimeout(ctx);
    process.exit(3);
  }

  const deadline = Date.now() + TIMEOUT_MS;
  let confirmed = null, dashboardLogin = false;
  let attempts = 0, reason, triedBing = false;
  while (Date.now() < deadline && !page.isClosed()) {
    await new Promise(r => setTimeout(r, 3000));
    if (page.isClosed()) break;
    const address = new URL(page.url());
    if (address.origin !== 'https://rewards.bing.com' || loginOutcome(address)) {
      attempts = 0;
      reason = undefined;
      continue;
    }
    const cookies = await ctx.cookies();
    if (!cookies.some(c => /ESTSAUTH|ESTSAUTHPERSISTENT|__Host-MSAAUTH|RPSSecAuth/i.test(c.name))) continue;
    // The signed-in page may work even when the JSON endpoint is unavailable.
    let dashboard = await readDashboard(page);
    let result = dashboard || await probeRewards(page);
    if (['network','timeout','unconfirmed'].includes(result.error) && !page.isClosed() && page.url() === address.href) {
      dashboard = await readDashboard(page);
      result = dashboard || result;
    }
    if (!triedBing && attempts >= 1 && ['network','timeout'].includes(result.error)
        && !page.isClosed() && page.url() === address.href) {
      triedBing = true;
      const alternate = await probeBingLogin(ctx);
      if (!['network','timeout','unconfirmed'].includes(alternate.error)) result = alternate;
    }
    if (page.isClosed()) break;
    if (page.url() !== address.href) {
      attempts = 0;
      reason = undefined;
      continue;
    }
    if (!result.error) {
      confirmed = result;
      dashboardLogin = Boolean(dashboard);
      break;
    }
    reason = result.error;
    if (!['unconfirmed', 'timeout', 'network'].includes(reason)) break;
    if (++attempts >= 5) break;
  }

  if (!confirmed) {
    const failure = page.isClosed() ? {error:'登录窗口已关闭'} : reason
      ? {reason} : {error:'登录等待超时，请重试'};
    await closeWithTimeout(ctx);
    console.log(JSON.stringify({ok:false, ...failure}));
    process.exit(3);
  }

  const confirmedUrl = page.url();
  const state = await ctx.storageState();
  if (page.isClosed() || page.url() !== confirmedUrl) {
    await closeWithTimeout(ctx);
    console.log(JSON.stringify({ok:false, reason:'unconfirmed'}));
    process.exit(3);
  }
  try {
    saveSession(EMAIL, state);
  } catch {
    console.log(JSON.stringify({ok:false, error:'无法保存登录会话，请检查数据目录权限或数据库占用。'}));
    await closeWithTimeout(ctx);
    process.exit(3);
  }
  // A confirmed session survives a missing or unverified dashboard balance.
  // Save it first. An optional same-origin read must not turn a saved login into a failure.
  let points = confirmed.points;
  let balanceReason;
  if (dashboardLogin && points == null && !page.isClosed() && page.url() === confirmedUrl) {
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

if (require.main === module) main().catch(e => {
  const reason = networkError(e);
  console.log(JSON.stringify(reason === 'network'
    ? {ok:false, error:'登录窗口意外关闭或页面加载失败，请重试。'} : {ok:false, reason}));
  process.exit(1);
});

module.exports = {saveSession};
