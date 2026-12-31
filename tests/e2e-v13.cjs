/* eslint-disable no-console */
/**
 * 随播 1.3 · 桌面交互验收
 * 运行：npm run test:e2e:v13
 * 覆盖：视频单击延迟、双击全屏、倍速持久化和实际播放；
 *       最近播放独立队列、跨文件夹播放、逐条移除、确认清空及重启持久化。
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const FIXTURES = path.join(__dirname, 'fixtures');
const LIBRARY = path.join(FIXTURES, 'library');
const SINGLE = path.join(FIXTURES, 'single');
const EXE = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function launch(userData, { doubleClickMs = '240', extraArgs = [], testMode = true, folder = LIBRARY } = {}) {
  fs.mkdirSync(userData, { recursive: true });
  const env = { ...process.env, SUIBO_USER_DATA_DIR: userData, SUIBO_DISABLE_GPU: '1', SUIBO_DOUBLE_CLICK_MS: doubleClickMs };
  delete env.ELECTRON_RUN_AS_NODE;
  if (testMode) env.SUIBO_TEST_MODE = '1';
  else delete env.SUIBO_TEST_MODE;
  const folderArgs = folder ? [`--folder=${folder}`] : [];
  const app = await electron.launch({ executablePath: EXE, args: [ROOT, ...folderArgs, ...extraArgs], env, timeout: 30000 });
  const page = await app.firstWindow({ timeout: 30000 });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error && error.stack ? error.stack : error)));
  await page.waitForLoadState('domcontentloaded');
  return { app, page, pageErrors };
}

async function close(ctx) {
  if (!ctx) return;
  try { await Promise.race([ctx.app.close(), delay(5000).then(() => { throw new Error('close timeout'); })]); }
  catch { try { ctx.app.process().kill(); } catch { /* already closed */ } }
}

async function waitFor(ctx, predicate, message, arg, timeout = 12000) {
  const until = Date.now() + timeout;
  let last;
  while (Date.now() < until) {
    try {
      last = await ctx.page.evaluate(predicate, arg);
      if (last) return last;
    } catch (error) {
      if (!/Execution context was destroyed|Target closed/i.test(String(error))) throw error;
    }
    await delay(35);
  }
  let pageState = null;
  try { pageState = await status(ctx); } catch { /* 页面可能已关闭 */ }
  throw new Error(`等待超时：${message}；最后值=${JSON.stringify(last)}；页面=${JSON.stringify(pageState)}`);
}

async function status(ctx) {
  return ctx.page.evaluate(() => {
    const $ = (selector) => document.querySelector(selector);
    const media = $('#media');
    return {
      title: ($('#currentTitle')?.textContent || '').trim(),
      folder: ($('#folderName')?.textContent || '').trim(),
      state: $('#playerSurface')?.dataset.mediaState || '',
      source: $('#playerSurface')?.dataset.queueSource || '',
      currentId: $('#playerSurface')?.dataset.currentId || '',
      paused: media?.paused,
      currentTime: media?.currentTime || 0,
      rate: media?.playbackRate || 0,
      pitch: media?.preservesPitch,
      mode: $('#modeBtn')?.dataset.mode || '',
      queuePos: ($('#queuePos')?.textContent || '').trim(),
      rows: Array.from(document.querySelectorAll('#playlist .track-row')).map((row) => ({
        id: row.dataset.id,
        title: (row.querySelector('.track-title')?.textContent || '').trim(),
        remove: Boolean(row.querySelector('.track-action[data-action="remove-recent-played"]')),
      })),
      filter: $('.filter-tab.is-active')?.dataset.filter || '',
      counts: {
        all: ($('#filterCountAll')?.textContent || '').trim(),
        recent: ($('#filterCountRecent')?.textContent || '').trim(),
        favorites: ($('#filterCountFavorites')?.textContent || '').trim(),
      },
      settings: JSON.parse(localStorage.getItem('suibo.settings.v1') || '{}'),
      settingsHidden: $('#settingsOverlay')?.hidden ?? null,
      confirmHidden: $('#confirmOverlay')?.hidden ?? null,
      rateOptions: Array.from(document.querySelectorAll('#rateOptions .rate-option')).map((b) => ({ rate: b.dataset.rate, pressed: b.getAttribute('aria-checked') })),
      clearDisabled: $('#clearRecentPlayedBtn')?.disabled ?? null,
      rateLabel: $('#rateBtn')?.getAttribute('aria-label') || '',
      saveStatus: ($('#settingsSaveState')?.textContent || '').trim(),
    };
  });
}

