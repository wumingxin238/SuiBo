/* eslint-disable no-console */
/**
 * 随播 1.4 · 低延迟手势 / 精简右键 / 安全重命名
 * 运行：npm run test:e2e:v14
 *
 * 默认使用不注入覆盖值的单击窗口，验证成品默认值 220ms。
 * 文件操作测试只改临时目录里的夹具副本，不触碰用户的媒体或旧版本安装。
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const FIXTURE = path.join(__dirname, 'fixtures', 'library');
const PACKAGED_EXE = process.env.SUIBO_E2E_PACKAGED_EXE
  ? path.resolve(process.env.SUIBO_E2E_PACKAGED_EXE) : null;
const EXE = PACKAGED_EXE || path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const SHOT_SUFFIX = process.env.SUIBO_E2E_SHOT_SUFFIX || '';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function launch(userData, folder) {
  fs.mkdirSync(userData, { recursive: true });
  const env = {
    ...process.env,
    SUIBO_USER_DATA_DIR: userData,
    SUIBO_DISABLE_GPU: '1',
    SUIBO_TEST_MODE: '1'
  };
  // These tests exercise the shipped gesture window. Older suites override it.
  delete env.SUIBO_DOUBLE_CLICK_MS;
  delete env.ELECTRON_RUN_AS_NODE;
  // The restart check omits --folder, just like opening the app from its
  // shortcut, so startup must restore the saved folder and last item itself.
  const args = [...(PACKAGED_EXE ? [] : [ROOT])];
  if (folder) args.push(`--folder=${folder}`);
  const app = await electron.launch({
    executablePath: EXE,
    args,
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
    await delay(20);
  }
  let pageState = null;
  try { pageState = await status(ctx); } catch { /* closing */ }
  throw new Error(`等待超时：${message}；最后值=${JSON.stringify(last)}；页面=${JSON.stringify(pageState)}`);
}

async function status(ctx) {
  return ctx.page.evaluate(() => {
    const $ = (selector) => document.querySelector(selector);
    const media = $('#media');
    const active = document.activeElement;
    return {
      title: ($('#currentTitle')?.textContent || '').trim(),
      state: $('#playerSurface')?.dataset.mediaState || '',
      paused: Boolean(media?.paused),
      currentTime: Number(media?.currentTime) || 0,
      duration: Number(media?.duration) || 0,
      rate: Number(media?.playbackRate) || 0,
      muted: Boolean(media?.muted),
      volume: Number(media?.volume) || 0,
      src: media?.currentSrc || '',
      fullscreen: document.body.classList.contains('is-window-fullscreen'),
      menuHidden: $('#trackMenu')?.hidden !== false,
      menuItems: Array.from(document.querySelectorAll('#trackMenu [role="menuitem"]')).map((el) => el.textContent.trim()),
      menuFocused: active?.id || '',
      renameHidden: $('#renameOverlay')?.hidden !== false,
      renameValue: $('#renameInput')?.value || '',
      renameExt: $('#renameExtension')?.textContent || '',
      renameError: ($('#renameError')?.textContent || '').trim(),
      renameAriaInvalid: $('#renameInput')?.getAttribute('aria-invalid') || '',
      renameBusy: $('#renameForm')?.getAttribute('aria-busy') === 'true',
      activeId: active?.id || '',
      activeRow: active?.closest?.('.track-row')?.dataset.id || '',
      activeAction: active?.dataset?.action || '',
      rows: Array.from(document.querySelectorAll('#playlist .track-row')).map((row) => ({
        id: row.dataset.id,
        title: (row.querySelector('.track-title')?.textContent || '').trim(),
        sub: (row.querySelector('.track-sub')?.textContent || '').trim(),
        actions: Array.from(row.querySelectorAll('.track-action')).map((button) => ({
          action: button.dataset.action,
          disabled: button.disabled,
          title: button.title
        }))
      })),
      toasts: Array.from(document.querySelectorAll('.toast')).map((toast) => (toast.textContent || '').trim()),
      settings: JSON.parse(localStorage.getItem('suibo.settings.v1') || '{}')
    };
  });
}

