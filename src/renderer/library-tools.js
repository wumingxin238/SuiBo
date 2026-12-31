(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SuiBoLibrary = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SORT_KEYS = ['natural', 'title', 'modified', 'duration', 'size', 'manual'];
  const SORT_DIRECTIONS = ['asc', 'desc'];
  const PLAYBACK_RATES = Object.freeze([0.5, 0.75, 1, 1.25, 1.5, 2]);
  const FAVORITES_LIMIT = 500;
  const RECENT_PLAYED_LIMIT = 60;
  const RECENT_FOLDERS_LIMIT = 8;
  const RECENT_FOLDERS_TOTAL_LIMIT = 20;
  const MANUAL_ORDER_LIMIT = 8;

  const SHORTCUT_ACTIONS = ['togglePlayback', 'previousTrack', 'nextTrack', 'toggleWindow'];
  const SHORTCUT_LABELS = {
    togglePlayback: '播放 / 暂停',
    previousTrack: '上一首',
    nextTrack: '下一首',
    toggleWindow: '显示 / 隐藏窗口'
  };
  const DEFAULT_SHORTCUTS = Object.freeze({
    togglePlayback: 'Control+Alt+Space',
    previousTrack: 'Control+Alt+Left',
    nextTrack: 'Control+Alt+Right',
    toggleWindow: 'Control+Alt+S'
  });

  const titleCollator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

  function normalizePathKey(value) {
    let text = String(value || '').trim().replace(/\//g, '\\').toLowerCase();
    while (text.length > 3 && text.endsWith('\\')) text = text.slice(0, -1);
    return text;
  }

  function basename(pathValue) {
    const parts = String(pathValue || '').split(/[\\/]/).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : String(pathValue || '');
  }

  function normalizePlaybackRate(value) {
    const number = Number(value);
    return PLAYBACK_RATES.includes(number) ? number : 1;
  }

  // Favorites and history keep plain filesystem paths. Rebuild a playable
  // file URL from them so records saved by older versions still work.
  function filePathToUrl(pathValue) {
    const raw = String(pathValue || '').trim();
    if (!raw) return '';
    if (/^file:\/\//i.test(raw)) return raw;
    const normalized = raw.replace(/\\/g, '/');
    if (/^[a-zA-Z]:\//.test(normalized)) {
      const drive = normalized.slice(0, 2);
      const segments = normalized.slice(2).split('/').filter(Boolean).map(encodeURIComponent);
      return `file:///${drive}/${segments.join('/')}`;
    }
    if (normalized.startsWith('//')) {
      const segments = normalized.slice(2).split('/').filter(Boolean);
      if (segments.length) {
        const host = segments.shift();
        return `file://${host}/${segments.map(encodeURIComponent).join('/')}`;
      }
    }
    return `file:///${normalized.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`;
  }

  function manualOrderKey(item) {
    return normalizePathKey((item && (item.relativePath || item.path || item.id)) || '');
  }

  /* ------------------------------------------------------------------------
     Sorting
     ------------------------------------------------------------------------ */

  function readDuration(durations, item) {
    let value = null;
    if (durations instanceof Map) value = durations.get(item.id);
    else if (typeof durations === 'function') value = durations(item);
    else if (durations && typeof durations === 'object') value = durations[item.id];
    else value = item.duration;
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : 0;
  }

  function sortItems(items, { key = 'natural', direction = 'asc', durations = null } = {}) {
    const source = Array.isArray(items) ? items.slice() : [];
    const sortKey = SORT_KEYS.includes(key) ? key : 'natural';
    const sortDirection = SORT_DIRECTIONS.includes(direction) ? direction : 'asc';
    if (sortKey === 'manual' || source.length < 2) return source;
    if (sortKey === 'natural') return sortDirection === 'desc' ? source.reverse() : source;

    const sign = sortDirection === 'desc' ? -1 : 1;
    const decorated = source.map((item, index) => ({
      item,
      index,
      duration: sortKey === 'duration' ? readDuration(durations, item) : 0
    }));

    decorated.sort((first, second) => {
      const a = first.item;
      const b = second.item;
      if (sortKey === 'duration') {
        // A duration that has not loaded yet belongs at the end in either direction.
        const aKnown = first.duration > 0;
        const bKnown = second.duration > 0;
        if (aKnown !== bKnown) return aKnown ? -1 : 1;
        if (aKnown && first.duration !== second.duration) {
          return (first.duration - second.duration) * sign;
        }
        return first.index - second.index;
      }

      let delta = 0;
      if (sortKey === 'title') {
        delta = titleCollator.compare(String(a.title || a.name || ''), String(b.title || b.name || ''));
      } else if (sortKey === 'modified') {
        delta = (Number(a.modifiedAt) || 0) - (Number(b.modifiedAt) || 0);
      } else if (sortKey === 'size') {
        delta = (Number(a.size) || 0) - (Number(b.size) || 0);
      }
      if (delta !== 0) return delta * sign;
      return first.index - second.index;
    });

    return decorated.map((entry) => entry.item);
  }

  function applyManualOrder(items, storedOrder = []) {
    const source = Array.isArray(items) ? items.slice() : [];
    if (!Array.isArray(storedOrder) || !storedOrder.length) return source;
    const rank = new Map();
    storedOrder.forEach((key, index) => {
      const normalized = normalizePathKey(key);
      if (normalized && !rank.has(normalized)) rank.set(normalized, index);
    });
    return source
      .map((item, index) => ({ item, index, order: rank.has(manualOrderKey(item)) ? rank.get(manualOrderKey(item)) : Infinity }))
      .sort((a, b) => {
        if (a.order !== b.order) return a.order - b.order;
        return a.index - b.index;
      })
      .map((entry) => entry.item);
  }

  function toManualOrder(items) {
    return (Array.isArray(items) ? items : []).map((item) => item.relativePath || item.path || item.id || '');
  }

  function moveItem(items, draggedId, targetId, placement = 'before') {
    const source = Array.isArray(items) ? items.slice() : [];
    if (!draggedId || !targetId || draggedId === targetId) return source;
    const draggedIndex = source.findIndex((item) => item.id === draggedId);
    if (draggedIndex < 0) return source;
    const [dragged] = source.splice(draggedIndex, 1);
    const targetIndex = source.findIndex((item) => item.id === targetId);
    if (targetIndex < 0) return Array.isArray(items) ? items.slice() : source;
    const insertAt = placement === 'after' ? targetIndex + 1 : targetIndex;
    source.splice(insertAt, 0, dragged);
    return source;
  }

  /* ------------------------------------------------------------------------
     Recently opened folders
     ------------------------------------------------------------------------ */

  function normalizeRecentFolders(raw) {
    if (!Array.isArray(raw)) return [];
    const result = [];
    const seen = new Set();
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object' || typeof entry.path !== 'string' || !entry.path.trim()) continue;
      const key = normalizePathKey(entry.path);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        path: entry.path,
        name: typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : basename(entry.path),
        lastItemTitle: typeof entry.lastItemTitle === 'string' ? entry.lastItemTitle : '',
        lastItemId: typeof entry.lastItemId === 'string' ? entry.lastItemId : '',
        openedAt: Number.isFinite(entry.openedAt) ? entry.openedAt : 0,
        pinned: Boolean(entry.pinned)
      });
    }
    return orderRecentFolders(result);
  }

  function orderRecentFolders(list) {
    return (Array.isArray(list) ? list : []).slice().sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return (Number(b.openedAt) || 0) - (Number(a.openedAt) || 0);
    });
  }

  function trimRecentFolders(list, { unpinnedLimit = RECENT_FOLDERS_LIMIT, totalLimit = RECENT_FOLDERS_TOTAL_LIMIT } = {}) {
    let unpinnedKept = 0;
    let totalKept = 0;
    return orderRecentFolders(list).filter((entry) => {
      if (totalKept >= totalLimit) return false;
      if (!entry.pinned) {
        if (unpinnedKept >= unpinnedLimit) return false;
        unpinnedKept += 1;
      }
      totalKept += 1;
      return true;
    });
  }

  function recordRecentFolder(list, entry, { unpinnedLimit = RECENT_FOLDERS_LIMIT, totalLimit = RECENT_FOLDERS_TOTAL_LIMIT } = {}) {
    if (!entry || typeof entry.path !== 'string' || !entry.path.trim()) return normalizeRecentFolders(list);
    const source = normalizeRecentFolders(list);
    const key = normalizePathKey(entry.path);
    const existing = source.find((item) => normalizePathKey(item.path) === key);
    const merged = {
      path: entry.path,
      name: entry.name || (existing && existing.name) || basename(entry.path),
      lastItemTitle: typeof entry.lastItemTitle === 'string' ? entry.lastItemTitle : (existing ? existing.lastItemTitle : ''),
      lastItemId: typeof entry.lastItemId === 'string' ? entry.lastItemId : (existing ? existing.lastItemId : ''),
      openedAt: Number.isFinite(entry.openedAt) ? entry.openedAt : Date.now(),
      pinned: existing ? existing.pinned : false
    };
    const others = source.filter((item) => normalizePathKey(item.path) !== key);
    return trimRecentFolders([merged, ...others], { unpinnedLimit, totalLimit });
  }

  function updateRecentFolderItem(list, folderPath, item) {
    const key = normalizePathKey(folderPath);
    let changed = false;
    const next = (Array.isArray(list) ? list : []).map((entry) => {
      if (normalizePathKey(entry.path) !== key) return entry;
      const lastItemTitle = item && item.title ? item.title : '';
      const lastItemId = item && item.id ? item.id : '';
      if (entry.lastItemTitle === lastItemTitle && entry.lastItemId === lastItemId) return entry;
      changed = true;
      return { ...entry, lastItemTitle, lastItemId };
    });
    return changed ? next : list;
  }

  function pinRecentFolder(list, folderPath, pinned) {
    const key = normalizePathKey(folderPath);
    const next = (Array.isArray(list) ? list : []).map((entry) => (
      normalizePathKey(entry.path) === key ? { ...entry, pinned: Boolean(pinned) } : entry
    ));
    return trimRecentFolders(next);
  }

  function removeRecentFolder(list, folderPath) {
    const key = normalizePathKey(folderPath);
    return (Array.isArray(list) ? list : []).filter((entry) => normalizePathKey(entry.path) !== key);
  }

  function formatRelativeTime(timestamp, now = Date.now()) {
    const value = Number(timestamp);
    if (!Number.isFinite(value) || value <= 0) return '';
    const diff = Math.max(0, now - value);
    const minute = 60000;
    const hour = 60 * minute;
    const day = 24 * hour;
    if (diff < minute) return '刚刚';
    if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`;
    if (diff < day) return `${Math.floor(diff / hour)} 小时前`;
    if (diff < 2 * day) return '昨天';
    if (diff < 7 * day) return `${Math.floor(diff / day)} 天前`;
    const date = new Date(value);
    const current = new Date(now);
    const monthDay = `${date.getMonth() + 1}月${date.getDate()}日`;
    return date.getFullYear() === current.getFullYear() ? monthDay : `${date.getFullYear()}年${monthDay}`;
  }

  /* ------------------------------------------------------------------------
     Favorites & recently played media
     ------------------------------------------------------------------------ */

  function mediaRecordFrom(item, { folderPath = '', folderName = '', stamp = 'addedAt', now = Date.now() } = {}) {
    const record = {
      path: item.path || item.id,
      name: item.name || basename(item.path || item.id),
      title: item.title || item.name || basename(item.path || item.id),
      kind: item.kind === 'video' ? 'video' : 'audio',
      extension: String(item.extension || '').toUpperCase(),
      relativePath: typeof item.relativePath === 'string' ? item.relativePath : '',
      parentFolder: typeof item.parentFolder === 'string' ? item.parentFolder : '',
      folderPath: item.folderPath || folderPath || '',
      folderName: item.folderName || folderName || '',
      [stamp]: now
    };
    const size = Number(item.size);
    if (Number.isFinite(size) && size >= 0) record.size = size;
    const modifiedAt = Number(item.modifiedAt);
    if (Number.isFinite(modifiedAt) && modifiedAt > 0) record.modifiedAt = modifiedAt;
    return record;
  }

  function normalizeMediaRecords(raw, stamp) {
    if (!Array.isArray(raw)) return [];
    const result = [];
    const seen = new Set();
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object' || typeof entry.path !== 'string' || !entry.path.trim()) continue;
      if (entry.kind !== 'audio' && entry.kind !== 'video') continue;
      const key = normalizePathKey(entry.path);
      if (seen.has(key)) continue;
      seen.add(key);
      const record = mediaRecordFrom(entry, {
        folderPath: typeof entry.folderPath === 'string' ? entry.folderPath : '',
        folderName: typeof entry.folderName === 'string' ? entry.folderName : '',
        stamp,
        now: Number.isFinite(entry[stamp]) ? entry[stamp] : 0
      });
      record.path = entry.path;
      result.push(record);
    }
    return result.sort((a, b) => (Number(b[stamp]) || 0) - (Number(a[stamp]) || 0));
  }

  function normalizeFavorites(raw) {
    return normalizeMediaRecords(raw, 'addedAt').slice(0, FAVORITES_LIMIT);
  }

  function normalizeRecentPlayed(raw) {
    return normalizeMediaRecords(raw, 'playedAt').slice(0, RECENT_PLAYED_LIMIT);
  }

  function toggleFavoriteList(list, item, { folderPath = '', folderName = '', now = Date.now(), limit = FAVORITES_LIMIT } = {}) {
    const source = normalizeFavorites(list);
    const key = normalizePathKey(item.path || item.id);
    if (source.some((entry) => normalizePathKey(entry.path) === key)) {
      return source.filter((entry) => normalizePathKey(entry.path) !== key);
    }
    return [mediaRecordFrom(item, { folderPath, folderName, stamp: 'addedAt', now }), ...source].slice(0, limit);
  }

  function recordRecentPlayedList(list, item, { folderPath = '', folderName = '', now = Date.now(), limit = RECENT_PLAYED_LIMIT } = {}) {
    const source = normalizeRecentPlayed(list);
    const key = normalizePathKey(item.path || item.id);
    const others = source.filter((entry) => normalizePathKey(entry.path) !== key);
    return [mediaRecordFrom(item, { folderPath, folderName, stamp: 'playedAt', now }), ...others].slice(0, limit);
  }

  function removeRecentPlayed(list, target) {
    const source = normalizeRecentPlayed(list);
    const rawKey = typeof target === 'string' ? target : (target && (target.path || target.id));
    const key = typeof rawKey === 'string' ? normalizePathKey(rawKey) : '';
    if (!key) return source;
    return source.filter((entry) => normalizePathKey(entry.path) !== key);
  }

  function normalizeManualOrders(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const entries = [];
    for (const [key, value] of Object.entries(raw)) {
      if (!value || typeof value !== 'object' || !Array.isArray(value.order)) continue;
      const order = value.order.filter((part) => typeof part === 'string' && part.trim());
      if (!order.length) continue;
      entries.push({
        key,
        value: {
          order,
          updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : 0
        }
      });
    }
    entries.sort((a, b) => b.value.updatedAt - a.value.updatedAt);
    const result = {};
    for (const entry of entries.slice(0, MANUAL_ORDER_LIMIT)) result[entry.key] = entry.value;
    return result;
  }

  function storeManualOrder(manualOrders, folderPath, items, now = Date.now()) {
    const next = normalizeManualOrders(manualOrders);
    next[normalizePathKey(folderPath)] = { order: toManualOrder(items), updatedAt: now };
    return normalizeManualOrders(next);
  }

  /* ------------------------------------------------------------------------
     Global shortcut capture/format helpers
     ------------------------------------------------------------------------ */

  const ACCELERATOR_KEY_NAMES = {
    ' ': 'Space', Spacebar: 'Space', Space: 'Space',
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
    Up: 'Up', Down: 'Down', Left: 'Left', Right: 'Right',
    Escape: 'Escape', Esc: 'Escape', Enter: 'Enter', Return: 'Enter', Tab: 'Tab',
    Backspace: 'Backspace', Delete: 'Delete', Del: 'Delete', Insert: 'Insert',
    Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
    Pause: 'Pause', PrintScreen: 'PrintScreen'
  };
  const MODIFIER_ALIASES = {
    control: 'Control', ctrl: 'Control',
    alt: 'Alt', option: 'Alt',
    shift: 'Shift',
    super: 'Super', meta: 'Super', win: 'Super', command: 'Super', cmd: 'Super'
  };
  const ACCELERATOR_MODIFIER_ORDER = ['Control', 'Alt', 'Shift', 'Super'];

  function normalizeAcceleratorKey(rawKey, fromEvent = false) {
    const raw = String(rawKey || '');
    if (raw === ' ') return 'Space';
    const input = raw.trim();
    if (!input) return '';
    const lower = input.toLowerCase();
    for (const [alias, name] of Object.entries(ACCELERATOR_KEY_NAMES)) {
      if (alias.trim().toLowerCase() === lower) return name;
    }
    if (/^[a-z]$/.test(lower)) return lower.toUpperCase();
    if (/^[0-9]$/.test(input)) return input;
    if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(input)) return input.toUpperCase();
    if (fromEvent && /^numpad[0-9]$/i.test(input)) return `num${input.slice(-1)}`;
    return '';
  }

  function normalizeAccelerator(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    const parts = value.split('+').map((part) => part.trim()).filter(Boolean);
    if (parts.length < 2) return '';
    const modifiers = new Set();
    let key = '';
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];
      const modifier = MODIFIER_ALIASES[part.toLowerCase()];
      if (modifier) {
        if (modifiers.has(modifier)) return '';
        modifiers.add(modifier);
        continue;
      }
      if (index !== parts.length - 1) return '';
      key = normalizeAcceleratorKey(part);
      if (!key) return '';
    }
    if (!key || !modifiers.size) return '';
    if (!modifiers.has('Control') && !modifiers.has('Alt') && !modifiers.has('Super')) return '';
    return [...ACCELERATOR_MODIFIER_ORDER.filter((name) => modifiers.has(name)), key].join('+');
  }

  function normalizeShortcuts(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const result = {};
    const used = new Set();
    for (const action of SHORTCUT_ACTIONS) {
      let accelerator = normalizeAccelerator(source[action]);
      if (!accelerator || used.has(accelerator)) {
        const fallback = DEFAULT_SHORTCUTS[action];
        accelerator = used.has(fallback) ? '' : fallback;
      }
      result[action] = accelerator;
      if (accelerator) used.add(accelerator);
    }
    return result;
  }

  function buildAcceleratorFromEvent(event) {
    if (!event) return '';
    const keyCode = String(event.code || '');
    const rawKey = String(event.key || '');
    if (['Control', 'Alt', 'Shift', 'Meta', 'OS'].includes(rawKey)) return '';
    let key = '';
    if (/^Key[A-Z]$/.test(keyCode)) key = keyCode.slice(3);
    else if (/^Digit[0-9]$/.test(keyCode)) key = keyCode.slice(5);
    else if (/^Numpad[0-9]$/.test(keyCode)) key = `num${keyCode.slice(-1)}`;
    else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(keyCode)) key = keyCode;
    else key = normalizeAcceleratorKey(rawKey, true);
    if (!key) return '';
    const modifiers = [];
    if (event.ctrlKey) modifiers.push('Control');
    if (event.altKey) modifiers.push('Alt');
    if (event.shiftKey) modifiers.push('Shift');
    if (event.metaKey) modifiers.push('Super');
    if (!modifiers.some((name) => name !== 'Shift')) return '';
    return [...modifiers, key].join('+');
  }

  function formatAccelerator(value) {
    const normalized = normalizeAccelerator(value);
    if (!normalized) return '未设置';
    const labels = {
      Control: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Super: 'Win',
      Left: '←', Right: '→', Up: '↑', Down: '↓', PageUp: 'PgUp', PageDown: 'PgDn'
    };
    return normalized.split('+').map((part) => labels[part] || part).join(' + ');
  }

  return {
    SORT_KEYS,
    SORT_DIRECTIONS,
    PLAYBACK_RATES,
    FAVORITES_LIMIT,
    RECENT_PLAYED_LIMIT,
    RECENT_FOLDERS_LIMIT,
    RECENT_FOLDERS_TOTAL_LIMIT,
    MANUAL_ORDER_LIMIT,
    SHORTCUT_ACTIONS,
    SHORTCUT_LABELS,
    DEFAULT_SHORTCUTS,
    normalizePathKey,
    basename,
    normalizePlaybackRate,
    filePathToUrl,
    sortItems,
    applyManualOrder,
    toManualOrder,
    moveItem,
    normalizeRecentFolders,
    orderRecentFolders,
    recordRecentFolder,
    updateRecentFolderItem,
    pinRecentFolder,
    removeRecentFolder,
    formatRelativeTime,
    normalizeFavorites,
    normalizeRecentPlayed,
    toggleFavoriteList,
    recordRecentPlayedList,
    removeRecentPlayed,
    normalizeManualOrders,
    storeManualOrder,
    normalizeAccelerator,
    normalizeShortcuts,
    buildAcceleratorFromEvent,
    formatAccelerator
  };
}));
