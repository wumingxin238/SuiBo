/* eslint-disable no-console */
/**
 * 启动耗时基准：从创建进程开始，测到可交互页面、资料库就绪和媒体实际开播。
 * 只用于本地测量，不启动正常的单实例路径（使用独立临时配置与 TEST_MODE）。
 *
 * 运行：
 *   node tests/startup-benchmark.cjs                       # 当前版本便携 EXE
 *   node tests/startup-benchmark.cjs --dev                 # 开发版 Electron
 *   node tests/startup-benchmark.cjs --exe=path\to.exe     # 指定 EXE（例如 win-unpacked）
 *   node tests/startup-benchmark.cjs --runs=3 --folder=path\to\media
 *   node tests/startup-benchmark.cjs --dev --observe=4000  # 首播后再观察后台预取
 */
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const PACKAGE = require('../package.json');
const ELECTRON_EXE = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const prefix = `--${name}=`;
  const match = args.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : fallback;
};
const flag = (name) => args.includes(`--${name}`);
const RUNS = Math.max(1, Number(option('runs', '1')) || 1);
const OBSERVE_MS = Math.max(0, Number(option('observe', '0')) || 0);
const FOLDER = path.resolve(option('folder', path.join(__dirname, 'fixtures', 'library')));
const DEV = flag('dev');
const EXE = path.resolve(option('exe', DEV ? ELECTRON_EXE : path.join(ROOT, 'release', `SuiBo-Portable-${PACKAGE.version}.exe`)));
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function launchArgs(port) {
  const targetArgs = DEV ? [ROOT] : [];
  return [...targetArgs, `--remote-debugging-port=${port}`, `--folder=${FOLDER}`];
}

async function runOnce(index) {
  const port = await getFreePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'suibo-startup-'));
  const { ELECTRON_RUN_AS_NODE, ...env } = process.env;
  let child = null;
  let browser = null;
  let stderr = '';
  try {
    const startedAt = Date.now();
    child = spawn(EXE, launchArgs(port), {
      cwd: ROOT,
      env: { ...env, SUIBO_TEST_MODE: '1', SUIBO_USER_DATA_DIR: profile, SUIBO_DISABLE_GPU: '1' },
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: false,
    });
    child.stderr.on('data', (chunk) => { stderr = (stderr + String(chunk)).slice(-4000); });
    let cdpAt = 0;
    while (Date.now() - startedAt < 45000) {
      try {
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 800 });
        cdpAt = Date.now();
        break;
      } catch {
        await delay(60);
      }
    }
    if (!browser) throw new Error(`45 秒内未能连接到应用。\n${stderr}`);
    let page = null;
    let pageAt = 0;
    while (Date.now() - startedAt < 45000) {
      const pages = browser.contexts().flatMap((context) => context.pages());
      page = pages.find((candidate) => candidate.url().includes('index.html'));
      if (page) {
        pageAt = Date.now();
        break;
      }
      await delay(25);
    }
    if (!page) throw new Error('连接到应用但没有找到播放器页面。');
    await page.waitForFunction(() => {
      const surface = document.querySelector('#playerSurface');
      const media = document.querySelector('#media');
      const title = document.querySelector('#currentTitle')?.textContent.trim();
      return Boolean(title && title !== '选择你的影音角落') && surface?.dataset.mediaState === 'playing'
        && media && media.readyState >= 2 && media.currentTime > 0.02;
    }, undefined, { timeout: 45000, polling: 25 });
    const playingAt = Date.now();
    const metrics = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      const paint = performance.getEntriesByType('paint');
      const media = document.querySelector('#media');
      const surface = document.querySelector('#playerSurface');
      const longTasks = performance.getEntriesByType('longtask');
      return {
        dcl: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
        load: nav ? Math.round(nav.loadEventEnd) : null,
        firstPaint: Math.round(paint.find((entry) => entry.name === 'first-paint')?.startTime || 0),
        firstContentfulPaint: Math.round(paint.find((entry) => entry.name === 'first-contentful-paint')?.startTime || 0),
        rendererNow: Math.round(performance.now()),
        title: document.querySelector('#currentTitle')?.textContent.trim(),
        count: Number(document.querySelector('#playlist')?.dataset.count || 0),
        mediaState: surface?.dataset.mediaState,
        readyState: media?.readyState,
        currentTime: Number(media?.currentTime.toFixed(3)),
        thumbnailCount: document.querySelectorAll('#playlist .track-art.has-thumb img').length,
        playlistRows: document.querySelectorAll('#playlist .track-row').length,
        longTasks: longTasks.length,
        longTaskMs: Math.round(longTasks.reduce((total, entry) => total + entry.duration, 0)),
        startup: window.__suiboStartup || null,
      };
    });
    let observed = null;
    if (OBSERVE_MS > 0) {
      await delay(OBSERVE_MS);
      observed = await page.evaluate(() => ({
        thumbnailCount: document.querySelectorAll('#playlist .track-art.has-thumb img').length,
        durations: Array.from(document.querySelectorAll('#playlist .track-duration')).filter((node) => !node.hidden).length,
        startup: { ...(window.__suiboStartup || {}) },
        mediaState: document.querySelector('#playerSurface')?.dataset.mediaState,
      }));
    }
    const result = {
      run: index,
      exe: path.basename(EXE),
      cdpMs: cdpAt - startedAt,
      pageMs: pageAt - startedAt,
      playingMs: playingAt - startedAt,
      ...metrics,
      ...(observed ? { observeMs: OBSERVE_MS, observed } : {}),
      folderCount: FOLDER,
    };
    console.log(JSON.stringify(result));
    try { await page.evaluate(() => window.suibo.quitApp()); } catch { /* target closed on quit */ }
    await Promise.race([once(child, 'exit'), delay(5000)]);
  } finally {
    if (browser) {
      try { await browser.close(); } catch { /* already closed */ }
    }
    if (child && child.exitCode === null) {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    }
    await delay(400);
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }); } catch { /* harmless temp dir */ }
  }
}

async function main() {
  if (!fs.existsSync(EXE)) throw new Error(`找不到可执行文件：${EXE}`);
  if (!fs.existsSync(FOLDER)) throw new Error(`找不到媒体文件夹：${FOLDER}`);
  console.log(`启动基准：${EXE}（${RUNS} 次）`);
  for (let index = 1; index <= RUNS; index += 1) {
    await runOnce(index);
    if (index < RUNS) await delay(600);
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
