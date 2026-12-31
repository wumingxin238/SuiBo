'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

/** Containers and codecs that Chromium in Electron can normally play locally. */
const AUDIO_EXTENSIONS = new Set([
  '.mp3', '.m4a', '.aac', '.flac', '.wav', '.ogg', '.oga', '.opus'
]);
const VIDEO_EXTENSIONS = new Set([
  '.mp4', '.m4v', '.webm', '.mov', '.mkv', '.ogv'
]);

const SKIP_DIRECTORIES = new Set([
  'node_modules', '.git', '.svn', '$RECYCLE.BIN', 'System Volume Information',
  '__MACOSX', '@eaDir'
]);

const MAX_ITEMS = 20000;
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

function getMediaKind(filePathOrExtension) {
  const ext = String(filePathOrExtension || '').toLowerCase();
  const normalized = ext === '' || ext.startsWith('.')
    ? ext
    : ext.includes('.') ? path.extname(ext) : `.${ext}`;
  if (AUDIO_EXTENSIONS.has(normalized)) return 'audio';
  if (VIDEO_EXTENSIONS.has(normalized)) return 'video';
  return null;
}

function isSupportedMedia(filePath) {
  return getMediaKind(path.extname(String(filePath || ''))) !== null;
}

function friendlyScanError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function scanFolder(folderPath) {
  if (typeof folderPath !== 'string' || !folderPath.trim()) {
    throw friendlyScanError('没有提供文件夹路径。', 'INVALID_PATH');
  }

  const root = path.resolve(folderPath);
  let rootStat;
  try {
    rootStat = await fs.stat(root);
  } catch {
    throw friendlyScanError('无法打开这个文件夹，它可能已被移动、删除或当前不可访问。', 'FOLDER_UNREADABLE');
  }
  if (!rootStat.isDirectory()) {
    throw friendlyScanError('选择的路径不是文件夹。', 'NOT_A_DIRECTORY');
  }

  const items = [];
  let skippedFolderCount = 0;
  let truncated = false;

  async function walk(directory) {
    if (truncated) return;
    let entries;
    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch {
      skippedFolderCount += 1;
      return;
    }

    entries.sort((a, b) => collator.compare(a.name, b.name));
    for (const entry of entries) {
      if (truncated) return;
      if (entry.name.startsWith('.')) continue;

      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRECTORIES.has(entry.name)) continue;
        await walk(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;

      const extension = path.extname(entry.name);
      const kind = getMediaKind(extension);
      if (!kind) continue;
      if (items.length >= MAX_ITEMS) {
        truncated = true;
        break;
      }

      let stat;
      try {
        stat = await fs.stat(fullPath);
      } catch {
        continue; // The file vanished while scanning.
      }

      const relativePath = path.relative(root, fullPath).split(path.sep).join('/');
      items.push({
        id: fullPath,
        path: fullPath,
        url: pathToFileURL(fullPath).href,
        name: entry.name,
        title: path.basename(entry.name, extension) || entry.name,
        extension: extension.slice(1).toUpperCase(),
        kind,
        relativePath,
        parentFolder: path.basename(path.dirname(fullPath)),
        size: stat.size,
        modifiedAt: stat.mtimeMs
      });
    }
  }

  await walk(root);
  items.sort((a, b) => collator.compare(a.relativePath, b.relativePath));

  return {
    folder: root,
    folderName: path.basename(root) || root,
    items,
    counts: {
      all: items.length,
      video: items.filter((item) => item.kind === 'video').length,
      audio: items.filter((item) => item.kind === 'audio').length
    },
    truncated,
    skippedFolderCount,
    limit: MAX_ITEMS,
    scannedAt: Date.now()
  };
}

module.exports = {
  AUDIO_EXTENSIONS,
  VIDEO_EXTENSIONS,
  MAX_ITEMS,
  getMediaKind,
  isSupportedMedia,
  scanFolder
};
