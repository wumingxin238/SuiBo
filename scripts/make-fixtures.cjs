'use strict';

/**
 * Builds small, self-contained media fixtures for the automated tests.
 * Needs ffmpeg on PATH. Everything is written under tests/fixtures/.
 */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const fixtures = path.join(root, 'tests', 'fixtures');
const library = path.join(fixtures, 'library');
const music = path.join(library, '轻音乐');
const broken = path.join(fixtures, 'broken');
const single = path.join(fixtures, 'single');
const empty = path.join(fixtures, 'empty');
for (const dir of [library, music, broken, single, empty]) fs.mkdirSync(dir, { recursive: true });

function runFfmpeg(args) {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`ffmpeg exited with code ${result.status}`);
}

function existsWithSize(file, minimum = 1000) {
  if (process.argv.includes('--force')) return false;
  try {
    return fs.statSync(file).size >= minimum;
  } catch {
    return false;
  }
}

const FONT_BOLD = "C\\:/Windows/Fonts/segoeuib.ttf";
const FONT_REGULAR = "C\\:/Windows/Fonts/segoeui.ttf";

function videoFilter({ c0, c1, c2, title, number, accent = 'white' }) {
  const parts = [
    `gradients=s=960x540:nb_colors=3:c0=${c0}:c1=${c1}:c2=${c2}:x0=0:y0=0:x1=960:y1=540:speed=0:d=2.2`,
    'format=yuv420p',
    'drawbox=x=608:y=74:w=280:h=280:color=white@0.08:t=fill',
    'drawbox=x=660:y=126:w=176:h=176:color=white@0.10:t=fill',
    // Keep the artwork in the upper two thirds; the player's own title
    // overlay and seek bar live over the lower part of a video frame.
    `drawbox=x=64:y=318:w=160:h=10:color=${accent}@0.95:t=fill`,
    `drawtext=fontfile='${FONT_REGULAR}':text='SUIBO  ${number}':fontcolor=white@0.86:fontsize=24:x=66:y=52`,
    `drawtext=fontfile='${FONT_BOLD}':text='${title}':fontcolor=white:fontsize=86:x=60:y=178:shadowcolor=black@0.22:shadowx=0:shadowy=5`,
    `drawtext=fontfile='${FONT_REGULAR}':text='PLAY ALL DAY':fontcolor=white@0.78:fontsize=20:x=66:y=344`,
  ];
  return parts.join(',');
}

function makeVideo({ file, c0, c1, c2, title, number, extraArgs = [], duration = 2.2 }) {
  if (existsWithSize(file)) return;
  const args = [
    '-f', 'lavfi', '-i', videoFilter({ c0, c1, c2, title, number }),
    '-f', 'lavfi', '-i', `aevalsrc=0.10*sin(2*PI*330*t)+0.055*sin(2*PI*495*t):s=44100:d=${duration}`,
    '-t', String(duration),
    '-c:v', ...extraArgs,
    '-pix_fmt', 'yuv420p',
    '-b:v', '620k',
    '-c:a', 'aac', '-b:a', '96k',
    '-shortest',
    file
  ];
  runFfmpeg(args);
}

function makeAudio({ file, expression, codecArgs, duration }) {
  if (existsWithSize(file)) return;
  const fadeStart = Math.max(0, duration - 0.25);
  const filter = `afade=t=in:st=0:d=0.08,afade=t=out:st=${fadeStart}:d=0.25,volume=0.75`;
  runFfmpeg([
    '-f', 'lavfi',
    '-i', `aevalsrc=${expression}:s=44100:d=${duration}`,
    '-af', filter,
    '-t', String(duration),
    ...codecArgs,
    file
  ]);
}

function makeTextFixtures() {
  fs.writeFileSync(path.join(library, 'notes.txt'), '这不是媒体文件，应该被扫描器忽略。\n', 'utf8');
  fs.writeFileSync(path.join(library, '.hidden.mp4'), 'hidden files must be skipped by the scanner\n', 'utf8');
  fs.writeFileSync(path.join(library, 'cover.jpg'), 'not a real jpeg, just an unsupported image sidecar\n', 'utf8');
  fs.writeFileSync(path.join(empty, 'readme.txt'), '这个文件夹里只有文字，没有可播放的影音。\n', 'utf8');
  fs.writeFileSync(path.join(broken, '01-损坏的视频.mp4'), Buffer.alloc(2048, 0x53));
}

makeTextFixtures();

// 01 — H.264 + AAC, warm coral-to-violet gradient
makeVideo({
  file: path.join(library, '01-晨光.mp4'),
  c0: '0xFFB36B', c1: '0xF8577D', c2: '0x6D4AFF',
  title: 'MORNING', number: '01',
  extraArgs: ['libx264', '-preset', 'veryfast', '-crf', '24']
});

// 02 — WebM (VP8 + Opus), dusk blues and pink
if (!existsWithSize(path.join(library, '02-暮色.webm'))) {
  runFfmpeg([
    '-f', 'lavfi', '-i', videoFilter({ c0: '0x403DF2', c1: '0xC24BA7', c2: '0xFFA36B', title: 'DUSK', number: '02' }),
    '-f', 'lavfi', '-i', 'aevalsrc=0.10*sin(2*PI*392*t)+0.055*sin(2*PI*587*t):s=44100:d=2.2',
    '-t', '2.2',
    '-c:v', 'libvpx', '-b:v', '600k', '-crf', '18', '-deadline', 'good', '-cpu-used', '4', '-auto-alt-ref', '0',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'libopus', '-b:a', '64k',
    '-shortest',
    path.join(library, '02-暮色.webm')
  ]);
}

// 03 — MP3, a soft three-note chord
makeAudio({
  file: path.join(music, '03-海岸.mp3'),
  expression: '0.10*sin(2*PI*261.63*t)+0.07*sin(2*PI*329.63*t)+0.05*sin(2*PI*392*t)',
  codecArgs: ['-c:a', 'libmp3lame', '-b:a', '128k'],
  duration: 2.2
});

// 04 — FLAC, higher, airy chord
makeAudio({
  file: path.join(music, '04-微风.flac'),
  expression: '0.09*sin(2*PI*329.63*t)+0.065*sin(2*PI*415.30*t)+0.05*sin(2*PI*493.88*t)',
  codecArgs: ['-c:a', 'flac', '-compression_level', '5'],
  duration: 2.2
});

// A single short clip, used for single-item repeat and "all items fail" cases.
makeVideo({
  file: path.join(single, '单曲循环.mp4'),
  c0: '0x2ED8C3', c1: '0x4C6FFF', c2: '0xB157FF',
  title: 'REPLAY', number: 'LOOP',
  duration: 1.5,
  extraArgs: ['libx264', '-preset', 'veryfast', '-crf', '25']
});

// A healthy clip after a corrupt one, used to test the error overlay and auto-skip.
fs.copyFileSync(path.join(single, '单曲循环.mp4'), path.join(broken, '02-完好的片段.mp4'));

const summary = [];
for (const dir of [library, music, broken, single, empty]) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const full = path.join(dir, entry.name);
    summary.push(`${path.relative(root, full)}  (${fs.statSync(full).size} bytes)`);
  }
}
console.log(summary.join('\n'));
