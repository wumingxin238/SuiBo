/* eslint-disable no-console */
/**
 * 随播 1.3.1 · 最近队列稳定快照回归
 * 运行：npm run test:e2e:v131
 * 从最近列表的非首项开始播放，分别验证顺序、列表循环、单曲循环和随机模式
 * 不会因每次记录播放历史而被重排。使用真实的短视频素材自动走到媒体 ended。
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const LIBRARY = path.join(__dirname, 'fixtures', 'library');
// Optional: point at an installed/packaged 随播.exe to run the same regression
// through the actual ASAR. By default the development Electron runtime is used.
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
  try { await Promise.race([ctx.app.close(), delay(5000).then(() => { throw new Error('close timeout'); })]); }
  catch { try { ctx.app.process().kill(); } catch { /* already closed */ } }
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

async function main() {
  assert.ok(fs.existsSync(EXE), `缺少 ${EXE}`);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'suibo-v131-e2e-'));
  let ctx;
  try {
    ctx = await launch(path.join(root, 'recent-stable-queue'));
    await waitPlaying(ctx, '01-晨光');
    await ctx.page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '暂停01');
    await ctx.page.locator('#settingsBtn').click();
    await ctx.page.locator('#rateOptions [data-rate="2"]').click();
    assert.equal((await status(ctx)).rate, 2);
    await ctx.page.locator('#settingsCloseBtn').click();

    // Populate the history in a known order. Natural sorting preserves the
    // recency order in which these records are stored.
    for (const title of ['02-暮色', '03-海岸', '04-微风']) {
      await rowClick(ctx, title);
      await waitPlaying(ctx, title);
      await ctx.page.locator('#playBtn').click();
      await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', `暂停 ${title}`);
    }
    let s = await status(ctx);
    assert.deepEqual(s.settings.recentPlayed.map((record) => record.title), ['04-微风', '03-海岸', '02-暮色', '01-晨光']);
    await ctx.page.locator('.filter-tab[data-filter="recent"]').click();
    await waitFor(ctx, () => document.querySelector('.filter-tab.is-active')?.dataset.filter === 'recent'
      && document.querySelectorAll('#playlist .track-row').length === 4, '最近队列4项');
    s = await status(ctx);
    const snapshot = s.rows.map((row) => row.title);
    assert.deepEqual(snapshot, ['04-微风', '03-海岸', '02-暮色', '01-晨光']);
    const start = snapshot[1];
    const startIndex = 1;

    // ---------- 顺序播放：从非首项启动，按原快照走到末尾自然结束 ----------
    await setMode(ctx, 'off');
    await rowClick(ctx, start);
    await waitPlaying(ctx, start);
    s = await status(ctx);
    assert.equal(s.source, 'recent');
    assert.equal(s.queuePos, '2 / 4', '顺序队列应保持启动时的位置');
    assert.deepEqual(s.rows.map((row) => row.title), snapshot, '历史置顶后行顺序不变');
    assert.equal(s.settings.recentPlayed[0].title, start, '历史记录仍实时置顶');
    const sequential = [start];
    for (const title of snapshot.slice(startIndex + 1)) {
      await waitPlaying(ctx, title);
      sequential.push(title);
      s = await status(ctx);
      assert.deepEqual(s.rows.map((row) => row.title), snapshot, `顺序播放到 ${title} 时列表仍保持快照顺序`);
      assert.equal(s.source, 'recent');
      assert.equal(s.mode, 'off');
    }
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'ended', '顺序播完到最后一项应自然结束', null, 6000);
    assert.deepEqual(sequential, snapshot.slice(startIndex), '顺序模式不能回绕或重复前面的曲目');
    await delay(250);
    s = await status(ctx);
    assert.equal(s.title, snapshot[snapshot.length - 1], '结束后停留在最后一项');
    assert.equal(s.queuePos, '4 / 4');
    assert.deepEqual(s.rows.map((row) => row.title), snapshot);
    assert.equal(s.settings.recentPlayed[0].title, snapshot[snapshot.length - 1]);
    await ctx.page.screenshot({ path: path.join(__dirname, 'screenshots', `v131-recent-sequential-ended${SHOT_SUFFIX}.png`) });
    console.log(`  ✓ 顺序播放：${sequential.join(' → ')} → 结束（保持 4 项队列，无两首循环）`);

    // ---------- 列表循环：从同一非首项启动，应走完整快照再回绕 ----------
    await setMode(ctx, 'all');
    await rowClick(ctx, start);
    await waitPlaying(ctx, start);
    s = await status(ctx);
    assert.equal(s.mode, 'all');
    assert.equal(s.queuePos, '2 / 4');
    assert.deepEqual(s.rows.map((row) => row.title), snapshot);
    const expectedLoop = [...snapshot.slice(startIndex), ...snapshot.slice(0, startIndex + 1)];
    const visited = [start];
    for (const title of expectedLoop.slice(1)) {
      await waitPlaying(ctx, title);
      visited.push(title);
    }
    assert.deepEqual(visited, [start, snapshot[2], snapshot[3], snapshot[0], start], '循环一整轮必须经过全部4项再回到起点');
    await ctx.page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '暂停回绕后的起点');
    s = await status(ctx);
    assert.equal(s.title, start);
    assert.equal(s.queuePos, '2 / 4', '回绕后当前项仍在快照的原位置');
    assert.equal(s.rows.length, 4);
    assert.deepEqual(s.rows.map((row) => row.title), snapshot, '自动换曲不应把刚播过的项移到队列最前');
    await ctx.page.screenshot({ path: path.join(__dirname, 'screenshots', `v131-recent-loop-all-wrapped${SHOT_SUFFIX}.png`) });
    console.log(`  ✓ 列表循环：${visited.join(' → ')}（一整轮覆盖全部4项）`);

    // ---------- 单曲循环：重播同一项，不推进队列，不重建列表 ----------
    await setMode(ctx, 'one');
    await ctx.page.locator('#playBtn').click();
    await waitPlaying(ctx, start);
    let previousTime = (await status(ctx)).currentTime;
    let replayed = false;
    const replayDeadline = Date.now() + 4500;
    while (Date.now() < replayDeadline) {
      await delay(30);
      const current = await status(ctx);
      assert.equal(current.title, start, '单曲循环不应切到下一项');
      if (current.currentTime + 0.25 < previousTime && current.state === 'playing') {
        replayed = true;
        break;
      }
      previousTime = current.currentTime;
    }
    assert.equal(replayed, true, '单曲循环应观察到媒体进度重新开始');
    s = await status(ctx);
    assert.equal(s.mode, 'one');
    assert.equal(s.source, 'recent');
    assert.equal(s.title, start);
    assert.equal(s.queuePos, '2 / 4');
    assert.deepEqual(s.rows.map((row) => row.title), snapshot);
    await ctx.page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '暂停单曲循环');
    console.log('  ✓ 单曲循环：重播当前项，队列位置与快照行不变');

    // ---------- 随机模式：仍使用同一快照，当前项为随机顺序锚点 ----------
    await setMode(ctx, 'shuffle');
    s = await status(ctx);
    assert.equal(s.mode, 'shuffle');
    assert.equal(s.queuePos, '1 / 4', '切随机时当前项应成为随机顺序的锚点');
    assert.equal(s.rows.length, 4);
    assert.deepEqual(s.rows.map((row) => row.title), snapshot, '随机只改变遍历顺序，不改变最近快照的成员与行顺序');
    await ctx.page.locator('#nextBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '随机模式下一首');
    s = await status(ctx);
    assert.equal(s.source, 'recent');
    assert.notEqual(s.title, start);
    assert.ok(snapshot.includes(s.title));
    assert.equal(s.rows.length, 4);
    assert.deepEqual(s.rows.map((row) => row.title), snapshot);
    await ctx.page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '暂停随机');
    console.log('  ✓ 随机模式：当前项锚定随机遍历，最近快照保持4项');

    assert.deepEqual(ctx.pageErrors, [], '最近队列稳定快照场景不应有页面异常');
    console.log('\n随播 1.3.1 最近队列稳定快照 E2E：全部通过');
  } finally {
    await close(ctx);
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows 可能短暂占用临时目录 */ }
  }
}

main().catch((error) => { console.error(error && error.stack ? error.stack : error); process.exitCode = 1; });
