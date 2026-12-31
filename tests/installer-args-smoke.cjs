/**
 * Verifies the raw-path command lines written by build/installer.nsh against
 * an already installed executable. Runs in normal mode with an isolated
 * profile, so it does not take over (or quit) the user's running instance.
 *
 * Usage: node tests/installer-args-smoke.cjs --exe=<installed app.exe>
 */
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const option = process.argv.slice(2).find((arg) => arg.startsWith('--exe='));
assert.ok(option, 'Pass --exe=<path to installed executable>');
const EXE = path.resolve(option.slice('--exe='.length));
assert.ok(fs.existsSync(EXE), `Installed executable not found: ${EXE}`);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function runTarget(rawTarget, expected) {
  const port = await getFreePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'suibo-installed-args-'));
  const { ELECTRON_RUN_AS_NODE, ...env } = process.env;
  const child = spawn(EXE, [`--remote-debugging-port=${port}`, rawTarget], {
    cwd: ROOT,
    env: { ...env, SUIBO_USER_DATA_DIR: profile, SUIBO_DISABLE_GPU: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: false
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += String(chunk).slice(-4000); });
  let browser = null;
  try {
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      try {
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 1200 });
        break;
      } catch {
        if (child.exitCode !== null) break;
        await delay(350);
      }
    }
    assert.ok(browser, `The installed app did not expose its window: ${stderr}`);
    const pageDeadline = Date.now() + 15000;
    let page;
    while (Date.now() < pageDeadline) {
      page = browser.contexts().flatMap((context) => context.pages())
        .find((candidate) => candidate.url().includes('index.html'));
      if (page) break;
      await delay(200);
    }
    assert.ok(page, 'The installed app did not load its renderer');
    const end = Date.now() + 10000;
    let state;
    while (Date.now() < end) {
      state = await page.evaluate(() => ({
        title: document.querySelector('#currentTitle')?.textContent.trim(),
        folder: document.querySelector('#folderName')?.textContent.trim(),
        rows: Array.from(document.querySelectorAll('#playlist .track-title'))
          .map((node) => node.textContent.trim()),
        status: document.querySelector('#statusLabel')?.textContent.trim()
      }));
      if (state.title === expected.title && state.status === '连续播放中') break;
      await delay(200);
    }
    assert.equal(state.folder, expected.folder, 'folder opened from raw command line');
    assert.equal(state.title, expected.title, 'requested file is selected as preferredId');
    assert.deepEqual(state.rows, expected.rows, 'queue is the requested file\'s folder');
    assert.equal(state.status, '连续播放中');
    console.log(`PASS raw path: ${rawTarget}`);
    console.log(`  ${JSON.stringify(state)}`);
    try { await page.evaluate(() => window.suibo.quitApp()); } catch { /* target closes */ }
    await delay(500);
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (child.exitCode === null) child.kill();
  }
}

async function main() {
  const library = path.join(__dirname, 'fixtures', 'library');
  const rows = ['01-晨光', '02-暮色', '03-海岸', '04-微风'];
  // Same two raw argument shapes written to HKCU by the installer:
  // files pass "%1", directories pass "%1", folder backgrounds pass "%V".
  await runTarget(path.join(library, '02-暮色.webm'), {
    folder: 'library', title: '02-暮色', rows
  });
  await runTarget(library, {
    folder: 'library', title: '01-晨光', rows
  });
  console.log('Installed raw-command argument checks passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
