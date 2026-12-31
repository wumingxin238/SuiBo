/**
 * 成品冒烟测试：启动真正打包后的目录版 EXE，通过 CDP 确认窗口加载并自动开播。
 * 运行：node tests/packaged-smoke.cjs
 * 指定其它成品：node tests/packaged-smoke.cjs --exe=路径\随播.exe
 */
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const exeOption = process.argv.slice(2).find((arg) => arg.startsWith('--exe='));
function findDefaultPackagedExe() {
  const preferred = path.join(ROOT, 'release', 'win-unpacked', '随播.exe');
  if (fs.existsSync(preferred)) return preferred;
  // 打包目录被占用而另外输出到 release-xxx 时，自动选择最新的完整产物。
  const alternatives = fs.readdirSync(ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^release(?:-.*)?$/.test(entry.name))
    .map((entry) => path.join(ROOT, entry.name, 'win-unpacked', '随播.exe'))
    .filter((candidate) => fs.existsSync(candidate))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return alternatives[0] || preferred;
}
const EXE = path.resolve(exeOption
  ? exeOption.slice('--exe='.length)
  : process.env.SUIBO_PACKAGED_EXE || findDefaultPackagedExe());
const LIBRARY = path.join(__dirname, 'fixtures', 'library');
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

async function main() {
  assert.ok(fs.existsSync(EXE), `找不到成品 EXE：${EXE}\n请先运行 npm run dist 生成快速版。`);
  const port = await getFreePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'suibo-packaged-'));
  const screenshot = process.env.SUIBO_SMOKE_SCREENSHOT
    ? path.resolve(process.env.SUIBO_SMOKE_SCREENSHOT)
    : path.join(profile, 'quick-smoke.png');
  let child = null;
  let browser = null;
  let closedByApp = false;
  let stderr = '';
  try {
    // Some hosts that embed Electron (for example an IDE or an agent) export
    // ELECTRON_RUN_AS_NODE=1. Leaving it set makes the player executable run as
    // plain Node and exit before any window opens, so strip it for this launch.
    const { ELECTRON_RUN_AS_NODE, ...env } = process.env;
    child = spawn(EXE, [`--remote-debugging-port=${port}`, `--folder=${LIBRARY}`], {
      cwd: ROOT,
      env: { ...env, SUIBO_TEST_MODE: '1', SUIBO_USER_DATA_DIR: profile, SUIBO_DISABLE_GPU: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: false,
    });
    child.stderr.on('data', (chunk) => { stderr += String(chunk).slice(-4000); });
    const started = Date.now();
    while (Date.now() - started < 45000) {
      try {
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 1500 });
        break;
      } catch {
        await delay(450);
      }
    }
    if (!browser) throw new Error(`45 秒内未能连接到成品窗口。\n${stderr}`);

    let page = null;
    const pageDeadline = Date.now() + 25000;
    while (Date.now() < pageDeadline) {
      const pages = browser.contexts().flatMap((context) => context.pages());
      page = pages.find((candidate) => candidate.url().includes('index.html')) || pages.find((candidate) => candidate.url() !== 'about:blank');
      if (page) break;
      await delay(350);
    }
    if (!page) throw new Error('成品窗口存在，但没有找到已加载的播放器页面。');
    await page.waitForFunction(() => {
      const title = document.querySelector('#currentTitle')?.textContent.trim();
      const surface = document.querySelector('#playerSurface');
      const media = document.querySelector('#media');
      return title === '01-晨光' && surface?.dataset.mediaState === 'playing'
        && media && media.currentTime > 0.1 && media.readyState >= 3;
    }, undefined, { timeout: 30000 });

    const state = await page.evaluate(() => {
      const q = (selector) => document.querySelector(selector);
      const media = q('#media');
      return {
        title: q('#currentTitle')?.textContent.trim(),
        folder: q('#folderName')?.textContent.trim(),
        count: Number(q('#playlist')?.dataset.count),
        rows: Array.from(document.querySelectorAll('#playlist .track-title')).map((node) => node.textContent.trim()),
        state: q('#playerSurface')?.dataset.mediaState,
        status: q('#statusLabel')?.textContent.trim(),
        queuePos: q('#queuePos')?.textContent.trim(),
        currentTime: media.currentTime,
        duration: media.duration,
        modeButtonPresent: Boolean(q('#modeBtn')),
        mode: q('#modeBtn')?.dataset.mode || '',
        modeLabel: q('#modeBtn')?.getAttribute('aria-label') || '',
        modeIcon: q('#modeBtn use')?.getAttribute('href') || '',
        legacyModeButtonCount: document.querySelectorAll('#shuffleBtn, #repeatBtn').length,
        repeatLabel: q('#repeatBtn')?.getAttribute('aria-label'),
        shuffleLabel: q('#shuffleBtn')?.getAttribute('aria-label'),
        url: location.href,
        titlebar: q('#titlebarNow')?.textContent.trim(),
      };
    });
    console.log('成品快速版启动状态：', JSON.stringify(state, null, 2));
    assert.equal(state.title, '01-晨光');
    assert.equal(state.folder, 'library');
    assert.equal(state.count, 4);
    assert.deepEqual(state.rows, ['01-晨光', '02-暮色', '03-海岸', '04-微风']);
    assert.equal(state.state, 'playing');
    assert.equal(state.status, '连续播放中');
    assert.equal(state.queuePos, '1 / 4');
    if (state.modeButtonPresent) {
      assert.equal(state.mode, 'all');
      assert.equal(state.modeLabel, '播放模式：列表循环');
      assert.equal(state.modeIcon, '#i-repeat');
      assert.equal(state.legacyModeButtonCount, 0, '新版只应显示一个合并后的播放模式按钮');
    } else {
      // 1.2.0 及更早的便携版仍是旧的随机/循环双按钮，保留兼容断言。
      assert.equal(state.repeatLabel, '播放模式：列表循环');
      assert.equal(state.shuffleLabel, '随机播放：关');
    }
    assert.ok(state.currentTime > 0.1 && state.currentTime < state.duration);
    const desktop = await page.evaluate(() => window.suibo.desktopGetState());
    assert.equal(desktop.testMode, true, '成品冒烟测试应以 TEST_MODE 启动');
    assert.equal(desktop.trayReady, true, '成品可执行文件应成功创建系统托盘');
    assert.equal(desktop.closeToTray, true, '关闭窗口到托盘应默认开启');
    const featureUi = await page.evaluate(() => ({
      favorites: document.querySelector('#filterCountFavorites')?.textContent.trim(),
      recent: document.querySelector('#filterCountRecent')?.textContent.trim(),
      sort: document.querySelector('#sortSelect')?.value,
      recentCards: document.querySelectorAll('#recentFolderList .recent-card').length,
    }));
    console.log('成品快速版 v1.1 界面状态：', JSON.stringify(featureUi));
    assert.equal(featureUi.recent, '1');
    assert.equal(featureUi.recentCards, 1);
    assert.equal(featureUi.sort, 'natural');
    await page.screenshot({ path: screenshot });
    console.log(`成品截图：${screenshot}`);

    // v1.1.2：单击视频画面暂停，再次单击同一位置继续播放。
    await page.evaluate(() => { document.querySelector('#media').currentTime = 0; });
    const videoPoint = await page.evaluate(() => {
      const media = document.querySelector('#media');
      const rect = media.getBoundingClientRect();
      const x = rect.left + rect.width * 0.58;
      const y = rect.top + rect.height * 0.3;
      const hit = document.elementFromPoint(x, y);
      return { x, y, hitId: hit?.id || '', hitTag: hit?.tagName || '' };
    });
    assert.equal(videoPoint.hitId, 'media', `成品视频区应直接命中 video，实际为 ${JSON.stringify(videoPoint)}`);
    await page.mouse.click(videoPoint.x, videoPoint.y);
    await page.waitForFunction(() => {
      const surface = document.querySelector('#playerSurface');
      const media = document.querySelector('#media');
      return surface?.dataset.mediaState === 'paused' && media?.paused === true && media.ended === false;
    }, undefined, { timeout: 5000 });
    const pausedAt = await page.evaluate(() => document.querySelector('#media').currentTime);
    await delay(280);
    const pausedState = await page.evaluate(() => ({
      title: document.querySelector('#currentTitle')?.textContent.trim(),
      status: document.querySelector('#statusLabel')?.textContent.trim(),
      paused: document.querySelector('#media')?.paused,
      currentTime: document.querySelector('#media')?.currentTime,
    }));
    console.log('成品单击暂停状态：', JSON.stringify(pausedState));
    assert.equal(pausedState.title, '01-晨光');
    assert.equal(pausedState.status, '已暂停');
    assert.equal(pausedState.paused, true);
    assert.ok(Math.abs(pausedState.currentTime - pausedAt) < 0.06, `暂停后进度不应前进：${pausedAt} → ${pausedState.currentTime}`);
    const playIconPlacement = await page.evaluate(() => {
      const button = document.querySelector('#playBtn').getBoundingClientRect();
      const icon = document.querySelector('#playBtn .icon-play').getBoundingClientRect();
      return {
        dx: (icon.left + icon.width / 2) - (button.left + button.width / 2),
        dy: (icon.top + icon.height / 2) - (button.top + button.height / 2),
      };
    });
    assert.ok(Math.abs(playIconPlacement.dx) <= 0.25 && Math.abs(playIconPlacement.dy) <= 0.25,
      `成品暂停时的播放图标应位于圆形按钮正中央：${JSON.stringify(playIconPlacement)}`);
    await page.mouse.click(videoPoint.x, videoPoint.y);
    await page.waitForFunction((minTime) => {
      const surface = document.querySelector('#playerSurface');
      const media = document.querySelector('#media');
      return surface?.dataset.mediaState === 'playing' && media?.paused === false && media.currentTime > minTime;
    }, pausedAt + 0.08, { timeout: 5000 });
    const resumedState = await page.evaluate(() => ({
      title: document.querySelector('#currentTitle')?.textContent.trim(),
      status: document.querySelector('#statusLabel')?.textContent.trim(),
      currentTime: document.querySelector('#media')?.currentTime,
    }));
    console.log('成品单击继续状态：', JSON.stringify(resumedState));
    assert.equal(resumedState.title, '01-晨光');
    assert.equal(resumedState.status, '连续播放中');
    assert.ok(resumedState.currentTime > pausedAt, `继续播放后进度应前进：${pausedAt} → ${resumedState.currentTime}`);

    // 通过真实窗口按钮切到音轨，确认打包版本里的媒体与界面交互均正常。
    await page.locator('#playlist .track-card').nth(2).click();
    await page.waitForFunction(() => {
      const title = document.querySelector('#currentTitle')?.textContent.trim();
      const surface = document.querySelector('#playerSurface');
      const media = document.querySelector('#media');
      return title === '03-海岸' && surface?.dataset.mediaState === 'playing' && media.currentTime > 0.1;
    }, undefined, { timeout: 12000 });
    const audioState = await page.evaluate(() => ({
      title: document.querySelector('#currentTitle')?.textContent.trim(),
      audioView: document.querySelector('#playerSurface')?.classList.contains('is-audio-view'),
      status: document.querySelector('#statusLabel')?.textContent.trim(),
      queuePos: document.querySelector('#queuePos')?.textContent.trim(),
    }));
    console.log('成品音轨切换状态：', JSON.stringify(audioState));
    assert.equal(audioState.audioView, true);
    assert.equal(audioState.queuePos, '3 / 4');

    // v1.1 默认关闭窗口会收起到托盘，因此成品冒烟用应用自己的「完全退出」逻辑收尾。
    // Quitting destroys the CDP target, so this evaluate call may reject with
    // "Target closed" even though the quit itself worked.
    let closeCallError = null;
    try {
      await page.evaluate(() => window.suibo.quitApp());
    } catch (error) {
      closeCallError = error;
    }
    const exited = child.exitCode !== null || await Promise.race([
      once(child, 'exit').then(() => true),
      delay(8000).then(() => false),
    ]);
    closedByApp = exited && child.exitCode === 0;
    if (closedByApp) {
      console.log('应用已通过自身的完全退出逻辑正常退出（退出码 0）。');
    } else if (!exited) {
      console.log(`应用未在 8 秒内自行退出，将由测试清理。关闭调用：${closeCallError?.message || '未报错'}`);
    } else {
      console.log(`应用已退出，但退出码为 ${child.exitCode}，将按失败处理。`);
    }
  } finally {
    if (browser) {
      try { await browser.close(); } catch { /* The application may already have disconnected it. */ }
    }
    if (child && child.exitCode === null) {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    }
    await delay(1000);
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 });
    } catch { /* A leftover temp profile is harmless. */ }
  }
  if (!closedByApp) throw new Error('成品未能正常自行退出（可能被强制清理）。');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
