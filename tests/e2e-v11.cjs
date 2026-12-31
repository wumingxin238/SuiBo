/* eslint-disable no-console */
/**
 * 随播 1.1 · 新功能桌面端验收
 *
 * 使用真实的 Electron 窗口和 Playwright 的窗口级输入，覆盖：
 * 最近文件夹、收藏/最近播放、排序/手动排序、Windows 媒体会话、
 * 全局快捷键录制、托盘与窗口行为及重启持久化。
 *
 * 运行：npm run test:e2e:v11
 * 只跑部分场景：node tests/e2e-v11.cjs recent favorites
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
const NATURAL_ORDER = ['01-晨光', '02-暮色', '03-海岸', '04-微风'];
const FILE_BY_TITLE = {
  '01-晨光': '01-晨光.mp4',
  '02-暮色': '02-暮色.webm',
  '03-海岸': path.join('轻音乐', '03-海岸.mp3'),
  '04-微风': path.join('轻音乐', '04-微风.flac'),
};
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const titleCollator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
const samePath = (left, right) => path.resolve(String(left || '')).toLowerCase() === path.resolve(String(right || '')).toLowerCase();
const recentPaths = (snapshot) => snapshot.recentCards.map((card) => card.path);
const isRecentOrder = (snapshot, expected) => expected.every((target, index) => {
  const card = snapshot.recentCards[index];
  return Boolean(card) && samePath(card.path, target);
}) && snapshot.recentCards.length === expected.length;

function checkEnvironment() {
  const missing = [ELECTRON_EXE, LIBRARY, SINGLE, ...Object.values(FILE_BY_TITLE).map((name) => path.join(LIBRARY, name))]
    .filter((target) => !fs.existsSync(target));
  if (missing.length) {
    throw new Error(`缺少测试依赖：\n${missing.map((item) => `  - ${item}`).join('\n')}\n请先运行 npm install 和 npm run fixtures。`);
  }
}

let active = null;
let currentName = '';

async function launchApp(userDataDir, folder, { testMode = true } = {}) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const args = [ROOT];
  if (folder) args.push(`--folder=${folder}`);
  const env = { ...process.env, SUIBO_USER_DATA_DIR: userDataDir, SUIBO_DISABLE_GPU: '1' };
  if (testMode) env.SUIBO_TEST_MODE = '1';
  else delete env.SUIBO_TEST_MODE;
  const app = await electron.launch({ executablePath: ELECTRON_EXE, args, env, timeout: 30000 });
  let stderr = '';
  app.process().stderr?.on('data', (chunk) => {
    stderr += String(chunk);
    if (stderr.length > 16000) stderr = stderr.slice(-16000);
  });
  const page = await app.firstWindow({ timeout: 30000 });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error && error.stack ? error.stack : error)));
  await page.waitForLoadState('domcontentloaded');
  const context = { app, page, pageErrors, stderr: () => stderr, closed: false };
  active = context;
  return context;
}

async function closeApp(context) {
  if (!context || context.closed) return;
  context.closed = true;
  if (active === context) active = null;
  let closed = false;
  try {
    await Promise.race([
      context.app.close().then(() => { closed = true; }),
      delay(5000).then(() => { throw new Error('关闭超时'); }),
    ]);
  } catch {
    // The next branch force-kills a wedged test instance.
  }
  if (!closed) {
    try { context.app.process().kill(); } catch { /* already gone */ }
    await delay(200);
  }
}

async function snapshot(context) {
  return context.page.evaluate(() => {
    const q = (selector) => document.querySelector(selector);
    const qa = (selector) => Array.from(document.querySelectorAll(selector));
    const text = (selector) => {
      const element = q(selector);
      return element ? (element.textContent || '').replace(/\s+/g, ' ').trim() : '';
    };
    let settings = {};
    try { settings = JSON.parse(localStorage.getItem('suibo.settings.v1') || '{}'); } catch { /* reported by assertions */ }
    const media = q('#media');
    const surface = q('#playerSurface');
    const rows = qa('#playlist .track-row').map((row) => {
      const card = row.querySelector('.track-card');
      const star = row.querySelector('.track-action[data-action="favorite"]');
      const next = row.querySelector('.track-action[data-action="play-next"]');
      const handle = row.querySelector('.track-handle');
      const handleStyle = handle ? getComputedStyle(handle) : null;
      return {
        id: row.dataset.id || '',
        title: (row.querySelector('.track-title')?.textContent || '').trim(),
        kind: row.dataset.kind || card?.dataset.kind || '',
        cardTag: card?.tagName || '',
        current: card?.classList.contains('is-current') ?? false,
        playing: card?.classList.contains('is-playing') ?? false,
        selected: card?.getAttribute('aria-selected') || '',
        starPressed: star?.getAttribute('aria-pressed') || '',
        starLabel: star?.getAttribute('aria-label') || '',
        nextDisabled: next?.disabled ?? null,
        nextLabel: next?.getAttribute('aria-label') || '',
        handleDraggable: handle?.draggable ?? false,
        handleHidden: handle ? handle.hidden || handleStyle.display === 'none' || handleStyle.visibility === 'hidden' : null,
        rowClass: row.className,
      };
    });
    return {
      title: text('#currentTitle'),
      titlebarNow: text('#titlebarNow'),
      folderName: text('#folderName'),
      folderPath: text('#folderPath'),
      libraryStatus: text('#libraryStatus'),
      count: Number(q('#playlist')?.dataset.count ?? -1),
      visible: rows.length,
      rows,
      totalBadge: text('#totalBadge'),
      filterCountAll: text('#filterCountAll'),
      filterCountVideo: text('#filterCountVideo'),
      filterCountAudio: text('#filterCountAudio'),
      filterCountFavorites: text('#filterCountFavorites'),
      filterCountRecent: text('#filterCountRecent'),
      filter: q('.filter-tab.is-active')?.dataset.filter || '',
      filterTabs: qa('.filter-tab').map((tab) => ({ key: tab.dataset.filter || '', pressed: tab.getAttribute('aria-pressed') || '' })),
      sortKey: q('#sortSelect')?.value || '',
      sortDirection: q('#sortDirectionBtn')?.dataset.direction || '',
      sortDirectionText: q('#sortDirectionBtn')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      sortDirectionDisabled: q('#sortDirectionBtn')?.disabled ?? null,
      sortSelectDisabled: q('#sortSelect')?.disabled ?? null,
      playlistClass: q('#playlist')?.className || '',
      emptyCopyHidden: q('#emptyCopy')?.hidden ?? null,
      mediaState: surface?.dataset.mediaState || '',
      loadedId: surface?.dataset.loadedId || surface?.dataset.loaded || '',
      currentId: surface?.dataset.currentId || '',
      queueSource: surface?.dataset.queueSource || '',
      surfaceClasses: surface ? Array.from(surface.classList) : [],
      idlePreview: surface?.classList.contains('is-idle-preview') ?? false,
      paused: media ? media.paused : null,
      ended: media ? media.ended : null,
      duration: Number(media?.duration) || 0,
      currentTime: Number(media?.currentTime) || 0,
      mediaError: media && media.error ? media.error.code : 0,
      playbackMode: q('#modeBtn')?.dataset.mode || '',
      playbackModeLabel: q('#modeBtn')?.getAttribute('aria-label') || '',
      playbackModeIcon: q('#modeBtn use')?.getAttribute('href') || '',
      playbackModeOneBadge: q('#modeBtn')?.classList.contains('is-one') ?? null,
      modeButtonCount: document.querySelectorAll('.mode-toggle').length,
      legacyModeButtonCount: document.querySelectorAll('#shuffleBtn, #repeatBtn').length,
      playLabel: q('#playBtn')?.getAttribute('aria-label') || '',
      playDisabled: q('#playBtn')?.disabled ?? null,
      prevDisabled: q('#prevBtn')?.disabled ?? null,
      nextDisabled: q('#nextBtn')?.disabled ?? null,
      queuePos: text('#queuePos'),
      toasts: qa('#toastHost .toast').map((toast) => (toast.textContent || '').replace(/\s+/g, ' ').trim()),
      filterCountsHidden: q('#libraryCounts')?.hidden ?? null,
      recentSectionHidden: q('#recentFolders')?.hidden ?? null,
      clearRecentDisabled: q('#clearRecentFoldersBtn')?.disabled ?? null,
      recentCards: qa('#recentFolderList .recent-card').map((card) => ({
        path: card.dataset.path || '',
        name: (card.querySelector('.recent-copy strong')?.textContent || '').trim(),
        meta: (card.querySelector('.recent-copy small')?.textContent || '').replace(/\s+/g, ' ').trim(),
        pinned: card.classList.contains('is-pinned'),
        active: card.classList.contains('is-active'),
        pinPressed: card.querySelector('[data-action="pin-recent"]')?.getAttribute('aria-pressed') || '',
        age: (card.querySelector('.recent-time')?.textContent || '').trim(),
      })),
      settingsHidden: q('#settingsOverlay')?.hidden ?? null,
      settingsExpanded: q('#settingsBtn')?.getAttribute('aria-expanded') || '',
      closeToggleChecked: q('#closeToTrayToggle')?.checked ?? null,
      minimizeToggleChecked: q('#minimizeToTrayToggle')?.checked ?? null,
      shortcutsToggleChecked: q('#globalShortcutsToggle')?.checked ?? null,
      shortcuts: qa('.shortcut-capture').map((button) => ({
        action: button.dataset.shortcutAction || '',
        value: (button.querySelector('.shortcut-value')?.textContent || '').trim(),
        hint: (button.querySelector('.shortcut-hint')?.textContent || '').trim(),
        disabled: button.disabled,
        capturing: button.classList.contains('is-capturing'),
        expanded: button.getAttribute('aria-pressed') || button.getAttribute('aria-expanded') || '',
      })),
      shortcutStatus: text('#shortcutStatus'),
      focusTag: document.activeElement?.tagName || '',
      focusId: document.activeElement?.id || '',
      settings,
    };
  });
}

async function waitFor(context, predicate, description, { arg = null, timeout = 15000, interval = 60, quiet = false } = {}) {
  const startedAt = Date.now();
  let last = null;
  let lastError = null;
  while (Date.now() - startedAt < timeout) {
    try {
      last = await snapshot(context);
      lastError = null;
      if (await context.page.evaluate(predicate, arg)) return last;
    } catch (error) {
      lastError = error;
      if (!/Execution context was destroyed|Target closed|frame was detached|Cannot find context/i.test(String(error))) throw error;
    }
    await delay(interval);
  }
  const stateText = last ? JSON.stringify({
    title: last.title, folderName: last.folderName, mediaState: last.mediaState, filter: last.filter,
    sortKey: last.sortKey, sortDirection: last.sortDirection, rows: last.rows.map((row) => row.title),
    recentCards: last.recentCards, toasts: last.toasts, settings: last.settings,
    shortcuts: last.shortcuts, shortcutStatus: last.shortcutStatus, settingsHidden: last.settingsHidden,
    closeToggleChecked: last.closeToggleChecked, minimizeToggleChecked: last.minimizeToggleChecked,
    shortcutsToggleChecked: last.shortcutsToggleChecked,
  }, null, 2) : '(no snapshot)';
  const error = new Error(`等待超时（${timeout}ms）：${description}\n最近页面状态：${stateText}${lastError ? `\n最后错误：${lastError}` : ''}`);
  error.snapshot = last;
  throw error;
}

async function desktopState(context) {
  return context.page.evaluate(() => window.suibo.desktopGetState());
}

async function mainWindowState(context) {
  return context.app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    return window ? { visible: window.isVisible(), minimized: window.isMinimized(), destroyed: window.isDestroyed() } : null;
  });
}

async function waitMain(context, predicate, description, { timeout = 8000, interval = 60 } = {}) {
  const startedAt = Date.now();
  let last = null;
  while (Date.now() - startedAt < timeout) {
    try {
      last = await mainWindowState(context);
      if (last && predicate(last)) return last;
    } catch (error) {
      if (!/closed|destroyed|Promise was collected|No windows/i.test(String(error))) throw error;
    }
    await delay(interval);
  }
  throw new Error(`等待主窗口状态超时：${description}；最近状态 ${JSON.stringify(last)}`);
}

async function waitNode(predicate, description, timeout = 8000, interval = 50) {
  const startedAt = Date.now();
  let last = null;
  while (Date.now() - startedAt < timeout) {
    last = await predicate();
    if (last) return last;
    await delay(interval);
  }
  throw new Error(`等待条件超时：${description}；最近状态 ${JSON.stringify(last)}`);
}

async function clickRow(page, title) {
  const index = await page.evaluate((wanted) => Array.from(document.querySelectorAll('#playlist .track-row'))
    .findIndex((row) => (row.querySelector('.track-title')?.textContent || '').trim() === wanted), title);
  assert.ok(index >= 0, `列表里应能找到「${title}」`);
  await page.locator('#playlist .track-row').nth(index).locator('.track-card').click();
}

