import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:net';

const STAGING_ORIGIN = 'https://cjdxcsmhswjywlxgzcwv.supabase.co';
const MODE = 'financial-staging';
const V2_FLAGS = ['VITE_FINANCIAL_SAVE_V2', 'VITE_FINANCIAL_EDIT_V2', 'VITE_FINANCIAL_AUTOSAVE_V2', 'VITE_FINANCIAL_PAYMENT_V2_PREVIEW', 'VITE_FINANCIAL_PAYMENT_V2_ACTIONS'];
const LABELS = {
  home: /^(Trang chủ|Home|Главная|首页)$/,
  history: /^(Lịch sử|History|История|历史记录|历史)$/,
  groups: /^(Nhóm bạn bè|Groups|Группы|好友群组)$/,
  profile: /^(Hồ sơ|Profile|Профиль|个人资料)$/,
  reports: /^(Báo cáo|Reports|Отчёты|报告)$/,
};
const SCREENS = { home: '.neo-home-v2', history: '.fs-history', groups: '.groups-neo', profile: '.neo-profile-page', reports: '.analytics-v3' };
const VIEWPORTS = [{ name: 'desktop', width: 1440, height: 900 }, { name: 'mobile', width: 390, height: 844 }];
const TIMEOUT = 30000;

function playwrightModule() {
  const require = createRequire(import.meta.url);
  try { return require('playwright'); } catch { /* Also support the existing npm cache installation. */ }
  const roots = [path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx'), path.join(os.tmpdir(), 'r72-npm-cache', '_npx')];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const entry of fs.readdirSync(root)) {
      const candidate = path.join(root, entry, 'node_modules', 'playwright');
      if (fs.existsSync(path.join(candidate, 'package.json'))) return require(candidate);
    }
  }
  throw new Error('Playwright package is unavailable in local cache');
}

export function assertBrowserStaging(env) {
  if (new URL(env.VITE_SUPABASE_URL || '').href !== STAGING_ORIGIN + '/' ||
      env.VITE_LEGACY_CAS_R22 !== 'true' || V2_FLAGS.some(flag => env[flag] !== 'false')) {
    throw new Error('Browser staging/CAS/V2 guard failed');
  }
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY;
  if (!key || key.startsWith('sb_secret_')) throw new Error('Browser public key guard failed');
  if (key.startsWith('eyJ')) {
    const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8'));
    if (payload.role !== 'anon') throw new Error('Browser legacy key must be anon');
  }
}

async function ensureLandingPanel(page) {
  const toggle = page.locator('.landing-header-toggle');
  await page.locator('.landing-header').waitFor({ state: 'visible', timeout: TIMEOUT });
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
}

export async function openLogin(page) {
  await ensureLandingPanel(page);
  await page.locator('.landing-header-login:visible').click({ timeout: TIMEOUT });
  const form = page.locator('.fs-p262-auth-dialog:visible form.fs-p262-auth-form');
  await form.locator('input[autocomplete="current-password"]').waitFor({ state: 'visible', timeout: TIMEOUT });
  return form;
}

async function assertTheme(page, theme) {
  await page.waitForFunction(expected => document.documentElement.classList.contains('dark') === (expected === 'dark'), theme, { timeout: TIMEOUT });
}

export async function setLandingTheme(page, theme) {
  await ensureLandingPanel(page);
  const dark = await page.locator('html').evaluate(node => node.classList.contains('dark'));
  if (dark !== (theme === 'dark')) await page.locator('.landing-header-theme:visible').click();
  await assertTheme(page, theme);
}

export async function navigateScreen(page, screen, viewport) {
  const marker = page.locator(SCREENS[screen]);
  if (screen === 'reports' && viewport === 'mobile') {
    await navigateScreen(page, 'history', viewport);
    await page.locator('.fs-history__reports:visible').click({ timeout: TIMEOUT });
  } else {
    const nav = page.locator(viewport === 'mobile' ? '.app-mobile-nav:visible' : '.app-sidebar:visible');
    await nav.getByRole('button', { name: LABELS[screen] }).click({ timeout: TIMEOUT });
  }
  await marker.waitFor({ state: 'visible', timeout: TIMEOUT });
}

async function skipReportsGuide(page) {
  const guide = page.locator('dialog.pip-guide__dialog:visible');
  // The guide may appear after the lazy report component mounts.
  if (await guide.waitFor({ state: 'visible', timeout: 1800 }).then(() => true, () => false)) {
    await guide.getByRole('button', { name: /^(Bỏ qua|Skip|Пропустить|跳过)$/ }).click();
    await guide.waitFor({ state: 'hidden' });
  }
}

