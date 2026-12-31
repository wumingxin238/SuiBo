/* eslint-disable no-console */
/**
 * 随播 1.3.2 · 最近播放刷新边界回归
 * 运行：npm run test:e2e:v132
 *
 * - 自动换曲期间「最近」保持播放开始时的快照，不能边播边重排。
 * - 离开后重新进入、再点一次当前「最近」标签，或点击刷新按钮，必须按最新
 *   播放历史重建快照：刚播的置顶，整张列表仍是最近播放优先。
 * - 重建不打断/重启当前播放；顺序模式按新快照走完整张列表。
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const LIBRARY = path.join(__dirname, 'fixtures', 'library');
const PACKAGED_EXE = process.env.SUIBO_E2E_PACKAGED_EXE
  ? path.resolve(process.env.SUIBO_E2E_PACKAGED_EXE) : null;
const EXE = PACKAGED_EXE || path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const SHOT_SUFFIX = process.env.SUIBO_E2E_SHOT_SUFFIX || '';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function launch(userData) {
  fs.mkdirSync(userData, { recursive: true });
  const env = {
    ...process.env,
    SUIBO_USER_DATA_DIR: userData,
    SUIBO_DISABLE_GPU: '1',
    SUIBO_DOUBLE_CLICK_MS: '240',
    SUIBO_TEST_MODE: '1'
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    executablePath: EXE,
    args: [...(PACKAGED_EXE ? [] : [ROOT]), `--folder=${LIBRARY}`],
    env,
    timeout: 30000
  });
  const page = await app.firstWindow({ timeout: 30000 });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error && error.stack ? error.stack : error)));
  await page.waitForLoadState('domcontentloaded');
  return { app, page, pageErrors };
}

async function close(ctx) {
  if (!ctx) return;
  try {
    await Promise.race([ctx.app.close(), delay(5000).then(() => { throw new Error('close timeout'); })]);
  } catch {
    try { ctx.app.process().kill(); } catch { /* already closed */ }
  }
}

async function waitFor(ctx, predicate, message, arg, timeout = 10000) {
  const until = Date.now() + timeout;
  let last;
  while (Date.now() < until) {
    try {
      last = await ctx.page.evaluate(predicate, arg);
      if (last) return last;
    } catch (error) {
      if (!/Execution context was destroyed|Target closed/i.test(String(error))) throw error;
    }
    await delay(25);
  }
  let pageState = null;
  try { pageState = await status(ctx); } catch { /* page may be closing */ }
  throw new Error(`等待超时：${message}；最后值=${JSON.stringify(last)}；页面=${JSON.stringify(pageState)}`);
}

async function status(ctx) {
  return ctx.page.evaluate(() => {
    const $ = (selector) => document.querySelector(selector);
    const media = $('#media');
    const sortRow = $('.sort-row');
    return {
      title: ($('#currentTitle')?.textContent || '').trim(),
      state: $('#playerSurface')?.dataset.mediaState || '',
      source: $('#playerSurface')?.dataset.queueSource || '',
      paused: media?.paused,
      currentTime: media?.currentTime || 0,
      rate: media?.playbackRate || 0,
      mode: $('#modeBtn')?.dataset.mode || '',
      queuePos: ($('#queuePos')?.textContent || '').trim(),
      rows: Array.from(document.querySelectorAll('#playlist .track-row')).map((row) => ({
        id: row.dataset.id,
        title: (row.querySelector('.track-title')?.textContent || '').trim()
      })),
      filter: $('.filter-tab.is-active')?.dataset.filter || '',
      sortHidden: sortRow?.hidden === true && getComputedStyle(sortRow).display === 'none',
      refreshLabel: $('#refreshBtn')?.getAttribute('aria-label') || '',
      rescanLabel: ($('#rescanBtn span')?.textContent || '').trim(),
      toasts: Array.from(document.querySelectorAll('.toast')).map((toast) => (toast.textContent || '').trim()),
      settings: JSON.parse(localStorage.getItem('suibo.settings.v1') || '{}')
    };
  });
}

async function rowClick(ctx, title) {
  const index = await ctx.page.evaluate((name) => Array.from(document.querySelectorAll('#playlist .track-row'))
    .findIndex((row) => (row.querySelector('.track-title')?.textContent || '').trim() === name), title);
  assert.ok(index >= 0, `找不到列表项 ${title}`);
  await ctx.page.locator('#playlist .track-row').nth(index).locator('.track-card').click();
}

async function setMode(ctx, expected) {
  const modes = ['all', 'one', 'shuffle', 'off'];
  for (let step = 0; step < 4; step += 1) {
    if ((await status(ctx)).mode === expected) return;
    const before = (await status(ctx)).mode;
    const next = modes[(modes.indexOf(before) + 1) % modes.length];
    await ctx.page.locator('#modeBtn').click();
    await waitFor(ctx, (mode) => document.querySelector('#modeBtn')?.dataset.mode === mode, `模式 ${before} → ${next}`, next);
  }
  assert.equal((await status(ctx)).mode, expected);
}