async function clickTrackAction(page, title, action) {
  const index = await page.evaluate((wanted) => Array.from(document.querySelectorAll('#playlist .track-row'))
    .findIndex((row) => (row.querySelector('.track-title')?.textContent || '').trim() === wanted), title);
  assert.ok(index >= 0, `列表里应能找到「${title}」`);
  await page.locator('#playlist .track-row').nth(index).locator(`.track-action[data-action="${action}"]`).click();
}

async function clickRecentAction(context, target, action) {
  const index = await context.page.evaluate((wanted) => Array.from(document.querySelectorAll('#recentFolderList .recent-card'))
    .findIndex((card) => String(card.dataset.path || '').toLowerCase() === wanted), path.resolve(target).toLowerCase());
  assert.ok(index >= 0, `最近列表里应能找到「${target}」`);
  await context.page.locator('#recentFolderList .recent-card').nth(index).locator(`[data-action="${action}"]`).click();
}

async function pause(context) {
  const state = await snapshot(context);
  if (['playing', 'buffering', 'loading'].includes(state.mediaState)) {
    await context.page.locator('#playBtn').click();
    await waitFor(context, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '播放应暂停');
  }
}

async function openSettings(context) {
  const state = await snapshot(context);
  if (state.settingsHidden !== false) {
    await context.page.locator('#settingsBtn').click();
    await waitFor(context, () => document.querySelector('#settingsOverlay')?.hidden === false, '设置面板应打开');
  }
}

async function closeSettings(context) {
  const state = await snapshot(context);
  if (state.settingsHidden === false) {
    await context.page.locator('#settingsCloseBtn').click();
    await waitFor(context, () => document.querySelector('#settingsOverlay')?.hidden === true, '设置面板应关闭');
  }
}

async function chooseFolder(context, target) {
  await context.app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] });
  }, target);
  await context.page.locator('#changeFolderBtn').click();
}

function assertFreshArray(value, description) {
  assert.ok(Array.isArray(value), `${description} 应为数组，实际为 ${JSON.stringify(value)}`);
}

const results = [];

async function scenarioRecentFolders(tempRoot) {
  const base = path.join(tempRoot, 'recent');
  const userData = path.join(base, 'user-data');
  const vanishing = path.join(base, 'will-vanish');
  fs.cpSync(SINGLE, vanishing, { recursive: true });
  let context = await launchApp(userData, LIBRARY);
  await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '01-晨光';
  }, '首次打开 library 应自动播放 01-晨光');
  await pause(context);
  let state = await snapshot(context);
  assert.equal(state.recentCards.length, 1, '首次打开后应有且只有一条最近记录');
  assert.ok(samePath(state.recentCards[0].path, LIBRARY), '最近记录应指向 library');
  assert.match(state.recentCards[0].meta, /01-晨光/, '最近记录应显示上次播放的曲目');
  assert.equal(state.recentCards[0].pinned, false, '新记录默认不置顶');
  assert.equal(state.recentCards[0].active, true, '当前文件夹应高亮');
  assert.equal(state.settings.recentFolders.length, 1, '设置中应持久化最近文件夹');
  assert.equal(state.settings.recentFolders[0].pinned, false, '新记录应默认不置顶');

  await chooseFolder(context, SINGLE);
  await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '单曲循环'
      && Array.from(document.querySelectorAll('#recentFolderList .recent-card')).some((card) => /single$/i.test(card.dataset.path || ''));
  }, '打开 SINGLE 后应自动播放「单曲循环」并写入最近记录');
  await pause(context);
  state = await snapshot(context);
  assert.ok(isRecentOrder(state, [SINGLE, LIBRARY]), '最近打开顺序应为 single → library');
  assert.match(state.recentCards[0].meta, /单曲循环/, 'single 的最近记录应显示上次曲目');
  assert.match(state.recentCards[1].meta, /01-晨光/, 'library 的最近记录应保留自己的上次曲目');
  assert.equal(state.settings.recentFolders.length, 2, '应有两条最近计划记录');

  await chooseFolder(context, vanishing);
  await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '单曲循环'
      && (document.querySelector('#folderName')?.textContent || '').trim() === 'will-vanish';
  }, '打开复制出的临时文件夹后应自动播放');
  await pause(context);
  state = await snapshot(context);
  assert.ok(isRecentOrder(state, [vanishing, SINGLE, LIBRARY]), '最近打开顺序应为 will-vanish → single → library');

  await clickRecentAction(context, LIBRARY, 'pin-recent');
  await waitFor(context, (wanted) => {
    const cards = Array.from(document.querySelectorAll('#recentFolderList .recent-card'));
    return cards.length === 3 && String(cards[0]?.dataset.path || '').toLowerCase() === wanted && cards[0].classList.contains('is-pinned');
  }, '置顶 library 后它应排到最前并显示置顶标记', { arg: path.resolve(LIBRARY).toLowerCase() });
  state = await snapshot(context);
  assert.ok(isRecentOrder(state, [LIBRARY, vanishing, SINGLE]), '置顶后最近列表顺序应为 library → will-vanish → single');
  assert.equal(state.recentCards[0].pinPressed, 'true', '置顶按钮应处于按下状态');
  assert.ok(state.settings.recentFolders.find((entry) => samePath(entry.path, LIBRARY))?.pinned, '置顶应写入设置');
  assert.ok(state.toasts.some((toast) => toast.includes('已置顶「library」')), '置顶应有提示');

  fs.rmSync(vanishing, { recursive: true, force: true });
  await clickRecentAction(context, vanishing, 'open-recent');
  await waitFor(context, (gone) => {
    const cards = Array.from(document.querySelectorAll('#recentFolderList .recent-card'));
    return cards.length === 2 && !cards.some((card) => String(card.dataset.path || '').toLowerCase() === gone);
  }, '点击已经消失的文件夹后应移除它的最近记录', { arg: path.resolve(vanishing).toLowerCase() });
  state = await snapshot(context);
  assert.ok(isRecentOrder(state, [LIBRARY, SINGLE]), '移除失效记录后顺序应为 library → single');
  assert.ok(state.toasts.some((toast) => toast.includes('这个文件夹已经找不到了，已从最近记录移除。')), '失效文件夹应有明确提示');
  assert.equal(state.settings.recentFolders.some((entry) => /will-vanish/i.test(entry.path)), false, '失效记录不应继续保存');

  await clickRecentAction(context, LIBRARY, 'open-recent');
  await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '01-晨光'
      && (document.querySelector('#folderName')?.textContent || '').trim() === 'library';
  }, '点击 library 最近记录应自动播放它的上次曲目 01-晨光');
  await pause(context);
  state = await snapshot(context);
  assert.ok(isRecentOrder(state, [LIBRARY, SINGLE]), '置顶项被重新打开后仍应保持第一');
  assert.ok(state.recentCards.find((card) => samePath(card.path, SINGLE)).age, '最近记录应显示相对时间');
  await context.page.screenshot({ path: path.join(__dirname, 'screenshots', 'v11-recent.png') });

  await closeApp(context);
  context = await launchApp(userData, null);
  await waitFor(context, () => (document.querySelector('#folderName')?.textContent || '').trim() === 'library', '重启后应恢复上次文件夹 library');
  state = await snapshot(context);
  assert.ok(isRecentOrder(state, [LIBRARY, SINGLE]), '重启后置顶顺序应保留');
  assert.equal(state.recentCards[0].pinned, true, '重启后 library 仍应置顶');
  assert.equal(state.filter, 'all', '重启默认显示全部');
  assert.equal(state.mediaState, 'idle', '手动重启恢复不应直接打断用户：默认保持待机');
  assert.equal(state.title, '01-晨光', '重启应恢复上次曲目');

  await clickRecentAction(context, SINGLE, 'open-recent');
  await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '单曲循环'
      && (document.querySelector('#folderName')?.textContent || '').trim() === 'single';
  }, '重启后从最近记录打开 single 应自动播放');
  await pause(context);

  await clickRecentAction(context, SINGLE, 'remove-recent');
  await waitFor(context, (gone) => {
    const cards = Array.from(document.querySelectorAll('#recentFolderList .recent-card'));
    return cards.length === 1 && !cards.some((card) => String(card.dataset.path || '').toLowerCase() === gone);
  }, '删除单条最近记录后只应剩下 library', { arg: path.resolve(SINGLE).toLowerCase() });
  assert.ok((await snapshot(context)).toasts.some((toast) => toast.includes('已从最近记录移除「single」')), '删除单条最近记录应有提示');

  await context.page.locator('#clearRecentFoldersBtn').click();
  state = await waitFor(context, () => document.querySelector('#recentFolders')?.hidden === true, '清空后最近区域应隐藏');
  assert.equal(state.recentCards.length, 0, '清空后不应残留卡片');
  assert.deepEqual(state.settings.recentFolders, [], '清空后设置中的 recentFolders 应为空');
  assert.ok(state.toasts.some((toast) => toast.includes('已清空最近打开的文件夹')), '清空应有提示');
  await closeApp(context);
  assert.deepEqual(context.pageErrors, [], `最近文件夹场景页面不应报错：\n${context.pageErrors.join('\n')}`);
}