async function ensureAppTheme(page, theme, viewport) {
  const dark = await page.locator('html').evaluate(node => node.classList.contains('dark'));
  if (dark !== (theme === 'dark')) {
    // Profile preferences are accessible on both desktop and mobile.
    await navigateScreen(page, 'profile', viewport);
    await page.locator('.neo-profile-pref-list').first().getByRole('button').first().click();
    const name = theme === 'dark' ? /^(Tối|Dark|Тёмная|深色)$/ : /^(Sáng|Light|Светлая|浅色)$/;
    await page.locator('.neo-settings-theme').getByRole('button', { name }).click();
    await page.locator('.neo-profile-dialog-heading button:visible').click();
  }
  await assertTheme(page, theme);
}

function safeEndpoint(raw) {
  try {
    const url = new URL(raw);
    // Never log query strings, signed URLs, request bodies, storage object names or fragments.
    const endpoint = url.pathname.match(/^\/(auth|rest|functions|storage|realtime)\/v1(?:\/[a-zA-Z0-9_-]+)?/)?.[0] || '/';
    return url.origin + endpoint;
  } catch { return 'unknown'; }
}

export function diagnostics(page) {
  const details = { consoleErrors: 0, pageErrors: 0, networkFailures: [], httpErrors: [] };
  page.on('console', message => { if (message.type() === 'error') details.consoleErrors += 1; });
  page.on('pageerror', () => { details.pageErrors += 1; });
  page.on('requestfailed', request => details.networkFailures.push({ endpoint: safeEndpoint(request.url()), reason: request.failure()?.errorText?.match(/net::ERR_[A-Z_]+/)?.[0] || 'request-failed' }));
  page.on('response', response => {
    if (response.status() >= 400) details.httpErrors.push({ endpoint: safeEndpoint(response.url()), status: response.status() });
  });
  return details;
}

export async function screenshot(page, file) {
  // Synthetic accounts only; mask all inputs so even failure captures cannot reveal credentials.
  await page.screenshot({ path: file, fullPage: true, mask: [page.locator('input'), page.locator('textarea')] });
}

export async function login(page, email, password) {
  const form = await openLogin(page);
  await form.locator('input[type="email"]').fill(email);
  await form.locator('input[autocomplete="current-password"]').fill(password);
  const responsePromise = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.origin === STAGING_ORIGIN && url.pathname === '/auth/v1/token' &&
      url.searchParams.get('grant_type') === 'password' && response.request().method() === 'POST';
  }, { timeout: TIMEOUT });
  const [response] = await Promise.all([responsePromise, form.locator('button[type="submit"]').click()]);
  if (!response.ok()) throw new Error('Staging password sign-in HTTP ' + response.status());
  const body = await response.json();
  if (body.user?.email?.toLowerCase() !== email.toLowerCase() || !body.user?.id) throw new Error('Staging sign-in returned wrong identity');
  await page.locator(SCREENS.home).waitFor({ state: 'visible', timeout: 45000 });
  return body.user.id;
}

async function runCase(browser, origin, logDir, label, email, password, theme, viewport, preflight) {
  const tag = [label, theme, viewport.name].join('-');
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, colorScheme: theme });
  // A stale or incorrectly configured bundle must not access another Supabase project.
  let wrongTarget = false;
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname.endsWith('.supabase.co') && url.origin !== STAGING_ORIGIN) {
      wrongTarget = true;
      return route.abort();
    }
    return route.continue();
  });
  const page = await context.newPage();
  const details = diagnostics(page);
  const screens = [];
  let step = 'landing';
  try {
    await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
    await setLandingTheme(page, theme);
    if (preflight) {
      await openLogin(page);
      if (wrongTarget) throw new Error('Unexpected Supabase target blocked');
      return { tag, status: 'PASS', scope: 'login-entrypoint' };
    }
    step = 'login';
    const userId = await login(page, email, password);
    await ensureAppTheme(page, theme, viewport.name);
    for (const screen of ['home', 'groups', 'history', 'reports', 'profile']) {
      step = screen;
      const start = Date.now();
      await navigateScreen(page, screen, viewport.name);
      await assertTheme(page, theme);
      screens.push({ screen, durationMs: Date.now() - start });
      await screenshot(page, path.join(logDir, tag + '-' + screen + '.png'));
      if (screen === 'reports') await skipReportsGuide(page);
    }
    step = 'logout';
    await page.locator('.neo-profile-signout:visible').click();
    await page.locator('.landing-header').waitFor({ state: 'visible', timeout: TIMEOUT });
    const metrics = await page.evaluate(() => {
      const entry = performance.getEntriesByType('navigation')[0];
      return { domContentLoadedMs: entry?.domContentLoadedEventEnd || 0, loadMs: entry?.loadEventEnd || 0 };
    });
    const failures = details.networkFailures.filter(item => item.endpoint.startsWith(STAGING_ORIGIN) && item.reason !== 'net::ERR_ABORTED');
    if (wrongTarget || details.pageErrors || failures.length) throw new Error('Unexpected application runtime/network failures');
    return { tag, status: 'PASS', userId, screens, metrics, ...details };
  } catch (error) {
    const imagePath = path.join(logDir, tag + '-failure.png');
    try { await screenshot(page, imagePath); } catch { /* Keep primary failure. */ }
    // Raw Playwright errors can include fill arguments or credentials. Emit only step and error category.
    const diagnostic = await page.evaluate(() => ({
      hasLanding: Boolean(document.querySelector('.landing-header')),
      authDialog: Boolean(document.querySelector('.fs-p262-auth-dialog')),
      desktopNav: Boolean(document.querySelector('.app-sidebar')),
      mobileNav: Boolean(document.querySelector('.app-mobile-nav')),
      dark: document.documentElement.classList.contains('dark'),
    })).catch(() => ({}));
    return { tag, status: 'FAIL', step, errorType: error.name, screenshot: imagePath, diagnostic, screens, ...details, wrongTarget };
  } finally { await context.close(); }
}