async function waitPlaying(ctx, title, timeout = 5000) {
  return waitFor(ctx, (name) => {
    const surface = document.querySelector('#playerSurface');
    return (document.querySelector('#currentTitle')?.textContent || '').trim() === name
      && surface?.dataset.mediaState === 'playing';
  }, `实际播放 ${title}`, title, timeout);
}

const titles = (s) => s.rows.map((row) => row.title);
const historyTitles = (s) => s.settings.recentPlayed.map((record) => record.title);

async function shot(ctx, name) {
  await ctx.page.screenshot({ path: path.join(__dirname, 'screenshots', `${name}${SHOT_SUFFIX}.png`) });
}

async function main() {
  assert.ok(fs.existsSync(EXE), `缺少 ${EXE}`);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'suibo-v132-e2e-'));
  let ctx;
  try {
    ctx = await launch(path.join(root, 'recent-refresh-boundary'));
    await waitPlaying(ctx, '01-晨光');
    await ctx.page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '暂停01');
    await ctx.page.locator('#settingsBtn').click();
    await ctx.page.locator('#rateOptions [data-rate="2"]').click();
    assert.equal((await status(ctx)).rate, 2);
    await ctx.page.locator('#settingsCloseBtn').click();

    // Populate a known history: newest → oldest = 04, 03, 02, 01.
    for (const title of ['02-暮色', '03-海岸', '04-微风']) {
      await rowClick(ctx, title);
      await waitPlaying(ctx, title);
      await ctx.page.locator('#playBtn').click();
      await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', `暂停 ${title}`);
    }
    let s = await status(ctx);
    assert.deepEqual(historyTitles(s), ['04-微风', '03-海岸', '02-暮色', '01-晨光']);

    // Folder sorting is for folders only. Recent must still open newest-first.
    await ctx.page.locator('#sortSelect').selectOption('title');
    assert.equal((await status(ctx)).settings.sortKey, 'title');
    await ctx.page.locator('.filter-tab[data-filter="recent"]').click();
    const orderA = ['04-微风', '03-海岸', '02-暮色', '01-晨光'];
    await waitFor(ctx, (order) => JSON.stringify(Array.from(document.querySelectorAll('#playlist .track-row .track-title')).map((el) => el.textContent.trim())) === JSON.stringify(order), '进入最近按播放历史置顶', orderA);
    s = await status(ctx);
    assert.equal(s.source, 'recent');
    assert.ok(s.sortHidden, '最近按时间优先，不显示与之冲突的文件夹排序控件');
    assert.equal(s.refreshLabel, '按最近播放刷新顺序');
    assert.equal(s.rescanLabel, '刷新顺序');
    assert.deepEqual(titles(s), orderA);
    console.log('  ✓ 进入最近：不受文件夹排序影响，最新播放排最前');

    // While the snapshot is active, history updates immediately but rows/queue stay put.
    await rowClick(ctx, '02-暮色');
    await waitPlaying(ctx, '02-暮色');
    assert.equal((await status(ctx)).queuePos, '3 / 4');
    await waitPlaying(ctx, '01-晨光', 5000);
    await ctx.page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '暂停自动切到的01');
    s = await status(ctx);
    assert.equal(s.title, '01-晨光');
    assert.equal(s.queuePos, '4 / 4');
    assert.deepEqual(titles(s), orderA, '自动换曲后仍显示本次快照的原顺序');
    assert.deepEqual(historyTitles(s), ['01-晨光', '02-暮色', '04-微风', '03-海岸'], '历史本身始终实时置顶');
    await shot(ctx, 'v132-recent-stable-during-playback');
    console.log('  ✓ 播放中：历史实时置顶，当前快照的行顺序与队列位置不动');

    // Leave and return: rebuild from the latest history. Playback must continue
    // from the same paused position, only its queue position is re-anchored.
    const timeBefore = s.currentTime;
    await ctx.page.locator('.filter-tab[data-filter="audio"]').click();
    await waitFor(ctx, () => document.querySelector('.filter-tab.is-active')?.dataset.filter === 'audio', '切到音乐');
    await ctx.page.locator('.filter-tab[data-filter="recent"]').click();
    const orderB = ['01-晨光', '02-暮色', '04-微风', '03-海岸'];
    await waitFor(ctx, (order) => JSON.stringify(Array.from(document.querySelectorAll('#playlist .track-row .track-title')).map((el) => el.textContent.trim())) === JSON.stringify(order), '重进最近后按最新历史重排', orderB);
    s = await status(ctx);
    assert.equal(s.source, 'recent');
    assert.equal(s.title, '01-晨光');
    assert.equal(s.paused, true);
    assert.ok(s.currentTime >= timeBefore - 0.02, '重进最近不应重置正在播放/暂停的媒体');
    assert.equal(s.queuePos, '1 / 4', '当前01在新快照中升到首位');
    assert.deepEqual(titles(s), orderB);
    assert.deepEqual(historyTitles(s), orderB);
    assert.ok(s.sortHidden, '最近视图仍不显示文件夹排序');
    await shot(ctx, 'v132-recent-reentered-latest-first');
    console.log('  ✓ 离开再进入：加载最新历史，刚播的01置顶，当前播放不重启');

    // The rebuilt queue is walked as a whole in sequential mode.
    await setMode(ctx, 'off');
    await ctx.page.locator('#playBtn').click();
    const tail = [];
    for (const title of orderB.slice(1)) {
      await waitPlaying(ctx, title, 5000);
      tail.push(title);
      assert.deepEqual(titles(await status(ctx)), orderB, '顺序模式继续时列表仍保持新快照顺序');
    }
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'ended', '重排后的顺序队列播完', null, 5000);
    assert.deepEqual(tail, ['02-暮色', '04-微风', '03-海岸']);
    s = await status(ctx);
    assert.equal(s.title, '03-海岸');
    assert.equal(s.queuePos, '4 / 4');
    assert.deepEqual(titles(s), orderB, '播完最后一项前，快照仍稳定');
    assert.deepEqual(historyTitles(s), ['03-海岸', '04-微风', '02-暮色', '01-晨光']);
    await shot(ctx, 'v132-recent-sequential-finished');
    console.log('  ✓ 重新进入后的顺序播放：01 → 02 → 04 → 03 → 结束，走完整张新快照');

    // Clicking the already-active Recent tab is an explicit refresh while staying here.
    await ctx.page.locator('.filter-tab[data-filter="recent"]').click();
    const orderC = ['03-海岸', '04-微风', '02-暮色', '01-晨光'];
    await waitFor(ctx, (order) => JSON.stringify(Array.from(document.querySelectorAll('#playlist .track-row .track-title')).map((el) => el.textContent.trim())) === JSON.stringify(order), '再点最近标签刷新置顶', orderC);
    s = await status(ctx);
    assert.deepEqual(titles(s), orderC);
    assert.equal(s.queuePos, '1 / 4');
    assert.ok(s.toasts.some((toast) => toast.includes('已按最近播放刷新顺序')));
    await shot(ctx, 'v132-recent-reread-latest-first');
    console.log('  ✓ 再点一次「最近」：立即按最新历史重建，刚播完的03置顶');

    // Refresh icon also reloads Recent (not just the old snapshot) while playback runs.
    await setMode(ctx, 'all');
    await rowClick(ctx, '03-海岸');
    await waitPlaying(ctx, '03-海岸');
    await waitPlaying(ctx, '04-微风', 5000);
    assert.deepEqual(titles(await status(ctx)), orderC, '刷新按钮点击前仍保持原来的快照');
    await ctx.page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '暂停04');
    const beforeButton = await status(ctx);
    assert.deepEqual(historyTitles(beforeButton), ['04-微风', '03-海岸', '02-暮色', '01-晨光']);
    await ctx.page.locator('#refreshBtn').click();
    const orderD = ['04-微风', '03-海岸', '02-暮色', '01-晨光'];
    await waitFor(ctx, (order) => JSON.stringify(Array.from(document.querySelectorAll('#playlist .track-row .track-title')).map((el) => el.textContent.trim())) === JSON.stringify(order), '刷新图标重建最近快照', orderD);
    s = await status(ctx);
    assert.equal(s.title, '04-微风');
    assert.equal(s.paused, true);
    assert.ok(s.currentTime >= beforeButton.currentTime - 0.02, '刷新快照不重置媒体');
    assert.equal(s.queuePos, '1 / 4');
    assert.deepEqual(titles(s), orderD);
    assert.ok(s.toasts.some((toast) => toast.includes('已按最近播放刷新顺序')));
    await shot(ctx, 'v132-recent-refresh-button');
    console.log('  ✓ 最近页刷新图标：保持当前播放不重启，按最新历史重建并把刚播的04置顶');

    assert.deepEqual(ctx.pageErrors, [], '最近刷新边界场景不应有页面异常');
    console.log('\n随播 1.3.2 最近播放刷新边界 E2E：全部通过');
  } finally {
    await close(ctx);
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows 可能短暂占用临时目录 */ }
  }
}

main().catch((error) => { console.error(error && error.stack ? error.stack : error); process.exitCode = 1; });