const titles = (s) => s.rows.map((row) => row.title);
const historyTitles = (s) => (s.settings.recentPlayed || []).map((record) => record.title);

async function shot(ctx, name) {
  await ctx.page.screenshot({ path: path.join(__dirname, 'screenshots', `${name}${SHOT_SUFFIX}.png`) });
}

async function row(ctx, title) {
  const index = titles(await status(ctx)).indexOf(title);
  assert.ok(index >= 0, `找不到列表项 ${title}`);
  return ctx.page.locator('#playlist .track-row').nth(index);
}

async function rowClick(ctx, title) {
  await (await row(ctx, title)).locator('.track-card').click();
}

async function rowAction(ctx, title, action) {
  await (await row(ctx, title)).locator(`.track-action[data-action="${action}"]`).click();
}

async function openTrackMenu(ctx, title, rightClick = true) {
  const target = (await row(ctx, title)).locator('.track-card');
  if (rightClick) await target.click({ button: 'right', position: { x: 180, y: 34 } });
  else {
    await target.focus();
    await ctx.page.keyboard.press('Shift+F10');
  }
  await waitFor(ctx, () => document.querySelector('#trackMenu')?.hidden === false, `打开 ${title} 的右键菜单`);
}

async function waitPlaying(ctx, title, timeout = 8000) {
  return waitFor(ctx, (name) => {
    const surface = document.querySelector('#playerSurface');
    return (document.querySelector('#currentTitle')?.textContent || '').trim() === name
      && surface?.dataset.mediaState === 'playing';
  }, `正在播放 ${title}`, title, timeout);
}

async function pause(ctx) {
  if ((await status(ctx)).state === 'paused') return;
  await ctx.page.locator('#playBtn').click();
  await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '暂停');
}

