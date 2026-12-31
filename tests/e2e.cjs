/* eslint-disable no-console */
/**
 * 随播 · 真实桌面端回归测试
 *
 * 启动真实的 Electron 窗口，使用真实的鼠标/键盘输入（Playwright 的
 * 窗口级输入，不依赖系统鼠标）验证渲染、播放与状态持久化。
 * 每个场景使用独立的临时配置目录，不会接触用户平时的播放记录。
 *
 * 运行：npm run test:e2e
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const ELECTRON_EXE = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const FIXTURES = path.join(__dirname, 'fixtures');
const LIBRARY = path.join(FIXTURES, 'library');
const SINGLE = path.join(FIXTURES, 'single');
const BROKEN = path.join(FIXTURES, 'broken');
const EMPTY = path.join(FIXTURES, 'empty');
const SETTINGS_KEY = 'suibo.settings.v1';
const NATURAL_ORDER = ['01-晨光', '02-暮色', '03-海岸', '04-微风'];

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const timestamp = () => new Date().toISOString().replace(/[:.]/g, '-');

function checkEnvironment() {
  const missing = [ELECTRON_EXE, LIBRARY, SINGLE, BROKEN, EMPTY].filter((target) => !fs.existsSync(target));
  if (missing.length) {
    throw new Error(
      `缺少测试依赖：\n${missing.map((item) => `  - ${item}`).join('\n')}\n`
      + '请先运行 `npm install` 和 `npm run fixtures`，再运行 `npm run test:e2e`。',
    );
  }
}

const apps = new Set();
let active = null;

async function launchApp(userDataDir, folder) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const args = [ROOT];
  if (folder) args.push(`--folder=${folder}`);
  const app = await electron.launch({
    executablePath: ELECTRON_EXE,
    args,
    env: {
      ...process.env,
      SUIBO_TEST_MODE: '1',
      SUIBO_USER_DATA_DIR: userDataDir,
      SUIBO_DISABLE_GPU: '1',
    },
    timeout: 30000,
  });
  apps.add(app);
  let stderr = '';
  const processHandle = app.process();
  processHandle.stderr?.on('data', (chunk) => {
    stderr += String(chunk);
    if (stderr.length > 16000) stderr = stderr.slice(-16000);
  });
  const page = await app.firstWindow({ timeout: 30000 });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error && error.stack ? error.stack : error)));
  await page.waitForLoadState('domcontentloaded');
  const context = {
    app,
    page,
    pageErrors,
    readStderr: () => stderr,
    windowSize: null,
  };
  active = context;
  return context;
}

async function closeApp(context) {
  if (!context) return;
  if (active === context) active = null;
  apps.delete(context.app);
  let closed = false;
  try {
    await Promise.race([
      context.app.close().then(() => { closed = true; }),
      delay(8000).then(() => { throw new Error('关闭窗口超时'); }),
    ]);
  } catch {
    // Fall through to process termination for a wedged test instance.
  }
  if (!closed) {
    try {
      context.app.process().kill();
    } catch {
      // Best effort cleanup only.
    }
    await delay(250);
  }
}

async function snapshot(page) {
  return page.evaluate(() => {
    const q = (selector) => document.querySelector(selector);
    const text = (selector) => {
      const element = q(selector);
      return element ? (element.textContent || '').replace(/\s+/g, ' ').trim() : null;
    };
    const media = q('#media');
    const surface = q('#playerSurface');
    const rows = Array.from(document.querySelectorAll('#playlist .track-card')).map((row) => ({
      title: (row.querySelector('.track-title')?.textContent || '').trim(),
      kind: row.dataset.kind || '',
      current: row.classList.contains('is-current'),
      playing: row.classList.contains('is-playing'),
      selected: row.getAttribute('aria-selected'),
    }));
    const playlistHint = q('#playlist .playlist-hint');
    return {
      title: text('#currentTitle'),
      titlebarNow: text('#titlebarNow'),
      folderName: text('#folderName'),
      folderPath: text('#folderPath'),
      libraryStatus: text('#libraryStatus'),
      count: Number(q('#playlist')?.dataset.count ?? -1),
      visible: rows.length,
      rows,
      playlistHintTitle: playlistHint ? (playlistHint.querySelector('.hint-title')?.textContent || '').trim() : null,
      totalBadge: text('#totalBadge'),
      filterCountAll: text('#filterCountAll'),
      filterCountVideo: text('#filterCountVideo'),
      filterCountAudio: text('#filterCountAudio'),
      kindBadge: text('#kindBadge'),
      currentMeta: text('#currentMeta'),
      nowPill: text('#nowPill'),
      statusLabel: text('#statusLabel'),
      queuePos: text('#queuePos'),
      queuePosHidden: q('#queuePos')?.hidden ?? null,
      mediaState: surface?.dataset.mediaState || '',
      surfaceClasses: surface ? Array.from(surface.classList) : [],
      loaded: surface?.dataset.loaded || '',
      surfaceCurrentId: surface?.dataset.currentId || '',
      empty: surface?.classList.contains('is-empty') ?? null,
      idlePreview: surface?.classList.contains('is-idle-preview') ?? null,
      currentSrc: media?.currentSrc || '',
      duration: Number(media?.duration) || 0,
      currentTime: Number(media?.currentTime) || 0,
      paused: media ? media.paused : null,
      ended: media ? media.ended : null,
      mediaVolume: media ? Number(media.volume) : null,
      muted: media ? media.muted : null,
      readyState: media ? media.readyState : null,
      mediaError: media && media.error ? media.error.code : 0,
      playbackMode: q('#modeBtn')?.dataset.mode || '',
      playbackModeLabel: q('#modeBtn')?.getAttribute('aria-label') || '',
      playbackModeTitle: q('#modeBtn')?.title || '',
      playbackModeIcon: q('#modeBtn use')?.getAttribute('href') || '',
      playbackModeOneBadge: q('#modeBtn')?.classList.contains('is-one') ?? null,
      modeButtonCount: document.querySelectorAll('.mode-toggle').length,
      legacyModeButtonCount: document.querySelectorAll('#shuffleBtn, #repeatBtn').length,
      playLabel: q('#playBtn')?.getAttribute('aria-label') || '',
      playDisabled: q('#playBtn')?.disabled ?? null,
      nextDisabled: q('#nextBtn')?.disabled ?? null,
      prevDisabled: q('#prevBtn')?.disabled ?? null,
      muteDisabled: q('#muteBtn')?.disabled ?? null,
      muteLabel: q('#muteBtn')?.getAttribute('aria-label') || '',
      volumeValue: text('#volumeValue'),
      volumeSliderValue: q('#volumeSlider')?.value || '',
      volumeAria: q('#volumeSlider')?.getAttribute('aria-valuetext') || '',
      seekDisabled: q('#seekSlider')?.disabled ?? null,
      seekValue: q('#seekSlider')?.value || '',
      currentTimeText: text('#currentTime'),
      durationTimeText: text('#durationTime'),
      searchValue: q('#searchInput')?.value || '',
      clearSearchHidden: q('#clearSearchBtn')?.hidden ?? null,
      filter: q('.filter-tab.is-active')?.dataset.filter || '',
      errorOverlayHidden: q('#errorOverlay')?.hidden ?? null,
      errorTitle: text('#errorTitle'),
      errorMessage: text('#errorMessage'),
      errorFile: text('#errorFile'),
      errorCountdown: text('#errorCountdown'),
      errorSkipDisabled: q('#errorSkipBtn')?.disabled ?? null,
      emptyCopyHidden: q('#emptyCopy')?.hidden ?? null,
      emptyOverline: text('#emptyOverline'),
      emptyTitle: text('#emptyTitle'),
      emptyCopy: text('#emptyCopy'),
      titlebarNowRaw: q('#titlebarNow')?.textContent || '',
      toastTexts: Array.from(document.querySelectorAll('#toastHost .toast')).map((toast) => (toast.textContent || '').replace(/\s+/g, ' ').trim()),
      activeElementId: document.activeElement && document.activeElement.id ? document.activeElement.id : '',
      activeElementTag: document.activeElement ? document.activeElement.tagName : '',
    };
  });
}

async function waitSnapshot(page, predicate, description, { timeout = 15000, interval = 60 } = {}) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < timeout) {
    try {
      last = await snapshot(page);
      if (predicate(last)) return last;
    } catch (error) {
      if (!/Execution context was destroyed|Target closed|frame was detached/i.test(String(error))) throw error;
    }
    await delay(interval);
  }
  const failure = new Error(
    `等待超时（${timeout}ms）：${description}\n最近一次页面状态：\n${JSON.stringify(last, null, 2)}`,
  );
  failure.snapshot = last;
  throw failure;
}

async function clickRow(page, title) {
  const clicked = await page.evaluate((targetTitle) => {
    const row = Array.from(document.querySelectorAll('#playlist .track-card'))
      .find((item) => (item.querySelector('.track-title')?.textContent || '').trim() === targetTitle);
    if (!row) return false;
    row.click();
    return true;
  }, title);
  assert.equal(clicked, true, `列表里应能找到「${title}」`);
}

async function jumpNearEnd(page, secondsBeforeEnd = 0.32) {
  return page.evaluate((lead) => {
    const media = document.querySelector('#media');
    if (!Number.isFinite(media.duration) || media.duration <= 0) {
      throw new Error('媒体尚未就绪，无法跳转');
    }
    media.currentTime = Math.max(0, media.duration - lead);
    return { nearEndAt: media.currentTime, duration: media.duration };
  }, secondsBeforeEnd);
}

async function blurToBody(page) {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
}

function expectNoPageErrors(context) {
  assert.deepEqual(context.pageErrors, [], `页面不应抛出未捕获错误：\n${context.pageErrors.join('\n')}`);
}

const results = [];
let currentName = '';

async function runTest(name, fn) {
  currentName = name;
  const started = Date.now();
  console.log(`\n▶ ${name}`);
  try {
    await fn();
    const elapsed = ((Date.now() - started) / 1000).toFixed(1);
    console.log(`  ✓ 通过（${elapsed}s）`);
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false });
    console.error(`  ✗ 失败：${error.message}`);
    if (active) {
      try {
        const current = await snapshot(active.page);
        console.error('  最终页面状态：', JSON.stringify(current, null, 2));
      } catch {
        console.error('  无法读取失败时的页面状态。');
      }
      try {
        const shot = path.join(__dirname, `e2e-failure-${timestamp()}.png`);
        await active.page.screenshot({ path: shot });
        console.error(`  失败截图：${shot}`);
      } catch {
        console.error('  无法截取失败画面。');
      }
      if (active.pageErrors.length) console.error('  页面错误：', active.pageErrors.join('\n'));
      const stderr = active.readStderr();
      if (stderr) console.error('  Electron stderr（末尾）：\n' + stderr.slice(-3000));
      await closeApp(active);
    }
    throw error;
  } finally {
    if (active) await closeApp(active);
  }
}

async function scenarioNaturalAndRepeatAll(tempRoot) {
  const context = await launchApp(path.join(tempRoot, 'user-natural'), LIBRARY);
  const { page } = context;

  const first = await waitSnapshot(
    page,
    (state) => state.title === NATURAL_ORDER[0] && state.mediaState === 'playing' && state.currentTime > 0.04,
    '启动 --folder 后应自动播放第 1 项「01-晨光」',
    { timeout: 10000 },
  );
  assert.equal(first.count, 4);
  assert.equal(first.queuePos, '1 / 4');
  assert.equal(first.playbackMode, 'all', '全新配置默认列表循环');
  assert.equal(first.playbackModeLabel, '播放模式：列表循环');
  assert.equal(first.playbackModeIcon, '#i-repeat');
  assert.equal(first.playbackModeOneBadge, false);
  assert.equal(first.modeButtonCount, 1, '随机与循环应合并在同一个模式按钮里');
  assert.equal(first.legacyModeButtonCount, 0, '不应再渲染独立的随机和循环按钮');
  assert.equal(first.statusLabel, '连续播放中');
  assert.equal(first.titlebarNow, '正在播放 · 01-晨光');
  assert.equal(first.rows.find((row) => row.current)?.title, '01-晨光');
  assert.equal(first.rows.find((row) => row.playing)?.title, '01-晨光');
  assert.equal(first.kindBadge, '视频');
  assert.equal(first.prevDisabled, false, '列表循环下第 1 项可以回绕');
  assert.equal(first.nextDisabled, false);
  assert.equal(first.playDisabled, false);

  for (const [index, title] of NATURAL_ORDER.entries()) {
    if (index === 0) continue;
    const next = await waitSnapshot(
      page,
      (state) => state.title === title && state.mediaState === 'playing'
        && state.currentTime > 0.04 && state.currentTime < 1.0,
      `应自动连播到第 ${index + 1} 项「${title}」`,
      { timeout: 6500, interval: 50 },
    );
    assert.equal(next.queuePos, `${index + 1} / 4`);
    assert.equal(next.rows.find((row) => row.current)?.title, title);
    assert.equal(next.kindBadge, title === '01-晨光' || title === '02-暮色' ? '视频' : '音乐');
  }

  const wrapped = await waitSnapshot(
    page,
    (state) => state.title === NATURAL_ORDER[0] && state.queuePos === '1 / 4'
      && state.mediaState === 'playing' && state.currentTime < 0.9,
    '列表播完后应自动回到第 1 项',
    { timeout: 6000, interval: 50 },
  );
  assert.equal(wrapped.statusLabel, '连续播放中');
  assert.ok(wrapped.currentTime >= 0, '回绕后从头开始');

  await page.click('#playBtn');
  const paused = await waitSnapshot(page, (state) => state.mediaState === 'paused', '点击播放按钮后应暂停');
  assert.equal(paused.statusLabel, '已暂停');
  assert.equal(paused.playLabel, '播放');
  expectNoPageErrors(context);
}

async function scenarioRepeatOneAndStopAtEnd(tempRoot) {
  const context = await launchApp(path.join(tempRoot, 'user-repeat'), LIBRARY);
  const { page } = context;

  const initial = await waitSnapshot(
    page,
    (state) => state.mediaState === 'playing' && state.currentTime > 0.04,
    '等待第 1 项开始播放',
  );
  const anchorTitle = initial.title;

  await page.click('#playBtn');
  await waitSnapshot(page, (state) => state.mediaState === 'paused', '先暂停以便精确调整进度');

  await page.click('#modeBtn');
  const oneMode = await waitSnapshot(page, (state) => state.playbackMode === 'one', '点击模式按钮一次应切到单曲循环');
  assert.equal(oneMode.playbackModeLabel, '播放模式：单曲循环');
  assert.equal(oneMode.playbackModeIcon, '#i-repeat');
  assert.equal(oneMode.playbackModeOneBadge, true, '单曲循环应显示小 1 徽标');
  assert.ok(oneMode.toastTexts.at(-1)?.includes('单曲循环已开启'));

  const nearEnd = await jumpNearEnd(page);
  assert.ok(nearEnd.nearEndAt > nearEnd.duration - 0.5);
  await page.click('#playBtn');

  const replayed = await waitSnapshot(
    page,
    (state) => state.title === anchorTitle && state.playbackMode === 'one'
      && state.mediaState === 'playing' && state.currentTime >= 0 && state.currentTime < 0.7,
    '单曲循环：播完当前项后应从头再次播放同一项',
    { timeout: 5000, interval: 40 },
  );
  assert.equal(replayed.queuePos, '1 / 4');
  assert.ok(replayed.currentTime < nearEnd.nearEndAt - 0.8, '重播应从接近开头的位置开始');

  await page.click('#nextBtn');
  const advanced = await waitSnapshot(
    page,
    (state) => state.title === NATURAL_ORDER[1] && state.mediaState === 'playing'
      && state.currentTime > 0.04 && state.playbackMode === 'one',
    '单曲循环模式下手动点“下一首”仍应切到下一项',
    { timeout: 6000 },
  );
  assert.equal(advanced.queuePos, '2 / 4');
  assert.equal(advanced.prevDisabled, false);

  await page.click('#playBtn');
  await waitSnapshot(page, (state) => state.mediaState === 'paused', '暂停第 2 项');

  await page.click('#modeBtn');
  const shuffleMode = await waitSnapshot(
    page,
    (state) => state.playbackMode === 'shuffle',
    '单曲循环后再点击模式按钮应切到随机播放',
  );
  assert.equal(shuffleMode.playbackModeLabel, '播放模式：随机播放');
  assert.equal(shuffleMode.playbackModeIcon, '#i-shuffle');
  assert.equal(shuffleMode.playbackModeOneBadge, false);
  assert.equal(shuffleMode.title, '02-暮色', '切换模式不应替换当前曲目');
  assert.ok(shuffleMode.toastTexts.at(-1)?.includes('随机播放已开启'));

  await page.click('#modeBtn');
  const offMode = await waitSnapshot(page, (state) => state.playbackMode === 'off', '随机播放后再点击应切到顺序播放');
  assert.equal(offMode.playbackModeLabel, '播放模式：顺序播放');
  assert.equal(offMode.playbackModeIcon, '#i-order');
  assert.equal(offMode.playbackModeOneBadge, false);
  assert.equal(offMode.title, '02-暮色', '切换模式不应替换当前曲目');
  assert.ok(offMode.toastTexts.at(-1)?.includes('顺序播放已开启'));
  assert.equal(offMode.nextDisabled, false, '不在最后一项时仍可手动下一首');
  assert.equal(offMode.statusLabel, '已暂停', '模式按钮不应改变当前暂停状态');

  await clickRow(page, '04-微风');
  await waitSnapshot(
    page,
    (state) => state.title === '04-微风' && state.mediaState === 'playing' && state.currentTime > 0.04,
    '点击列表第 4 项开始播放',
    { timeout: 7000 },
  );
  assert.equal((await snapshot(page)).queuePos, '4 / 4');
  await jumpNearEnd(page, 0.28);

  const ended = await waitSnapshot(
    page,
    (state) => state.mediaState === 'ended' && state.title === '04-微风',
    '顺序播放时最后一项结束应停住并显示播放完毕',
    { timeout: 6000, interval: 50 },
  );
  assert.equal(ended.statusLabel, '播放完毕');
  assert.equal(ended.titlebarNow, '播放完毕 · 04-微风');
  assert.equal(ended.playLabel, '播放');
  assert.equal(ended.ended, true);
  assert.equal(ended.nextDisabled, true, '顺序播放且已是最后一项时下一首不可用');
  assert.equal(ended.prevDisabled, false);
  assert.equal(ended.queuePos, '4 / 4');
  assert.ok(Math.abs(ended.currentTime - ended.duration) < 0.12 || ended.currentTime >= ended.duration - 0.12);

  await page.click('#playBtn');
  const restarted = await waitSnapshot(
    page,
    (state) => state.mediaState === 'playing' && state.title === '04-微风'
      && state.currentTime > 0.03 && state.currentTime < 0.8,
    '在播放完毕状态下按播放应从当前项开头重播',
    { timeout: 5000, interval: 40 },
  );
  assert.ok(restarted.currentTime < ended.currentTime - 0.8);
  expectNoPageErrors(context);
}

async function scenarioShuffleBag(tempRoot) {
  const context = await launchApp(path.join(tempRoot, 'user-shuffle'), LIBRARY);
  const { page } = context;

  const initial = await waitSnapshot(
    page,
    (state) => state.mediaState === 'playing' && state.currentTime > 0.04,
    '等待顺序模式下第 1 项开始播放',
  );
  const anchor = initial.title;
  await page.click('#playBtn');
  await waitSnapshot(page, (state) => state.mediaState === 'paused', '暂停当前项');

  await page.click('#modeBtn');
  const between = await waitSnapshot(
    page,
    (state) => state.playbackMode === 'one' && state.title === anchor && state.mediaState === 'paused',
    '从列表循环点击模式按钮，应先切到单曲循环',
  );
  assert.equal(between.playbackModeLabel, '播放模式：单曲循环');
  assert.equal(between.playbackModeOneBadge, true);

  await page.click('#modeBtn');
  const shuffled = await waitSnapshot(
    page,
    (state) => state.playbackMode === 'shuffle' && state.playbackModeLabel === '播放模式：随机播放',
    '再点击模式按钮应切到随机播放',
  );
  assert.equal(shuffled.title, anchor, '开启随机时当前播放项应留在第一位置');
  assert.equal(shuffled.queuePos, '1 / 4');
  assert.equal(shuffled.playbackModeIcon, '#i-shuffle');
  assert.equal(shuffled.playbackModeOneBadge, false);
  assert.ok(shuffled.toastTexts.at(-1)?.includes('随机播放已开启'));
  assert.equal(shuffled.rows.find((row) => row.current)?.title, anchor);

  await page.click('#playBtn');
  await waitSnapshot(
    page,
    (state) => state.mediaState === 'playing' && state.playbackMode === 'shuffle',
    '恢复播放以验证随机轮次',
  );

  const visited = [anchor];
  let last = anchor;
  for (let position = 2; position <= 4; position += 1) {
    await jumpNearEnd(page, 0.3);
    const next = await waitSnapshot(
      page,
      (state) => state.mediaState === 'playing' && state.playbackMode === 'shuffle'
        && state.title !== last && state.currentTime > 0.02 && state.currentTime < 0.9
        && state.queuePos === `${position} / 4`,
      `随机组播：应自动切到第 ${position} / 4 项`,
      { timeout: 5500, interval: 40 },
    );
    visited.push(next.title);
    last = next.title;
  }
  assert.equal(new Set(visited).size, 4, '一轮随机播放应恰好覆盖全部四项');
  assert.deepEqual([...visited].sort(), [...NATURAL_ORDER].sort());
  assert.equal((await snapshot(page)).statusLabel, '随机播放中');

  await jumpNearEnd(page, 0.3);
  const wrapped = await waitSnapshot(
    page,
    (state) => state.mediaState === 'playing' && state.playbackMode === 'shuffle'
      && state.queuePos === '1 / 4' && state.currentTime > 0.02 && state.currentTime < 0.9,
    '随机列表循环回到新一轮的第 1 / 4 项',
    { timeout: 5500, interval: 40 },
  );
  assert.notEqual(wrapped.title, last, '新的一轮应重新洗牌，且不紧接着重复上一首');

  await page.click('#playBtn');
  await waitSnapshot(page, (state) => state.mediaState === 'paused', '暂停随机播放');
  await page.click('#modeBtn');
  const ordered = await waitSnapshot(
    page,
    (state) => state.playbackMode === 'off' && state.playbackModeLabel === '播放模式：顺序播放',
    '从随机播放点击模式按钮应切到顺序播放',
  );
  assert.equal(ordered.title, wrapped.title, '切到顺序播放不应切换当前曲目');
  assert.equal(ordered.playbackModeIcon, '#i-order');
  await page.click('#modeBtn');
  const restored = await waitSnapshot(
    page,
    (state) => state.playbackMode === 'all' && state.playbackModeLabel === '播放模式：列表循环',
    '从顺序播放再点击模式按钮应回到列表循环',
  );
  assert.equal(restored.title, wrapped.title, '关闭随机不应切换当前曲目');
  assert.equal(restored.queuePos, `${NATURAL_ORDER.indexOf(wrapped.title) + 1} / 4`, '关闭随机应回到自然顺序位置');
  assert.equal(restored.playbackModeIcon, '#i-repeat');

  const index = NATURAL_ORDER.indexOf(restored.title);
  const expected = NATURAL_ORDER[(index + 1) % NATURAL_ORDER.length];
  await page.click('#nextBtn');
  const nextNatural = await waitSnapshot(
    page,
    (state) => state.title === expected && state.mediaState === 'playing' && state.currentTime > 0.03,
    '关闭随机后“下一首”应沿自然顺序前进',
    { timeout: 6000 },
  );
  assert.equal(nextNatural.queuePos, `${((index + 1) % NATURAL_ORDER.length) + 1} / 4`);
  expectNoPageErrors(context);
}

async function scenarioFiltersSeekKeyboard(tempRoot) {
  const context = await launchApp(path.join(tempRoot, 'user-controls'), LIBRARY);
  const { page } = context;

  const initial = await waitSnapshot(
    page,
    (state) => state.mediaState === 'playing' && state.currentTime > 0.04,
    '等待开始播放第 1 项',
  );
  const heldTitle = initial.title;
  await page.click('#playBtn');
  await waitSnapshot(page, (state) => state.mediaState === 'paused', '暂停后测试搜索与快捷键');

  // 搜索只改变列表呈现，不打断或更换当前播放项。
  await page.locator('#searchInput').fill('海岸');
  const searched = await waitSnapshot(
    page,
    (state) => state.visible === 1 && state.rows[0]?.title === '03-海岸',
    '搜索“海岸”应只剩 1 条音轨',
  );
  assert.equal(searched.count, 4);
  assert.equal(searched.title, heldTitle, '搜索不应改变当前曲目');
  assert.equal(searched.mediaState, 'paused');
  assert.equal(searched.rows[0].kind, 'audio');
  assert.equal(searched.clearSearchHidden, false);

  await page.click('#clearSearchBtn');
  const cleared = await waitSnapshot(
    page,
    (state) => state.searchValue === '' && state.visible === 4 && state.title === heldTitle,
    '清空搜索后应恢复全部 4 项且当前项不变',
  );
  assert.equal(cleared.clearSearchHidden, true);

  await page.locator('.filter-tab[data-filter="video"]').click();
  const videoOnly = await waitSnapshot(
    page,
    (state) => state.filter === 'video' && state.visible === 2
      && state.rows.every((row) => row.kind === 'video'),
    '视频筛选应只显示 2 个视频',
  );
  assert.equal(videoOnly.title, heldTitle);
  assert.deepEqual(videoOnly.rows.map((row) => row.title), NATURAL_ORDER.slice(0, 2));
  assert.equal(videoOnly.filterCountAll, '4');
  assert.equal(videoOnly.filterCountVideo, '2');
  assert.equal(videoOnly.filterCountAudio, '2');

  await page.locator('.filter-tab[data-filter="audio"]').click();
  const audioOnly = await waitSnapshot(
    page,
    (state) => state.filter === 'audio' && state.visible === 2
      && state.rows.every((row) => row.kind === 'audio'),
    '音乐筛选应只显示 2 个音乐文件',
  );
  assert.equal(audioOnly.title, heldTitle, '筛选不应改变当前曲目');
  assert.deepEqual(audioOnly.rows.map((row) => row.title), NATURAL_ORDER.slice(2));

  await page.locator('.filter-tab[data-filter="all"]').click();
  await waitSnapshot(page, (state) => state.filter === 'all' && state.visible === 4, '切回全部');

  // 在不可见的原生 range 覆盖层上真实点击，验证自定义进度条可用。
  const box = await page.locator('#seekSlider').boundingBox();
  assert.ok(box && box.width > 100 && box.height > 8, '进度条应有可点击区域');
  const targetFraction = 0.4;
  await page.mouse.click(box.x + box.width * targetFraction, box.y + box.height / 2);
  const seeked = await waitSnapshot(
    page,
    (state) => state.duration > 1 && Math.abs((state.currentTime / state.duration) - targetFraction) < 0.14,
    '真实点击进度条应把播放位置跳到约 40%',
    { timeout: 2500, interval: 40 },
  );
  assert.equal(seeked.title, heldTitle);
  assert.equal(seeked.mediaState, 'paused', '拖动/点击进度不应自行恢复播放');
  assert.equal(seeked.currentTimeText, '00:00', '短片段 40% 不足一秒，仍显示 00:00');

  // 键盘快捷键：在空白文档处按 Space、方向键、M、R、S。
  await blurToBody(page);
  const blankFocus = await snapshot(page);
  assert.equal(blankFocus.activeElementTag, 'BODY');

  await page.keyboard.press('Space');
  const playing = await waitSnapshot(
    page,
    (state) => state.mediaState === 'playing' && state.title === heldTitle,
    '空格应开始播放',
  );
  assert.equal(playing.playLabel, '暂停');
  const resumeAt = playing.currentTime;
  await page.keyboard.press('Space');
  const pausedAgain = await waitSnapshot(
    page,
    (state) => state.mediaState === 'paused' && state.title === heldTitle,
    '再次按空格应暂停',
  );
  assert.ok(pausedAgain.currentTime >= resumeAt - 0.05);

  await page.keyboard.press('ArrowUp');
  const louder = await waitSnapshot(
    page,
    (state) => state.volumeValue === '85%' && Math.abs(state.mediaVolume - 0.85) < 0.011,
    '↑ 应把音量从 80% 调到 85%',
  );
  assert.equal(louder.volumeSliderValue, '85');
  assert.equal(louder.volumeAria, '音量 85%');
  await page.keyboard.press('ArrowDown');
  await waitSnapshot(
    page,
    (state) => state.volumeValue === '80%' && Math.abs(state.mediaVolume - 0.8) < 0.011,
    '↓ 应把音量调回 80%',
  );

  await page.keyboard.press('m');
  const muted = await waitSnapshot(
    page,
    (state) => state.muted === true && state.volumeValue === '静音',
    'M 应切换静音',
  );
  assert.equal(muted.muteLabel, '取消静音');
  await page.keyboard.press('m');
  const unmuted = await waitSnapshot(
    page,
    (state) => state.muted === false && state.volumeValue === '80%',
    '再按 M 应取消静音',
  );
  assert.equal(unmuted.muteLabel, '静音');
  assert.equal(Math.abs(unmuted.mediaVolume - 0.8) < 0.011, true);

  await page.keyboard.press('s');
  const shuffled = await waitSnapshot(
    page,
    (state) => state.playbackMode === 'shuffle' && state.playbackModeLabel === '播放模式：随机播放',
    'S 应切到随机播放',
  );
  assert.equal(shuffled.playbackModeIcon, '#i-shuffle');
  assert.equal(shuffled.title, heldTitle, '切换随机不应替换当前曲目');
  await page.keyboard.press('s');
  const listLoop = await waitSnapshot(
    page,
    (state) => state.playbackMode === 'all' && state.playbackModeLabel === '播放模式：列表循环',
    '再按 S 应回到列表循环',
  );
  assert.equal(listLoop.title, heldTitle, '暂停时切换 S 也不应替换当前曲目');

  await page.keyboard.press('r');
  const rOne = await waitSnapshot(
    page,
    (state) => state.playbackMode === 'one' && state.playbackModeLabel === '播放模式：单曲循环',
    'R 第一次应从列表循环切到单曲循环',
  );
  assert.equal(rOne.playbackModeOneBadge, true);
  await page.keyboard.press('r');
  const rShuffle = await waitSnapshot(
    page,
    (state) => state.playbackMode === 'shuffle' && state.playbackModeLabel === '播放模式：随机播放',
    'R 第二次应切到随机播放',
  );
  assert.equal(rShuffle.playbackModeIcon, '#i-shuffle');
  await page.keyboard.press('r');
  const rOff = await waitSnapshot(
    page,
    (state) => state.playbackMode === 'off' && state.playbackModeLabel === '播放模式：顺序播放',
    'R 第三次应切到顺序播放',
  );
  assert.equal(rOff.playbackModeIcon, '#i-order');
  await page.keyboard.press('r');
  const rAll = await waitSnapshot(
    page,
    (state) => state.playbackMode === 'all' && state.playbackModeLabel === '播放模式：列表循环',
    'R 第四次应回到列表循环',
  );
  assert.equal(rAll.title, heldTitle, '切换播放模式不应替换当前曲目');

  await blurToBody(page);
  const beforeJumpBack = (await snapshot(page)).currentTime;
  assert.ok(beforeJumpBack > 0.3, '此时播放位置应大于 0，才能验证后退');
  await page.keyboard.press('ArrowLeft');
  const jumpedBack = await waitSnapshot(
    page,
    (state) => state.mediaState === 'paused' && state.currentTime < beforeJumpBack - 0.25 && state.currentTime <= 5,
    '← 应从当前位置后退 5 秒（短片段会回到开头附近）',
  );
  assert.equal(jumpedBack.title, heldTitle);
  expectNoPageErrors(context);
}

async function scenarioBrokenMedia(tempRoot) {
  const context = await launchApp(path.join(tempRoot, 'user-broken'), BROKEN);
  const { page } = context;

  const firstError = await waitSnapshot(
    page,
    (state) => state.title === '01-损坏的视频' && state.mediaState === 'error' && state.errorOverlayHidden === false,
    '损坏的视频应进入错误提示界面',
    { timeout: 9000 },
  );
  assert.equal(firstError.count, 2);
  assert.equal(firstError.queuePos, '1 / 2');
  assert.equal(firstError.nowPill, '暂时无法播放');
  assert.equal(firstError.errorTitle, '这个文件没能播放');
  assert.match(firstError.errorMessage || '', /解码|读取|无法播放|不支持/);
  assert.ok(firstError.errorFile.includes('01-损坏的视频.mp4'));
  assert.equal(firstError.errorSkipDisabled, false);
  assert.equal(firstError.playDisabled, true, '无法播放的损坏项不应显示为可点击的播放按钮');
  assert.match(firstError.errorCountdown || '', /约 [12] 秒后自动跳过/);

  const autoSkipped = await waitSnapshot(
    page,
    (state) => state.title === '02-完好的片段' && state.mediaState === 'playing'
      && state.currentTime > 0.04 && state.errorOverlayHidden === true,
    '损坏项应在约 1.8 秒后自动跳转到健康的第 2 项',
    { timeout: 7000 },
  );
  assert.equal(autoSkipped.queuePos, '2 / 2');

  // 2.2 秒的短片播完后，列表循环会回到损坏项；这一次在倒计时内手动点击“跳过”。
  const secondError = await waitSnapshot(
    page,
    (state) => state.title === '01-损坏的视频' && state.mediaState === 'error'
      && state.errorOverlayHidden === false && state.errorSkipDisabled === false,
    '循环回到损坏项时应再次显示可手动跳过的提示',
    { timeout: 7000, interval: 40 },
  );
  assert.match(secondError.errorCountdown || '', /约 [12] 秒后自动跳过/);
  await page.click('#errorSkipBtn');
  const manualSkipped = await waitSnapshot(
    page,
    (state) => state.title === '02-完好的片段' && state.mediaState === 'playing'
      && state.currentTime > 0.03 && state.errorOverlayHidden === true && state.queuePos === '2 / 2',
    '点击“跳过这一首”应立即转去健康项',
    { timeout: 5000 },
  );
  assert.equal(manualSkipped.nowPill, '连续播放中');
  expectNoPageErrors(context);
}

async function scenarioEmptyAndErrors(tempRoot) {
  // 全新启动：没有选择过文件夹。
  let context = await launchApp(path.join(tempRoot, 'user-welcome'), null);
  let page = context.page;
  const welcome = await waitSnapshot(
    page,
    (state) => state.libraryStatus === '尚未选择文件夹' && state.emptyCopyHidden === false,
    '全新启动应显示欢迎空状态',
  );
  assert.equal(welcome.count, 0);
  assert.equal(welcome.visible, 0);
  assert.equal(welcome.totalBadge, '0');
  assert.equal(welcome.emptyOverline, '把文件夹交给随播');
  assert.match(welcome.folderName || '', /还没有/);
  assert.equal(welcome.mediaState, 'idle');
  assert.equal(welcome.playDisabled, true, '没有曲目时播放按钮应禁用');

  // 把文件夹选择器替换成返回空文件夹。
  await context.app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
  }, EMPTY);
  await page.click('#openFolderBtn');
  const empty = await waitSnapshot(
    page,
    (state) => state.folderName === 'empty' && state.libraryStatus === '未发现可播放的影音'
      && state.emptyOverline === '这里暂时安静',
    '打开没有影音的文件夹应说明原因',
    { timeout: 8000 },
  );
  assert.equal(empty.count, 0);
  assert.equal(empty.visible, 0);
  assert.equal(empty.emptyTitle, '这个文件夹里，还没有影音。');
  assert.match(empty.emptyCopy || '', /支持 MP4 \/ WebM \/ MOV \/ MKV 视频/);
  assert.equal(empty.titlebarNow, '准备好，就按下播放');
  assert.equal(empty.playDisabled, true, '空文件夹时播放按钮应禁用');
  assert.equal(empty.rows.length, 0);
  assert.equal(empty.empty, true);
  expectNoPageErrors(context);
  await closeApp(context);

  // 直接指定一个不存在的文件夹：应显示可恢复的错误空状态，而不是崩溃/白屏。
  const missing = path.join(tempRoot, 'missing-folder');
  context = await launchApp(path.join(tempRoot, 'user-invalid'), missing);
  page = context.page;
  const invalid = await waitSnapshot(
    page,
    (state) => state.libraryStatus === '读取文件夹失败' && state.emptyOverline === '读取文件夹时出了点状况',
    '指定无效文件夹应显示读取失败空状态',
    { timeout: 9000 },
  );
  assert.equal(invalid.emptyTitle, '这个文件夹，暂时打不开。');
  assert.match(invalid.emptyCopy || '', /找不到这个文件夹/);
  assert.equal(invalid.count, 0);
  assert.equal(invalid.visible, 0);
  assert.equal(invalid.mediaState, 'idle');
  assert.match(invalid.folderName || '', /还没有/);
  expectNoPageErrors(context);
}

async function scenarioPersistenceAndFolderSwitch(tempRoot) {
  const userDataDir = path.join(tempRoot, 'user-persistence');
  const restoreDir = path.join(tempRoot, 'restore-case');
  fs.cpSync(SINGLE, restoreDir, { recursive: true });

  // —— 第一次运行：设置音量 65%、单曲循环，并停在「02-暮色」。 ——
  let context = await launchApp(userDataDir, LIBRARY);
  let page = context.page;
  await waitSnapshot(
    page,
    (state) => state.mediaState === 'playing' && state.title === '01-晨光' && state.currentTime > 0.04,
    '持久化测试：等待默认首项播放',
  );
  await page.click('#playBtn');
  await waitSnapshot(page, (state) => state.mediaState === 'paused', '暂停后再保存设置');

  await page.locator('#volumeSlider').evaluate((element) => {
    element.value = '65';
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await waitSnapshot(
    page,
    (state) => state.volumeValue === '65%' && Math.abs(state.mediaVolume - 0.65) < 0.011,
    '把音量设为 65%',
  );
  await page.click('#modeBtn');
  await waitSnapshot(
    page,
    (state) => state.playbackMode === 'one' && state.playbackModeLabel === '播放模式：单曲循环',
    '设为单曲循环',
  );

  await clickRow(page, '02-暮色');
  const second = await waitSnapshot(
    page,
    (state) => state.title === '02-暮色' && state.mediaState === 'playing' && state.currentTime > 0.04,
    '点选「02-暮色」并开始播放',
    { timeout: 7000 },
  );
  assert.equal(second.playbackMode, 'one');
  await page.click('#playBtn');
  await waitSnapshot(page, (state) => state.mediaState === 'paused', '在「02-暮色」暂停，便于验证重启恢复');

  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), SETTINGS_KEY);
  assert.equal(saved.repeatMode, 'one');
  assert.equal(saved.shuffle, false);
  assert.equal(saved.volume, 0.65);
  assert.ok(saved.lastItemId, '应保存上次播放项 id');
  assert.ok(path.resolve(saved.lastFolder).toLowerCase() === path.resolve(LIBRARY).toLowerCase(), '应保存上次文件夹绝对路径');
  expectNoPageErrors(context);
  await closeApp(context);

  // —— 第二次运行（不带 --folder）：恢复文件夹、曲目、循环模式和音量，但只准备、不自动播放。 ——
  context = await launchApp(userDataDir, null);
  page = context.page;
  const restored = await waitSnapshot(
    page,
    (state) => state.folderName === 'library' && state.count === 4
      && state.title === '02-暮色' && state.mediaState === 'idle',
    '重启后应恢复上次的文件夹与曲目，并停在准备播放',
    { timeout: 9000 },
  );
  assert.equal(restored.queuePos, '2 / 4');
  assert.equal(restored.statusLabel, '准备播放');
  assert.equal(restored.titlebarNow, '准备播放 · 02-暮色');
  assert.equal(restored.playLabel, '播放');
  assert.equal(restored.playbackMode, 'one');
  assert.equal(restored.playbackModeLabel, '播放模式：单曲循环');
  assert.equal(restored.playbackModeIcon, '#i-repeat');
  assert.equal(restored.playbackModeOneBadge, true);
  assert.equal(restored.modeButtonCount, 1);
  assert.equal(restored.volumeValue, '65%');
  assert.equal(restored.volumeSliderValue, '65');
  assert.equal(restored.loaded, 'false');
  assert.equal(restored.currentSrc, '');
  assert.equal(restored.idlePreview, true, '恢复后应显示待播预览');
  assert.equal(restored.paused, true);
  await delay(800);
  const stillIdle = await snapshot(page);
  assert.equal(stillIdle.mediaState, 'idle', '普通重启不应自动开始播放');
  assert.equal(stillIdle.currentTime, 0);
  assert.equal(stillIdle.currentSrc, '');
  assert.equal(stillIdle.loaded, 'false');
  assert.ok(stillIdle.surfaceClasses.includes('is-idle-preview'));
  assert.ok(stillIdle.surfaceClasses.includes('is-video-view'));

  await page.click('#playBtn');
  await waitSnapshot(
    page,
    (state) => state.title === '02-暮色' && state.mediaState === 'playing' && state.currentTime > 0.04,
    '恢复后点击播放应从「02-暮色」开始',
    { timeout: 7000 },
  );

  // —— 通过文件夹选择按钮切换文件夹（对话框在 main 进程里被替换为固定返回值）。 ——
  await context.app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
  }, SINGLE);
  await page.click('#changeFolderBtn');
  const single = await waitSnapshot(
    page,
    (state) => state.folderName === 'single' && state.count === 1
      && state.title === '单曲循环' && state.mediaState === 'playing' && state.currentTime > 0.03,
    '更换文件夹后应自动播放新文件夹里的唯一视频',
    { timeout: 9000 },
  );
  assert.equal(single.queuePos, '1 / 1');
  assert.equal(single.playbackMode, 'one', '切换文件夹不应丢掉播放模式');
  assert.equal(single.volumeValue, '65%', '切换文件夹不应丢掉音量');
  assert.equal(single.rows.length, 1);
  assert.equal(single.prevDisabled, true, '只有一项且处于单曲模式时没有可切换的上一项');
  assert.equal(single.nextDisabled, true, '只有一项且处于单曲模式时没有可切换的下一项');
  await page.waitForFunction((key) => {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    return Boolean(value && typeof value.lastFolder === 'string' && value.lastFolder.endsWith('single'));
  }, SETTINGS_KEY, { timeout: 3000 }).catch(() => {});
  expectNoPageErrors(context);

  // 切换到一个稍后会被删除的文件夹，以便测试“上次位置不可用”的恢复分支。
  await context.app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
  }, restoreDir);
  await page.click('#changeFolderBtn');
  await waitSnapshot(
    page,
    (state) => path.resolve(state.folderPath || '').toLowerCase() === path.resolve(restoreDir).toLowerCase()
      && state.count === 1 && state.mediaState === 'playing' && state.currentTime > 0.03,
    '切换到临时文件夹 restore-case',
    { timeout: 9000 },
  );
  await delay(300);
  const storedRestore = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), SETTINGS_KEY);
  assert.ok(path.resolve(storedRestore.lastFolder).toLowerCase() === path.resolve(restoreDir).toLowerCase());
  await closeApp(context);

  // —— 第三次运行：上次的文件夹不存在 → 欢迎式恢复失败提示，不崩溃。 ——
  fs.rmSync(restoreDir, { recursive: true, force: true });
  context = await launchApp(userDataDir, null);
  page = context.page;
  const unavailable = await waitSnapshot(
    page,
    (state) => state.libraryStatus === '上次的文件夹不可用'
      && state.emptyOverline === '欢迎回来 · 上次的位置不可用',
    '上次文件夹被删除后重启应显示恢复失败的空状态',
    { timeout: 9000 },
  );
  assert.equal(unavailable.emptyTitle, '上次的文件夹，暂时找不到。');
  assert.match(unavailable.emptyCopy || '', /找不到这个文件夹/);
  assert.equal(unavailable.count, 0);
  assert.equal(unavailable.visible, 0);
  assert.equal(unavailable.mediaState, 'idle');
  assert.equal(unavailable.rows.length, 0);
  assert.equal(unavailable.playbackMode, 'one', '恢复失败也不应抹掉用户偏好');
  assert.equal(unavailable.volumeValue, '65%');
  expectNoPageErrors(context);
}

async function main() {
  checkEnvironment();
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'suibo-e2e-'));
  console.log('随播 · 桌面端回归测试');
  console.log(`临时配置目录：${tempRoot}`);
  let failure = null;
  try {
    await runTest('顺序自动连播 + 列表回绕 + 暂停', () => scenarioNaturalAndRepeatAll(tempRoot));
    await runTest('单曲循环 + 手动切歌 + 顺序播放到末尾后重播', () => scenarioRepeatOneAndStopAtEnd(tempRoot));
    await runTest('随机连播：一轮不重复、跨轮避重、关闭后回自然序', () => scenarioShuffleBag(tempRoot));
    await runTest('搜索/筛选不改播放、真实点击进度、音量与键盘快捷键', () => scenarioFiltersSeekKeyboard(tempRoot));
    await runTest('损坏媒体提示 + 自动跳过 + 手动跳过', () => scenarioBrokenMedia(tempRoot));
    await runTest('欢迎页 / 空文件夹 / 无效文件夹', () => scenarioEmptyAndErrors(tempRoot));
    await runTest('设置持久化、待播恢复、换文件夹、上次位置失效', () => scenarioPersistenceAndFolderSwitch(tempRoot));
  } catch (error) {
    failure = error;
  } finally {
    for (const app of Array.from(apps)) {
      try {
        app.process().kill();
      } catch {
        // Ignore processes which have already exited.
      }
    }
    await delay(250);
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
    } catch {
      // Temp profiles may remain locked briefly on Windows; they are in %TEMP%, not the project.
    }
  }

  const passed = results.filter((item) => item.ok).length;
  console.log('\n────────────────────────────────────────');
  if (failure) {
    console.error(`回归结果：${passed} / 7 通过；测试在「${currentName}」失败。`);
    if (failure.stack && !failure.message.includes('最近一次页面状态')) console.error(failure.stack);
    process.exitCode = 1;
  } else {
    console.log('回归结果：7 / 7 通过 🎉');
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