async function scenarioFavoritesAndRecentPlayed(tempRoot) {
  const base = path.join(tempRoot, 'favorites');
  const userData = path.join(base, 'user-data');
  let context = await launchApp(userData, LIBRARY);
  await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '01-晨光';
  }, '收藏场景启动后应播放 01-晨光');
  await pause(context);

  await clickTrackAction(context.page, '01-晨光', 'favorite');
  let state = await waitFor(context, () => document.querySelectorAll('#playlist .track-action.is-favorite').length === 1, '收藏 01 后星标样式应更新');
  assert.equal(state.rows.find((row) => row.title === '01-晨光').starPressed, 'true', '01 的收藏按钮应按下');
  assert.match(state.rows.find((row) => row.title === '01-晨光').starLabel, /取消收藏/, '01 的按钮应提示可取消收藏');
  assert.equal(state.filterCountFavorites, '1', '收藏计数应为 1');
  assert.deepEqual(state.settings.favorites.map((entry) => entry.path), [path.join(LIBRARY, FILE_BY_TITLE['01-晨光'])], '收藏应写入设置且只保存实际路径');
  assert.ok(state.settings.favorites[0].title === '01-晨光', '收藏记录应包含标题信息');

  await clickTrackAction(context.page, '03-海岸', 'favorite');
  state = await waitFor(context, () => document.querySelectorAll('#playlist .track-action.is-favorite').length === 2, '收藏 03 后应有两项收藏');
  assert.equal(state.filterCountFavorites, '2', '收藏计数应为 2');
  assert.equal(state.filterCountAll, '4', '收藏不应改变全部数量');
  assert.ok(state.toasts.some((toast) => toast.includes('已收藏「03-海岸」')), '收藏应有提示');

  await context.page.locator('.filter-tab[data-filter="favorites"]').click();
  state = await waitFor(context, () => {
    const active = document.querySelector('.filter-tab.is-active');
    return active?.dataset.filter === 'favorites' && document.querySelectorAll('#playlist .track-row').length === 2;
  }, '收藏筛选页应只显示两项收藏');
  assert.deepEqual(state.rows.map((row) => row.title).sort(), ['01-晨光', '03-海岸'].sort(), '收藏筛选结果应包含两条收藏');
  assert.deepEqual(state.rows.map((row) => row.title), ['03-海岸', '01-晨光'], '收藏页自然顺序应按最近收藏优先');

  await clickTrackAction(context.page, '01-晨光', 'favorite');
  state = await waitFor(context, () => {
    const rows = Array.from(document.querySelectorAll('#playlist .track-row'));
    return rows.length === 1 && rows[0].querySelector('.track-title')?.textContent?.trim() === '03-海岸';
  }, '在收藏页取消 01 后应立即只显示 03');
  assert.equal(state.filter, 'favorites', '取消收藏后仍停留在收藏筛选页');
  assert.equal(state.filterCountFavorites, '1', '取消收藏后计数应为 1');
  assert.equal(state.rows[0].starPressed, 'true', '剩下 03 的收藏状态应保留');
  assert.equal(state.title, '01-晨光', '取消收藏不应打断当前播放项');
  assert.equal(state.mediaState, 'paused', '取消收藏不应改变播放/暂停状态');
  assert.ok(state.toasts.some((toast) => toast.includes('已取消收藏')), '取消收藏应有提示');

  await context.page.locator('.filter-tab[data-filter="recent"]').click();
  state = await waitFor(context, () => document.querySelector('.filter-tab.is-active')?.dataset.filter === 'recent'
    && document.querySelectorAll('#playlist .track-row').length === 1, '最近播放在开始时应只有 01');
  assert.equal(state.rows[0].title, '01-晨光', '最近播放应记录启动时自动播放的 01');
  assert.equal(state.filterCountRecent, '1', '最近播放计数应为 1');

  await context.page.locator('.filter-tab[data-filter="favorites"]').click();
  await waitFor(context, () => document.querySelector('.filter-tab.is-active')?.dataset.filter === 'favorites'
    && Array.from(document.querySelectorAll('#playlist .track-title')).some((node) => node.textContent?.trim() === '03-海岸'), '切回收藏应显示 03');
  await clickRow(context.page, '03-海岸');
  state = await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '03-海岸';
  }, '点击收藏中的 03 应开始播放');
  await pause(context);
  state = await snapshot(context);
  assert.equal(state.filter, 'favorites', '在同文件夹的收藏页内播放时，应留在收藏视图');
  assert.equal(state.queueSource, 'favorites', '从收藏页播放后应由收藏队列接管播放顺序');
  assert.equal(state.queuePos, '1 / 1', '队列位置应反映当前收藏队列');
  assert.deepEqual(state.rows.map((row) => row.title), ['03-海岸'], '收藏的 01 已取消，播放 03 后收藏页仍只显示 03');
  assert.equal(state.filterCountRecent, '2', '播放 03 后最近播放计数应为 2');
  assert.deepEqual(state.settings.recentPlayed.map((entry) => entry.title), ['03-海岸', '01-晨光'], '最近播放应按最近优先记录');
  assert.equal(state.settings.recentPlayed[0].playedAt >= state.settings.recentPlayed[1].playedAt, true, '最近播放时间应递增');

  await context.page.locator('.filter-tab[data-filter="all"]').click();
  state = await waitFor(context, () => document.querySelector('.filter-tab.is-active')?.dataset.filter === 'all'
    && document.querySelectorAll('#playlist .track-row').length === 4, '切回全部视图应显示资料库四项');
  assert.equal(state.rows.length, 4, '全部视图应显示四项');
  assert.equal(state.rows.find((row) => row.current)?.title, '03-海岸', '全部视图中应高亮当前播放的 03');
  await clickRow(context.page, '03-海岸');
  await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && surface?.dataset.queueSource === 'folder';
  }, '在全部视图点击当前曲目应把播放队列交回文件夹');
  await pause(context);

  await clickTrackAction(context.page, '02-暮色', 'play-next');
  state = await waitFor(context, () => (document.querySelector('#toastHost')?.textContent || '').includes('下一首播放「02-暮色」'), '对 02 点下一首播放应有调度提示');
  assert.ok(state.toasts.some((toast) => toast.includes('下一首播放「02-暮色」')), '下一首播放应有提示');
  assert.equal(state.title, '03-海岸', '调度下一首不应立即切换当前标题');
  assert.equal(state.mediaState, 'paused', '调度下一首不应自动开始播放');

  await context.page.locator('#nextBtn').click();
  state = await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '02-暮色';
  }, '点击下一首应播放刚调度的 02-暮色');
  await pause(context);

  await chooseFolder(context, SINGLE);
  await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '单曲循环'
      && (document.querySelector('#folderName')?.textContent || '').trim() === 'single';
  }, '切到单文件目录 SINGLE 应播放「单曲循环」');
  await pause(context);
  await context.page.locator('.filter-tab[data-filter="favorites"]').click();
  state = await waitFor(context, () => document.querySelector('.filter-tab.is-active')?.dataset.filter === 'favorites'
    && document.querySelectorAll('#playlist .track-row').length === 1, 'SINGLE 队列不应影响收藏里的 03');
  assert.equal(state.rows[0].title, '03-海岸', '收藏是跨文件夹的，应仍显示 03-海岸');
  await clickRow(context.page, '03-海岸');
  state = await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '03-海岸'
      && surface?.dataset.queueSource === 'favorites';
  }, '从单曲目录的收藏页打开 03 时应启用收藏队列并播放');
  await pause(context);
  state = await snapshot(context);
  assert.equal(state.folderName, 'single', '播放另一文件夹的收藏时不应跳转离开当前文件夹');
  assert.equal(state.count, 1, '收藏页应继续只显示一项收藏');
  assert.equal(state.queuePos, '1 / 1', '收藏队列应只有当前收藏项');

  await context.page.locator('.filter-tab[data-filter="recent"]').click();
  state = await waitFor(context, () => document.querySelector('.filter-tab.is-active')?.dataset.filter === 'recent'
    && document.querySelectorAll('#playlist .track-row').length === 4, '最近播放应有四条（03、单曲、02、01）');
  assert.deepEqual(state.rows.map((row) => row.title), ['03-海岸', '单曲循环', '02-暮色', '01-晨光'], '最近播放页应按最近优先显示，且保留其他文件夹的播放记录');
  assert.equal(state.filterCountRecent, '4', '最近播放计数应为 4');
  assert.equal(state.filterCountFavorites, '1', '收藏计数不应随最近播放改变');
  const recentNext = Object.fromEntries(state.rows.map((row) => [row.title, row.nextDisabled]));
  assert.equal(recentNext['单曲循环'], false, '进入最近播放后，其他文件夹的记录也应在最近队列中，可设为下一首');
  assert.equal(recentNext['03-海岸'], true, '当前播放项不应再设为下一首');
  assert.equal(recentNext['02-暮色'], false, '最近播放的记录应在独立最近队列中，可设为下一首');
  assert.equal(recentNext['01-晨光'], false, '即使已取消收藏，最近播放过的记录仍可设为下一首');

  await clickRow(context.page, '02-暮色');
  state = await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '02-暮色';
  }, '点击最近播放的 02 应播放它');
  await pause(context);
  state = await snapshot(context);
  assert.deepEqual(state.settings.recentPlayed.map((entry) => entry.title), ['02-暮色', '03-海岸', '单曲循环', '01-晨光'], '再次播放 02 后它应移动到最近播放第一位且不重复');
  await context.page.screenshot({ path: path.join(__dirname, 'screenshots', 'v11-favorites.png') });
  await closeApp(context);

  context = await launchApp(userData, null);
  await waitFor(context, () => (document.querySelector('#folderName')?.textContent || '').trim() === 'single', '重启后应恢复上次浏览的 single 文件夹；收藏和最近队列不应改写文件夹上下文');
  state = await snapshot(context);
  assert.equal(state.mediaState, 'idle', '重启后应待机恢复');
  assert.equal(state.filterCountFavorites, '1', '重启后收藏计数应为 1');
  assert.equal(state.filterCountRecent, '4', '重启后最近播放计数应为 4');
  assert.deepEqual(state.settings.recentPlayed.map((entry) => entry.title), ['02-暮色', '03-海岸', '单曲循环', '01-晨光'], '重启后最近播放顺序应保留');
  assert.deepEqual(state.rows.map((row) => row.title), ['单曲循环'], '重启后应显示上次浏览文件夹的自然顺序');
  await context.page.locator('.filter-tab[data-filter="favorites"]').click();
  state = await waitFor(context, () => document.querySelector('.filter-tab.is-active')?.dataset.filter === 'favorites'
    && document.querySelectorAll('#playlist .track-row').length === 1, '重启后收藏筛选应只显示保存的 03');
  assert.equal(state.rows[0].title, '03-海岸', '重启后收藏应保留 03');
  assert.equal(state.rows[0].starPressed, 'true', '重启后 03 的收藏按钮应按下');
  await closeApp(context);
  assert.deepEqual(context.pageErrors, [], `收藏场景页面不应报错：\n${context.pageErrors.join('\n')}`);
}

function titleSort(titles, direction = 'asc') {
  return titles.slice().sort((a, b) => titleCollator.compare(a, b) * (direction === 'asc' ? 1 : -1));
}

function sizeSort(titles, direction = 'asc') {
  const sizeOf = (title) => fs.statSync(path.join(LIBRARY, FILE_BY_TITLE[title])).size;
  return titles.slice().sort((a, b) => (sizeOf(a) - sizeOf(b)) * (direction === 'asc' ? 1 : -1));
}

async function scenarioSortingAndManualOrder(tempRoot) {
  const base = path.join(tempRoot, 'sorting');
  const userData = path.join(base, 'user-data');
  let context = await launchApp(userData, LIBRARY);
  await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '01-晨光';
  }, '排序场景启动后应播放 01');
  await pause(context);
  let state = await snapshot(context);
  assert.equal(state.sortKey, 'natural', '默认排序应为自然顺序');
  assert.equal(state.sortDirection, 'asc', '默认方向应为升序');
  assert.deepEqual(state.rows.map((row) => row.title), NATURAL_ORDER, '初始顺序应为自然序');
  assert.ok(state.rows.every((row) => row.cardTag === 'BUTTON'), '每行主区域应仍是可访问的 button');
  assert.ok(state.rows.every((row) => row.handleHidden !== false), '非手动模式下拖动手柄应隐藏');
  assert.ok(state.rows.every((row) => row.starPressed === 'false'), '初始无收藏');

  const orderTitles = async () => (await snapshot(context)).rows.map((row) => row.title);
  await context.page.locator('#sortSelect').selectOption('title');
  state = await waitFor(context, () => document.querySelector('#sortSelect')?.value === 'title', '排序下拉应切到标题');
  assert.deepEqual(await orderTitles(), titleSort(NATURAL_ORDER, 'asc'), '标题升序应按中文 Collator 排列');
  assert.equal(state.sortDirection, 'asc', '标题升序方向应为 asc');
  assert.equal(state.settings.sortKey, 'title', '排序键应持久化');
  assert.equal(state.settings.sortDirection, 'asc', '排序方向应持久化');

  await context.page.locator('#sortDirectionBtn').click();
  state = await waitFor(context, () => document.querySelector('#sortDirectionBtn')?.dataset.direction === 'desc', '点击方向应切换为降序');
  assert.deepEqual(await orderTitles(), titleSort(NATURAL_ORDER, 'desc'), '标题降序应反转标题顺序');
  assert.equal(state.title, '01-晨光', '排序不应切换当前标题');
  assert.equal(state.mediaState, 'paused', '排序不应开始播放');
  assert.equal(state.rows.find((row) => row.current)?.title, '01-晨光', '重排后当前行高亮应仍跟随 01');
  assert.match(state.sortDirectionText, /降序/, '方向按钮文案应显示降序');

  await context.page.locator('#sortDirectionBtn').click();
  await waitFor(context, () => document.querySelector('#sortDirectionBtn')?.dataset.direction === 'asc', '再点方向应回到升序');
  assert.deepEqual(await orderTitles(), titleSort(NATURAL_ORDER, 'asc'), '标题升序应恢复');

  await context.page.locator('#sortSelect').selectOption('size');
  state = await waitFor(context, () => document.querySelector('#sortSelect')?.value === 'size', '排序下拉应切到大小');
  const expectedSizeAsc = sizeSort(NATURAL_ORDER, 'asc');
  assert.deepEqual(expectedSizeAsc, ['03-海岸', '01-晨光', '04-微风', '02-暮色'], '夹具大小升序应如预期');
  assert.deepEqual(await orderTitles(), expectedSizeAsc, '大小升序应按实际文件字节数排列（与界面显示约数不同）');
  assert.equal(state.settings.sortKey, 'size', '大小排序键应保存');

  await context.page.locator('#sortDirectionBtn').click();
  await waitFor(context, () => document.querySelector('#sortDirectionBtn')?.dataset.direction === 'desc', '大小应切到降序');
  assert.deepEqual(await orderTitles(), expectedSizeAsc.slice().reverse(), '大小降序应反转');
  await context.page.locator('#sortDirectionBtn').click();
  await waitFor(context, () => document.querySelector('#sortDirectionBtn')?.dataset.direction === 'asc', '大小应切回升序');
  assert.deepEqual(await orderTitles(), expectedSizeAsc, '大小升序应恢复');

  const expectedModified = NATURAL_ORDER.map((title) => ({ title, mtime: fs.statSync(path.join(LIBRARY, FILE_BY_TITLE[title])).mtimeMs }))
    .sort((a, b) => a.mtime - b.mtime || NATURAL_ORDER.indexOf(a.title) - NATURAL_ORDER.indexOf(b.title)).map((entry) => entry.title);
  const modifiedHasTies = expectedModified.some((title, index) => {
    const previous = expectedModified[index - 1];
    return previous && fs.statSync(path.join(LIBRARY, FILE_BY_TITLE[previous])).mtimeMs === fs.statSync(path.join(LIBRARY, FILE_BY_TITLE[title])).mtimeMs;
  });
  if (!modifiedHasTies) {
    await context.page.locator('#sortSelect').selectOption('modified');
    await waitFor(context, () => document.querySelector('#sortSelect')?.value === 'modified', '排序下拉应切到修改时间');
    assert.deepEqual(await orderTitles(), expectedModified, '修改时间升序应按真实 mtime 排列');
  }

  await context.page.locator('#sortSelect').selectOption('manual');
  state = await waitFor(context, () => document.querySelector('#sortSelect')?.value === 'manual'
    && document.querySelector('#playlist')?.classList.contains('is-manual'), '切到手动排序应显示拖动手柄');
  assert.equal(state.settings.sortKey, 'manual', '手动排序模式应持久化');
  assert.ok(state.rows.every((row) => row.handleHidden === false && row.handleDraggable === true), '手动模式下每个手柄应可拖动');
  const beforeManual = await orderTitles();
  assert.equal(beforeManual.length, 4, '手动模式前应有四项');

  // 真实鼠标拖动：把末项拖到第一行的上半区，应落在它前面。
  const sourceTitle = beforeManual[3];
  const targetTitle = beforeManual[0];
  const source = context.page.locator('#playlist .track-row').nth(3).locator('.track-handle');
  const target = context.page.locator('#playlist .track-row').nth(0);
  await source.scrollIntoViewIfNeeded();
  await target.scrollIntoViewIfNeeded();
  await source.hover();
  await context.page.mouse.down();
  const targetBox = await target.boundingBox();
  assert.ok(targetBox, '拖拽目标应有可用的布局框');
  await context.page.mouse.move(targetBox.x + targetBox.width * 0.4, targetBox.y + 10, { steps: 12 });
  await context.page.mouse.move(targetBox.x + targetBox.width * 0.45, targetBox.y + 8, { steps: 3 });
  await delay(100);
  await context.page.mouse.up();
  state = await waitFor(context, (titles) => Array.from(document.querySelectorAll('#playlist .track-title')).map((node) => node.textContent?.trim()).join('|') !== titles.join('|'),
    '真实拖动后手动顺序应发生变化', { arg: beforeManual });
  assert.deepEqual(state.rows.map((row) => row.title), [sourceTitle, ...beforeManual.slice(0, 3)], '把末项拖到第一行上方应形成 [末项, ...前三项]');
  assert.equal(state.title, '01-晨光', '拖动排序不应打断当前项');
  assert.equal(state.mediaState, 'paused', '拖动排序不应改变播放状态');
  assert.equal(state.rows.find((row) => row.current)?.title, '01-晨光', '拖动后当前行高亮应仍在 01');
  assert.ok(state.settings.manualOrders[path.resolve(LIBRARY).toLowerCase()], '手动顺序应按文件夹保存');
  const savedManual = state.settings.manualOrders[path.resolve(LIBRARY).toLowerCase()].order;
  assert.equal(savedManual.length, 4, '手动顺序应保存四项相对路径');
  assert.ok(state.toasts.some((toast) => toast.includes('已调整手动顺序')), '拖动完成应有提示');

  // 方向按钮在手动模式下不改变手动顺序。
  assert.equal(state.sortDirectionDisabled, true, '手动模式应禁用方向切换');
  assert.equal(state.sortSelectDisabled, false, '手动模式仍可选择其他排序');

  await context.page.locator('#sortSelect').selectOption('natural');
  state = await waitFor(context, () => document.querySelector('#sortSelect')?.value === 'natural', '从手动切回自然排序');
  assert.deepEqual(state.rows.map((row) => row.title), NATURAL_ORDER, '自然排序应回到原始顺序（手动排序不会覆盖自然顺序）');
  assert.equal(state.settings.sortKey, 'natural', '排序键应切回 natural');
  await context.page.locator('#sortSelect').selectOption('manual');
  state = await waitFor(context, () => document.querySelector('#sortSelect')?.value === 'manual', '手动模式应重新启用');
  assert.deepEqual(state.rows.map((row) => row.title), [sourceTitle, ...beforeManual.slice(0, 3)], '手动顺序应被记住');
  await context.page.screenshot({ path: path.join(__dirname, 'screenshots', 'v11-manual.png') });

  await closeApp(context);
  context = await launchApp(userData, null);
  await waitFor(context, () => (document.querySelector('#folderName')?.textContent || '').trim() === 'library', '排序场景重启后应恢复 library');
  state = await snapshot(context);
  assert.equal(state.sortKey, 'manual', '重启后应保持手动排序');
  assert.deepEqual(state.rows.map((row) => row.title), [sourceTitle, ...beforeManual.slice(0, 3)], '重启后应恢复手动顺序');
  assert.equal(state.rows.find((row) => row.current)?.title, '01-晨光', '重启后队列仍指向保存的当前项');
  assert.equal(state.mediaState, 'idle', '重启仍为待机');
  await closeApp(context);

  // 不同文件夹应该有独立的手动顺序：SINGLE 只有一项，但不应破坏 LIBRARY 的记录。
  context = await launchApp(userData, SINGLE);
  await waitFor(context, () => (document.querySelector('#folderName')?.textContent || '').trim() === 'single', '从 SINGLE 启动应载入 single');
  state = await snapshot(context);
  assert.deepEqual(state.rows.map((row) => row.title), ['单曲循环'], 'SINGLE 只有一项');
  assert.equal(state.sortDirectionDisabled, true, '单曲只有一个文件时应禁用方向切换');
  assert.ok(state.settings.manualOrders[path.resolve(LIBRARY).toLowerCase()], '打开 SINGLE 不应删除 LIBRARY 手动记录');
  await closeApp(context);
  assert.deepEqual(context.pageErrors, [], `排序场景页面不应报错：\n${context.pageErrors.join('\n')}`);
}

