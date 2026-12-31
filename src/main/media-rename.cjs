'use strict';

const path = require('node:path');

const RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const ILLEGAL_NAME = /[<>:"/\\|?*\u0000-\u001f\u007f]/;

/** Validate only a filename stem. The original extension is appended by the caller. */
function validateRenameStem(stem, extension) {
  if (typeof stem !== 'string' || typeof extension !== 'string' || !/^\.[a-z0-9]{1,10}$/i.test(extension)) {
    return { ok: false, code: 'invalid', message: '请输入有效的文件名。' };
  }
  if (!stem.length) return { ok: false, code: 'empty', message: '文件名不能为空。' };
  if (typeof stem.isWellFormed === 'function' && !stem.isWellFormed()) {
    return { ok: false, code: 'invalid', message: '文件名包含无法识别的字符。' };
  }
  if (ILLEGAL_NAME.test(stem)) return { ok: false, code: 'invalid', message: '文件名不能包含 \\ / : * ? " < > | 等字符。' };
  if (/[ .]$/.test(stem)) return { ok: false, code: 'invalid', message: '文件名不能以空格或句点结尾。' };
  if (RESERVED_NAME.test(stem)) return { ok: false, code: 'reserved', message: '这个名称是 Windows 保留名称，请换一个。' };
  if ((stem + extension).length > 255) return { ok: false, code: 'too-long', message: '文件名太长，请缩短一些。' };
  return { ok: true, filename: stem + extension };
}

function shellError(error) {
  const code = error && error.code;
  if (code === 'ENOENT') return { ok: false, code: 'not-found', message: '文件不存在，可能已被移动或删除。' };
  if (code === 'EEXIST' || code === 'ENOTEMPTY') return { ok: false, code: 'exists', message: '同名文件已存在，请换一个名称。' };
  if (code === 'EACCES' || code === 'EPERM' || code === 'EBUSY') return { ok: false, code: 'locked', message: '没有权限，或文件正被其他程序占用。' };
  return { ok: false, code: 'failed', message: '重命名没有完成，原文件名未改变，请重试。' };
}

/**
 * Rename in place. The target is checked first and never deliberately replaced.
 * A case-only rename uses a temporary sibling name because Windows compares
 * paths case-insensitively.
 */
async function renameMediaFile(oldPath, stem, { fs, isSupportedMedia, makeToken = () => `suibo-${Date.now()}-${Math.random().toString(36).slice(2)}` } = {}) {
  if (typeof oldPath !== 'string' || !path.isAbsolute(oldPath)) return { ok: false, code: 'invalid', message: '无法识别这个文件的位置。' };
  const extension = path.extname(oldPath);
  if (!isSupportedMedia(oldPath)) return { ok: false, code: 'invalid', message: '只能重命名随播支持的音视频文件。' };
  const checked = validateRenameStem(stem, extension);
  if (!checked.ok) return checked;
  const directory = path.dirname(oldPath);
  const newPath = path.join(directory, checked.filename);
  if (newPath === oldPath) return { ok: false, code: 'unchanged', message: '名称没有变化。' };

  let stat;
  try { stat = await fs.lstat(oldPath); } catch (error) { return shellError(error); }
  if (!stat.isFile() || stat.isSymbolicLink()) return { ok: false, code: 'invalid', message: '只能重命名普通媒体文件。' };

  const caseOnly = oldPath.toLowerCase() === newPath.toLowerCase();
  try {
    if (!caseOnly) {
      try {
        await fs.lstat(newPath);
        return { ok: false, code: 'exists', message: '同名文件已存在，请换一个名称。' };
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      await fs.rename(oldPath, newPath);
      return { ok: true, path: newPath, caseOnly: false };
    }

    // On a case-sensitive volume a different entry could still own the target.
    const probe = `${path.join(directory, `.${makeToken()}.rename-tmp`)}${extension}`;
    await fs.rename(oldPath, probe);
    try {
      await fs.lstat(newPath);
      await fs.rename(probe, oldPath);
      return { ok: false, code: 'exists', message: '同名文件已存在，请换一个名称。' };
    } catch (error) {
      if (error.code !== 'ENOENT') {
        await fs.rename(probe, oldPath);
        throw error;
      }
    }
    try {
      await fs.rename(probe, newPath);
      return { ok: true, path: newPath, caseOnly: true };
    } catch (error) {
      try { await fs.rename(probe, oldPath); } catch { /* Keep the original error. */ }
      throw error;
    }
  } catch (error) {
    return shellError(error);
  }
}

module.exports = { RESERVED_NAME, ILLEGAL_NAME, validateRenameStem, renameMediaFile };