async function gestureScenario(root) {
  const folder = path.join(root, '手势库');
  fs.cpSync(FIXTURE, folder, { recursive: true });
  let ctx;
  try {
    ctx = await launch(path.join(root, 'gesture-profile'), folder);
    const { page } = ctx;
    await waitPlaying(ctx, '01-晨光');
    assert.equal(await page.evaluate(() => window.suibo.getDoubleClickTime()), 220, '默认单击判定窗口应为 220ms');
    const media = page.locator('#media');
    const isPaused = () => page.evaluate(() => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused');

    await page.evaluate(() => {
      window.__suiboClickTiming = { down: 0, paused: 0 };
      document.querySelector('#media').addEventListener('pointerdown', () => {
        window.__suiboClickTiming.down = performance.now();
      }, { capture: true, once: true });
      const surface = document.querySelector('#playerSurface');
      const observer = new MutationObserver(() => {
        if (surface.dataset.mediaState === 'paused') {
          window.__suiboClickTiming.paused = performance.now();
          observer.disconnect();
        }
      });
      observer.observe(surface, { attributes: true, attributeFilter: ['data-media-state'] });
    });
    let start = Date.now();
    await media.click({ position: { x: 760, y: 300 } });
    const clickCost = Date.now() - start;
    await delay(90);
    assert.equal(await isPaused(), false, '单击不能立即暂停，仍须等待双击判定窗口');
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '220ms 后执行单击暂停', null, 2000);
    const afterClick = Date.now() - start;
    const timing = await page.evaluate(() => window.__suiboClickTiming);
    const actualWindowMs = timing.paused - timing.down;
    // Playwright's protocol round-trip is included above, not in this in-page
    // measurement. 170ms guards a lower bound; 380ms leaves CI jitter headroom
    // but would reject the previous ~500ms system default.
    assert.ok(actualWindowMs >= 170 && actualWindowMs < 380,
      `默认单击从按下到暂停应接近220ms（页内实测 ${actualWindowMs.toFixed(1)}ms；进程外含协议开销 ${afterClick}ms，调用 ${clickCost}ms）`);
    await shot(ctx, 'v14-single-click-paused');
    console.log(`  ✓ 默认窗口 220ms：单击暂停生效，页内实测 ${actualWindowMs.toFixed(1)}ms`);

    await media.click({ position: { x: 760, y: 300 } });
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '单击继续', null, 2000);
    assert.equal((await status(ctx)).fullscreen, false);

    // Two clicks within the window are a double-click, never click → pause.
    const before = await status(ctx);
    await media.dblclick({ delay: 55, position: { x: 760, y: 300 } });
    await waitFor(ctx, () => document.body.classList.contains('is-window-fullscreen'), '双击进入全屏');
    await delay(280);
    let s = await status(ctx);
    assert.notEqual(s.state, 'paused', '双击不能留下待执行的单击暂停');
    assert.ok(s.currentTime > before.currentTime, '双击后播放继续前进');
    await media.dblclick({ delay: 55, position: { x: 760, y: 300 } });
    await waitFor(ctx, () => !document.body.classList.contains('is-window-fullscreen'), '再次双击退出全屏');
    await delay(280);
    assert.notEqual((await status(ctx)).state, 'paused', '退出全屏同样不能触发暂停');
    console.log('  ✓ 窗口内第二次点击取消暂停并切全屏；退出全屏也不残留单击');

    // A click waiting for confirmation is superseded by an explicit control.
    await media.click({ position: { x: 760, y: 300 } });
    await delay(55);
    await page.locator('#muteBtn').click();
    await delay(270);
    assert.notEqual((await status(ctx)).state, 'paused', '点击音量按钮必须取消画面待执行的单击');
    await page.locator('#muteBtn').click();
    await media.click({ position: { x: 760, y: 300 } });
    await delay(55);
    await page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'paused', '显式暂停按钮');
    await delay(260);
    assert.equal((await status(ctx)).state, 'paused', '显式暂停后不能被迟到的单击继续');

    // A click followed by a drag is a seek gesture, not click + drag.
    await page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '重新播放手势测试');
    await pause(ctx);
    const slider = page.locator('#seekSlider');
    const box = await slider.boundingBox();
    assert.ok(box, '进度条应可定位');
    const pointer = { x: box.x + box.width * 0.25, y: box.y + box.height / 2 };
    await page.mouse.move(pointer.x, pointer.y);
    await page.mouse.down();
    await page.mouse.move(pointer.x + 70, pointer.y, { steps: 5 });
    await page.mouse.up();
    await delay(280);
    assert.equal((await status(ctx)).state, 'paused', '拖动进度条优先于待执行单击，不切换播放状态');
    assert.ok((await status(ctx)).currentTime > 0.5, '拖动确实改变了位置');
    assert.deepEqual(ctx.pageErrors, [], '手势场景不应有页面异常');
    console.log('  ✓ 按钮与拖拽取消待执行单击，显式控制不被反向覆盖');
  } finally {
    await close(ctx);
  }
}