async function scenarioMediaKeysAndDesktopCommands(tempRoot) {
  const userData = path.join(tempRoot, 'media', 'user-data');
  const context = await launchApp(userData, LIBRARY);
  await waitFor(context, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '媒体键场景启动后应播放');
  await pause(context);
  await context.page.addInitScript(() => {
    window.__mediaHandlers = {};
    const session = navigator.mediaSession;
    if (!session || typeof session.setActionHandler !== 'function') return;
    const original = session.setActionHandler.bind(session);
    session.setActionHandler = (action, handler) => {
      window.__mediaHandlers[action] = handler;
      return original(action, handler);
    };
  });
  await context.page.reload({ waitUntil: 'domcontentloaded' });
  await waitFor(context, () => (document.querySelector('#folderName')?.textContent || '').trim() === 'library'
    && document.querySelector('#playerSurface')?.dataset.mediaState === 'idle', '重载后应恢复 library 的待机视图');
  let state = await snapshot(context);
  assert.equal(state.title, '01-晨光', '重载后应恢复上次项');
  const handlers = await context.page.evaluate(() => ({
    keys: Object.keys(window.__mediaHandlers || {}).sort(),
    metadata: navigator.mediaSession?.metadata ? {
      title: navigator.mediaSession.metadata.title, artist: navigator.mediaSession.metadata.artist,
      album: navigator.mediaSession.metadata.album,
      artwork: Array.from(navigator.mediaSession.metadata.artwork || []).map((art) => ({ src: art.src, sizes: art.sizes, type: art.type })),
    } : null,
    playbackState: navigator.mediaSession?.playbackState || '',
  }));
  assert.ok(handlers.keys.includes('play') && handlers.keys.includes('pause') && handlers.keys.includes('previoustrack')
    && handlers.keys.includes('nexttrack') && handlers.keys.includes('seekto') && handlers.keys.includes('stop'), `应注册完整的媒体会话处理器，实际：${handlers.keys.join(', ')}`);
  assert.equal(handlers.metadata?.title, '01-晨光', '待机时系统媒体元数据也应显示恢复项标题');
  assert.equal(handlers.playbackState, 'none', '尚未加载媒体时系统播放状态应为 none');
  assert.ok(Array.isArray(handlers.metadata?.artwork) && handlers.metadata.artwork.some((art) => /assets\/icon\.png$/i.test(art.src) && art.sizes === '512x512'), '应把本地应用图标作为系统封面');

  await context.page.locator('#playBtn').click();
  await waitFor(context, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '重载后点击播放应开始播放');
  const playingMeta = await waitNode(async () => {
    const info = await context.page.evaluate(() => ({
      title: navigator.mediaSession?.metadata?.title || '', artist: navigator.mediaSession?.metadata?.artist || '',
      album: navigator.mediaSession?.metadata?.album || '', state: navigator.mediaSession?.playbackState || '',
      activeHandler: typeof window.__mediaHandlers.pause === 'function',
    }));
    return info.title === '01-晨光' && info.state === 'playing' ? info : null;
  }, '播放时 MediaSession 元数据和 playbackState 应同步');
  assert.equal(playingMeta.album, '随播 · 本地影音', '媒体元数据应包含应用专辑名');
  assert.ok(playingMeta.artist.length > 0, '媒体元数据应包含作者/来源');

  await context.page.evaluate(() => window.__mediaHandlers.pause());
  state = await waitFor(context, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '系统暂停回调应暂停播放');
  assert.equal(await context.page.evaluate(() => navigator.mediaSession.playbackState), 'paused', '暂停后系统状态应为 paused');
  await context.page.evaluate(() => window.__mediaHandlers.play());
  await waitFor(context, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '系统播放回调应恢复播放');
  assert.equal(await context.page.evaluate(() => navigator.mediaSession.playbackState), 'playing', '恢复后系统状态应为 playing');

  await context.page.evaluate(() => window.__mediaHandlers.seekto({ seekTime: 1.05, fastSeek: false }));
  await waitFor(context, () => {
    const media = document.querySelector('#media');
    return media && media.currentTime >= 0.88 && media.currentTime <= 1.45;
  }, '系统 seekto 回调应把当前时间跳到约 1.05 秒');
  await context.page.evaluate(() => window.__mediaHandlers.pause());
  await waitFor(context, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', 'seek 后暂停');
  const beforeSkip = await snapshot(context);
  await context.page.evaluate(() => window.__mediaHandlers.seekbackward({ seekOffset: 0.4 }));
  await waitFor(context, () => {
    const media = document.querySelector('#media');
    return media && media.currentTime < 0.85;
  }, '系统 seekbackward 应后退约 0.4 秒');
  const backwardAt = (await snapshot(context)).currentTime;
  await context.page.evaluate(() => window.__mediaHandlers.seekforward({ seekOffset: 0.2 }));
  await waitFor(context, (prior) => document.querySelector('#media').currentTime > prior + 0.1, '系统 seekforward 应前进约 0.2 秒', { arg: backwardAt });
  assert.ok(beforeSkip.currentTime > 0.85, 'seekto 后应在约 1.05 秒');

  await context.page.evaluate(() => window.__mediaHandlers.nexttrack());
  state = await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '02-暮色';
  }, '系统下一首回调应切到 02-暮色');
  const nextMeta = await waitNode(async () => {
    const info = await context.page.evaluate(() => ({ title: navigator.mediaSession?.metadata?.title || '', state: navigator.mediaSession?.playbackState || '' }));
    return info.title === '02-暮色' && info.state === 'playing' ? info : null;
  }, '切歌后 MediaSession 标题和状态应同步到 02');
  assert.equal(nextMeta.title, '02-暮色', 'MediaSession 元数据应跟随当前曲目');
  await context.page.evaluate(() => window.__mediaHandlers.pause());
  await waitFor(context, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '切歌后暂停');
  const beforePrev = await snapshot(context);
  assert.equal(beforePrev.title, '02-暮色', '下一首后应处于 02');
  await context.page.evaluate(() => window.__mediaHandlers.previoustrack());
  state = await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '01-晨光';
  }, '系统上一首回调应回到 01-晨光');
  assert.equal(state.title, '01-晨光', '上一首应回到 01');

  // 与托盘/全局快捷键共用的命令通道（主进程 desktop:command → 渲染器）。
  await pause(context);
  await context.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('desktop:command', 'toggle-playback'));
  state = await waitFor(context, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', 'desktop:command toggle-playback 应恢复播放');
  await context.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('desktop:command', 'next-track'));
  state = await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '02-暮色';
  }, 'desktop:command next-track 应切到 02');
  await context.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('desktop:command', 'previous-track'));
  await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '01-晨光';
  }, 'desktop:command previous-track 应回到 01');
  await pause(context);
  await closeApp(context);
  assert.deepEqual(context.pageErrors, [], `媒体键场景页面不应报错：\n${context.pageErrors.join('\n')}`);
}