async function rowClick(ctx, title, selector = '.track-card') {
  const index = await ctx.page.evaluate(({ title, selector }) => Array.from(document.querySelectorAll('#playlist .track-row'))
    .findIndex((row) => (row.querySelector('.track-title')?.textContent || '').trim() === title && (!selector || row.querySelector(selector))), { title, selector });
  assert.ok(index >= 0, `找不到列表项 ${title}`);
  await ctx.page.locator('#playlist .track-row').nth(index).locator(selector).click();
}

async function main() {
  for (const required of [EXE, LIBRARY, SINGLE]) assert.ok(fs.existsSync(required), `缺少 ${required}`);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'suibo-v13-e2e-'));
  let ctx;
  try {
    // ---------- 播放手势 · 倍速 ----------
    let userData = path.join(root, 'gestures');
    ctx = await launch(userData);
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '01-晨光', '首项自动播放');
    let s = await status(ctx);
    assert.equal(s.rate, 1);
    const media = ctx.page.locator('#media');
    const box = await media.boundingBox();
    assert.ok(box && box.width > 200 && box.height > 100, '视频画面应有可点击尺寸');
    const point = { x: box.width * 0.45, y: box.height * 0.3 };
    const started = Date.now();
    await media.click({ position: point });
    assert.ok(Date.now() - started < 220, '测试单击动作本身应很快，等待由应用完成');
    assert.equal((await status(ctx)).state, 'playing', '单击后应在双击间隔内保持播放');
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '单击等待后暂停');
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 180 && elapsed < 1600, `单击延迟应接近测试间隔240ms；实际${elapsed}ms`);
    await media.click({ position: point });
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '再次单击恢复');
    await delay(320);
    assert.equal((await status(ctx)).state, 'playing', '恢复后不应再被旧定时器暂停');

    const windowFullscreen = async () => ctx.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen());
    assert.equal(await windowFullscreen(), false, '初始不是全屏');
    await media.dblclick({ position: point, delay: 55 });
    for (let i = 0; i < 100 && !(await windowFullscreen()); i += 1) await delay(40);
    assert.equal(await windowFullscreen(), true, '双击应进入全屏');
    s = await status(ctx);
    assert.equal(s.state, 'playing', '进入全屏时双击不应暂停');
    assert.equal(s.paused, false);
    const before = s.currentTime;
    await delay(550);
    s = await status(ctx);
    assert.ok(s.currentTime > before + 0.15, '全屏后播放应继续推进');
    assert.equal(s.state, 'playing');
    await media.dblclick({ position: point, delay: 55 });
    for (let i = 0; i < 100 && (await windowFullscreen()); i += 1) await delay(40);
    assert.equal(await windowFullscreen(), false, '再次双击应退出全屏');
    s = await status(ctx);
    assert.equal(s.state, 'playing', '退出全屏后仍在播放');
    assert.ok(s.currentTime > before + 0.5, '退出全屏后进度未归零');
    console.log('  ✓ 单击延迟暂停 / 恢复；双击进出全屏且不打断播放');

    await ctx.page.locator('#settingsBtn').click();
    await ctx.page.locator('#rateOptions [data-rate="1.5"]').click();
    s = await status(ctx);
    assert.equal(s.rate, 1.5, '设置面板点击1.5×应应用到媒体元素');
    assert.equal(s.pitch, true, '倍速应保持音调');
    assert.equal(s.settings.playbackRate, 1.5, '倍速应保存');
    assert.match(s.rateLabel, /1\.5/);
    assert.equal(s.settingsHidden, false, '选择倍速不应意外关闭设置');
    await ctx.page.locator('#settingsCloseBtn').click();
    assert.equal((await status(ctx)).rate, 1.5);
    await ctx.page.locator('#rateBtn').click();
    assert.equal((await status(ctx)).rate, 2, '倍速按钮应循环到下一档2×');
    await ctx.page.keyboard.press('Shift+Comma');
    assert.equal((await status(ctx)).rate, 1.5, 'Shift+, 应回退一档');
    // 测试素材很短，先回到片头再观察实际播放推进。
    await ctx.page.evaluate(() => { document.querySelector('#media').currentTime = 0; });
    await delay(600);
    s = await status(ctx);
    assert.ok(['playing', 'buffering'].includes(s.state), '调整倍速后应继续播放');
    assert.ok(s.rate === 1.5, '切换倍速按钮不应重置倍速');
    assert.ok(s.currentTime > 0.25, `1.5× 播放进度应持续推进，实际 ${s.currentTime}`);
    await ctx.page.locator('#settingsBtn').click();
    await ctx.page.locator('#rateOptions [data-rate="0.75"]').click();
    assert.equal((await status(ctx)).rate, 0.75);
    await ctx.page.locator('#settingsCloseBtn').click();
    await close(ctx);
    ctx = await launch(userData, { folder: null });
    await waitFor(ctx, () => (document.querySelector('#folderName')?.textContent || '').trim() === 'library' && document.querySelector('#media').playbackRate === 0.75, '重启后恢复上次文件夹和倍速');
    s = await status(ctx);
    assert.equal(s.rate, 0.75, '重启后应恢复上次所选倍速');
    assert.equal(s.settings.playbackRate, 0.75);
    assert.equal(s.rateOptions.find((item) => item.rate === '0.75')?.pressed, 'true');
    assert.deepEqual(ctx.pageErrors, [], '手势/倍速场景不应有页面异常');
    await close(ctx); ctx = null;
    console.log('  ✓ 倍速设置面板 / 按钮 / 快捷键 / 重启恢复 / 保持音调');

    // ---------- 最近播放独立队列 · 删除 · 清空 ----------
    userData = path.join(root, 'recent-queue');
    ctx = await launch(userData);
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '01-晨光', '自动播放01并记录');
    await ctx.page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '暂停01');
    s = await status(ctx);
    assert.deepEqual(s.rows.map((row) => row.title), ['01-晨光', '02-暮色', '03-海岸', '04-微风']);
    assert.equal(s.counts.recent, '1');
    await rowClick(ctx, '02-暮色');
    await waitFor(ctx, () => (document.querySelector('#currentTitle')?.textContent || '').trim() === '02-暮色' && document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '播02');
    await ctx.page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '暂停02');
    await rowClick(ctx, '03-海岸');
    await waitFor(ctx, () => (document.querySelector('#currentTitle')?.textContent || '').trim() === '03-海岸' && document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '播03');
    await ctx.page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '暂停03');
    s = await status(ctx);
    assert.equal(s.source, 'folder');
    assert.equal(s.counts.recent, '3');
    assert.deepEqual(s.settings.recentPlayed.map((x) => x.title), ['03-海岸', '02-暮色', '01-晨光']);

    // Change to another physical folder; playing an item from recent must not load its original folder.
    await ctx.app.evaluate(({ dialog }, chosen) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] }); }, SINGLE);
    await ctx.page.locator('#changeFolderBtn').click();
    await waitFor(ctx, () => (document.querySelector('#folderName')?.textContent || '').trim() === 'single' && (document.querySelector('#currentTitle')?.textContent || '').trim() === '单曲循环' && document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '切换到单曲循环文件夹并播放');
    await ctx.page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '暂停单曲循环');
    assert.equal((await status(ctx)).counts.recent, '4');
    await ctx.page.locator('.filter-tab[data-filter="recent"]').click();
    await waitFor(ctx, () => document.querySelector('.filter-tab.is-active')?.dataset.filter === 'recent' && document.querySelectorAll('#playlist .track-row').length === 4, '最近列表4项');
    s = await status(ctx);
    assert.deepEqual(s.rows.map((row) => row.title), ['单曲循环', '03-海岸', '02-暮色', '01-晨光']);
    assert.ok(s.rows.every((row) => row.remove), '每条最近记录都应有独立移除按钮');
    assert.equal(s.clearDisabled, false, '清空按钮应可用');
    await rowClick(ctx, '02-暮色');
    await waitFor(ctx, () => (document.querySelector('#currentTitle')?.textContent || '').trim() === '02-暮色' && document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '从最近队列播02');
    s = await status(ctx);
    assert.equal(s.source, 'recent', '从最近页播放应切到最近独立队列');
    assert.equal(s.folder, 'single', '不应离开当前浏览的文件夹或加载原文件夹');
    assert.equal(s.queuePos, '3 / 4', '播放不应重排已经开始的最近队列');
    assert.equal(s.filter, 'recent');
    assert.deepEqual(s.settings.recentPlayed.map((x) => x.title), ['02-暮色', '单曲循环', '03-海岸', '01-晨光'], '播放中的记录实时置顶且不重复');
    assert.deepEqual(s.rows.map((row) => row.title), ['单曲循环', '03-海岸', '02-暮色', '01-晨光'], '历史置顶不应移动播放队列及列表行的位置');
    await ctx.page.locator('#nextBtn').click();
    await waitFor(ctx, () => (document.querySelector('#currentTitle')?.textContent || '').trim() === '01-晨光' && document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '最近队列下一首按启动时的快照继续');
    s = await status(ctx);
    assert.equal(s.source, 'recent', '切歌后仍应保持最近队列来源');
    assert.equal(s.folder, 'single', '虚拟队列不替换当前文件夹');
    assert.equal(s.queuePos, '4 / 4');
    await ctx.page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '暂停01');
    assert.deepEqual((await status(ctx)).settings.recentPlayed.map((x) => x.title), ['01-晨光', '02-暮色', '单曲循环', '03-海岸']);
    await rowClick(ctx, '03-海岸');
    await waitFor(ctx, () => (document.querySelector('#currentTitle')?.textContent || '').trim() === '03-海岸' && document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '最近队列跳播03');
    await ctx.page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '暂停03');
    s = await status(ctx);
    assert.equal(s.source, 'recent');
    assert.equal(s.folder, 'single');
    assert.deepEqual(s.rows.map((row) => row.title), ['单曲循环', '03-海岸', '02-暮色', '01-晨光']);
    assert.equal(s.queuePos, '2 / 4');
    assert.deepEqual(s.settings.recentPlayed.map((x) => x.title), ['03-海岸', '01-晨光', '02-暮色', '单曲循环']);
    assert.equal(s.counts.favorites, '0', '最近播放不应污染收藏');
    await ctx.page.screenshot({ path: path.join(__dirname, 'screenshots', 'v131-desktop-recent-independent.png') });
    console.log('  ✓ 最近播放独立队列 / 跨文件夹 / 稳定快照不移位 / 下一首不回到原文件夹');

    // Remove a non-playing entry only.
    await rowClick(ctx, '02-暮色', '.track-action[data-action="remove-recent-played"]');
    await waitFor(ctx, () => document.querySelectorAll('#playlist .track-row').length === 3, '移除02后列表3项');
    s = await status(ctx);
    assert.deepEqual(s.rows.map((row) => row.title), ['单曲循环', '03-海岸', '01-晨光'], '删除其他项后保留原队列位置');
    assert.equal(s.title, '03-海岸', '删除其他记录不应打断当前');
    assert.equal(s.state, 'paused');
    assert.equal(s.queuePos, '2 / 3');
    assert.deepEqual(s.settings.recentPlayed.map((x) => x.title), ['03-海岸', '01-晨光', '单曲循环']);
    assert.equal(s.counts.recent, '3');
    await ctx.page.screenshot({ path: path.join(__dirname, 'screenshots', 'v131-desktop-recent-removed.png') });
    // Remove current playing entry: current stays anchored until a later play takes over.
    await rowClick(ctx, '03-海岸', '.track-action[data-action="remove-recent-played"]');
    await waitFor(ctx, () => document.querySelectorAll('#playlist .track-row').length === 2, '移除当前记录后列表2项');
    s = await status(ctx);
    assert.equal(s.title, '03-海岸', '移除正在显示的记录应锚定当前曲目');
    assert.equal(s.source, 'recent');
    assert.deepEqual(s.rows.map((row) => row.title), ['单曲循环', '01-晨光']);
    assert.deepEqual(s.settings.recentPlayed.map((x) => x.title), ['01-晨光', '单曲循环']);
    await ctx.page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '继续播放已移除历史的当前曲目');
    await waitFor(ctx, () => (document.querySelector('#queuePos')?.textContent || '').trim() === '1 / 3', '当前被删后锚定队首，其余快照成员保留');
    // Closing and reopening persists the removals and selection.
    await close(ctx); ctx = null;
    ctx = await launch(userData, { folder: null });
    await waitFor(ctx, () => (document.querySelector('#folderName')?.textContent || '').trim() === 'single' && document.querySelector('#filterCountRecent')?.textContent?.trim() === '2', '重启恢复最近记录数量');
    s = await status(ctx);
    assert.equal(s.filter, 'all', '重启后默认显示当前文件夹全部媒体');
    assert.deepEqual(s.rows.map((row) => row.title), ['单曲循环']);
    await ctx.page.locator('.filter-tab[data-filter="recent"]').click();
    await waitFor(ctx, () => document.querySelector('.filter-tab.is-active')?.dataset.filter === 'recent' && document.querySelectorAll('#playlist .track-row').length === 2, '重启后最近筛选仅剩保留的记录');
    s = await status(ctx);
    assert.deepEqual(s.rows.map((row) => row.title), ['01-晨光', '单曲循环'], '重开查看历史时按当前排序规则展示已保留的记录');
    assert.deepEqual(s.settings.recentPlayed.map((x) => x.title), ['01-晨光', '单曲循环']);
    assert.equal(s.counts.recent, '2');

    // Clearing requires confirmation; cancel keeps everything.
    await ctx.page.locator('#clearRecentPlayedBtn').click();
    await waitFor(ctx, () => document.querySelector('#confirmOverlay')?.hidden === false, '清空确认框打开');
    assert.equal((await status(ctx)).settings.recentPlayed.length, 2, '仅打开确认框不应清空');
    await ctx.page.locator('#confirmCancelBtn').click();
    await waitFor(ctx, () => document.querySelector('#confirmOverlay')?.hidden === true, '取消关闭确认框');
    assert.equal((await status(ctx)).settings.recentPlayed.length, 2, '取消不应清空');
    await ctx.page.locator('#clearRecentPlayedBtn').click();
    await waitFor(ctx, () => document.querySelector('#confirmOverlay')?.hidden === false, '再次打开清空确认');
    await ctx.page.locator('#confirmAcceptBtn').click();
    await waitFor(ctx, () => document.querySelector('#confirmOverlay')?.hidden === true && document.querySelector('#filterCountRecent')?.textContent?.trim() === '0', '确认后最近清空');
    s = await status(ctx);
    assert.deepEqual(s.settings.recentPlayed, []);
    assert.equal(s.rows.length, 0, '清空后最近视图为空');
    // Original folder contents and favorites remain untouched.
    await ctx.page.locator('.filter-tab[data-filter="all"]').click();
    s = await status(ctx);
    assert.deepEqual(s.rows.map((row) => row.title), ['单曲循环'], '清空历史不应删除文件或改变文件夹');
    await close(ctx); ctx = null;
    ctx = await launch(userData, { folder: null });
    await waitFor(ctx, () => (document.querySelector('#folderName')?.textContent || '').trim() === 'single' && document.querySelector('#filterCountRecent')?.textContent?.trim() === '0', '重启后清空状态保留');
    s = await status(ctx);
    assert.deepEqual(s.settings.recentPlayed, [], '清空结果应持久化');
    assert.equal(s.rows.length, 1);
    assert.deepEqual(ctx.pageErrors, [], '最近播放场景不应有页面异常');
    await close(ctx); ctx = null;
    console.log('  ✓ 逐条移除 / 当前曲目锚定 / 取消保留 / 确认清空 / 不删文件 / 重启持久化');
    console.log('\n随播 1.3 桌面 E2E：全部通过');
  } finally {
    await close(ctx);
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows 可能短暂占用临时目录 */ }
  }
}

main().catch((error) => { console.error(error && error.stack ? error.stack : error); process.exitCode = 1; });