async function waitForServer(url, preview) {
  const deadline = Date.now() + TIMEOUT;
  while (Date.now() < deadline) {
    if (preview.exitCode !== null || preview.signalCode !== null) throw new Error('Preview exited before readiness');
    try {
      const response = await fetch(url);
      if (response.ok && preview.exitCode === null) return;
    } catch { /* Preview starting. */ }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('Preview server did not start');
}

export async function withStagingPreview(logDir, run) {
  const { loadEnv } = await import('vite');
  assertBrowserStaging(loadEnv(MODE, process.cwd(), 'VITE_'));
  const outDir = path.join(logDir, 'dist');
  const viteEntry = path.join(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js');
  const childEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^FAIRSHARE_(R72|P122)_|^SUPABASE_ACCESS_TOKEN$/i.test(key)));
  childEnv.FAIRSHARE_FINANCIAL_STAGING_ORIGIN = STAGING_ORIGIN;
  // Always build the approved staging mode. Never reuse dist from production CI.
  const build = spawnSync(process.execPath, [viteEntry, 'build', '--mode', MODE, '--outDir', outDir], { env: childEnv, stdio: 'ignore', shell: false, windowsHide: true });
  if (build.status !== 0) throw new Error('Staging preview build failed (exit=' + build.status + ')');
  const port = await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const selectedPort = probe.address().port;
      probe.close(error => error ? reject(error) : resolve(selectedPort));
    });
  });
  const origin = 'http://127.0.0.1:' + port;
  const preview = spawn(process.execPath, [viteEntry, 'preview', '--mode', MODE, '--outDir', outDir, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { env: childEnv, stdio: 'ignore', windowsHide: true, shell: false });
  // Register before waiting or killing: avoid missing an already emitted close event.
  const closed = new Promise(resolve => { preview.once('close', resolve); preview.once('error', resolve); });
  let browser;
  try {
    await waitForServer(origin, preview);
    const { chromium } = playwrightModule();
    browser = await chromium.launch({ headless: true, env: childEnv });
    return await run(browser, origin);
  } finally {
    try { if (browser) await browser.close(); } finally {
      if (preview.exitCode === null && preview.signalCode === null) preview.kill();
      await closed;
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  }
}

async function main() {
  const preflight = process.argv.includes('--ui-preflight');
  const accounts = [['A', process.env.FAIRSHARE_R72_EMAIL_A, process.env.FAIRSHARE_R72_PASSWORD_A], ['B', process.env.FAIRSHARE_R72_EMAIL_B, process.env.FAIRSHARE_R72_PASSWORD_B]];
  if (!preflight && accounts.some(([, email, password]) => !email || !password)) throw new Error('Synthetic account credentials required');
  if (!preflight && accounts[0][1] === accounts[1][1]) throw new Error('Distinct synthetic accounts required');
  const { loadEnv } = await import('vite');
  assertBrowserStaging(loadEnv(MODE, process.cwd(), 'VITE_'));
  const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fairshare-r72-browser-'));
  console.log('R7.2 browser log directory: ' + logDir);
  await withStagingPreview(logDir, async (browser, origin) => {
    const results = [];
    for (const theme of ['light', 'dark']) {
      for (const viewport of VIEWPORTS) {
        for (const [label, email, password] of preflight ? [['preflight']] : accounts) {
          const result = await runCase(browser, origin, logDir, label, email, password, theme, viewport, preflight);
          results.push(result);
          fs.appendFileSync(path.join(logDir, 'browser.jsonl'), JSON.stringify(result) + '\n');
          console.log(JSON.stringify(result));
        }
      }
    }
    const idsA = new Set(results.filter(result => result.tag.startsWith('A-')).map(result => result.userId));
    const idsB = new Set(results.filter(result => result.tag.startsWith('B-')).map(result => result.userId));
    const identityPass = preflight || (idsA.size === 1 && idsB.size === 1 && !idsA.has(undefined) && !idsB.has(undefined) && [...idsA][0] !== [...idsB][0]);
    const success = results.every(result => result.status === 'PASS') && identityPass;
    console.log(JSON.stringify({ browser: success ? 'PASS' : 'FAIL', preflight, identityPass, cases: results.length }));
    if (!success) process.exitCode = 1;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error('R7.2 BROWSER BLOCKED: ' + error.message); process.exitCode = 1; });
}