async function scenarioShortcutRecording(tempRoot) {
  const userData = path.join(tempRoot, 'shortcuts', 'user-data');
  const context = await launchApp(userData, LIBRARY);
  await waitFor(context, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '快捷键场景启动后应播放');
  await pause(context);
  let state = await snapshot(context);
  const defaults = {
    togglePlayback: 'Ctrl + Alt + Space', previousTrack: 'Ctrl + Alt + ←',
    nextTrack: 'Ctrl + Alt + →', toggleWindow: 'Ctrl + Alt + S',
  };
  for (const [action, label] of Object.entries(defaults)) {
    assert.equal(state.shortcuts.find((entry) => entry.action === action)?.value, label, `${action} 应显示默认快捷键 ${label}`);
  }
  let desktop = await desktopState(context);
  assert.equal(desktop.testMode, true, '本轮 E2E 应在 TEST_MODE 下验证快捷键（不抢占真实系统热键）');
  assert.equal(desktop.trayReady, true, '测试模式也应创建真实托盘');
  assert.equal(desktop.globalShortcuts, true, '全局快捷键默认应开启');
  assert.equal(desktop.shortcuts.togglePlayback, 'Control+Alt+Space', '主进程收到的默认播放加速键应规范化');
  assert.equal(desktop.registeredShortcutCount, 0, '测试模式不应真实注册系统热键');
  assert.ok(Object.values(desktop.globalShortcutResults).every((result) => result.ok && result.simulated), '测试模式应报告四个模拟注册成功');

  await openSettings(context);
  state = await waitFor(context, () => (document.querySelector('#shortcutStatus')?.textContent || '').includes('测试模式'), '设置面板应显示测试模式快捷键状态');
  assert.ok(state.shortcutStatus.includes('测试模式：已模拟启用 4 个全局快捷键。'), `快捷键状态应显示模拟启用 4 个：${state.shortcutStatus}`);
  assert.ok(state.shortcuts.every((entry) => /^Ctrl \+ Alt \+ /.test(entry.value)), '四个快捷键都应显示默认组合');
  await context.page.screenshot({ path: path.join(__dirname, 'screenshots', 'v11-settings-shortcuts.png') });

  const capture = (action) => context.page.locator(`.shortcut-capture[data-shortcut-action="${action}"]`);
  await capture('togglePlayback').click();
  state = await waitFor(context, () => document.querySelector('.shortcut-capture[data-shortcut-action="togglePlayback"]')?.classList.contains('is-capturing'), '点击快捷键按钮应进入录制');
  assert.equal(state.shortcuts.find((entry) => entry.action === 'togglePlayback').hint, 'Esc 取消', '录制时提示应变为 Esc 取消');
  assert.equal(state.shortcuts.find((entry) => entry.action === 'togglePlayback').value, '请按下新的组合键…', '录制时值区应显示提示');
  assert.ok(state.shortcutStatus.includes('正在录制「播放 / 暂停」快捷键'), '录制时状态栏应提示正在录制的动作');

  await context.page.keyboard.press('Shift+N');
  state = await waitFor(context, () => (document.querySelector('#toastHost')?.textContent || '').includes('请同时按下 Ctrl、Alt 或 Win 与一个按键。'), '仅按 Shift+N 应被拒绝并提示需要主修饰键');
  assert.equal(state.shortcuts.find((entry) => entry.action === 'togglePlayback').capturing, true, '无效组合后应继续录制');
  assert.equal(state.settings.shortcuts.togglePlayback, 'Control+Alt+Space', '无效按键不应修改当前快捷键设置');

  await context.page.keyboard.press('Control+Alt+ArrowRight');
  state = await waitFor(context, () => (document.querySelector('#toastHost')?.textContent || '').includes('这个组合键已用于「下一首」'), '与下一首重复的组合应被拒绝');
  assert.equal(state.shortcuts.find((entry) => entry.action === 'togglePlayback').capturing, true, '冲突后应继续录制');
  assert.equal(state.shortcuts.find((entry) => entry.action === 'togglePlayback').value, '请按下新的组合键…', '冲突后录制区不应改掉当前默认值');

  await context.page.keyboard.press('Control+Alt+N');
  state = await waitFor(context, () => document.querySelector('.shortcut-capture[data-shortcut-action="togglePlayback"] .shortcut-value')?.textContent?.trim() === 'Ctrl + Alt + N', '有效且不冲突的组合 Ctrl+Alt+N 应被保存并显示');
  assert.equal(state.shortcuts.find((entry) => entry.action === 'togglePlayback').capturing, false, '保存后应结束录制');
  assert.equal(state.settings.shortcuts.togglePlayback, 'Control+Alt+N', '设置里应保存规范化加速键 Control+Alt+N');
  assert.equal(state.settings.shortcuts.nextTrack, 'Control+Alt+Right', '未修改的下一首应保持 Control+Alt+Right');
  desktop = await waitNode(async () => {
    const next = await desktopState(context);
    return next.shortcuts.togglePlayback === 'Control+Alt+N' && next.globalShortcutResults.togglePlayback?.ok && next.globalShortcutResults.togglePlayback?.simulated ? next : null;
  }, '录制保存后应把新的快捷键同步到主进程并模拟重新注册');
  assert.equal(desktop.registeredShortcutCount, 0, '整个录制流程在测试模式都不应真实注册系统热键');
  assert.ok(state.toasts.some((toast) => toast.includes('「播放 / 暂停」已设为 Ctrl + Alt + N')), '保存新快捷键应有成功提示');
  assert.equal(state.title, '01-晨光', '录制快捷键不应触发播放/切歌');

  // Esc 取消：进入录制后按 Esc，应完全恢复原值，不写入设置。
  await capture('nextTrack').click();
  await waitFor(context, () => document.querySelector('.shortcut-capture[data-shortcut-action="nextTrack"]')?.classList.contains('is-capturing'), '下一首按钮应进入录制');
  await context.page.keyboard.press('Escape');
  state = await waitFor(context, () => !document.querySelector('.shortcut-capture[data-shortcut-action="nextTrack"]')?.classList.contains('is-capturing'), '按 Esc 应退出录制');
  assert.equal(state.shortcuts.find((entry) => entry.action === 'nextTrack').value, 'Ctrl + Alt + →', '取消录制后下一首的旧快捷键应保留');
  assert.equal(state.settings.shortcuts.nextTrack, 'Control+Alt+Right', '取消录制不应修改设置');
  assert.ok(state.toasts.some((toast) => toast.includes('已取消快捷键录制')), '取消录制应有提示');

  await capture('toggleWindow').click();
  await waitFor(context, () => document.querySelector('.shortcut-capture[data-shortcut-action="toggleWindow"]')?.classList.contains('is-capturing'), '显示/隐藏窗口按钮应进入录制');
  await context.page.keyboard.press('Control+Alt+W');
  state = await waitFor(context, () => document.querySelector('.shortcut-capture[data-shortcut-action="toggleWindow"] .shortcut-value')?.textContent?.trim() === 'Ctrl + Alt + W', '窗口显示/隐藏快捷键应可改为 Ctrl+Alt+W');
  assert.equal(state.settings.shortcuts.toggleWindow, 'Control+Alt+W', '窗口快捷键应保存');
  desktop = await waitNode(async () => {
    const next = await desktopState(context);
    return next.shortcuts.toggleWindow === 'Control+Alt+W' ? next : null;
  }, '窗口快捷键新值应同步到主进程');

  await context.page.locator('#resetShortcutsBtn').click();
  state = await waitFor(context, () => document.querySelector('.shortcut-capture[data-shortcut-action="togglePlayback"] .shortcut-value')?.textContent?.trim() === 'Ctrl + Alt + Space', '恢复默认后播放快捷键应回到默认');
  assert.equal(state.shortcuts.find((entry) => entry.action === 'toggleWindow').value, 'Ctrl + Alt + S', '恢复默认后窗口快捷键应回到默认');
  assert.equal(state.settings.shortcuts.togglePlayback, 'Control+Alt+Space', '恢复默认后设置应保存默认值');
  assert.equal(state.settings.shortcuts.toggleWindow, 'Control+Alt+S', '恢复默认后窗口设置应保存默认值');
  assert.ok(state.toasts.some((toast) => toast.includes('已恢复默认快捷键')), '恢复默认应有提示');
  await waitNode(async () => (await desktopState(context)).shortcuts.togglePlayback === 'Control+Alt+Space', '恢复默认应同步主进程');

  // 关闭全局快捷键：主进程应注销（测试模式仍是模拟），设置保留。
  await context.page.locator('label[for="globalShortcutsToggle"]').click();
  state = await waitFor(context, () => document.querySelector('#globalShortcutsToggle')?.checked === false, '点击标签应关闭全局快捷键开关');
  assert.ok(state.shortcutStatus.includes('全局快捷键已关闭'), '关闭后状态应说明系统媒体键仍可用');
  assert.equal(state.settings.globalShortcuts, false, '关闭状态应保存');
  desktop = await waitNode(async () => {
    const next = await desktopState(context);
    return next.globalShortcuts === false && next.registeredShortcutCount === 0 ? next : null;
  }, '关闭后主进程应报告禁用且未注册快捷键');
  assert.equal(desktop.globalShortcutResults.togglePlayback.ok, false, '关闭后结果不应再是 ok');
  await closeSettings(context);

  await closeApp(context);
  const restarted = await launchApp(userData, null);
  await waitFor(restarted, () => (document.querySelector('#folderName')?.textContent || '').trim() === 'library', '快捷键重启后应恢复 library');
  let restartedDesktop = await desktopState(restarted);
  assert.equal(restartedDesktop.globalShortcuts, false, '重启后全局快捷键应保持关闭');
  await openSettings(restarted);
  state = await waitFor(restarted, () => document.querySelector('#globalShortcutsToggle')?.checked === false, '重启后设置开关应保持关闭');
  assert.equal(state.settings.globalShortcuts, false, '重启后本地设置应为 false');
  assert.equal(state.shortcuts.find((entry) => entry.action === 'togglePlayback').value, 'Ctrl + Alt + Space', '默认快捷键值仍保留供下次启用');
  await restarted.page.locator('label[for="globalShortcutsToggle"]').click();
  state = await waitFor(restarted, () => document.querySelector('#globalShortcutsToggle')?.checked === true, '重新打开全局快捷键开关');
  restartedDesktop = await waitNode(async () => {
    const next = await desktopState(restarted);
    return next.globalShortcuts === true && next.globalShortcutResults.togglePlayback.ok && next.globalShortcutResults.togglePlayback.simulated ? next : null;
  }, '重新启用后应再次模拟注册四个快捷键');
  assert.equal(restartedDesktop.shortcuts.togglePlayback, 'Control+Alt+Space', '启用后使用恢复的默认快捷键值');
  assert.ok(state.shortcutStatus.includes('测试模式：已模拟启用 4 个全局快捷键。'), '重新启用后应显示模拟启用四个');
  await closeApp(restarted);
  assert.deepEqual(context.pageErrors, [], `快捷键场景页面不应报错：\n${context.pageErrors.join('\n')}`);
}