async function fileScenario(root) {
  const folder = path.join(root, '改名 片库');
  const profile = path.join(root, 'file-profile');
  const original = path.join(folder, '02-暮色.webm');
  const renamed = path.join(folder, '02-黄昏 海边.webm');
  const renamedAgain = path.join(folder, '02-晚风·终章.webm');
  const currentA = path.join(folder, '01-晨光·暂停版.mp4');
  fs.cpSync(FIXTURE, folder, { recursive: true });
  let ctx;
  try {
    ctx = await launch(profile, folder);
    const { page, app } = ctx;
    await waitPlaying(ctx, '01-晨光');
    await pause(ctx);

    // Build real favorites, recent history, duration cache and a manual order
    // before the rename, so persistence is verified end-to-end.
    await rowAction(ctx, '02-暮色', 'favorite');
    await waitFor(ctx, () => JSON.parse(localStorage.getItem('suibo.settings.v1') || '{}').favorites?.length === 1, '收藏 02');
    for (const title of ['02-暮色', '03-海岸']) {
      await rowClick(ctx, title);
      await waitPlaying(ctx, title);
      await pause(ctx);
    }
    await rowClick(ctx, '01-晨光');
    await waitPlaying(ctx, '01-晨光');
    await delay(260);
    await pause(ctx);
    await rowAction(ctx, '01-晨光', 'favorite');
    let s = await status(ctx);
    assert.deepEqual(historyTitles(s), ['01-晨光', '03-海岸', '02-暮色']);
    assert.equal(s.settings.favorites.length, 2);
    assert.ok(s.settings.mediaDurations[s.rows.find((r) => r.title === '02-暮色').id] > 0, '改名前后应存在真实时长缓存');

    await page.locator('#sortSelect').selectOption('manual');
    await waitFor(ctx, () => document.querySelector('#playlist')?.classList.contains('is-manual'), '手动模式');
    const handle = page.locator('#playlist .track-row').nth(1).locator('.track-handle');
    const first = page.locator('#playlist .track-row').nth(0);
    await handle.hover();
    await page.mouse.down();
    const firstBox = await first.boundingBox();
    assert.ok(firstBox);
    await page.mouse.move(firstBox.x + firstBox.width * 0.4, firstBox.y + 10, { steps: 10 });
    await page.mouse.up();
    await waitFor(ctx, () => JSON.parse(localStorage.getItem('suibo.settings.v1') || '{}').sortKey === 'manual'
      && Object.keys(JSON.parse(localStorage.getItem('suibo.settings.v1') || '{}').manualOrders || {}).length > 0, '保存手动顺序');
    s = await status(ctx);
    assert.equal(titles(s)[0], '02-暮色', '手动顺序应把 02 拖到第一');
    assert.equal(s.title, '01-晨光', '拖动不应打断当前项');

    // The stub only records the reveal request; it must never open a real Explorer window.
    await app.evaluate(({ shell }) => {
      globalThis.__suiboRevealed = [];
      shell.showItemInFolder = (target) => { globalThis.__suiboRevealed.push(target); };
    });

    const currentBefore = s;
    const playedAt02 = s.settings.recentPlayed.find((record) => record.title === '02-暮色').playedAt;
    assert.ok(playedAt02 > 0);
    await openTrackMenu(ctx, '02-暮色');
    s = await status(ctx);
    assert.equal(s.menuHidden, false);
    assert.deepEqual(s.menuItems, ['重命名', '打开所在文件夹'], '普通用户菜单只保留两项');
    assert.equal(s.menuFocused, 'trackMenuRename');
    assert.equal(s.title, '01-晨光');
    assert.equal(s.state, 'paused', '右键不能改变播放状态');
    assert.deepEqual(historyTitles(s), historyTitles(currentBefore), '右键不能记为播放');
    await shot(ctx, 'v14-track-menu');
    await page.keyboard.press('ArrowDown');
    assert.equal((await status(ctx)).menuFocused, 'trackMenuReveal', '方向键在两项之间移动');
    await page.keyboard.press('Escape');
    s = await status(ctx);
    assert.equal(s.menuHidden, true);
    assert.equal(s.activeRow, s.rows.find((r) => r.title === '02-暮色').id, 'Esc 后焦点回原行');
    console.log('  ✓ 右键仅两项，不播放/不暂停，键盘可操作，Esc 回焦');

    await openTrackMenu(ctx, '02-暮色', false);
    assert.equal((await status(ctx)).menuHidden, false, 'Shift+F10 可打开同一菜单');
    await page.keyboard.press('Escape');
    await openTrackMenu(ctx, '02-暮色');
    await page.locator('#trackMenuReveal').click();
    await waitFor(ctx, () => document.getElementById('trackMenu')?.hidden === true, '打开文件夹后关闭菜单');
    await delay(100);
    assert.deepEqual(await app.evaluate(() => globalThis.__suiboRevealed), [original]);
    assert.equal((await status(ctx)).title, '01-晨光', '打开所在文件夹不得开始播放');
    console.log('  ✓ 打开所在文件夹传递原路径，不改变当前播放');

    await openTrackMenu(ctx, '02-暮色');
    await page.locator('#trackMenuRename').click();
    await waitFor(ctx, () => document.activeElement?.id === 'renameInput', '重命名对话框聚焦输入框');
    s = await status(ctx);
    assert.equal(s.renameHidden, false);
    assert.equal(s.renameValue, '02-暮色');
    assert.equal(s.renameExt, '.webm');
    assert.equal(s.activeId, 'renameInput');
    await page.locator('#renameInput').fill('02-黄昏 海边');
    await shot(ctx, 'v14-rename-dialog');
    await page.locator('#renameInput').press('Enter');
    await waitFor(ctx, (expected) => {
      const title = document.querySelector('#currentTitle');
      const overlay = document.querySelector('#renameOverlay');
      return overlay?.hidden === true && Array.from(document.querySelectorAll('#playlist .track-title')).some((el) => el.textContent.trim() === expected);
    }, '重命名 02 并关闭对话框', '02-黄昏 海边');
    await waitFor(ctx, () => document.querySelector('#renameForm')?.getAttribute('aria-busy') === 'false', '保存结束');
    assert.equal(fs.existsSync(original), false);
    assert.equal(fs.existsSync(renamed), true);
    s = await status(ctx);
    assert.ok(s.rows.some((r) => r.title === '02-黄昏 海边' && r.sub.includes('WEBM')));
    assert.equal(s.title, '01-晨光');
    assert.equal(s.state, 'paused');
    assert.ok(s.toasts.some((t) => t.includes('已重命名为「02-黄昏 海边.webm」')));
    assert.ok(s.settings.favorites.some((r) => r.path === renamed && r.title === '02-黄昏 海边'), '收藏迁移到新路径和名称');
    assert.ok(!JSON.stringify(s.settings.favorites).includes('02-暮色'));
    assert.deepEqual(historyTitles(s), ['01-晨光', '03-海岸', '02-黄昏 海边'], '最近保留顺序且不新增播放次数');
    const historyTime = s.settings.recentPlayed.find((r) => r.title === '02-黄昏 海边').playedAt;
    assert.equal(historyTime, playedAt02, '改名保留原播放时间戳，不算作一次新播放');
    const new02Id = s.rows.find((r) => r.title === '02-黄昏 海边').id;
    const old02Id = currentBefore.rows.find((r) => r.title === '02-暮色').id;
    assert.ok(s.settings.mediaDurations[new02Id] > 0, '时长缓存迁到新 ID');
    assert.equal(s.settings.mediaDurations[old02Id], undefined, '旧 ID 时长已移除');
    const manualValues = Object.values(s.settings.manualOrders);
    const manualKeys = Object.keys(s.settings.manualOrders);
    assert.equal(manualValues.length, 1);
    const manualOrder = manualValues[0].order || manualValues[0];
    assert.ok(manualOrder.includes('02-黄昏 海边.webm'), '手动顺序使用新文件名');
    assert.ok(!manualOrder.includes('02-暮色.webm'));
    assert.equal(manualKeys[0], folder.toLowerCase(), '手动顺序文件夹键保持不变');
    await shot(ctx, 'v14-renamed-list');
    console.log('  ✓ 非当前项改名：保留扩展名，迁移列表/收藏/最近/时长/手动排序，不打断播放');

    // Request the renamed track explicitly as the next one; it must still be next after another rename.
    await rowAction(ctx, '02-黄昏 海边', 'play-next');
    await page.locator('#settingsBtn').click();
    await page.locator('#rateOptions [data-rate="1.5"]').click();
    await page.locator('#settingsCloseBtn').click();
    await page.locator('#volumeSlider').evaluate((input) => {
      input.value = '62';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await waitFor(ctx, () => Math.abs((document.querySelector('#media')?.volume || 0) - 0.62) < 0.03, '调音量以验证改名后保持');
    await page.locator('#muteBtn').click();
    await waitFor(ctx, () => document.querySelector('#media')?.muted === true, '静音以便验证保持');
    await page.locator('#muteBtn').click();
    s = await status(ctx);
    const pausedAt = s.currentTime;
    assert.ok(pausedAt > 0.05 && s.rate === 1.5 && s.muted === false);
    assert.equal(s.settings.sortKey, 'manual');
    await openTrackMenu(ctx, '01-晨光');
    await page.locator('#trackMenuRename').click();
    await page.locator('#renameInput').fill('01-晨光·暂停版');
    await page.locator('#renameInput').press('Enter');
    await waitFor(ctx, (name) => document.querySelector('#currentTitle')?.textContent.trim() === name
      && document.querySelector('#renameOverlay')?.hidden === true, '当前暂停项改名', '01-晨光·暂停版');
    await waitFor(ctx, (before) => {
      const media = document.querySelector('#media');
      const surface = document.querySelector('#playerSurface');
      return surface?.dataset.mediaState === 'paused' && Math.abs(media.currentTime - before) < 0.2
        && media.currentSrc.includes('01-%E6%99%A8%E5%85%89%C2%B7%E6%9A%82%E5%81%9C%E7%89%88.mp4');
    }, '暂停项从新路径原位恢复', pausedAt);
    s = await status(ctx);
    assert.equal(fs.existsSync(currentA), true);
    assert.equal(fs.existsSync(path.join(folder, '01-晨光.mp4')), false);
    assert.equal(s.state, 'paused');
    assert.equal(s.rate, 1.5);
    assert.ok(Math.abs(s.volume - 0.62) < 0.03);
    assert.equal(s.settings.lastItemId, s.rows.find((r) => r.title === '01-晨光·暂停版').id);
    assert.ok(s.settings.favorites.some((r) => r.path === currentA));
    assert.deepEqual(historyTitles(s), ['01-晨光·暂停版', '03-海岸', '02-黄昏 海边'], '改名当前项只迁移，不追加一条最近');
    assert.ok(s.settings.recentFolders.some((r) => r.lastItemId === s.settings.lastItemId));
    await page.locator('#playBtn').click();
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '改名后继续播放');
    const resumed = await status(ctx);
    assert.ok(resumed.currentTime >= pausedAt - 0.1 && resumed.currentTime < pausedAt + 0.7);
    await waitFor(ctx, (name) => document.querySelector('#currentTitle')?.textContent.trim() === name
      && document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '预定的下一首仍指向改名后的 02', '02-黄昏 海边', 5000);
    console.log('  ✓ 暂停项的进度/倍速/音量原位恢复，改名后下一首标记仍命中新路径');

    // Now rename the actively playing item. Capture while it is still playing
    // (1× keeps enough of the short fixture left for a meaningful check).
    await pause(ctx);
    await page.locator('#settingsBtn').click();
    await page.locator('#rateOptions [data-rate="1"]').click();
    await page.locator('#settingsCloseBtn').click();
    await rowClick(ctx, '02-黄昏 海边');
    await waitPlaying(ctx, '02-黄昏 海边');
    await delay(260);
    s = await status(ctx);
    const playingAt = s.currentTime;
    const historyBefore = historyTitles(s);
    const playedAtBefore = s.settings.recentPlayed[0].playedAt;
    if (s.state !== 'playing') throw new Error('短素材在测试设置期间自然结束，需要调整测试节奏');
    await openTrackMenu(ctx, '02-黄昏 海边');
    await page.locator('#trackMenuRename').click();
    await page.locator('#renameInput').fill('02-晚风·终章');
    await page.locator('#renameInput').press('Enter');
    await waitFor(ctx, (name) => document.querySelector('#currentTitle')?.textContent.trim() === name
      && document.querySelector('#renameOverlay')?.hidden === true, '正在播放的项改名', '02-晚风·终章');
    await waitFor(ctx, () => document.querySelector('#playerSurface')?.dataset.mediaState === 'playing', '播放项从新路径自动续播', null, 3000);
    s = await status(ctx);
    assert.equal(fs.existsSync(renamedAgain), true);
    assert.equal(fs.existsSync(renamed), false);
    assert.ok(s.currentTime >= playingAt - 0.1, `续播进度应保留，改名前 ${playingAt}，恢复后 ${s.currentTime}`);
    assert.equal(s.rate, 1);
    assert.match(decodeURIComponent(s.src), /02-晚风·终章\.webm$/);
    assert.deepEqual(historyTitles(s), historyBefore.map((name) => name === '02-黄昏 海边' ? '02-晚风·终章' : name),
      '改名播放中的项只原位更新最近记录名称，顺序/数量不变且不新增记录');
    assert.equal(s.settings.recentPlayed[0].playedAt, playedAtBefore, '最近记录时间戳应保持不变');
    assert.ok(s.settings.favorites.some((r) => r.path === renamedAgain));
    const finalManual = Object.values(s.settings.manualOrders)[0].order;
    assert.ok(finalManual.includes('02-晚风·终章.webm') && finalManual.includes('01-晨光·暂停版.mp4'));
    console.log('  ✓ 正在播放的项改名后从新路径按原进度自动续播，收藏/最近/队列不重复记录');

    await waitFor(ctx, (name) => {
      const title = (document.querySelector('#currentTitle')?.textContent || '').trim();
      return title !== name && ['playing', 'paused'].includes(document.querySelector('#playerSurface')?.dataset.mediaState || '');
    }, '改名后的队列继续播放下一项', '02-晚风·终章', 6000);
    await pause(ctx);
    s = await status(ctx);
    assert.notEqual(s.title, '02-晚风·终章', '改名后的队列应继续走到后面的项，不重复当前项');
    assert.equal(titles(s).includes('02-晚风·终章'), true);
    console.log(`  ✓ 改名后队列继续：${s.title}`);

    // Validation and conflict errors stay in the dialog and never replace files.
    await openTrackMenu(ctx, '04-微风');
    await page.locator('#trackMenuRename').click();
    const conflictPath = path.join(folder, '轻音乐', '要保留的原件.flac');
    fs.copyFileSync(path.join(folder, '轻音乐', '04-微风.flac'), conflictPath);
    await page.locator('#renameInput').fill('');
    await page.locator('#renameInput').press('Enter');
    await waitFor(ctx, () => (document.querySelector('#renameError')?.textContent || '').trim().length > 0, '空名称显示错误');
    s = await status(ctx);
    assert.equal(s.renameHidden, false);
    assert.equal(s.renameAriaInvalid, 'true');
    await page.locator('#renameInput').fill('CON');
    await page.locator('#renameInput').press('Enter');
    await waitFor(ctx, () => /保留|不能/.test(document.querySelector('#renameError')?.textContent || ''), 'Windows 保留名显示错误');
    // Same extension + same directory = a real collision. An existing file
    // with a different extension is not the same filename and remains allowed.
    await page.locator('#renameInput').fill('要保留的原件');
    await page.locator('#renameInput').press('Enter');
    await waitFor(ctx, () => /同名文件已存在/.test(document.querySelector('#renameError')?.textContent || ''), '重名显示错误');
    s = await status(ctx);
    assert.equal(s.renameHidden, false);
    assert.equal(fs.existsSync(path.join(folder, '轻音乐', '04-微风.flac')), true);
    assert.equal(fs.existsSync(conflictPath), true, '目标已有文件绝不能被覆盖');
    await page.locator('#renameInput').fill('04-改名但取消');
    await page.locator('#renameInput').press('Escape');
    s = await status(ctx);
    assert.equal(s.renameHidden, true);
    assert.equal(fs.existsSync(path.join(folder, '轻音乐', '04-改名但取消.flac')), false);
    fs.rmSync(conflictPath);
    console.log('  ✓ 空名/保留名/重名均明确提示且不覆盖；Esc 不改文件');

    // A missing file produces a recoverable message and the dialog remains usable.
    await openTrackMenu(ctx, '04-微风');
    await page.locator('#trackMenuRename').click();
    const missingOriginal = path.join(folder, '轻音乐', '04-微风.flac');
    const parked = path.join(root, 'parked-04.flac');
    fs.renameSync(missingOriginal, parked);
    await page.locator('#renameInput').fill('04-不应成功');
    await page.locator('#renameInput').press('Enter');
    await waitFor(ctx, () => (document.querySelector('#renameError')?.textContent || '').trim().length > 0, '文件缺失错误');
    s = await status(ctx);
    assert.equal(s.renameHidden, false);
    assert.equal(fs.existsSync(path.join(folder, '轻音乐', '04-不应成功.flac')), false);
    await page.locator('#renameCancelBtn').click();
    fs.renameSync(parked, missingOriginal);
    await page.locator('#refreshBtn').click();
    await waitFor(ctx, () => Array.from(document.querySelectorAll('#playlist .track-title')).some((el) => el.textContent.trim() === '04-微风'), '恢复夹具后刷新列表');
    console.log('  ✓ 文件缺失时保留对话框与输入，恢复文件后列表正常');

    assert.deepEqual(ctx.pageErrors, [], '文件操作场景不应有页面异常');
    const beforeRestart = await status(ctx);
    const recentAtRestart = historyTitles(beforeRestart);
    await close(ctx);
    ctx = null;

    // Restart against the same profile + temp folder: names, favorites, recent
    // snapshot and manual ordering must all be recognized after relaunch.
    ctx = await launch(profile);
    await waitFor(ctx, () => document.querySelector('#playlist')?.querySelectorAll('.track-row').length === 4, '重启加载四项');
    s = await status(ctx);
    assert.ok(titles(s).includes('02-晚风·终章'));
    assert.ok(titles(s).includes('01-晨光·暂停版'));
    assert.ok(!titles(s).includes('02-暮色'));
    assert.equal(s.settings.favorites.length, 2);
    assert.ok(s.settings.favorites.some((r) => r.path === currentA));
    assert.ok(s.settings.favorites.some((r) => r.path === renamedAgain));
    assert.equal(s.title, beforeRestart.title, '普通重启应恢复上次停下的视频，不重新开始第一项');
    assert.equal(s.settings.lastItemId, beforeRestart.settings.lastItemId);
    assert.deepEqual(historyTitles(s), recentAtRestart, '重启后最近历史保持最新顺序与名称');
    assert.equal(s.settings.sortKey, 'manual', '重启后仍保持手动顺序模式');
    assert.deepEqual(titles(s).slice(0, 2), ['02-晚风·终章', '01-晨光·暂停版'], '重启后手动排序保留原位且使用新名称');
    assert.ok(Object.values(s.settings.manualOrders)[0].order.includes('02-晚风·终章.webm'));
    assert.ok(Object.keys(s.settings.manualOrders)[0] === folder.toLowerCase());
    console.log('  ✓ 重启后收藏、最近历史、列表均识别新名称；持久化正常');
  } finally {
    await close(ctx);
  }
}

async function main() {
  assert.ok(fs.existsSync(EXE), `缺少 ${EXE}`);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'suibo-v14-e2e-'));
  try {
    await gestureScenario(root);
    await fileScenario(root);
    console.log('\n随播 1.4 低延迟手势 + 精简右键 + 安全重命名 E2E：全部通过');
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows may hold a temp file briefly */ }
  }
}

main().catch((error) => { console.error(error && error.stack ? error.stack : error); process.exitCode = 1; });
