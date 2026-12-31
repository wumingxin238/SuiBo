(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SuiBoPath = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const pathKey = (value) => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const same = (first, second) => pathKey(first) === pathKey(second);

  /** Build a renamed copy of a folder item; original extension is unchanged. */
  function renamedItem(item, newPath, filename, stem, url = item.url) {
    const separator = String(item.relativePath || '').includes('/') ? '/' : '';
    const pieces = String(item.relativePath || '').split('/');
    if (pieces.length) pieces[pieces.length - 1] = filename;
    return {
      ...item,
      id: newPath,
      path: newPath,
      name: filename,
      title: stem,
      extension: item.extension,
      relativePath: separator && pieces.length > 1 ? pieces.join('/') : filename,
      url: url || item.url
    };
  }

  function migratedRecord(record, oldKey, newItem) {
    if (!record || typeof record.path !== 'string' || pathKey(record.path) !== oldKey) return record;
    const next = { ...record, path: newItem.path, name: newItem.name, title: newItem.title };
    if (typeof record.relativePath === 'string' && record.relativePath) next.relativePath = newItem.relativePath;
    delete next.url;
    delete next.id;
    return next;
  }

  function replaceKey(object, oldKey, newKey, value) {
    const result = {};
    let found = false;
    for (const [key, item] of Object.entries(object || {})) {
      if (pathKey(key) === oldKey) {
        if (!found) result[newKey] = value;
        found = true;
      } else result[key] = item;
    }
    if (!found) result[newKey] = value;
    return result;
  }

  /**
   * Move every path reference, keeping history order, stamps, manual order and
   * playback bookkeeping intact. No record is added or removed here.
   */
  function migrateSettings(settings, oldItem, newItem) {
    const oldPath = oldItem.path || oldItem.id;
    const newPath = newItem.path || newItem.id;
    const oldKey = pathKey(oldPath);
    const favorites = settings.favorites.map((entry) => migratedRecord(entry, oldKey, newItem));
    const recentPlayed = settings.recentPlayed.map((entry) => migratedRecord(entry, oldKey, newItem));
    let mediaDurations = settings.mediaDurations || {};
    const durationKey = Object.keys(mediaDurations).find((key) => key === oldPath || pathKey(key) === oldKey);
    if (durationKey !== undefined) mediaDurations = replaceKey(mediaDurations, oldKey, newPath, mediaDurations[durationKey]);
    // Manual sort entries use the scan-relative path (which can be a multi-segment path),
    // whereas durations and history use the full path.
    const oldOrderKey = pathKey(oldItem.relativePath || oldPath);
    const newOrderKey = newItem.relativePath || newPath;
    const manualOrders = {};
    for (const [folder, value] of Object.entries(settings.manualOrders || {})) {
      manualOrders[folder] = value && Array.isArray(value.order) ? {
        ...value,
        order: value.order.map((entry) => (same(entry, oldOrderKey) ? newOrderKey : entry))
      } : value;
    }
    const recentFolders = (settings.recentFolders || []).map((entry) => (
      same(entry.lastItemId, oldPath) ? { ...entry, lastItemId: newPath, lastItemTitle: newItem.title } : entry));
    return {
      favorites, recentPlayed, mediaDurations, manualOrders, recentFolders,
      lastItemId: same(settings.lastItemId, oldPath) ? newPath : settings.lastItemId
    };
  }

  return { pathKey, same, renamedItem, migrateSettings };
}));