async function scenarioTrayAndWindowPersistence(tempRoot) {
  const userData = path.join(tempRoot, 'tray', 'user-data');
  let context = await launchApp(userData, LIBRARY);
  await waitFor(context, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '托盘场景启动后应播放');
  let desktop = await waitNode(async () => {
    const next = await desktopState(context);
    return next.trayReady && next.trayStatus.title === '01-晨光' && next.trayStatus.playing === true ? next : null;
  }, '播放时主进程托盘状态应同步标题和播放中');
  assert.equal(desktop.closeToTray, true, '关闭到托盘默认开启');
  assert.equal(desktop.minimizeToTray, true, '最小化到托盘默认开启');
  assert.equal(desktop.globalShortcuts, true, '全局快捷键默认开启');
  assert.equal((await mainWindowState(context)).visible, true, '启动时窗口应可见');

  await context.page.evaluate(() => { document.querySelector('#media').currentTime = 0; });
  await context.page.locator('#closeBtn').click();
  await waitMain(context, (state) => !state.visible && !state.destroyed, '默认关闭按钮应隐藏到托盘而非销毁窗口');
  await waitNode(async () => {
    const next = await desktopState(context);
    return next.trayStatus.playing === true && next.trayStatus.title === '01-晨光' ? next : null;
  }, '关闭到托盘后托盘仍报告播放中');
  await delay(450);
  let state = await snapshot(context);
  assert.equal(context.page.isClosed(), false, '关闭到托盘后渲染页面应保持存在');
  assert.ok(state.currentTime > 0.12, `关闭到托盘后音乐应继续播放，当前时间 ${state.currentTime}`);
  assert.equal(state.mediaState, 'playing', '隐藏到托盘期间应继续播放');

  await context.app.evaluate(({ app }) => app.emit('second-instance', {}, [], process.execPath, ['--show-suibo']));
  await waitMain(context, (windowState) => windowState.visible && !windowState.minimized, '第二实例（或再次启动）应重新显示托盘中的窗口');
  await pause(context);
  desktop = await waitNode(async () => {
    const next = await desktopState(context);
    return next.trayStatus.playing === false ? next : null;
  }, '暂停后托盘状态 playing 应变为 false');

  // 最小化到托盘：隐藏窗口且仍可恢复，播放不中断。
  await context.page.locator('#playBtn').click();
  await waitFor(context, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '恢复后再次播放应 playing');
  await context.page.evaluate(() => { document.querySelector('#media').currentTime = 0; });
  await context.page.locator('#minBtn').click();
  await waitMain(context, (windowState) => !windowState.visible && !windowState.destroyed, '默认最小化按钮应隐藏到托盘');
  await delay(380);
  state = await snapshot(context);
  assert.equal(state.mediaState, 'playing', '最小化到托盘后应继续播放');
  assert.ok(state.currentTime > 0.1, `最小化到托盘后播放时间应前进，当前 ${state.currentTime}`);
  await context.app.evaluate(({ app }) => app.emit('second-instance', {}, [], process.execPath, ['--show-suibo']));
  await waitMain(context, (windowState) => windowState.visible, '再次启动应从托盘恢复最小化的窗口');
  await pause(context);

  await openSettings(context);
  state = await waitFor(context, () => document.querySelector('#settingsOverlay')?.hidden === false, '托盘的设置面板应打开');
  assert.equal(state.closeToggleChecked, true, '设置里关闭到托盘应默认勾选');
  assert.equal(state.minimizeToggleChecked, true, '设置里最小化到托盘应默认勾选');
  assert.equal(state.shortcutsToggleChecked, true, '设置里全局快捷键应默认勾选');
  await context.page.screenshot({ path: path.join(__dirname, 'screenshots', 'v11-settings-tray.png') });

  await context.page.locator('label[for="closeToTrayToggle"]').click();
  state = await waitFor(context, () => document.querySelector('#closeToTrayToggle')?.checked === false, '点击标签应关闭关闭到托盘开关');
  assert.equal(state.settings.closeToTray, false, '关闭到托盘开关应保存');
  desktop = await waitNode(async () => (await desktopState(context)).closeToTray === false ? await desktopState(context) : null, '主进程应收到 closeToTray=false');
  assert.equal(desktop.closeToTray, false, '主进程应保存 closeToTray=false');

  await context.page.locator('label[for="minimizeToTrayToggle"]').click();
  state = await waitFor(context, () => document.querySelector('#minimizeToTrayToggle')?.checked === false, '点击标签应关闭最小化到托盘开关');
  assert.equal(state.settings.minimizeToTray, false, '最小化到托盘开关应保存');
  desktop = await waitNode(async () => (await desktopState(context)).minimizeToTray === false ? await desktopState(context) : null, '主进程应收到 minimizeToTray=false');
  assert.equal(desktop.minimizeToTray, false, '主进程应保存 minimizeToTray=false');
  await closeSettings(context);

  // 原生最小化：恢复后窗口仍正常可用。
  await context.page.locator('#minBtn').click();
  const minimized = await waitMain(context, (windowState) => windowState.minimized, '关闭最小化到托盘后，最小化按钮应执行原生最小化');
  assert.equal(minimized.destroyed, false, '原生最小化不应销毁窗口');
  await context.app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  });
  await waitMain(context, (windowState) => !windowState.minimized && windowState.visible, '调用 restore 后原生最小化的窗口应恢复');
  state = await snapshot(context);
  assert.equal(state.mediaState, 'paused', '原生最小化前后应仍为暂停状态');
  assert.equal(state.title, '01-晨光', '窗口恢复后仍应指向当前项');

  // 关闭按钮现在应走原生关闭并退出（因为没有其他窗口）。
  const closeEvent = new Promise((resolve) => context.app.once('close', () => resolve(true)));
  await context.page.locator('#closeBtn').click().catch(() => {});
  const exited = await Promise.race([closeEvent, delay(8000).then(() => false)]);
  assert.equal(exited, true, '关闭到托盘开关关闭后，点关闭按钮应真正退出应用');
  context.closed = true;
  if (active === context) active = null;
  await delay(350);

  context = await launchApp(userData, null);
  await waitFor(context, () => (document.querySelector('#folderName')?.textContent || '').trim() === 'library', '重启后应恢复 library');
  desktop = await desktopState(context);
  assert.equal(desktop.closeToTray, false, '重启后关闭到托盘应保持关闭');
  assert.equal(desktop.minimizeToTray, false, '重启后最小化到托盘应保持关闭');
  assert.equal(desktop.trayReady, true, '重启后托盘仍应建立（供菜单和后台功能使用）');
  assert.equal(desktop.globalShortcuts, true, '关闭两个托盘开关不应改变全局快捷键设置');
  await openSettings(context);
  state = await waitFor(context, () => document.querySelector('#settingsOverlay')?.hidden === false, '重启后设置面板应打开');
  assert.equal(state.closeToggleChecked, false, '重启后 UI 关闭到托盘开关应为关');
  assert.equal(state.minimizeToggleChecked, false, '重启后 UI 最小化到托盘开关应为关');
  assert.equal(state.shortcutsToggleChecked, true, '重启后 UI 全局快捷键开关应保持开');

  // 托盘菜单/设置中的“退出随播”必须真正结束测试实例。
  const quitEvent = new Promise((resolve) => context.app.once('close', () => resolve(true)));
  await context.page.locator('#quitAppBtn').click().catch(() => {});
  const quit = await Promise.race([quitEvent, delay(8000).then(() => false)]);
  assert.equal(quit, true, '点击设置里的退出随播应真正退出应用');
  context.closed = true;
  if (active === context) active = null;
  await delay(300);
  assert.deepEqual(context.pageErrors, [], `托盘场景页面不应报错：\n${context.pageErrors.join('\n')}`);
}

async function scenarioVideoClick(tempRoot) {
  const userData = path.join(tempRoot, 'video-click', 'user-data');
  const context = await launchApp(userData, LIBRARY);
  const page = context.page;
  await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    const media = document.querySelector('#media');
    return surface?.dataset.mediaState === 'playing'
      && media
      && media.paused === false
      && (document.querySelector('#currentTitle')?.textContent || '').trim() === '01-晨光';
  }, '单击视频场景应先自动播放 01-晨光');

  assert.equal(await page.locator('#media').getAttribute('title'), '单击暂停 / 继续播放', '视频区域应提示单击操作');
  const videoPoint = await page.evaluate(() => {
    const media = document.querySelector('#media');
    const rect = media.getBoundingClientRect();
    const x = rect.left + rect.width * 0.58;
    const y = rect.top + rect.height * 0.3;
    const hit = document.elementFromPoint(x, y);
    return { x, y, hitId: hit?.id || '', hitTag: hit?.tagName || '' };
  });
  assert.equal(videoPoint.hitId, 'media', `视频上部应直接命中视频元素，实际为 ${JSON.stringify(videoPoint)}`);

  // The library video is a short sample; rewind it so both clicks run during one playback.
  await page.evaluate(() => { document.querySelector('#media').currentTime = 0; });
  await page.mouse.click(videoPoint.x, videoPoint.y);
  let state = await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    const media = document.querySelector('#media');
    return surface?.dataset.mediaState === 'paused' && media?.paused === true && media.ended === false;
  }, '在视频画面单击后应暂停');
  assert.equal(state.title, '01-晨光', '暂停后应仍停在当前视频');
  assert.equal(state.playLabel, '播放', '暂停后播放按钮应提示可继续播放');
  assert.equal(state.toasts.length, 0, '单击画面不应弹出无关提示');
  const playIconPlacement = await page.evaluate(() => {
    const button = document.querySelector('#playBtn').getBoundingClientRect();
    const icon = document.querySelector('#playBtn .icon-play').getBoundingClientRect();
    return {
      buttonCenter: { x: button.left + button.width / 2, y: button.top + button.height / 2 },
      iconCenter: { x: icon.left + icon.width / 2, y: icon.top + icon.height / 2 },
    };
  });
  assert.ok(
    Math.abs(playIconPlacement.buttonCenter.x - playIconPlacement.iconCenter.x) <= 0.25
      && Math.abs(playIconPlacement.buttonCenter.y - playIconPlacement.iconCenter.y) <= 0.25,
    `暂停时的播放图标应位于圆形按钮正中央：${JSON.stringify(playIconPlacement)}`,
  );
  await page.screenshot({ path: path.join(__dirname, 'screenshots', 'v112-paused.png') });
  const pausedAt = state.currentTime;
  await delay(320);
  state = await snapshot(context);
  assert.equal(state.mediaState, 'paused', '等待后应保持暂停');
  assert.ok(state.paused === true && Math.abs(state.currentTime - pausedAt) < 0.06, `暂停后进度不应继续前进：${pausedAt} → ${state.currentTime}`);

  await page.mouse.click(videoPoint.x, videoPoint.y);
  state = await waitFor(context, (minTime) => {
    const surface = document.querySelector('#playerSurface');
    const media = document.querySelector('#media');
    return surface?.dataset.mediaState === 'playing'
      && media?.paused === false
      && media.currentTime > minTime;
  }, '再次单击同一视频画面应继续播放', { arg: pausedAt + 0.08 });
  assert.equal(state.title, '01-晨光', '继续播放后应仍是同一视频');
  assert.equal(state.playLabel, '暂停', '继续播放后控制按钮应回到暂停状态');
  assert.ok(state.currentTime > pausedAt, `继续播放后进度应前进：${pausedAt} → ${state.currentTime}`);

  // The gesture belongs to the video picture, not the audio record view.
  await clickRow(page, '03-海岸');
  await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    const media = document.querySelector('#media');
    return surface?.classList.contains('is-audio-view')
      && surface?.dataset.mediaState === 'playing'
      && media?.paused === false
      && (document.querySelector('#currentTitle')?.textContent || '').trim() === '03-海岸';
  }, '单击回归场景应切到纯音乐 03-海岸');
  await page.evaluate(() => { document.querySelector('#media').currentTime = 0; });
  const audioPoint = await page.evaluate((sample) => {
    const surface = document.querySelector('#playerSurface');
    const rect = surface.getBoundingClientRect();
    const x = rect.left + rect.width * sample.x;
    const y = rect.top + rect.height * sample.y;
    const hit = document.elementFromPoint(x, y);
    return { x, y, hitId: hit?.id || '', hitTag: hit?.tagName || '' };
  }, { x: 0.58, y: 0.3 });
  assert.notEqual(audioPoint.hitId, 'media', '唱片视图不应把隐藏的 video 作为命中目标');
  await page.mouse.click(audioPoint.x, audioPoint.y);
  await delay(280);
  state = await snapshot(context);
  assert.equal(state.title, '03-海岸', '唱片视图单击后应仍是同一首歌');
  assert.equal(state.mediaState, 'playing', '单击唱片视图不应暂停音乐');
  assert.equal(state.paused, false, '唱片视图单击后音频应继续播放');
  assert.ok(state.currentTime > 0.05, `唱片视图单击后音乐进度应继续前进，当前 ${state.currentTime}`);
  assert.deepEqual(context.pageErrors, [], `单击视频场景页面不应报错：\n${context.pageErrors.join('\n')}`);
}

async function scenarioDeferredStartupWork(tempRoot) {
  const context = await launchApp(path.join(tempRoot, 'startup'), LIBRARY);
  const { page } = context;
  await page.waitForFunction(() => {
    const surface = document.querySelector('#playerSurface');
    const media = document.querySelector('#media');
    return surface?.dataset.mediaState === 'playing'
      && media?.readyState >= 2
      && media.currentTime > 0.02
      && window.__suiboStartup?.firstPlaying > 0;
  }, undefined, { timeout: 15000, polling: 25 });

  const atFirstPlay = await page.evaluate(() => ({
    timeline: { ...(window.__suiboStartup || {}) },
    title: (document.querySelector('#currentTitle')?.textContent || '').trim(),
    thumbnailCount: document.querySelectorAll('#playlist .track-art.has-thumb img').length,
    currentTime: document.querySelector('#media')?.currentTime || 0,
  }));
  assert.equal(atFirstPlay.title, '01-晨光', '命令行传入文件夹后应直接开始播放首项');
  assert.equal(atFirstPlay.timeline.prefetchTasks, 3, '只预取另外 3 项，不再重复探测正在播放的首项');
  assert.equal(atFirstPlay.timeline.prefetchStart, undefined, '首项刚开播时不应抢跑封面/时长预取');
  assert.equal(atFirstPlay.thumbnailCount, 0, '首播瞬间不等待缩略图生成');
  const { scriptStart, initStart, launchOptionsReady, scanRequested, scanReady, folderRendered, firstPlaying } = atFirstPlay.timeline;
  for (const [name, value] of Object.entries({ scriptStart, initStart, launchOptionsReady, scanRequested, scanReady, folderRendered, firstPlaying })) {
    assert.ok(Number.isFinite(value), `启动时间线应记录 ${name}`);
  }
  assert.ok(launchOptionsReady <= scanRequested, '应先取启动参数再发起文件夹扫描');
  assert.ok(scanReady <= folderRendered, '扫描结果返回后再渲染播放列表');
  assert.ok(folderRendered <= firstPlaying, '首项媒体应在列表渲染后开播');

  await page.waitForFunction(() => Boolean(window.__suiboStartup?.prefetchDone), undefined, { timeout: 15000, polling: 50 });
  const afterPrefetch = await page.evaluate(() => ({
    timeline: { ...(window.__suiboStartup || {}) },
    thumbnails: document.querySelectorAll('#playlist .track-art.has-thumb img').length,
    durations: Array.from(document.querySelectorAll('#playlist .track-duration')).filter((node) => !node.hidden).length,
    mediaState: document.querySelector('#playerSurface')?.dataset.mediaState,
    paused: document.querySelector('#media')?.paused,
    currentTime: document.querySelector('#media')?.currentTime || 0,
  }));
  assert.ok(afterPrefetch.timeline.prefetchStart - firstPlaying >= 500, '后台预取至少应比首次开播晚约 0.5 秒启动');
  assert.ok(afterPrefetch.timeline.prefetchDone >= afterPrefetch.timeline.prefetchStart, '预取应正常收尾');
  assert.equal(afterPrefetch.thumbnails, 1, '除当前视频外，其余视频的封面应在后台补齐');
  assert.equal(afterPrefetch.durations, 4, '当前项由主播放器补全时长，其余项由后台探测补齐');
  assert.equal(afterPrefetch.mediaState, 'playing', '后台预取期间主播放不应中断');
  assert.equal(afterPrefetch.paused, false, '后台预取不应暂停主播放');
  assert.ok(afterPrefetch.currentTime > atFirstPlay.currentTime, '后台预取期间播放进度应继续前进');
  assert.deepEqual(context.pageErrors, [], `延迟启动任务场景页面不应报错：\n${context.pageErrors.join('\n')}`);
}

async function scenarioFavoritePlaybackModes(tempRoot) {
  const base = path.join(tempRoot, 'favorite-queue');
  const userData = path.join(base, 'user-data');
  let context = await launchApp(userData, LIBRARY);
  const waitPlayingTitle = (wanted, description) => waitFor(context, (title) => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === title;
  }, description, { arg: wanted });
  const seekNearEnd = () => context.page.evaluate(() => {
    const media = document.querySelector('#media');
    media.currentTime = Math.max(0, media.duration - 0.22);
  });
  const favoriteCount = (expected) => waitFor(context, (count) => (
    document.querySelector('#filterCountFavorites')?.textContent || ''
  ).trim() === String(count), `收藏计数应更新为 ${expected}`, { arg: expected });
  const naturalFavorites = ['单曲循环', '04-微风', '03-海岸', '01-晨光'];

  await waitPlayingTitle('01-晨光', '收藏队列场景启动后应播放 library 的 01-晨光');
  await pause(context);
  for (const title of ['01-晨光', '03-海岸', '04-微风']) {
    await clickTrackAction(context.page, title, 'favorite');
    const expected = ['01-晨光', '03-海岸', '04-微风'].indexOf(title) + 1;
    await favoriteCount(expected);
  }
  await chooseFolder(context, SINGLE);
  await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.mediaState === 'playing'
      && (document.querySelector('#folderName')?.textContent || '').trim() === 'single'
      && (document.querySelector('#currentTitle')?.textContent || '').trim() === '单曲循环';
  }, '打开 SINGLE 后应播放「单曲循环」');
  await pause(context);
  await clickTrackAction(context.page, '单曲循环', 'favorite');
  await favoriteCount(4);

  await context.page.locator('.filter-tab[data-filter="favorites"]').click();
  let state = await waitFor(context, () => (
    document.querySelector('.filter-tab.is-active')?.dataset.filter === 'favorites'
    && document.querySelectorAll('#playlist .track-row').length === 4
  ), '收藏页应显示来自两个文件夹的四项收藏');
  assert.deepEqual(state.rows.map((row) => row.title), naturalFavorites, '收藏页自然顺序应按最近收藏优先，不受 SINGLE 播放顺序影响');
  assert.equal(state.filterCountFavorites, '4', '收藏计数应为 4');
  assert.equal(state.queueSource, 'folder', '仅切换筛选不应接管正在播放的 SINGLE 队列');
  assert.equal(state.folderName, 'single', '打开收藏页不应切换当前文件夹');
  assert.equal(state.rows.find((row) => row.title === '单曲循环').current, true, 'SINGLE 当前项应在收藏页高亮');
  assert.equal(state.rows.find((row) => row.title === '03-海岸').nextDisabled, true, '尚未用收藏队列播放前，收藏行不能调度到 SINGLE 队列');

  await clickRow(context.page, '03-海岸');
  state = await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return surface?.dataset.queueSource === 'favorites' && surface?.dataset.mediaState === 'playing'
      && (document.querySelector('#currentTitle')?.textContent || '').trim() === '03-海岸';
  }, '从收藏页播放 03-海岸时应收敛为收藏队列');
  await pause(context);
  state = await snapshot(context);
  assert.equal(state.queueSource, 'favorites', '播放应交给收藏队列');
  assert.equal(state.folderName, 'single', '从收藏播放其他文件夹的曲目不应离开 SINGLE 页面');
  assert.ok(samePath(state.folderPath, SINGLE), '当前文件夹路径应仍是 SINGLE');
  assert.equal(state.filter, 'favorites', '播放后应留在收藏筛选页');
  assert.equal(state.rows.length, 4, '收藏页应继续显示全部四项收藏');
  assert.equal(state.queuePos, '3 / 4', '收藏队列应按页面的自然顺序定位 03-海岸');
  assert.equal(state.rows.find((row) => row.current)?.title, '03-海岸', '只有当前收藏应高亮');
  assert.equal(state.rows.filter((row) => row.nextDisabled === false).length, 3, '收藏队列内其他三项都应可以设为下一首播放');
  assert.equal(state.mediaState, 'paused', '暂停后应保持暂停');

  await context.page.locator('#rescanBtn').click();
  state = await waitFor(context, () => document.querySelector('#rescanBtn')?.disabled === false, '重新扫描 SINGLE 应完成');
  assert.equal(state.queueSource, 'favorites', '重新扫描文件夹不应替换收藏播放队列');
  assert.equal(state.title, '03-海岸', '重新扫描不应改变当前播放曲目');
  assert.equal(state.queuePos, '3 / 4', '重新扫描不应丢失收藏队列的位置');
  assert.equal(state.mediaState, 'paused', '重新扫描不应打断正在播放或暂停的内容');
  assert.equal(state.rows.length, 4, '重新扫描后收藏页仍应显示四项收藏');
  assert.equal(state.folderName, 'single', '重新扫描仍只作用于当前打开的文件夹');

  await context.page.locator('#sortSelect').selectOption('title');
  state = await waitFor(context, () => document.querySelector('#sortSelect')?.value === 'title'
    && document.querySelectorAll('#playlist .track-row').length === 4, '收藏页应支持按标题重新排序');
  const titleSortedFavorites = state.rows.map((row) => row.title);
  assert.deepEqual(titleSortedFavorites.slice().sort(), naturalFavorites.slice().sort(), '标题排序不应丢失或重复收藏');
  assert.equal(state.title, '03-海岸', '重排收藏页不应切换当前曲目');
  assert.equal(state.mediaState, 'paused', '重排收藏页不应打断当前播放状态');
  assert.equal(state.queuePos, `${titleSortedFavorites.indexOf('03-海岸') + 1} / 4`, '收藏播放队列应按照收藏页的新排序保留当前项');
  await context.page.locator('#sortSelect').selectOption('natural');
  state = await waitFor(context, () => document.querySelector('#sortSelect')?.value === 'natural'
    && document.querySelectorAll('#playlist .track-row').length === 4, '收藏页应能恢复自然顺序');
  assert.deepEqual(state.rows.map((row) => row.title), naturalFavorites, '恢复自然顺序后收藏页应回到最近收藏优先');
  assert.equal(state.queuePos, '3 / 4', '恢复自然顺序后收藏队列位置应同步回到第 3 项');
  assert.equal(state.title, '03-海岸', '恢复自然顺序不应切换当前曲目');

  await context.page.locator('#nextBtn').click();
  await waitPlayingTitle('01-晨光', '收藏队列顺序下一首应是 01-晨光');
  await pause(context);
  state = await snapshot(context);
  assert.equal(state.queuePos, '4 / 4', '顺序播放应沿收藏页面顺序前进到第 4 项');

  await context.page.locator('#nextBtn').click();
  await waitPlayingTitle('单曲循环', '列表循环开启时，收藏队列末尾的下一首应回到开头');
  state = await snapshot(context);
  assert.equal(state.queuePos, '1 / 4', '列表循环应回到收藏队列第 1 项');
  assert.equal(state.queueSource, 'favorites', '循环播放后队列来源仍应是收藏');
  assert.equal(state.folderName, 'single', '跨文件夹循环不应切走当前文件夹');
  assert.equal(state.playbackMode, 'all', '初始应为列表循环模式');
  assert.equal(state.playbackModeIcon, '#i-repeat');
  assert.equal(state.modeButtonCount, 1, '随机与循环应合并在一个模式按钮中');

  await context.page.locator('#prevBtn').click();
  await waitPlayingTitle('01-晨光', '收藏队列从第一项点上一首应循环回最后一项');
  state = await snapshot(context);
  assert.equal(state.queuePos, '4 / 4', '向前回绕后应位于收藏队列第 4 项');
  assert.equal(state.queueSource, 'favorites', '上一首回绕后仍应是收藏队列');
  await context.page.locator('#nextBtn').click();
  await waitPlayingTitle('单曲循环', '从收藏队列最后一项点下一首应再次循环回第一项');
  assert.equal((await snapshot(context)).queuePos, '1 / 4', '再次向后回绕后应回到收藏队列第 1 项');

  await context.page.locator('#modeBtn').click();
  state = await waitFor(context, () => document.querySelector('#modeBtn')?.dataset.mode === 'one', '点击模式按钮一次应切换到单曲循环');
  assert.equal(state.title, '单曲循环', '切换为单曲循环不应切换曲目');
  assert.equal(state.playbackModeLabel, '播放模式：单曲循环');
  assert.equal(state.playbackModeIcon, '#i-repeat');
  assert.equal(state.playbackModeOneBadge, true);
  assert.ok(state.toasts.some((toast) => toast.includes('单曲循环已开启')), '切换到单曲循环应有明确提示');
  assert.ok(state.duration > 0.8, '单曲循环测试需要已加载的媒体时长');
  await seekNearEnd();
  state = await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    const media = document.querySelector('#media');
    return media && !media.paused && media.currentTime < 0.75 && surface?.dataset.mediaState === 'playing';
  }, '单曲循环开启时，当前收藏结束后应从头重新播放同一首', { timeout: 7000, interval: 30 });
  assert.equal(state.title, '单曲循环', '单曲循环不应跳到下一项');
  assert.equal(state.queuePos, '1 / 4', '单曲循环后队列位置应保持第 1 项');
  await pause(context);

  await context.page.locator('#modeBtn').click();
  state = await waitFor(context, () => document.querySelector('#modeBtn')?.dataset.mode === 'shuffle', '从单曲循环再点模式按钮应切到随机播放');
  assert.equal(state.title, '单曲循环', '切到随机播放不应替换当前曲目');
  assert.equal(state.queuePos, '1 / 4', '切到随机播放应以当前收藏项为第一项');
  assert.equal(state.playbackModeLabel, '播放模式：随机播放');
  assert.equal(state.playbackModeIcon, '#i-shuffle');
  assert.equal(state.playbackModeOneBadge, false, '离开单曲循环后不应再显示小 1 徽标');
  assert.ok(state.toasts.some((toast) => toast.includes('随机播放已开启')), '切到随机播放应有明确提示');
  await context.page.locator('#modeBtn').click();
  state = await waitFor(context, () => document.querySelector('#modeBtn')?.dataset.mode === 'off', '从随机播放再点模式按钮应切到顺序播放');
  assert.equal(state.title, '单曲循环', '切到顺序播放不应替换当前曲目');
  assert.equal(state.queuePos, '1 / 4', '切到顺序播放后当前项应回到收藏自然顺序的第 1 项');
  assert.equal(state.playbackModeLabel, '播放模式：顺序播放');
  assert.equal(state.playbackModeIcon, '#i-order');
  assert.equal(state.playbackModeOneBadge, false);
  assert.ok(state.toasts.some((toast) => toast.includes('顺序播放已开启')), '切到顺序播放应有明确提示');
  for (const nextTitle of ['04-微风', '03-海岸', '01-晨光']) {
    await context.page.locator('#nextBtn').click();
    await waitPlayingTitle(nextTitle, `顺序播放时手动下一首应沿收藏顺序播放 ${nextTitle}`);
  }
  state = await snapshot(context);
  assert.equal(state.queuePos, '4 / 4', '收藏队列应到达最后一项');
  assert.equal(state.nextDisabled, true, '顺序播放且位于收藏队列末尾时下一首按钮应禁用');
  await seekNearEnd();
  state = await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    const media = document.querySelector('#media');
    return surface?.dataset.mediaState === 'ended' && media?.ended === true;
  }, '顺序播放时收藏队列最后一项播完应结束，而不是回到开头', { timeout: 7000, interval: 30 });
  assert.equal(state.title, '01-晨光', '播放结束后应保留最后一项的标题');
  assert.equal(state.queuePos, '4 / 4', '播放结束后不应跳回收藏队列第 1 项');
  assert.equal(state.folderName, 'single', '播放结束不应改变当前文件夹');
  assert.equal(state.playbackMode, 'off', '顺序播放状态应保持不变');

  await context.page.locator('#modeBtn').click();
  state = await waitFor(context, () => document.querySelector('#modeBtn')?.dataset.mode === 'all' && document.querySelector('#nextBtn')?.disabled === false, '顺序播放后再点一次应回到列表循环');
  assert.equal(state.playbackModeLabel, '播放模式：列表循环');
  assert.equal(state.playbackModeIcon, '#i-repeat');
  await context.page.locator('#nextBtn').click();
  await waitPlayingTitle('单曲循环', '在收藏队列末尾重新开启列表循环后可回到开头播放');
  await pause(context);
  assert.equal((await snapshot(context)).queuePos, '1 / 4', '回到开头后应位于收藏队列第 1 项');

  await context.page.locator('#modeBtn').click();
  state = await waitFor(context, () => document.querySelector('#modeBtn')?.dataset.mode === 'one', '列表循环点击一次应先切到单曲循环');
  assert.equal(state.title, '单曲循环', '单曲循环不应立刻切歌');
  assert.equal(state.playbackModeLabel, '播放模式：单曲循环');
  assert.equal(state.playbackModeOneBadge, true);
  await context.page.locator('#modeBtn').click();
  state = await waitFor(context, () => document.querySelector('#modeBtn')?.dataset.mode === 'shuffle', '再从单曲循环切到随机播放');
  assert.equal(state.title, '单曲循环', '开启随机不应立刻切歌');
  assert.equal(state.queuePos, '1 / 4', '开启随机应以当前收藏项为第一项');
  assert.equal(state.playbackModeLabel, '播放模式：随机播放');
  assert.equal(state.playbackModeIcon, '#i-shuffle');
  assert.equal(state.playbackModeOneBadge, false);
  assert.ok(state.toasts.some((toast) => toast.includes('随机播放已开启')), '切到随机播放应有明确提示');
  const shuffledTitles = [];
  let previousTitle = '单曲循环';
  for (let index = 0; index < 3; index += 1) {
    await context.page.locator('#nextBtn').click();
    state = await waitFor(context, (previous) => {
      const surface = document.querySelector('#playerSurface');
      const title = (document.querySelector('#currentTitle')?.textContent || '').trim();
      return surface?.dataset.mediaState === 'playing' && title !== '' && title !== previous;
    }, '随机连播应切换到一个不同的收藏项', { arg: previousTitle });
    shuffledTitles.push(state.title);
    assert.equal(state.queueSource, 'favorites', '随机连播过程中队列来源应保持收藏');
    assert.equal(state.queuePos, `${index + 2} / 4`, '随机播放应依次走完当前打乱顺序');
    assert.equal(state.folderName, 'single', '随机连播不应改变当前文件夹');
    previousTitle = state.title;
  }
  assert.deepEqual(shuffledTitles.slice().sort(), ['01-晨光', '03-海岸', '04-微风'].sort(), '从当前项开始的 4 项随机连播应先覆盖其余三项各一次');
  assert.equal(new Set(shuffledTitles).size, 3, '一轮内不应重复播放其他收藏项');
  await context.page.locator('#nextBtn').click();
  state = await waitFor(context, (previous) => {
    const surface = document.querySelector('#playerSurface');
    const title = (document.querySelector('#currentTitle')?.textContent || '').trim();
    return surface?.dataset.mediaState === 'playing' && title !== previous && title !== '';
  }, '收藏队列随机循环到末尾后应重新打乱并继续', { arg: previousTitle });
  assert.equal(state.queuePos, '1 / 4', '新一轮随机播放应从打乱后的第 1 项开始');
  assert.equal(state.playbackMode, 'shuffle', '新一轮随机播放后仍应处于随机播放模式');
  assert.ok(['01-晨光', '03-海岸', '04-微风', '单曲循环'].includes(state.title), '随机循环应播放收藏页中的曲目');
  await pause(context);
  const wrappedFavoriteTitle = state.title;

  await context.page.locator('#modeBtn').click();
  state = await waitFor(context, () => document.querySelector('#modeBtn')?.dataset.mode === 'off', '随机播放再点一次应切到顺序播放');
  assert.equal(state.title, wrappedFavoriteTitle, '切到顺序播放不应立刻切歌');
  assert.equal(state.playbackModeLabel, '播放模式：顺序播放');
  assert.equal(state.playbackModeIcon, '#i-order');
  await context.page.locator('#modeBtn').click();
  state = await waitFor(context, () => document.querySelector('#modeBtn')?.dataset.mode === 'all', '顺序播放再点一次应回到列表循环');
  assert.equal(state.title, wrappedFavoriteTitle, '回到列表循环不应立刻切歌');
  assert.equal(state.playbackModeLabel, '播放模式：列表循环');
  assert.equal(state.playbackModeIcon, '#i-repeat');
  const afterShuffleTitle = state.title;
  assert.equal(state.queuePos, `${naturalFavorites.indexOf(afterShuffleTitle) + 1} / 4`, '关闭随机应恢复收藏页自然顺序并保留当前曲目');

  const playNextTarget = afterShuffleTitle === '04-微风' ? '03-海岸' : '04-微风';
  await clickTrackAction(context.page, playNextTarget, 'play-next');
  state = await waitFor(context, (target) => (document.querySelector('#toastHost')?.textContent || '').includes(`下一首播放「${target}」`), '收藏项应有下一首播放调度提示', { arg: playNextTarget });
  assert.equal(state.title, afterShuffleTitle, '调度下一首收藏不应立刻切换当前项');
  assert.equal(state.mediaState, 'paused', '调度下一首收藏不应自动恢复播放');
  await context.page.locator('#nextBtn').click();
  await waitPlayingTitle(playNextTarget, '下一首播放应优先播放刚调度的收藏项');
  await pause(context);
  state = await snapshot(context);
  const currentNaturalPos = naturalFavorites.indexOf(afterShuffleTitle) + 1;
  const targetNaturalPos = naturalFavorites.indexOf(playNextTarget) + 1;
  const expectedNextPos = targetNaturalPos < currentNaturalPos ? currentNaturalPos : currentNaturalPos + 1;
  assert.equal(state.queuePos, `${expectedNextPos} / 4`, '下一首播放的目标应排到当前收藏之后');
  assert.equal(state.queueSource, 'favorites', '下一首播放后仍应处于收藏队列');

  const removeNonCurrent = naturalFavorites.find((title) => title !== playNextTarget);
  await clickTrackAction(context.page, removeNonCurrent, 'favorite');
  state = await favoriteCount(3);
  assert.equal(state.title, playNextTarget, '取消其他项的收藏不应打断当前曲目');
  assert.equal(state.mediaState, 'paused', '取消其他项的收藏不应改变播放状态');
  assert.equal(state.rows.length, 3, '取消其他项后收藏页应立即少一项');
  assert.equal(state.queueSource, 'favorites', '取消其他项后收藏队列仍应掌管播放');
  assert.ok(state.queuePos.endsWith('/ 3'), '收藏队列位置应按剩下的三项更新');

  await context.page.locator('#nextBtn').click();
  state = await waitFor(context, (previous) => {
    const surface = document.querySelector('#playerSurface');
    const title = (document.querySelector('#currentTitle')?.textContent || '').trim();
    return surface?.dataset.mediaState === 'playing' && title !== previous && title !== '';
  }, '取消非当前收藏后，下一首应来自剩余收藏', { arg: playNextTarget });
  await pause(context);
  assert.notEqual(state.title, removeNonCurrent, '已取消收藏的曲目不应再出现在播放队列');
  assert.ok(state.rows.some((row) => row.title === state.title), '下一首应是收藏页中仍存在的曲目');
  const pausedRemovalTitle = state.title;

  await clickTrackAction(context.page, pausedRemovalTitle, 'favorite');
  state = await waitFor(context, (previous) => {
    const surface = document.querySelector('#playerSurface');
    const title = (document.querySelector('#currentTitle')?.textContent || '').trim();
    return document.querySelectorAll('#playlist .track-row').length === 2 && title !== previous && title !== ''
      && surface?.dataset.queueSource === 'favorites' && surface?.dataset.mediaState === 'paused';
  }, '暂停时取消当前项的收藏，应载入下一项收藏并保持暂停', { arg: pausedRemovalTitle });
  assert.equal(state.mediaState, 'paused', '暂停中取消当前收藏不应自动开始播放');
  assert.equal(state.folderName, 'single', '取消当前收藏不应切回原文件夹');
  assert.ok(state.queuePos.endsWith('/ 2'), '取消当前收藏后队列位置应按剩余两项更新');
  assert.ok(state.rows.every((row) => row.title !== pausedRemovalTitle), '已取消的当前曲目不应留在收藏页');
  const pausedNextTitle = state.title;

  await context.page.locator('#playBtn').click();
  await waitPlayingTitle(pausedNextTitle, '暂停时自动载入的下一项收藏应可正常继续播放');
  await clickTrackAction(context.page, pausedNextTitle, 'favorite');
  state = await waitFor(context, (previous) => {
    const surface = document.querySelector('#playerSurface');
    const title = (document.querySelector('#currentTitle')?.textContent || '').trim();
    return document.querySelectorAll('#playlist .track-row').length === 1 && title !== previous && title !== ''
      && surface?.dataset.mediaState === 'playing' && surface?.dataset.queueSource === 'favorites';
  }, '播放中取消当前项的收藏，应自动播放下一个收藏项', { arg: pausedNextTitle });
  assert.equal(state.queuePos, '1 / 1', '只剩一项收藏时应位于收藏队列第 1 项');
  assert.equal(state.rows[0].title, state.title, '自动播放的应是剩下的那一项收藏');
  assert.equal(state.rows[0].starPressed, 'true', '剩余收藏的星标状态应保留');
  await pause(context);
  const lastFavoriteTitle = state.title;

  await clickTrackAction(context.page, lastFavoriteTitle, 'favorite');
  state = await waitFor(context, () => {
    const surface = document.querySelector('#playerSurface');
    return document.querySelectorAll('#playlist .track-row').length === 0
      && (document.querySelector('#filterCountFavorites')?.textContent || '').trim() === '0'
      && surface?.dataset.queueSource === 'favorites';
  }, '取消最后一项收藏后收藏页和队列都应为空');
  assert.equal(state.mediaState, 'idle', '清空收藏队列后播放器应回到待机状态');
  assert.equal(state.playDisabled, true, '没有可播放项时播放按钮应禁用');
  assert.equal(state.folderName, 'single', '清空收藏队列后仍应停留在 SINGLE 文件夹，不应丢失打开位置');
  assert.deepEqual(state.settings.favorites, [], '取消最后一项收藏应写入空收藏列表');
  assert.deepEqual(context.pageErrors, [], `收藏队列场景中途不应出现页面错误：\n${context.pageErrors.join('\n')}`);

  await context.page.locator('.filter-tab[data-filter="all"]').click();
  state = await waitFor(context, () => document.querySelector('.filter-tab.is-active')?.dataset.filter === 'all'
    && document.querySelectorAll('#playlist .track-row').length === 1, '清空收藏后回到全部筛选应重新看到 SINGLE 的曲目');
  await clickRow(context.page, '单曲循环');
  await waitPlayingTitle('单曲循环', '清空收藏后可重新从文件夹列表开始播放');
  await pause(context);
  state = await snapshot(context);
  assert.equal(state.queueSource, 'folder', '从文件夹列表点播应把队列来源交回文件夹');
  assert.equal(state.queuePos, '1 / 1', 'SINGLE 文件夹队列应恢复为完整的一项');
  await closeApp(context);
  assert.deepEqual(context.pageErrors, [], `收藏队列场景页面不应报错：\n${context.pageErrors.join('\n')}`);
}

const SCENARIOS = {
  recent: scenarioRecentFolders,
  favorites: scenarioFavoritesAndRecentPlayed,
  favoritequeue: scenarioFavoritePlaybackModes,
  sorting: scenarioSortingAndManualOrder,
  media: scenarioMediaKeysAndDesktopCommands,
  shortcuts: scenarioShortcutRecording,
  tray: scenarioTrayAndWindowPersistence,
  videoclick: scenarioVideoClick,
  startup: scenarioDeferredStartupWork,
};

async function main() {
  checkEnvironment();
  const requested = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
  for (const name of requested) assert.ok(SCENARIOS[name], `未知场景：${name}；可选：${Object.keys(SCENARIOS).join(', ')}`);
  const names = requested.length ? requested : Object.keys(SCENARIOS);
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'suibo-v11-e2e-'));
  fs.mkdirSync(path.join(__dirname, 'screenshots'), { recursive: true });
  let failed = false;
  for (const name of names) {
    currentName = name;
    const startedAt = Date.now();
    try {
      await SCENARIOS[name](tempRoot);
      results.push({ name, ok: true, ms: Date.now() - startedAt });
      console.log(`PASS  ${name} (${Date.now() - startedAt}ms)`);
    } catch (error) {
      failed = true;
      results.push({ name, ok: false, ms: Date.now() - startedAt });
      console.error(`FAIL  ${name}\n${error && error.stack ? error.stack : error}`);
      if (active) {
        const stderr = active.stderr();
        if (stderr) console.error(`渲染进程 stderr（末尾）：\n${stderr.slice(-4000)}`);
        if (active.pageErrors.length) console.error(`页面未捕获错误：\n${active.pageErrors.join('\n')}`);
      }
      if (requested.length > 1) await closeApp(active);
    } finally {
      await closeApp(active);
    }
  }
  try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch { /* Windows may briefly retain a file after app exit. */ }
  console.log(`\n随播 1.1 E2E：${results.filter((item) => item.ok).length}/${results.length} 个场景通过`);
  process.exitCode = failed ? 1 : 0;
}

main().catch(async (error) => {
  console.error(`E2E 运行器错误（${currentName}）：\n${error && error.stack ? error.stack : error}`);
  await closeApp(active);
  process.exitCode = 1;
});
