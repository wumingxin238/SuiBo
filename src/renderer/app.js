(function () {
  'use strict';

  // Lightweight, local-only timing marks used by the startup benchmark and
  // for diagnosing regressions on slower machines. Nothing is sent anywhere.
  const startupTimeline = {};
  window.__suiboStartup = startupTimeline;
  function markStartup(name) {
    if (startupTimeline[name] === undefined) {
      startupTimeline[name] = Math.round(performance.now());
    }
  }
  markStartup('scriptStart');

  const { PlaybackQueue, PLAYBACK_MODES } = window.SuiBoQueue;
  const Library = window.SuiBoLibrary;
  const { VideoClickGesture, CLICK_DELAY_MS: VIDEO_CLICK_DELAY_MS } = window.SuiBoClick;
  const PathMigration = window.SuiBoPath;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SETTINGS_KEY = 'suibo.settings.v1';
  const ERROR_SKIP_DELAY_MS = 1800;
  // A single low-priority worker keeps later cover/duration discovery from
  // competing with the first frame and the initial audio/video decode.
  const PREFETCH_CONCURRENCY = 1;
  const PREFETCH_START_DELAY_MS = 650;
  const PREFETCH_IDLE_TIMEOUT_MS = 1200;
  const ALLOWED_FILTERS = ['all', 'video', 'audio', 'favorites', 'recent'];
  const FOLDER_FILTERS = ['all', 'video', 'audio'];
  const PLAYBACK_MODE_LABELS = {
    all: '列表循环',
    one: '单曲循环',
    shuffle: '随机播放',
    off: '顺序播放'
  };
  const PLAYBACK_MODE_ICONS = { all: 'repeat', one: 'repeat', shuffle: 'shuffle', off: 'order' };
  const PLAYBACK_RATES = Library.PLAYBACK_RATES;
  const DEFAULT_SETTINGS = {
    volume: 0.8,
    playbackRate: 1,
    muted: false,
    repeatMode: 'all',
    shuffle: false,
    lastFolder: '',
    lastItemId: '',
    recentFolders: [],
    favorites: [],
    recentPlayed: [],
    manualOrders: {},
    mediaDurations: {},
    sortKey: 'natural',
    sortDirection: 'asc',
    closeToTray: true,
    minimizeToTray: true,
    globalShortcuts: true,
    shortcuts: Library.normalizeShortcuts({})
  };

  function byId(id) {
    return document.getElementById(id);
  }

  const ui = {
    titlebarNow: byId('titlebarNow'),
    minBtn: byId('minBtn'),
    maxBtn: byId('maxBtn'),
    closeBtn: byId('closeBtn'),
    openFolderBtn: byId('openFolderBtn'),
    emptyOpenBtn: byId('emptyOpenBtn'),
    changeFolderBtn: byId('changeFolderBtn'),
    refreshBtn: byId('refreshBtn'),
    rescanBtn: byId('rescanBtn'),
    clearSearchBtn: byId('clearSearchBtn'),
    recentFolders: byId('recentFolders'),
    recentFolderList: byId('recentFolderList'),
    clearRecentFoldersBtn: byId('clearRecentFoldersBtn'),
    searchInput: byId('searchInput'),
    filterRow: byId('filterRow'),
    filterCountAll: byId('filterCountAll'),
    filterCountVideo: byId('filterCountVideo'),
    filterCountAudio: byId('filterCountAudio'),
    filterCountFavorites: byId('filterCountFavorites'),
    filterCountRecent: byId('filterCountRecent'),
    sortSelect: byId('sortSelect'),
    sortDirectionBtn: byId('sortDirectionBtn'),
    sortDirectionLabel: byId('sortDirectionLabel'),
    totalBadge: byId('totalBadge'),
    playlist: byId('playlist'),
    libraryDot: byId('libraryDot'),
    libraryStatus: byId('libraryStatus'),
    folderName: byId('folderName'),
    folderSummary: byId('folderSummary'),
    folderPath: byId('folderPath'),
    surface: byId('playerSurface'),
    media: byId('media'),
    audioArt: byId('audioArt'),
    audioFloatText: byId('audioFloatText'),
    coverLetter: byId('coverLetter'),
    vinylLetter: byId('vinylLetter'),
    emptyOverline: byId('emptyOverline'),
    emptyTitle: byId('emptyTitle'),
    emptyCopy: byId('emptyCopy'),
    emptyNote: byId('emptyNote'),
    errorOverlay: byId('errorOverlay'),
    errorTitle: byId('errorTitle'),
    errorMessage: byId('errorMessage'),
    errorFile: byId('errorFile'),
    errorCountdown: byId('errorCountdown'),
    errorOpenBtn: byId('errorOpenBtn'),
    errorSkipBtn: byId('errorSkipBtn'),
    nowPill: byId('nowPill'),
    statusLabel: byId('statusLabel'),
    queuePos: byId('queuePos'),
    fullscreenBtn: byId('fullscreenBtn'),
    playerOverlay: byId('playerOverlay'),
    kindBadge: byId('kindBadge'),
    currentFolderTag: byId('currentFolderTag'),
    currentTitle: byId('currentTitle'),
    currentMeta: byId('currentMeta'),
    seekWrap: byId('seekWrap'),
    bufferedBar: byId('bufferedBar'),
    playedBar: byId('playedBar'),
    seekThumb: byId('seekThumb'),
    seekSlider: byId('seekSlider'),
    currentTime: byId('currentTime'),
    durationTime: byId('durationTime'),
    muteBtn: byId('muteBtn'),
    volumeSlider: byId('volumeSlider'),
    volumeValue: byId('volumeValue'),
    prevBtn: byId('prevBtn'),
    playBtn: byId('playBtn'),
    nextBtn: byId('nextBtn'),
    modeBtn: byId('modeBtn'),
    rateBtn: byId('rateBtn'),
    rateValue: byId('rateValue'),
    rateMenu: byId('rateMenu'),
    rateOptions: byId('rateOptions'),
    externalBtn: byId('externalBtn'),
    revealBtn: byId('revealBtn'),
    settingsBtn: byId('settingsBtn'),
    settingsOverlay: byId('settingsOverlay'),
    clearRecentPlayedBtn: byId('clearRecentPlayedBtn'),
    confirmOverlay: byId('confirmOverlay'),
    confirmTitle: byId('confirmTitle'),
    confirmMessage: byId('confirmMessage'),
    confirmCancelBtn: byId('confirmCancelBtn'),
    confirmAcceptBtn: byId('confirmAcceptBtn'),
    settingsPanel: document.querySelector('.settings-panel'),
    settingsCloseBtn: byId('settingsCloseBtn'),
    closeToTrayToggle: byId('closeToTrayToggle'),
    minimizeToTrayToggle: byId('minimizeToTrayToggle'),
    globalShortcutsToggle: byId('globalShortcutsToggle'),
    shortcutList: byId('shortcutList'),
    shortcutStatus: byId('shortcutStatus'),
    resetShortcutsBtn: byId('resetShortcutsBtn'),
    quitAppBtn: byId('quitAppBtn'),
    dropOverlay: byId('dropOverlay'),
    toastHost: byId('toastHost'),
    trackMenu: byId('trackMenu'),
    trackMenuRename: byId('trackMenuRename'),
    trackMenuReveal: byId('trackMenuReveal'),
    renameOverlay: byId('renameOverlay'),
    renameForm: byId('renameForm'),
    renameInput: byId('renameInput'),
    renameExtension: byId('renameExtension'),
    renameError: byId('renameError'),
    renameCancelBtn: byId('renameCancelBtn'),
    renameSubmitBtn: byId('renameSubmitBtn')
  };

  const media = ui.media;

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function readSettings() {
    const result = { ...DEFAULT_SETTINGS };
    try {
      const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return result;
      if (typeof raw.volume === 'number' && Number.isFinite(raw.volume)) {
        result.volume = clamp(raw.volume, 0, 1);
      }
      if (typeof raw.muted === 'boolean') result.muted = raw.muted;
      result.playbackRate = Library.normalizePlaybackRate(raw.playbackRate);
      // Older builds stored shuffle and repeat independently. Fold such saved
      // settings into one exclusive mode; random takes precedence on conflict.
      const storedMode = raw.shuffle === true
        ? 'shuffle'
        : (raw.repeatMode === 'one' || raw.repeatMode === 'off' ? raw.repeatMode : 'all');
      if (PLAYBACK_MODES.includes(storedMode)) {
        result.repeatMode = storedMode === 'one' || storedMode === 'off' ? storedMode : 'all';
        result.shuffle = storedMode === 'shuffle';
      }
      if (typeof raw.lastFolder === 'string') result.lastFolder = raw.lastFolder;
      if (typeof raw.lastItemId === 'string') result.lastItemId = raw.lastItemId;
      result.recentFolders = Library.normalizeRecentFolders(raw.recentFolders);
      result.favorites = Library.normalizeFavorites(raw.favorites);
      result.recentPlayed = Library.normalizeRecentPlayed(raw.recentPlayed);
      result.manualOrders = Library.normalizeManualOrders(raw.manualOrders);
      result.mediaDurations = normalizeStoredDurations(raw.mediaDurations);
      if (Library.SORT_KEYS.includes(raw.sortKey)) result.sortKey = raw.sortKey;
      if (Library.SORT_DIRECTIONS.includes(raw.sortDirection)) result.sortDirection = raw.sortDirection;
      if (typeof raw.closeToTray === 'boolean') result.closeToTray = raw.closeToTray;
      if (typeof raw.minimizeToTray === 'boolean') result.minimizeToTray = raw.minimizeToTray;
      if (typeof raw.globalShortcuts === 'boolean') result.globalShortcuts = raw.globalShortcuts;
      result.shortcuts = Library.normalizeShortcuts(raw.shortcuts);
    } catch {
      // Corrupt or unavailable storage falls back to safe defaults.
    }
    return result;
  }

  let settings = readSettings();
  const queue = new PlaybackQueue({
    repeatMode: settings.repeatMode,
    shuffle: settings.shuffle
  });

  const state = {
    scanning: false,
    scanToken: 0,
    scan: null,
    items: [],
    naturalItems: [],
    folderPath: '',
    search: '',
    filter: 'all',
    // Which list currently owns playback: the open folder or the favorites view.
    // The view filter can change independently without interrupting playback.
    queueSource: 'folder',
    searchTextById: new Map(),
    mediaState: 'idle',
    loadedId: null,
    durationById: new Map(),
    thumbCache: new Map(),
    rowById: new Map(),
    scanGeneration: 0,
    loadSequence: 0,
    isSeeking: false,
    errorStreak: 0,
    errorSkipTimer: null,
    errorTickTimer: null,
    lastScanError: '',
    dragDepth: 0,
    desktopState: null,
    shortcutCaptureAction: null,
    manualDragId: null,
    dropTarget: null,
    sortRefreshTimer: null,
    durationPersistTimer: null,
    doubleClickMs: VIDEO_CLICK_DELAY_MS,
    videoClickTimer: null,
    clickGesture: null,
    menuTargetId: null,
    menuReturnFocus: null,
    renameTargetId: null,
    renameReturnFocus: null,
    renameBusy: false,
    rateMenuOpen: false,
    confirmAction: null,
    mediaSessionMetaKey: '',
    lastTraySignature: '',
    prefetchEpoch: 0,
    prefetchTimer: null,
    prefetchIdleHandle: null
  };

  /* ------------------------------------------------------------------------
     Small utilities
     ------------------------------------------------------------------------ */

  function pad2(number) {
    return String(number).padStart(2, '0');
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
    const whole = Math.floor(seconds);
    const hours = Math.floor(whole / 3600);
    const minutes = Math.floor((whole % 3600) / 60);
    const secs = whole % 60;
    return hours > 0 ? `${hours}:${pad2(minutes)}:${pad2(secs)}` : `${pad2(minutes)}:${pad2(secs)}`;
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '';
    if (bytes < 1024) return `${Math.round(bytes)} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let value = bytes / 1024;
    let index = 0;
    while (value >= 1024 && index < units.length - 1) {
      value /= 1024;
      index += 1;
    }
    const digits = value >= 100 ? 0 : value >= 10 ? 1 : 1;
    return `${value.toFixed(digits)} ${units[index]}`;
  }

  function folderKey(pathValue) {
    let text = String(pathValue || '').replace(/\//g, '\\').toLowerCase();
    while (text.length > 3 && text.endsWith('\\')) text = text.slice(0, -1);
    return text;
  }

  function sameFsPath(first, second) {
    return String(first || '').replace(/\//g, '\\').toLowerCase() === String(second || '').replace(/\//g, '\\').toLowerCase();
  }

  function relativeDirOf(item) {
    const relative = String(item.relativePath || '');
    if (!/[\\/]/.test(relative)) return '';
    return relative.replace(/[\\/][^\\/]*$/, '');
  }

  function toneFor(id) {
    let hash = 2166136261;
    for (let index = 0; index < id.length; index += 1) {
      hash ^= id.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0) % 5;
  }

  function coverLetter(title) {
    const source = String(title || '').trim();
    const stripped = source.replace(/^[\s\d._\-–—·•()[\]{}【】#]+/u, '').trim();
    const letters = Array.from(stripped || source || '♪');
    return (letters[0] || '♪').toLocaleUpperCase('zh-CN');
  }

  function iconElement(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.appendChild(use);
    return svg;
  }

  function persist(patch) {
    Object.assign(settings, patch || {});
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Persistence is best-effort; playback keeps working without storage.
    }
  }

  function formatPlaybackRate(rate) {
    return `${Library.normalizePlaybackRate(rate)}×`;
  }

  function applyPlaybackRate({ announce = false } = {}) {
    const rate = Library.normalizePlaybackRate(settings.playbackRate);
    // Keep the pitch natural; only the speed changes.
    if (media.playbackRate !== rate) media.playbackRate = rate;
    if (media.defaultPlaybackRate !== rate) media.defaultPlaybackRate = rate;
    if ('preservesPitch' in media) media.preservesPitch = true;
    if (ui.rateValue) ui.rateValue.textContent = formatPlaybackRate(rate);
    if (ui.rateBtn) {
      ui.rateBtn.setAttribute('aria-label', `播放速度：${rate} 倍`);
      ui.rateBtn.classList.toggle('is-active', rate !== 1);
      ui.rateBtn.title = `播放速度 ${formatPlaybackRate(rate)} · 点击切换（Shift + , / .）`;
    }
    if (ui.rateOptions) {
      ui.rateOptions.querySelectorAll('[data-rate]').forEach((button) => {
        button.setAttribute('aria-checked', String(Number(button.dataset.rate) === rate));
      });
    }
    if (announce) showToast(`播放速度 · ${formatPlaybackRate(rate)}`);
  }

  function setPlaybackRate(value, { announce = false } = {}) {
    cancelVideoClick();
    const rate = Library.normalizePlaybackRate(value);
    persist({ playbackRate: rate });
    applyPlaybackRate({ announce });
  }

  function cyclePlaybackRate(direction = 1) {
    const current = Library.normalizePlaybackRate(settings.playbackRate);
    const index = PLAYBACK_RATES.indexOf(current);
    const next = (index + direction + PLAYBACK_RATES.length) % PLAYBACK_RATES.length;
    setPlaybackRate(PLAYBACK_RATES[next], { announce: true });
  }

  function cancelVideoClick() {
    if (state.clickGesture) state.clickGesture.cancel();
    state.videoClickTimer = null;
  }

  /* ------------------------------------------------------------------------
     Library helpers: sorting, favorites, history & recent folders
     ------------------------------------------------------------------------ */

  function normalizeStoredDurations(raw) {
    const result = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
    let count = 0;
    for (const [id, value] of Object.entries(raw)) {
      if (count >= 2000) break;
      const duration = Number(value);
      if (typeof id !== 'string' || !id || !Number.isFinite(duration) || duration <= 0) continue;
      result[id] = Math.round(duration * 1000) / 1000;
      count += 1;
    }
    return result;
  }

  function isFolderFilter(filter = state.filter) {
    return FOLDER_FILTERS.includes(filter);
  }

  function isExternalFilter(filter = state.filter) {
    return filter === 'favorites' || filter === 'recent';
  }

  function recordToItem(record) {
    return { ...record, id: record.path, url: record.url || Library.filePathToUrl(record.path) };
  }

  function recordSearchText(record) {
    return `${record.title || ''}\n${record.name || ''}\n${record.relativePath || ''}\n${record.parentFolder || ''}\n${record.folderName || ''}`.toLocaleLowerCase('zh-CN');
  }

  function isFavorite(item) {
    const key = Library.normalizePathKey(item && (item.path || item.id));
    return settings.favorites.some((record) => Library.normalizePathKey(record.path) === key);
  }

  function knownDurationFor(item) {
    if (!item) return 0;
    const inFolder = state.durationById.get(item.id);
    if (Number.isFinite(inFolder) && inFolder > 0) return inFolder;
    const stored = Number(settings.mediaDurations[item.id]);
    return Number.isFinite(stored) && stored > 0 ? stored : 0;
  }

  function sortFolderItems(rawItems, folderPath) {
    const raw = Array.isArray(rawItems) ? rawItems : [];
    const sortKey = Library.SORT_KEYS.includes(settings.sortKey) ? settings.sortKey : 'natural';
    if (sortKey === 'manual') {
      const stored = settings.manualOrders[Library.normalizePathKey(folderPath)];
      return stored ? Library.applyManualOrder(raw, stored.order) : raw.slice();
    }
    return Library.sortItems(raw, {
      key: sortKey,
      direction: settings.sortDirection,
      durations: state.durationById
    });
  }

  function sortedFavoriteItems() {
    const items = settings.favorites.map(recordToItem);
    const key = settings.sortKey === 'manual' ? 'natural' : settings.sortKey;
    return Library.sortItems(items, {
      key,
      direction: settings.sortDirection,
      durations: (item) => knownDurationFor(item)
    });
  }

  function sortExternalItems() {
    const query = state.search.trim().toLocaleLowerCase('zh-CN');
    if (state.filter === 'favorites') {
      return sortedFavoriteItems()
        .filter((item) => !query || recordSearchText(item).includes(query));
    }
    if (state.filter === 'recent' && state.queueSource === 'recent') {
      // Rows must follow the queue that Next/Previous actually walk. Playing
      // a row updates its history recency immediately, without reordering the
      // Recent playback already in progress.
      const historyKeys = new Set(settings.recentPlayed.map((record) => Library.normalizePathKey(record.path)));
      return queue.items.filter((item) => historyKeys.has(Library.normalizePathKey(item.path || item.id))
        && (!query || recordSearchText(item).includes(query)));
    }
    return sortedRecentItems({ query });
  }

  function sortedRecentItems({ query = '' } = {}) {
    // Recent is a history view, not a folder view. Its order is always newest
    // played first; changing the folder sort must never reshuffle this queue.
    return Library.normalizeRecentPlayed(settings.recentPlayed)
      .filter((record) => !query || recordSearchText(record).includes(query))
      .map(recordToItem);
  }

  function applyFolderOrder({ render = isFolderFilter(), focusCurrent = false, preserveScroll = false } = {}) {
    if (!state.naturalItems.length) {
      if (state.queueSource === 'favorites') {
        queue.setItems(sortedFavoriteItems());
        syncModeUI();
        syncPlaybackUI();
        updateQueuePosition();
      }
      if (render) renderPlaylist({ focusCurrent });
      return false;
    }
    const savedScroll = ui.playlist.scrollTop;
    const ordered = sortFolderItems(state.naturalItems, state.folderPath);
    const changed = ordered.some((item, index) => !state.items[index] || state.items[index].id !== item.id);
    state.items = ordered;
    if (state.scan) state.scan = { ...state.scan, items: ordered };
    // A Recent snapshot only changes when the user refreshes/re-enters Recent.
    // Folder sort updates (including late duration probes) must not rebuild it.
    if (state.queueSource === 'favorites') queue.setItems(sortedFavoriteItems());
    else if (state.queueSource !== 'recent') queue.setItems(ordered);
    syncModeUI();
    if (render) renderPlaylist({ focusCurrent });
    if (preserveScroll && !focusCurrent) ui.playlist.scrollTop = savedScroll;
    syncPlaybackUI();
    updateQueuePosition();
    return changed;
  }

  function scheduleDurationSort() {
    if (settings.sortKey !== 'duration' || state.sortRefreshTimer !== null) return;
    state.sortRefreshTimer = window.setTimeout(() => {
      state.sortRefreshTimer = null;
      if (settings.sortKey !== 'duration') return;
      const savedScroll = ui.playlist.scrollTop;
      applyFolderOrder({ render: isFolderFilter(), preserveScroll: true });
      if (isExternalFilter()) {
        renderPlaylist();
        ui.playlist.scrollTop = savedScroll;
      }
    }, 260);
  }

  /* ------------------------------------------------------------------------
     Toasts, status & empty state copy
     ------------------------------------------------------------------------ */

  function showToast(message, type = 'info', duration = 2800) {
    if (!message) return;
    while (ui.toastHost.children.length >= 3) ui.toastHost.firstElementChild.remove();
    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const mark = document.createElement('span');
    mark.className = 'toast-mark';
    const text = document.createElement('span');
    text.textContent = message;
    toast.append(mark, text);
    ui.toastHost.appendChild(toast);
    const timeout = type === 'error' ? Math.max(duration, 4200) : duration;
    window.setTimeout(() => {
      toast.classList.add('is-leaving');
      window.setTimeout(() => toast.remove(), 240);
    }, timeout);
  }

  /* ------------------------------------------------------------------------
     Recent folders, favorites history, desktop integration & media session
     ------------------------------------------------------------------------ */

  function rememberRecentFolder(folderPath, folderName) {
    if (!folderPath) return;
    settings.recentFolders = Library.recordRecentFolder(settings.recentFolders, {
      path: folderPath,
      name: folderName || Library.basename(folderPath),
      openedAt: Date.now()
    });
    persist({ recentFolders: settings.recentFolders });
    renderRecentFolders();
  }

  function renderRecentFolders() {
    if (!ui.recentFolders || !ui.recentFolderList) return;
    const records = Library.orderRecentFolders(settings.recentFolders);
    ui.recentFolders.hidden = records.length === 0;
    ui.clearRecentFoldersBtn.disabled = records.length === 0;
    const fragment = document.createDocumentFragment();
    const activeKey = Library.normalizePathKey(state.folderPath);

    for (const entry of records) {
      const card = document.createElement('div');
      card.className = 'recent-card';
      card.dataset.path = entry.path;
      card.classList.toggle('is-pinned', Boolean(entry.pinned));
      const isActive = Boolean(activeKey) && Library.normalizePathKey(entry.path) === activeKey;
      card.classList.toggle('is-active', isActive);

      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'recent-open';
      open.dataset.action = 'open-recent';
      open.title = entry.path;
      open.setAttribute('aria-label', `打开最近文件夹 ${entry.name}`);
      if (isActive) open.setAttribute('aria-current', 'page');

      const icon = document.createElement('span');
      icon.className = 'recent-icon';
      icon.appendChild(iconElement(entry.pinned ? 'pin' : 'folder'));
      const copy = document.createElement('span');
      copy.className = 'recent-copy';
      const name = document.createElement('strong');
      name.textContent = entry.name || Library.basename(entry.path);
      const meta = document.createElement('small');
      meta.textContent = entry.lastItemTitle ? `上次播放 · ${entry.lastItemTitle}` : '还没播放过';
      meta.title = meta.textContent;
      copy.append(name, meta);
      open.append(icon, copy);

      const time = document.createElement('span');
      time.className = 'recent-time';
      time.textContent = Library.formatRelativeTime(entry.openedAt);
      if (entry.openedAt > 0) time.title = new Date(entry.openedAt).toLocaleString('zh-CN');

      const actions = document.createElement('div');
      actions.className = 'recent-actions';
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'recent-action recent-pin';
      pin.dataset.action = 'pin-recent';
      pin.setAttribute('aria-pressed', String(Boolean(entry.pinned)));
      pin.setAttribute('aria-label', `${entry.pinned ? '取消置顶' : '置顶'} ${entry.name}`);
      pin.title = entry.pinned ? '取消置顶' : '置顶此文件夹';
      pin.appendChild(iconElement('pin'));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'recent-action recent-remove';
      remove.dataset.action = 'remove-recent';
      remove.setAttribute('aria-label', `从最近记录移除 ${entry.name}`);
      remove.title = '从最近记录移除';
      remove.appendChild(iconElement('x'));
      actions.append(pin, remove);
      card.append(open, time, actions);
      fragment.appendChild(card);
    }
    ui.recentFolderList.replaceChildren(fragment);
  }

  function findMediaRecord(id) {
    const key = Library.normalizePathKey(id);
    return [...settings.favorites, ...settings.recentPlayed]
      .find((entry) => Library.normalizePathKey(entry.path) === key) || null;
  }

  function folderFromMediaPath(pathValue) {
    const value = String(pathValue || '');
    const index = Math.max(value.lastIndexOf('\\'), value.lastIndexOf('/'));
    return index > 0 ? value.slice(0, index) : '';
  }

  function recordStartedItem(item) {
    const inFolder = Boolean(state.folderPath) && state.items.some((entry) => sameFsPath(entry.path, item.path));
    const folderPath = inFolder ? state.folderPath : (item.folderPath || folderFromMediaPath(item.path));
    const folderName = inFolder
      ? ((state.scan && state.scan.folderName) || Library.basename(state.folderPath))
      : (item.folderName || Library.basename(folderPath));
    const recentPlayed = Library.recordRecentPlayedList(settings.recentPlayed, item, {
      folderPath,
      folderName
    });
    persist({ recentPlayed });

    if (folderPath) {
      const updated = Library.updateRecentFolderItem(settings.recentFolders, folderPath, item);
      if (updated !== settings.recentFolders) {
        settings.recentFolders = updated;
        persist({ recentFolders: updated });
        renderRecentFolders();
      }
    }
    updateLibraryCounts();
    // Recording a play updates history recency, not queue membership. Do not
    // rebuild a Recent queue here: that used to move every newly started item
    // to the front of Next's order and trap playback between the top two.
    if (state.filter === 'recent') {
      const savedScroll = ui.playlist.scrollTop;
      renderPlaylist();
      ui.playlist.scrollTop = savedScroll;
    }
  }

  function shortcutActionLabel(action) {
    return Library.SHORTCUT_LABELS[action] || action;
  }

  function renderShortcutRows() {
    if (!ui.shortcutList) return;
    const capturing = state.shortcutCaptureAction;
    const results = state.desktopState && state.desktopState.globalShortcutResults
      ? state.desktopState.globalShortcutResults
      : {};
    for (const button of ui.shortcutList.querySelectorAll('.shortcut-capture')) {
      const action = button.dataset.shortcutAction;
      const label = shortcutActionLabel(action);
      const current = settings.shortcuts[action] || '';
      const isCapturing = capturing === action;
      const result = results[action];
      const value = button.querySelector('.shortcut-value');
      const hint = button.querySelector('.shortcut-hint');
      if (value) value.textContent = isCapturing ? '请按下新的组合键…' : Library.formatAccelerator(current);
      let hintText = '点击录制';
      if (isCapturing) hintText = 'Esc 取消';
      else if (!settings.globalShortcuts) hintText = '已停用';
      else if (result && result.ok) hintText = result.simulated ? '模拟启用' : '已生效';
      else if (result && result.error && result.error !== 'disabled') hintText = '未生效';
      if (hint) {
        hint.textContent = hintText;
        hint.title = (result && result.error) || '';
      }
      button.disabled = Boolean(capturing) && !isCapturing;
      button.classList.toggle('is-capturing', isCapturing);
      button.setAttribute('aria-label', isCapturing
        ? `正在录制${label}快捷键，按 Esc 取消`
        : `录制${label}快捷键，当前 ${Library.formatAccelerator(current)}`);
    }
  }

  function updateShortcutStatus() {
    if (!ui.shortcutStatus) return;
    const active = Library.SHORTCUT_ACTIONS.filter((action) => settings.shortcuts[action]);
    const results = state.desktopState && state.desktopState.globalShortcutResults
      ? state.desktopState.globalShortcutResults
      : {};
    const failed = active.filter((action) => results[action] && !results[action].ok && results[action].error !== 'disabled');
    ui.shortcutStatus.classList.remove('is-ok', 'is-error');
    let text = '正在检查快捷键状态…';
    if (state.shortcutCaptureAction) {
      text = `正在录制「${shortcutActionLabel(state.shortcutCaptureAction)}」快捷键，直接按下组合键，Esc 取消。`;
    } else if (!settings.globalShortcuts) {
      text = '全局快捷键已关闭；系统媒体键仍可通过 Windows 媒体控制使用。';
    } else if (state.desktopState) {
      if (state.desktopState.testMode && failed.length === 0) {
        ui.shortcutStatus.classList.add('is-ok');
        text = `测试模式：已模拟启用 ${active.length} 个全局快捷键。`;
      } else if (failed.length) {
        ui.shortcutStatus.classList.add('is-error');
        text = `有 ${failed.length} 个快捷键未生效：${failed.map(shortcutActionLabel).join('、')}。可能被其他程序占用，点击对应按键重新录制。`;
      } else {
        ui.shortcutStatus.classList.add('is-ok');
        text = `已启用 ${active.length} 个全局快捷键，切到其他窗口时也可使用。`;
      }
    }
    ui.shortcutStatus.textContent = text;
  }

  function renderSettingsUI() {
    if (!ui.settingsOverlay) return;
    applyPlaybackRate();
    ui.closeToTrayToggle.checked = Boolean(settings.closeToTray);
    ui.minimizeToTrayToggle.checked = Boolean(settings.minimizeToTray);
    ui.globalShortcutsToggle.checked = Boolean(settings.globalShortcuts);
    renderShortcutRows();
    updateShortcutStatus();
  }

  async function syncDesktopSettings() {
    const payload = {
      closeToTray: Boolean(settings.closeToTray),
      minimizeToTray: Boolean(settings.minimizeToTray),
      globalShortcuts: Boolean(settings.globalShortcuts),
      shortcuts: { ...settings.shortcuts }
    };
    try {
      if (window.suibo && typeof window.suibo.syncDesktopSettings === 'function') {
        const result = await window.suibo.syncDesktopSettings(payload);
        if (result) state.desktopState = result;
      }
    } catch {
      // Running outside Electron (or during shutdown): keep the local preferences.
    }
    renderSettingsUI();
  }

  function openSettings() {
    if (!ui.settingsOverlay) return;
    ui.settingsOverlay.hidden = false;
    ui.settingsBtn.setAttribute('aria-expanded', 'true');
    renderSettingsUI();
    window.requestAnimationFrame(() => {
      if (!ui.settingsOverlay.hidden) ui.settingsPanel.focus({ preventScroll: true });
    });
  }

  function closeSettings({ restoreFocus = true } = {}) {
    if (!ui.settingsOverlay || ui.settingsOverlay.hidden) return;
    state.shortcutCaptureAction = null;
    ui.settingsOverlay.hidden = true;
    ui.settingsBtn.setAttribute('aria-expanded', 'false');
    renderSettingsUI();
    if (restoreFocus) ui.settingsBtn.focus({ preventScroll: true });
  }

  function trapSettingsFocus(event) {
    const focusable = [...ui.settingsPanel.querySelectorAll(
      'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])'
    )].filter((element) => !element.hidden && element.offsetParent !== null);
    if (!focusable.length) {
      event.preventDefault();
      ui.settingsPanel.focus({ preventScroll: true });
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (!ui.settingsPanel.contains(active)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    } else if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function beginShortcutCapture(action) {
    if (!Library.SHORTCUT_ACTIONS.includes(action)) return;
    state.shortcutCaptureAction = state.shortcutCaptureAction === action ? null : action;
    renderSettingsUI();
    if (state.shortcutCaptureAction) {
      showToast(`请按下「${shortcutActionLabel(action)}」的新快捷键，按 Esc 取消。`, 'info', 2200);
    }
  }

  function handleShortcutCaptureKey(event) {
    const action = state.shortcutCaptureAction;
    if (!action) return false;
    event.preventDefault();
    if (event.repeat) return true;
    if (event.key === 'Escape') {
      state.shortcutCaptureAction = null;
      renderSettingsUI();
      showToast('已取消快捷键录制', 'info', 1400);
      return true;
    }
    const combo = Library.buildAcceleratorFromEvent(event);
    if (!combo) {
      if (!['Control', 'Alt', 'Shift', 'Meta', 'OS'].includes(event.key)) {
        showToast('请同时按下 Ctrl、Alt 或 Win 与一个按键。', 'info', 2200);
      }
      return true;
    }
    const conflict = Library.SHORTCUT_ACTIONS.find((other) => (
      other !== action && settings.shortcuts[other] === combo
    ));
    if (conflict) {
      showToast(`这个组合键已用于「${shortcutActionLabel(conflict)}」，请换一个。`, 'error', 2600);
      return true;
    }
    const label = shortcutActionLabel(action);
    persist({ shortcuts: { ...settings.shortcuts, [action]: combo } });
    state.shortcutCaptureAction = null;
    renderSettingsUI();
    void syncDesktopSettings();
    showToast(`「${label}」已设为 ${Library.formatAccelerator(combo)}`, 'info', 1900);
    return true;
  }

  function mediaSessionArtworkUrl() {
    return new URL('../assets/icon.png', window.location.href).href;
  }

  function syncMediaSessionPosition(current, duration) {
    if (!('mediaSession' in navigator)) return;
    try {
      if (!queue.currentItem || state.loadedId !== queue.currentId || !(duration > 0)) {
        navigator.mediaSession.setPositionState();
        return;
      }
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: Number.isFinite(media.playbackRate) && media.playbackRate > 0 ? media.playbackRate : 1,
        position: clamp(current, 0, duration)
      });
    } catch {
      // Position sync is optional and varies slightly across Chromium builds.
    }
  }

  function updateMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      const session = navigator.mediaSession;
      const item = queue.currentItem;
      if (!item) {
        session.metadata = null;
        session.playbackState = 'none';
        state.mediaSessionMetaKey = '';
        return;
      }
      const metaKey = `${item.id}\u0000${item.title}\u0000${item.kind}`;
      if (state.mediaSessionMetaKey !== metaKey && typeof MediaMetadata === 'function') {
        session.metadata = new MediaMetadata({
          title: item.title,
          artist: item.parentFolder || (state.scan && state.scan.folderName) || '随播',
          album: '随播 · 本地影音',
          artwork: [{ src: mediaSessionArtworkUrl(), sizes: '512x512', type: 'image/png' }]
        });
        state.mediaSessionMetaKey = metaKey;
      }
      const active = state.mediaState === 'playing' || state.mediaState === 'buffering' || state.mediaState === 'loading';
      session.playbackState = active ? 'playing' : (state.loadedId === item.id ? 'paused' : 'none');
    } catch {
      // Media Session metadata must never interfere with playback.
    }
  }

  function registerMediaSessionHandlers() {
    if (!('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    const bind = (action, handler) => {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // Browsers expose different subsets of Media Session actions.
      }
    };
    bind('play', () => {
      if (!queue.currentItem || state.mediaState === 'error') return;
      if (state.mediaState === 'paused' || state.mediaState === 'ended' || media.paused) togglePlayback();
    });
    bind('pause', () => {
      if (!queue.currentItem) return;
      if (state.mediaState === 'playing' || state.mediaState === 'buffering') {
        if (!media.paused) {
          state.mediaState = 'paused';
          syncPlaybackUI();
          media.pause();
        }
      }
    });
    bind('stop', () => {
      if (!queue.currentItem) return;
      if (!media.paused) {
        state.mediaState = 'paused';
        syncPlaybackUI();
        media.pause();
      }
    });
    bind('previoustrack', () => previousTrack());
    bind('nexttrack', () => nextTrack());
    bind('seekbackward', (details) => seekBy(-((details && details.seekOffset) || 10)));
    bind('seekforward', (details) => seekBy((details && details.seekOffset) || 10));
    bind('seekto', (details) => {
      if (!queue.currentItem || state.loadedId !== queue.currentId || !details) return;
      const duration = getDuration();
      if (!(duration > 0) || !Number.isFinite(Number(details.seekTime))) return;
      try {
        media.currentTime = clamp(Number(details.seekTime), 0, duration);
        updateProgressUI();
      } catch {
        // Ignore transient seek failures while loading.
      }
    });
  }

  function updateDesktopTrayStatus() {
    const item = queue.currentItem;
    const active = state.mediaState === 'playing' || state.mediaState === 'buffering' || state.mediaState === 'loading';
    const title = item ? item.title : '';
    const playing = Boolean(item) && active;
    const signature = `${playing ? '1' : '0'}\u0000${title}`;
    if (signature === state.lastTraySignature) return;
    state.lastTraySignature = signature;
    try {
      if (window.suibo && typeof window.suibo.updateTrayStatus === 'function') {
        const task = window.suibo.updateTrayStatus({ title, playing });
        if (task && typeof task.catch === 'function') task.catch(() => {});
      }
    } catch {
      // Tray status is best-effort while the app is closing.
    }
  }

  function onDesktopCommand(command) {
    if (command === 'toggle-playback') togglePlayback();
    else if (command === 'previous-track') previousTrack();
    else if (command === 'next-track') nextTrack();
  }

  function setLibraryStatus(kind, text) {
    ui.libraryDot.classList.remove('is-ready', 'is-busy', 'is-error');
    if (kind === 'ready') ui.libraryDot.classList.add('is-ready');
    else if (kind === 'busy') ui.libraryDot.classList.add('is-busy');
    else if (kind === 'error') ui.libraryDot.classList.add('is-error');
    ui.libraryStatus.textContent = text;
    ui.libraryStatus.title = text;
  }

  function setReadyLibraryStatus() {
    if (!state.scan) {
      setLibraryStatus('idle', '尚未选择文件夹');
      return;
    }
    if (!state.items.length) setLibraryStatus('error', '未发现可播放的影音');
    else setLibraryStatus('ready', `${state.items.length} 项已就绪`);
  }

  const EMPTY_COPY = {
    welcome: {
      overline: '把文件夹交给随播',
      line1: '整个文件夹，',
      line2: '一首接一首。',
      copy: '视频和音乐会自动排好队。列表循环、单曲循环、随机播放或顺序播放，一键切换。',
      note: 'MP4 · WebM · MKV · MP3 · FLAC · WAV 等　/　也可以直接把文件夹拖进来'
    },
    'no-media': {
      overline: '这里暂时安静',
      line1: '这个文件夹里，',
      line2: '还没有影音。',
      copy: '支持 MP4 / WebM / MOV / MKV 视频与 MP3 / FLAC / WAV 音乐等格式。换一个文件夹试试，或放入文件后再重新扫描。',
      note: '不支持的文件格式和隐藏目录会被自动跳过'
    },
    error: {
      overline: '读取文件夹时出了点状况',
      line1: '这个文件夹，',
      line2: '暂时打不开。',
      copy: '请检查文件夹是否仍然存在、是否可访问，然后重新选择。',
      note: '你的文件不会被修改或移动'
    },
    'restore-error': {
      overline: '欢迎回来 · 上次的位置不可用',
      line1: '上次的文件夹，',
      line2: '暂时找不到。',
      copy: '它可能已被移动、删除或当前不可访问。重新选择一个文件夹，随播会继续陪你把影音播完。',
      note: '文件夹重新可用后，也可以直接选择它'
    }
  };

  function setEmptyCopy(mode, detail = '') {
    const spec = EMPTY_COPY[mode] || EMPTY_COPY.welcome;
    ui.emptyOverline.textContent = spec.overline;
    const emphasis = document.createElement('em');
    emphasis.textContent = spec.line2;
    ui.emptyTitle.replaceChildren(document.createTextNode(spec.line1), document.createElement('br'), emphasis);
    ui.emptyCopy.textContent = mode === 'error' || mode === 'restore-error' ? (detail || spec.copy) : spec.copy;
    ui.emptyNote.textContent = spec.note;
  }

  /* ------------------------------------------------------------------------
     Volume & mode UI
     ------------------------------------------------------------------------ */

  function applyVolumeSettings() {
    const volume = clamp(Number(settings.volume) || 0, 0, 1);
    media.volume = volume;
    media.muted = Boolean(settings.muted);
    const percent = Math.round(volume * 100);
    ui.volumeSlider.value = String(percent);
    ui.volumeSlider.style.setProperty('--vol', `${percent}%`);
    ui.volumeSlider.setAttribute('aria-valuetext', settings.muted ? `已静音，音量 ${percent}%` : `音量 ${percent}%`);
    ui.volumeValue.textContent = settings.muted ? '静音' : `${percent}%`;
    let level = 'high';
    if (settings.muted || volume <= 0.001) level = 'mute';
    else if (volume < 0.5) level = 'low';
    ui.muteBtn.dataset.level = level;
    ui.muteBtn.setAttribute('aria-label', settings.muted ? '取消静音' : '静音');
    ui.muteBtn.title = settings.muted ? '取消静音（M）' : '静音（M）';
  }

  function setVolumeValue(value, { persistChange = true } = {}) {
    const next = clamp(value, 0, 1);
    if (persistChange) {
      persist({ volume: next, muted: false });
      applyVolumeSettings();
    }
    return next;
  }

  function toggleMute() {
    cancelVideoClick();
    if (settings.muted) {
      persist({ muted: false });
    } else if (settings.volume <= 0.001) {
      persist({ volume: 0.5, muted: false });
    } else {
      persist({ muted: true });
    }
    applyVolumeSettings();
  }

  function adjustVolume(delta) {
    cancelVideoClick();
    const next = clamp((Number(settings.volume) || 0) + delta, 0, 1);
    persist({ volume: Math.round(next * 100) / 100, muted: false });
    applyVolumeSettings();
  }

  function syncModeUI() {
    const mode = queue.playbackMode;
    const label = PLAYBACK_MODE_LABELS[mode];
    ui.modeBtn.dataset.mode = mode;
    ui.modeBtn.classList.toggle('is-one', mode === 'one');
    ui.modeBtn.querySelector('use')?.setAttribute('href', `#i-${PLAYBACK_MODE_ICONS[mode]}`);
    ui.modeBtn.setAttribute('aria-label', `播放模式：${label}`);
    ui.modeBtn.title = `播放模式：${label} · 点击切换（R）`;
  }

  function commitPlaybackMode() {
    cancelVideoClick();
    persist({ repeatMode: queue.repeatMode, shuffle: queue.shuffle });
    syncModeUI();
    syncPlaybackUI();
    updateQueuePosition();
    showToast(`${PLAYBACK_MODE_LABELS[queue.playbackMode]}已开启`, 'info', 1500);
  }

  function cyclePlaybackMode() {
    queue.cyclePlaybackMode();
    commitPlaybackMode();
  }

  function toggleShuffleMode() {
    queue.setPlaybackMode(queue.playbackMode === 'shuffle' ? 'all' : 'shuffle');
    commitPlaybackMode();
  }

  /* ------------------------------------------------------------------------
     Folder header, filters, playlist rendering
     ------------------------------------------------------------------------ */

  function computeCounts(items) {
    const counts = { all: items.length, video: 0, audio: 0 };
    for (const item of items) {
      if (item.kind === 'video') counts.video += 1;
      else if (item.kind === 'audio') counts.audio += 1;
    }
    return counts;
  }

  function updateFolderHeader() {
    const data = state.scan;
    if (!data) {
      ui.folderName.textContent = '还没有打开文件夹';
      ui.folderName.title = '';
      ui.folderSummary.textContent = '等待选择';
      ui.folderPath.textContent = '选择一个文件夹，视频和音乐就会自动排好队。';
      ui.folderPath.title = '';
      byId('changeFolderLabel').textContent = '打开文件夹';
    } else {
      const counts = data.counts || computeCounts(state.naturalItems.length ? state.naturalItems : state.items);
      ui.folderName.textContent = data.folderName || '媒体文件夹';
      ui.folderName.title = data.folder || '';
      ui.folderSummary.textContent = `${counts.all} 项 · ${counts.video} 视频 · ${counts.audio} 音乐`;
      ui.folderPath.textContent = data.folder || '';
      ui.folderPath.title = data.folder || '';
      byId('changeFolderLabel').textContent = '更换文件夹';
    }
    ui.rescanBtn.disabled = !data || state.scanning;
    ui.refreshBtn.disabled = !data || state.scanning;
    updateLibraryCounts();
  }

  function updateLibraryCounts() {
    const counts = state.scan
      ? (state.scan.counts || computeCounts(state.naturalItems.length ? state.naturalItems : state.items))
      : { all: 0, video: 0, audio: 0 };
    ui.filterCountAll.textContent = String(counts.all);
    ui.filterCountVideo.textContent = String(counts.video);
    ui.filterCountAudio.textContent = String(counts.audio);
    ui.filterCountFavorites.textContent = String(settings.favorites.length);
    ui.filterCountRecent.textContent = String(settings.recentPlayed.length);
    if (ui.clearRecentPlayedBtn) {
      ui.clearRecentPlayedBtn.hidden = state.filter !== 'recent' || settings.recentPlayed.length === 0;
    }
    let badge = counts.all;
    if (state.filter === 'video') badge = counts.video;
    else if (state.filter === 'audio') badge = counts.audio;
    else if (state.filter === 'favorites') badge = settings.favorites.length;
    else if (state.filter === 'recent') badge = settings.recentPlayed.length;
    ui.totalBadge.textContent = String(badge);
  }

  function canManualReorder() {
    return settings.sortKey === 'manual' && isFolderFilter() && state.naturalItems.length > 1;
  }

  function updateFilterTabs() {
    const tabs = ui.filterRow.querySelectorAll('.filter-tab');
    tabs.forEach((tab) => {
      const active = tab.dataset.filter === state.filter;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
    });
    ui.clearSearchBtn.hidden = state.search.length === 0;
    ui.playlist.classList.toggle('is-manual', canManualReorder());
    updateLibraryCounts();
  }

  function getVisibleItems() {
    if (isExternalFilter()) return sortExternalItems();
    const query = state.search.trim().toLocaleLowerCase('zh-CN');
    return state.items.filter((item) => {
      if (state.filter !== 'all' && item.kind !== state.filter) return false;
      if (!query) return true;
      return (state.searchTextById.get(item.id) || '').includes(query);
    });
  }

  function renderPlaylistHint(iconName, title, copy) {
    const box = document.createElement('div');
    box.className = 'playlist-hint';
    const iconWrap = document.createElement('span');
    iconWrap.className = 'hint-icon';
    iconWrap.appendChild(iconElement(iconName));
    const titleEl = document.createElement('span');
    titleEl.className = 'hint-title';
    titleEl.textContent = title;
    const copyEl = document.createElement('span');
    copyEl.textContent = copy;
    box.append(iconWrap, titleEl, copyEl);
    ui.playlist.appendChild(box);
  }

  function createTrackRow(item) {
    const tone = toneFor(item.id);
    const isAudio = item.kind === 'audio';
    const favorite = isFavorite(item);
    const inQueue = queue.byId.has(item.id);
    const isCurrent = queue.currentId === item.id;
    const manualMode = settings.sortKey === 'manual' && isFolderFilter(state.filter);

    const wrapper = document.createElement('div');
    wrapper.className = 'track-row';
    wrapper.dataset.id = item.id;
    wrapper.dataset.kind = item.kind;

    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'track-card';
    row.dataset.id = item.id;
    row.dataset.kind = item.kind;
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', 'false');
    row.title = item.relativePath || item.name;

    const art = document.createElement('span');
    art.className = `track-art ${isAudio ? 'is-audio' : 'is-video'} tone-${tone}`;
    art.setAttribute('aria-hidden', 'true');

    const fallback = document.createElement('span');
    fallback.className = 'art-fallback';
    if (isAudio) {
      const letter = document.createElement('span');
      letter.className = 'art-letter';
      letter.textContent = coverLetter(item.title);
      fallback.append(letter, iconElement('music'));
    } else {
      fallback.appendChild(iconElement('film'));
    }
    art.appendChild(fallback);

    let img = null;
    const cachedThumb = state.thumbCache.get(item.id);
    if (cachedThumb) {
      img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      img.decoding = 'async';
      img.addEventListener('load', () => art.classList.add('has-thumb'), { once: true });
      img.src = cachedThumb;
      if (img.complete && img.naturalWidth > 0) art.classList.add('has-thumb');
      art.appendChild(img);
    }

    const durationEl = document.createElement('span');
    durationEl.className = 'track-duration';
    const cachedDuration = knownDurationFor(item);
    if (cachedDuration > 0) {
      durationEl.textContent = formatTime(cachedDuration);
    } else {
      durationEl.textContent = '00:00';
      durationEl.hidden = true;
    }
    art.appendChild(durationEl);

    const eq = document.createElement('span');
    eq.className = 'track-eq';
    for (let index = 0; index < 4; index += 1) eq.appendChild(document.createElement('i'));
    art.appendChild(eq);

    const copy = document.createElement('span');
    copy.className = 'track-copy';
    const title = document.createElement('span');
    title.className = 'track-title';
    title.textContent = item.title;
    const sub = document.createElement('span');
    sub.className = 'track-sub';
    const dir = relativeDirOf(item);
    sub.textContent = `${isAudio ? '音乐' : '视频'} · ${String(item.extension || '').toUpperCase()}${dir ? ` · ${dir}` : ''}`;
    copy.append(title, sub);
    row.append(art, copy);

    const actions = document.createElement('div');
    actions.className = 'track-actions';

    const starBtn = document.createElement('button');
    starBtn.type = 'button';
    starBtn.className = `track-action track-star${favorite ? ' is-favorite' : ''}`;
    starBtn.dataset.action = 'favorite';
    starBtn.dataset.id = item.id;
    starBtn.setAttribute('aria-pressed', String(favorite));
    starBtn.setAttribute('aria-label', favorite ? `取消收藏 ${item.title}` : `收藏 ${item.title}`);
    starBtn.title = favorite ? '取消收藏' : '收藏';
    starBtn.appendChild(iconElement('star'));

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'track-action track-next';
    nextBtn.dataset.action = 'play-next';
    nextBtn.dataset.id = item.id;
    let nextTitle = '设为下一首播放';
    if (!inQueue) nextTitle = '打开所在文件夹后可设为下一首';
    else if (isCurrent) nextTitle = '当前正在播放';
    nextBtn.setAttribute('aria-label', `${nextTitle}：${item.title}`);
    nextBtn.title = nextTitle;
    nextBtn.disabled = !inQueue || isCurrent;
    nextBtn.appendChild(iconElement('play-next'));

    let removeBtn = null;
    if (state.filter === 'recent') {
      removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'track-action track-remove';
      removeBtn.dataset.action = 'remove-recent-played';
      removeBtn.dataset.id = item.id;
      removeBtn.setAttribute('aria-label', `从最近播放移除 ${item.title}`);
      removeBtn.title = '从最近播放移除';
      removeBtn.appendChild(iconElement('x'));
    }

    const handle = document.createElement('span');
    handle.className = 'track-handle';
    handle.dataset.action = 'reorder';
    handle.title = '拖动调整手动顺序';
    handle.setAttribute('aria-hidden', 'true');
    handle.draggable = manualMode;
    handle.appendChild(iconElement('grip'));

    if (removeBtn) actions.appendChild(removeBtn);
    actions.append(starBtn, nextBtn, handle);
    wrapper.append(row, actions);
    state.rowById.set(item.id, { row, wrapper, art, durationEl, img, nextBtn, titleText: item.title });
    return wrapper;
  }

  function syncPlaylistRows() {
    const active = state.mediaState === 'playing' || state.mediaState === 'buffering';
    for (const [id, entry] of state.rowById) {
      const current = id === queue.currentId;
      entry.row.classList.toggle('is-current', current);
      entry.row.classList.toggle('is-playing', current && active);
      entry.row.setAttribute('aria-selected', current ? 'true' : 'false');
      // Queue membership can change without rebuilding the list (for example
      // when playback hands over to favorites, shuffle is toggled, or a
      // favorite is removed). Keep each row's "play next" affordance in sync.
      const inQueue = queue.byId.has(id);
      let nextTitle = '设为下一首播放';
      if (!inQueue) nextTitle = '打开所在文件夹后可设为下一首';
      else if (current) nextTitle = '当前正在播放';
      entry.nextBtn.disabled = !inQueue || current;
      entry.nextBtn.title = nextTitle;
      entry.nextBtn.setAttribute('aria-label', `${nextTitle}：${entry.titleText}`);
    }
  }

  function renderPlaylist({ focusCurrent = false } = {}) {
    ui.playlist.replaceChildren();
    state.rowById.clear();
    ui.playlist.classList.toggle('is-manual', canManualReorder());
    ui.playlist.classList.toggle('is-recent', state.filter === 'recent');

    if (isExternalFilter()) {
      const records = state.filter === 'favorites' ? settings.favorites : settings.recentPlayed;
      ui.playlist.dataset.count = String(records.length);
      ui.playlist.dataset.visible = '0';
      if (!records.length) {
        if (state.filter === 'favorites') {
          renderPlaylistHint('star', '还没有收藏的曲目', '点一下曲目右侧的星标，喜欢的视频和音乐就会收藏在这里，换个文件夹也不会丢。');
        } else {
          renderPlaylistHint('headphones', '还没有最近播放', '播过的视频和音乐会自动出现在这里，方便随时接着听、接着看。');
        }
        return;
      }
      const visible = sortExternalItems();
      if (!visible.length) {
        if (state.filter === 'recent') {
          renderPlaylistHint('search', '没有匹配的最近播放', '换个关键词，或切换到「全部」看看。');
        } else {
          renderPlaylistHint('search', '没有匹配的收藏', '换个关键词，或切换到「最近」看看。');
        }
        return;
      }
      const fragment = document.createDocumentFragment();
      for (const item of visible) fragment.appendChild(createTrackRow(item));
      ui.playlist.appendChild(fragment);
      syncPlaylistRows();
      ui.playlist.dataset.visible = String(visible.length);
      ui.playlist.scrollTop = 0;
      return;
    }

    ui.playlist.dataset.count = String(state.items.length);
    const visible = getVisibleItems();

    if (!state.items.length) {
      if (state.scanning) {
        renderPlaylistHint('refresh', '正在读取文件夹…', '稍等片刻，正在为视频和音乐排队。');
      } else if (!state.scan) {
        renderPlaylistHint('folder', '还没有曲目', '选择一个文件夹，视频和音乐会自动出现在这里。');
      } else {
        renderPlaylistHint('film', '这里还没有影音文件', '支持的视频和音乐后缀才会加入播放列表，换一个文件夹试试。');
      }
      return;
    }

    if (!visible.length) {
      renderPlaylistHint('search', '没有匹配的曲目', state.search.trim() ? '换个关键词，或切换上面的媒体类型。' : '这个分类里暂时没有内容。');
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const item of visible) fragment.appendChild(createTrackRow(item));
    ui.playlist.appendChild(fragment);
    syncPlaylistRows();
    ui.playlist.dataset.visible = String(visible.length);

    if (focusCurrent && queue.currentId && state.rowById.has(queue.currentId)) {
      const row = state.rowById.get(queue.currentId).row;
      row.scrollIntoView({ block: 'nearest' });
    } else {
      ui.playlist.scrollTop = 0;
    }
  }

  function updateTrackDurationUI(id, duration) {
    const entry = state.rowById.get(id);
    if (!entry) return;
    entry.durationEl.textContent = formatTime(duration);
    entry.durationEl.hidden = false;
  }

  function updateTrackThumbUI(id, dataUrl) {
    const entry = state.rowById.get(id);
    if (!entry) return;
    if (entry.img) {
      entry.img.src = dataUrl;
      return;
    }
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.decoding = 'async';
    img.addEventListener('load', () => entry.art.classList.add('has-thumb'), { once: true });
    img.src = dataUrl;
    entry.art.appendChild(img);
    entry.img = img;
  }

  /* ------------------------------------------------------------------------
     Sorting, favorites & queue actions
     ------------------------------------------------------------------------ */

  function updateSortControls() {
    const manual = settings.sortKey === 'manual';
    const descending = settings.sortDirection === 'desc';
    const recentView = state.filter === 'recent';
    ui.sortSelect.value = settings.sortKey;
    ui.sortDirectionBtn.dataset.direction = manual ? 'manual' : settings.sortDirection;
    ui.sortDirectionLabel.textContent = manual ? '手动' : (descending ? '降序' : '升序');
    ui.sortDirectionBtn.disabled = manual;
    ui.sortDirectionBtn.classList.toggle('is-desc', descending && !manual);
    const directionText = descending ? '切换为升序' : '切换为降序';
    ui.sortDirectionBtn.setAttribute('aria-label', manual ? '手动排序通过拖动曲目右侧手柄调整' : directionText);
    ui.sortDirectionBtn.title = manual ? '拖动曲目右侧手柄调整手动顺序' : directionText;
    const sortRow = ui.sortSelect.closest('.sort-row');
    if (sortRow) sortRow.classList.toggle('is-manual', manual);
    if (sortRow) sortRow.hidden = recentView;
    const refreshViewText = recentView ? '按最近播放刷新顺序' : '重新扫描文件夹';
    ui.refreshBtn.setAttribute('aria-label', refreshViewText);
    ui.refreshBtn.title = refreshViewText;
    ui.refreshBtn.disabled = recentView ? false : (!state.scan || state.scanning);
    ui.rescanBtn.title = recentView ? '重新载入最近播放，把最近播放的排在前面' : '重新扫描文件夹，保留当前曲目';
    ui.rescanBtn.disabled = recentView ? false : (!state.scan || state.scanning);
    const rescanLabel = ui.rescanBtn.querySelector('span');
    if (rescanLabel) rescanLabel.textContent = recentView ? '刷新顺序' : '重新扫描';
  }

  function selectFilter(filter, { refreshActive = false } = {}) {
    if (!ALLOWED_FILTERS.includes(filter)) return false;
    const refreshingRecent = filter === 'recent' && (state.filter !== 'recent' || refreshActive);
    if (filter === state.filter && !refreshingRecent) return false;
    state.filter = filter;
    // Rebuild only on this view boundary. Automatic track changes in between
    // leave both the rows and the queue order alone.
    if (filter === 'recent') activateRecentQueue();
    updateFilterTabs();
    updateSortControls();
    renderPlaylist();
    return refreshingRecent;
  }

  function onSortKeyChange() {
    const key = ui.sortSelect.value;
    if (!Library.SORT_KEYS.includes(key)) return;
    if (key === settings.sortKey) {
      updateSortControls();
      return;
    }
    persist({ sortKey: key });
    applyFolderOrder({ render: false });
    updateSortControls();
    renderPlaylist();
    if (key === 'duration') scheduleDurationSort();
    if (key === 'manual' && isFolderFilter() && !settings.manualOrders[Library.normalizePathKey(state.folderPath)]) {
      showToast('手动顺序已开启，拖动曲目右侧的手柄调整顺序。', 'info', 2600);
    }
  }

  function toggleSortDirection() {
    if (settings.sortKey === 'manual') return;
    const direction = settings.sortDirection === 'asc' ? 'desc' : 'asc';
    persist({ sortDirection: direction });
    applyFolderOrder({ render: false });
    updateSortControls();
    renderPlaylist();
    showToast(direction === 'asc' ? '已切换为升序' : '已切换为降序', 'info', 1300);
  }

  function folderMetaForItem(item) {
    if (state.folderPath && state.items.some((entry) => sameFsPath(entry.path, item.path))) {
      return {
        folderPath: state.folderPath,
        folderName: (state.scan && state.scan.folderName) || Library.basename(state.folderPath)
      };
    }
    const folderPath = item.folderPath || '';
    return { folderPath, folderName: item.folderName || (folderPath ? Library.basename(folderPath) : '') };
  }

  function activateFavoriteQueue() {
    if (state.queueSource === 'favorites') return false;
    state.queueSource = 'favorites';
    queue.setItems(sortedFavoriteItems());
    return true;
  }

  // Building a Recent queue is an explicit boundary: re-entering the Recent
  // tab, clicking it again to refresh, or using a refresh control. While that
  // snapshot is running, recording plays only updates history and never moves
  // rows around underneath Next/Previous.
  function activateRecentQueue() {
    const items = sortedRecentItems();
    const current = queue.currentItem;
    if (current && !items.some((item) => sameFsPath(item.path, current.path))) items.unshift(current);
    state.queueSource = 'recent';
    queue.setItems(items);
    syncModeUI();
    syncPlaybackUI();
    updateQueuePosition();
    return true;
  }

  // A Recent queue is a stable snapshot in the order it was started. History
  // recency never changes it. Deleting history only removes those members;
  // the current item remains anchored and hidden if its own record is gone.
  function reconcileRecentQueue() {
    if (state.queueSource !== 'recent') return;
    const historyKeys = new Set(settings.recentPlayed.map((record) => Library.normalizePathKey(record.path)));
    const retainedIds = queue.items
      .filter((item) => historyKeys.has(Library.normalizePathKey(item.path || item.id)))
      .map((item) => item.id);
    queue.retainItems(retainedIds, { keepMissingCurrent: true });
    syncModeUI();
    syncPlaybackUI();
    updateQueuePosition();
  }

  function openConfirmClearRecent() {
    if (!settings.recentPlayed.length) return;
    state.confirmAction = 'clear-recent';
    state.confirmReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ui.confirmOverlay.hidden = false;
    window.setTimeout(() => ui.confirmCancelBtn.focus(), 0);
  }

  function closeConfirmRecent({ restoreFocus = true } = {}) {
    if (ui.confirmOverlay.hidden) return;
    const returnFocus = state.confirmReturnFocus;
    ui.confirmOverlay.hidden = true;
    state.confirmAction = null;
    state.confirmReturnFocus = null;
    if (!restoreFocus) return;
    if (returnFocus && returnFocus.isConnected && !returnFocus.hidden && !returnFocus.disabled) {
      returnFocus.focus({ preventScroll: true });
    } else {
      const activeTab = ui.filterRow && ui.filterRow.querySelector('.filter-tab.is-active');
      if (activeTab) activeTab.focus({ preventScroll: true });
    }
  }

  function removeRecentPlayed(id) {
    const record = settings.recentPlayed.find((entry) => entry.id === id || entry.path === id);
    if (!record) return;
    const recentPlayed = Library.removeRecentPlayed(settings.recentPlayed, record);
    const savedScroll = ui.playlist.scrollTop;
    persist({ recentPlayed });
    reconcileRecentQueue();
    updateLibraryCounts();
    if (state.filter === 'recent') {
      renderPlaylist();
      ui.playlist.scrollTop = savedScroll;
    }
    showToast(`已从最近播放移除「${record.title}」`, 'info', 1900);
  }

  function clearRecentPlayed() {
    const count = settings.recentPlayed.length;
    if (!count) return;
    const savedScroll = ui.playlist.scrollTop;
    persist({ recentPlayed: [] });
    reconcileRecentQueue();
    updateLibraryCounts();
    if (state.filter === 'recent') {
      renderPlaylist();
      ui.playlist.scrollTop = savedScroll;
    }
    showToast(`已清空最近播放（${count} 条记录）`, 'info', 1900);
  }

  // Keep a live favorites queue in step with add/remove actions. Removing the
  // track that is playing moves to the next favorite without stopping playback.
  function syncFavoriteQueueAfterToggle({ removedId, previousOrder, wasLoaded, wasPlaying }) {
    const nextItems = sortedFavoriteItems();
    queue.setItems(nextItems);
    let nextItem = null;
    if (removedId && !queue.currentItem) {
      const oldPosition = previousOrder.indexOf(removedId);
      const afterRemoved = oldPosition >= 0
        ? previousOrder.slice(oldPosition + 1).concat(queue.repeatMode === 'all' ? previousOrder.slice(0, oldPosition) : [])
        : previousOrder;
      const nextId = afterRemoved.find((candidate) => candidate !== removedId && queue.byId.has(candidate));
      if (nextId) {
        nextItem = queue.playItem(nextId);
      }
    }
    if (nextItem) {
      state.errorStreak = 0;
      startItem(nextItem, { autoplay: Boolean(wasLoaded && wasPlaying) });
    } else if (!queue.currentItem && removedId) {
      resetMediaPlayback();
      queue.clearCurrent();
      renderNowPlaying(null);
      updateProgressUI();
      persist({ lastItemId: '' });
    }
    syncPlaybackUI();
    updateQueuePosition();
  }

  function toggleFavorite(id) {
    let item = queue.byId.get(id);
    if (!item) {
      const record = findMediaRecord(id);
      if (record) item = recordToItem(record);
    }
    if (!item) return;
    const wasFavorite = isFavorite(item);
    const wasCurrent = queue.currentId === id;
    const wasLoaded = state.loadedId === id;
    const wasPlaying = wasLoaded && ['playing', 'buffering', 'loading'].includes(state.mediaState);
    const previousOrder = queue.order.slice();
    const savedScroll = ui.playlist.scrollTop;
    const sourceFolder = folderMetaForItem(item);
    settings.favorites = Library.toggleFavoriteList(settings.favorites, item, {
      folderPath: sourceFolder.folderPath,
      folderName: sourceFolder.folderName
    });
    persist({ favorites: settings.favorites });
    if (state.queueSource === 'favorites') {
      syncFavoriteQueueAfterToggle({
        removedId: wasFavorite && wasCurrent ? id : null,
        previousOrder,
        wasLoaded,
        wasPlaying
      });
    }
    updateLibraryCounts();
    if (state.filter === 'favorites') {
      renderPlaylist();
      ui.playlist.scrollTop = savedScroll;
    } else {
      const entry = state.rowById.get(id);
      if (entry) {
        const star = entry.wrapper.querySelector('.track-star');
        if (star) {
          star.classList.toggle('is-favorite', !wasFavorite);
          star.setAttribute('aria-pressed', String(!wasFavorite));
          star.setAttribute('aria-label', `${wasFavorite ? '收藏' : '取消收藏'} ${item.title}`);
          star.title = wasFavorite ? '收藏' : '取消收藏';
        }
      }
    }
    showToast(wasFavorite ? '已取消收藏' : `已收藏「${item.title}」`, 'info', 1600);
  }

  function playNextFromList(id) {
    const item = queue.byId.get(id);
    if (!item) {
      showToast('请先打开这个曲目所在的文件夹，再将它设为下一首。', 'info', 2200);
      return;
    }
    if (id === queue.currentId) {
      showToast('这首正在播放', 'info', 1400);
      return;
    }
    if (queue.moveAfterCurrent(id)) {
      syncPlaybackUI();
      updateQueuePosition();
      showToast(`下一首播放「${item.title}」`, 'info', 1900);
    }
  }

  /* ------------------------------------------------------------------------
     File actions: context menu and safe, in-place rename
     ------------------------------------------------------------------------ */

  function listedItem(id) {
    const queued = queue.byId.get(id);
    if (queued) return queued;
    const scanned = state.items.find((entry) => entry.id === id) || state.naturalItems.find((entry) => entry.id === id);
    if (scanned) return scanned;
    const record = findMediaRecord(id);
    return record ? recordToItem(record) : null;
  }

  function closeTrackMenu({ restoreFocus = true } = {}) {
    if (ui.trackMenu.hidden) return;
    const returnFocus = state.menuReturnFocus;
    ui.trackMenu.hidden = true;
    state.menuTargetId = null;
    state.menuReturnFocus = null;
    if (restoreFocus && returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
  }

  function showTrackMenu(id, clientX, clientY, returnFocus = null) {
    const item = listedItem(id);
    if (!item || typeof item.path !== 'string') return;
    cancelVideoClick();
    closeTrackMenu({ restoreFocus: false });
    state.menuTargetId = id;
    state.menuReturnFocus = returnFocus instanceof HTMLElement ? returnFocus : null;
    ui.trackMenu.hidden = false;
    ui.trackMenu.style.left = '0px';
    ui.trackMenu.style.top = '0px';
    const bounds = ui.trackMenu.getBoundingClientRect();
    const margin = 10;
    const left = Math.max(margin, Math.min(clientX, window.innerWidth - bounds.width - margin));
    const top = Math.max(margin, Math.min(clientY, window.innerHeight - bounds.height - margin));
    ui.trackMenu.style.left = `${Math.round(left)}px`;
    ui.trackMenu.style.top = `${Math.round(top)}px`;
    ui.trackMenuRename.focus({ preventScroll: true });
  }

  async function revealListedItem(id) {
    const item = listedItem(id);
    if (!item) return;
    try {
      const result = await window.suibo.showInFolder(item.path);
      if (!result || result.ok === false) showToast('找不到这个文件，它可能已被移动或删除。', 'error', 2600);
    } catch {
      showToast('无法打开文件所在的文件夹。', 'error', 2600);
    }
  }

  function setRenameError(message = '') {
    ui.renameError.textContent = message;
    ui.renameInput.setAttribute('aria-invalid', String(Boolean(message)));
  }

  function setRenameBusy(busy) {
    state.renameBusy = busy;
    ui.renameSubmitBtn.disabled = busy;
    ui.renameCancelBtn.disabled = busy;
    ui.renameInput.readOnly = busy;
    ui.renameSubmitBtn.textContent = busy ? '正在保存…' : '保存名称';
    ui.renameForm.setAttribute('aria-busy', String(busy));
  }

  function closeRenameDialog({ restoreFocus = true } = {}) {
    if (state.renameBusy || ui.renameOverlay.hidden) return false;
    const returnFocus = state.renameReturnFocus;
    ui.renameOverlay.hidden = true;
    state.renameTargetId = null;
    state.renameReturnFocus = null;
    setRenameError('');
    if (restoreFocus && returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
    return true;
  }

  function openRenameDialog(id, returnFocus = null) {
    const item = listedItem(id);
    if (!item) return;
    cancelVideoClick();
    const filename = item.name || Library.basename(item.path || item.id);
    const dot = filename.lastIndexOf('.');
    const stem = dot > 0 ? filename.slice(0, dot) : filename;
    const extension = dot > 0 ? filename.slice(dot) : '';
    state.renameTargetId = id;
    state.renameReturnFocus = returnFocus instanceof HTMLElement ? returnFocus : null;
    setRenameBusy(false);
    ui.renameInput.value = stem;
    ui.renameExtension.textContent = extension;
    ui.renameExtension.hidden = !extension;
    setRenameError('');
    ui.renameOverlay.hidden = false;
    window.setTimeout(() => {
      ui.renameInput.focus({ preventScroll: true });
      ui.renameInput.select();
    }, 0);
  }

  function trapRenameFocus(event) {
    const focusable = [ui.renameInput, ui.renameCancelBtn, ui.renameSubmitBtn].filter((entry) => !entry.disabled);
    if (!focusable.length) return;
    const current = focusable.indexOf(document.activeElement);
    const forward = !event.shiftKey;
    const next = forward
      ? (current < 0 || current >= focusable.length - 1 ? 0 : current + 1)
      : (current <= 0 ? focusable.length - 1 : current - 1);
    event.preventDefault();
    focusable[next].focus();
  }

  function moveIdKey(map, oldId, newId) {
    if (!map || !map.has(oldId)) return;
    const value = map.get(oldId);
    map.delete(oldId);
    map.set(newId, typeof value === 'string' || value instanceof Map ? value : value);
  }

  function migrateRenamedItem(oldItem, newItem) {
    const oldId = oldItem.id;
    const newId = newItem.id;
    if (queue.byId.has(oldId)) queue.replaceItemId(oldId, newItem);
    state.items = state.items.map((entry) => (entry.id === oldId ? newItem : entry));
    state.naturalItems = state.naturalItems.map((entry) => (entry.id === oldId ? newItem : entry));
    if (state.scan) state.scan = { ...state.scan, items: state.items };
    moveIdKey(state.durationById, oldId, newId);
    moveIdKey(state.thumbCache, oldId, newId);
    state.searchTextById.delete(oldId);
    state.searchTextById.set(newId, recordSearchText(newItem).toLocaleLowerCase('zh-CN'));
    if (state.loadedId === oldId) state.loadedId = newId;
    const patch = PathMigration.migrateSettings(settings, oldItem, newItem);
    persist(patch);
  }

  function resumeMediaAfterRename(item, snapshot) {
    clearErrorTimers();
    ui.errorOverlay.hidden = true;
    state.loadSequence += 1;
    const sequence = state.loadSequence;
    state.loadedId = item.id;
    state.errorStreak = 0;
    state.mediaState = snapshot.wasEnded ? 'ended' : snapshot.wasPlaying ? 'loading' : 'paused';
    const restorePosition = () => {
      if (state.loadSequence !== sequence) return;
      const duration = Number(media.duration);
      const position = Number.isFinite(duration) && duration > 0
        ? Math.min(snapshot.time, Math.max(0, duration - 0.01))
        : snapshot.time;
      try { if (position > 0) media.currentTime = position; } catch { /* metadata may still be decoding */ }
      if (snapshot.wasEnded) {
        state.mediaState = 'ended';
        syncPlaybackUI();
        updateProgressUI();
      } else if (snapshot.wasPlaying) {
        state.mediaState = 'buffering';
        syncPlaybackUI();
        updateProgressUI();
        requestPlayback();
      } else {
        state.mediaState = 'paused';
        syncPlaybackUI();
        updateProgressUI();
      }
    };
    media.addEventListener('loadedmetadata', restorePosition, { once: true });
    media.src = item.url;
    media.load();
    applyVolumeSettings();
    applyPlaybackRate();
    updateProgressUI();
    syncPlaybackUI();
  }

  async function submitRename(event) {
    if (event) event.preventDefault();
    if (state.renameBusy) return;
    const oldId = state.renameTargetId;
    const oldItem = oldId ? listedItem(oldId) : null;
    if (!oldItem) {
      setRenameError('这个文件现在已不在列表中。');
      return;
    }
    const stem = ui.renameInput.value;
    const filename = oldItem.name || Library.basename(oldItem.path || oldItem.id);
    const dot = filename.lastIndexOf('.');
    const originalStem = dot > 0 ? filename.slice(0, dot) : filename;
    if (stem === originalStem) {
      setRenameError('名称没有变化。');
      ui.renameInput.focus({ preventScroll: true });
      return;
    }

    cancelVideoClick();
    setRenameError('');
    setRenameBusy(true);
    const currentLoaded = state.loadedId === oldId;
    let snapshot = null;
    if (currentLoaded) {
      snapshot = {
        time: Number.isFinite(media.currentTime) ? media.currentTime : 0,
        wasPlaying: ['playing', 'buffering', 'loading'].includes(state.mediaState) && !media.ended,
        wasEnded: Boolean(media.ended) || state.mediaState === 'ended'
      };
      clearErrorTimers();
      state.isSeeking = false;
      ui.surface.classList.remove('is-seeking');
      state.loadSequence += 1;
      state.loadedId = null;
      state.mediaState = 'loading';
      try { media.pause(); } catch { /* The source is released below. */ }
      media.removeAttribute('src');
      media.load();
    }

    let result;
    try {
      result = await window.suibo.renameMedia(oldItem.path, stem);
    } catch {
      result = { ok: false, code: 'failed', message: '重命名没有完成，原文件名未改变，请重试。' };
    }
    if (!result || !result.ok) {
      if (snapshot) resumeMediaAfterRename(oldItem, snapshot);
      setRenameBusy(false);
      setRenameError((result && result.message) || '重命名没有完成，原文件名未改变，请重试。');
      ui.renameInput.focus({ preventScroll: true });
      return;
    }

    const newPath = result.path;
    const newFilename = newPath.split(/[\\/]/).pop();
    const newStem = dot > 0 ? newFilename.slice(0, newFilename.length - (filename.length - dot)) : newFilename;
    const newItem = PathMigration.renamedItem(oldItem, newPath, newFilename, newStem, Library.filePathToUrl(newPath));
    migrateRenamedItem(oldItem, newItem);
    const savedScroll = ui.playlist.scrollTop;
    state.rowById.clear();
    renderPlaylist();
    ui.playlist.scrollTop = savedScroll;
    updateLibraryCounts();
    syncModeUI();
    updateQueuePosition();
    if (queue.currentId === newItem.id) renderNowPlaying(newItem, { animate: false });
    if (currentLoaded) resumeMediaAfterRename(newItem, snapshot);
    else {
      syncPlaybackUI();
      updateProgressUI();
    }
    setRenameBusy(false);
    closeRenameDialog({ restoreFocus: false });
    const renamedRow = state.rowById.get(newItem.id);
    if (renamedRow && renamedRow.wrapper.isConnected) renamedRow.wrapper.querySelector('.track-card').focus({ preventScroll: true });
    showToast(`已重命名为「${newFilename}」`, 'info', 2300);
  }

  function clearDropIndicators() {
    for (const row of ui.playlist.querySelectorAll('.track-row.is-drop-before, .track-row.is-drop-after')) {
      row.classList.remove('is-drop-before', 'is-drop-after');
    }
    state.dropTarget = null;
  }

  function resetManualDrag() {
    clearDropIndicators();
    for (const row of ui.playlist.querySelectorAll('.track-row.is-dragging')) row.classList.remove('is-dragging');
    state.manualDragId = null;
  }

  function onPlaylistDragStart(event) {
    if (!canManualReorder()) return;
    const handle = event.target instanceof Element ? event.target.closest('.track-handle') : null;
    const row = handle ? handle.closest('.track-row') : null;
    if (!handle || !row || !state.items.some((item) => item.id === row.dataset.id)) return;
    state.manualDragId = row.dataset.id;
    row.classList.add('is-dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      try {
        event.dataTransfer.setData('text/plain', state.manualDragId);
      } catch {
        // Some platforms restrict custom drag payloads.
      }
    }
  }

  function onPlaylistDragOver(event) {
    if (!canManualReorder() || !state.manualDragId) return;
    const row = event.target instanceof Element ? event.target.closest('.track-row') : null;
    if (!row || !ui.playlist.contains(row) || row.dataset.id === state.manualDragId) {
      clearDropIndicators();
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    for (const other of ui.playlist.querySelectorAll('.track-row.is-drop-before, .track-row.is-drop-after')) {
      if (other !== row) other.classList.remove('is-drop-before', 'is-drop-after');
    }
    const rect = row.getBoundingClientRect();
    const placement = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    row.classList.toggle('is-drop-before', placement === 'before');
    row.classList.toggle('is-drop-after', placement === 'after');
    state.dropTarget = { id: row.dataset.id, placement };
  }

  function onPlaylistDrop(event) {
    if (!canManualReorder() || !state.manualDragId) return;
    event.preventDefault();
    const dragId = state.manualDragId;
    const target = state.dropTarget;
    resetManualDrag();
    if (!target || target.id === dragId) return;
    const next = Library.moveItem(state.items, dragId, target.id, target.placement);
    const changed = next.some((item, index) => !state.items[index] || state.items[index].id !== item.id);
    if (!changed) return;
    state.items = next;
    if (state.scan) state.scan = { ...state.scan, items: next };
    settings.manualOrders = Library.storeManualOrder(settings.manualOrders, state.folderPath, next);
    persist({ manualOrders: settings.manualOrders, sortKey: 'manual' });
    if (state.queueSource === 'folder') queue.setItems(next);
    updateSortControls();
    renderPlaylist();
    syncPlaybackUI();
    updateQueuePosition();
    showToast('已调整手动顺序', 'info', 1500);
  }

  /* ------------------------------------------------------------------------
     Now playing / surface / progress UI
     ------------------------------------------------------------------------ */

  function updateSurfaceMode() {
    const empty = !queue.currentItem;
    const item = queue.currentItem;
    const loaded = !empty && state.loadedId === item.id;
    ui.surface.classList.toggle('is-empty', empty);
    ui.surface.classList.toggle('is-audio-view', !empty && item.kind === 'audio');
    ui.surface.classList.toggle('is-video-view', !empty && item.kind === 'video');
    ui.surface.classList.toggle('is-idle-preview', !empty && !loaded);
    ui.playerOverlay.inert = empty;
  }

  function updateQueuePosition() {
    if (queue.currentItem && queue.orderPos >= 0) {
      ui.queuePos.hidden = false;
      ui.queuePos.textContent = `${queue.orderPos + 1} / ${queue.length}`;
    } else {
      ui.queuePos.hidden = true;
    }
  }

  function buildItemMeta(item) {
    const parts = [
      item.kind === 'audio' ? '音乐' : '视频',
      String(item.extension || '').toUpperCase(),
      formatBytes(item.size)
    ].filter(Boolean);
    const dir = relativeDirOf(item);
    if (dir) parts.push(dir);
    return parts.join(' · ');
  }

  function renderNowPlaying(item, { animate = true } = {}) {
    updateSurfaceMode();
    if (!item) {
      document.title = '随播 SuiBo';
      ui.kindBadge.textContent = '视频';
      ui.currentFolderTag.textContent = '';
      ui.currentTitle.textContent = '选择文件夹开始播放';
      ui.currentTitle.title = '';
      ui.currentMeta.textContent = '支持自动连播、列表循环、单曲循环、随机播放和顺序播放';
      ui.currentFolderTag.textContent = '';
      ui.queuePos.hidden = true;
      return;
    }

    const isAudio = item.kind === 'audio';
    ui.kindBadge.textContent = isAudio ? '音乐' : '视频';
    ui.currentFolderTag.textContent = `来自「${item.parentFolder || (state.scan && state.scan.folderName) || '媒体库'}」`;
    ui.currentTitle.textContent = item.title;
    ui.currentTitle.title = item.path;
    ui.currentMeta.textContent = buildItemMeta(item);
    ui.surface.dataset.tone = String(toneFor(item.id));

    const letter = coverLetter(item.title);
    ui.coverLetter.textContent = letter;
    ui.vinylLetter.textContent = letter;

    if (isAudio && animate) {
      ui.audioArt.classList.remove('is-changing');
      void ui.audioArt.offsetWidth;
      ui.audioArt.classList.add('is-changing');
    }
    document.title = `${item.title} · 随播`;
    updateQueuePosition();
  }

  function syncPlaybackUI() {
    const ms = state.mediaState;
    const item = queue.currentItem;
    const intentPlaying = ms === 'playing' || ms === 'buffering' || ms === 'loading';
    const loading = ms === 'loading' || ms === 'buffering';

    ui.surface.classList.toggle('is-playing', intentPlaying);
    ui.surface.classList.toggle('is-loading', loading && intentPlaying);
    ui.surface.dataset.mediaState = ms;
    ui.surface.dataset.currentId = queue.currentId || '';
    ui.surface.dataset.loaded = state.loadedId && state.loadedId === queue.currentId ? 'true' : 'false';
    ui.surface.dataset.queueSource = state.queueSource;
    ui.playlist.dataset.count = String(state.items.length);
    ui.playlist.dataset.visible = String(ui.playlist.querySelectorAll('.track-card').length);

    ui.playBtn.setAttribute('aria-label', intentPlaying ? '暂停' : '播放');
    ui.playBtn.title = intentPlaying ? '暂停（空格）' : '播放（空格）';
    ui.playBtn.disabled = !item || ms === 'error';

    let label = '等待播放';
    if (ms === 'loading') label = '正在打开…';
    else if (ms === 'buffering') label = '缓冲中…';
    else if (ms === 'playing') {
      if (queue.repeatMode === 'one') label = '单曲循环中';
      else if (queue.shuffle) label = '随机播放中';
      else if (queue.repeatMode === 'all') label = '连续播放中';
      else label = '正在播放';
    } else if (ms === 'paused') label = '已暂停';
    else if (ms === 'ended') label = '播放完毕';
    else if (ms === 'error') label = '暂时无法播放';
    else if (item) label = '准备播放';
    ui.statusLabel.textContent = label;
    ui.nowPill.classList.toggle('is-error', ms === 'error');

    let titlebarText = '准备好，就按下播放';
    if (item) {
      if (ms === 'loading') titlebarText = `正在打开 · ${item.title}`;
      else if (ms === 'buffering') titlebarText = `缓冲中 · ${item.title}`;
      else if (ms === 'playing') titlebarText = `正在播放 · ${item.title}`;
      else if (ms === 'paused') titlebarText = `已暂停 · ${item.title}`;
      else if (ms === 'ended') titlebarText = `播放完毕 · ${item.title}`;
      else if (ms === 'error') titlebarText = `无法播放 · ${item.title}`;
      else titlebarText = `准备播放 · ${item.title}`;
    }
    ui.titlebarNow.textContent = titlebarText;
    ui.titlebarNow.title = item ? item.title : '';

    if (item && item.kind === 'audio') {
      if (intentPlaying) ui.audioFloatText.textContent = 'NOW PLAYING';
      else if (ms === 'paused') ui.audioFloatText.textContent = 'PAUSED';
      else if (ms === 'ended') ui.audioFloatText.textContent = 'END OF TRACK';
      else if (ms === 'error') ui.audioFloatText.textContent = 'PLAYBACK ERROR';
      else ui.audioFloatText.textContent = 'READY TO LISTEN';
    }

    ui.prevBtn.disabled = !item || !queue.canGoPrevious();
    ui.nextBtn.disabled = !item || !queue.canGoNext();
    ui.externalBtn.disabled = !item;
    ui.revealBtn.disabled = !item;

    syncPlaylistRows();
    updateDesktopTrayStatus();
    updateMediaSession();
  }

  function getDuration(item = queue.currentItem) {
    if (!item) return 0;
    if (state.loadedId === item.id && Number.isFinite(media.duration) && media.duration > 0) return media.duration;
    const cached = state.durationById.get(item.id);
    return Number.isFinite(cached) && cached > 0 ? cached : 0;
  }

  function getBufferedFraction(duration) {
    if (!(duration > 0)) return 0;
    try {
      if (media.buffered && media.buffered.length > 0) {
        return clamp(media.buffered.end(media.buffered.length - 1) / duration, 0, 1);
      }
    } catch {
      // Ignore transient buffered-range errors while a new source is loading.
    }
    return 0;
  }

  function paintProgress(fraction, current, duration, bufferedFraction) {
    const safeFraction = clamp(fraction, 0, 1);
    ui.playedBar.style.width = `${safeFraction * 100}%`;
    ui.bufferedBar.style.width = `${clamp(bufferedFraction, 0, 1) * 100}%`;
    ui.currentTime.textContent = formatTime(current);
    ui.durationTime.textContent = formatTime(duration);
    ui.seekSlider.setAttribute('aria-valuetext', `${formatTime(current)} / ${formatTime(duration)}`);
    syncMediaSessionPosition(current, duration);
  }

  function updateProgressUI() {
    const item = queue.currentItem;
    const loaded = Boolean(item) && state.loadedId === item.id;
    const duration = getDuration(item);
    ui.seekSlider.disabled = !loaded || !(duration > 0) || state.mediaState === 'error';

    if (state.isSeeking) {
      const fraction = clamp(Number(ui.seekSlider.value) / 1000, 0, 1);
      const target = duration > 0 ? duration * fraction : 0;
      paintProgress(fraction, target, duration, getBufferedFraction(duration));
      return;
    }

    if (!loaded) {
      ui.seekSlider.value = '0';
      paintProgress(0, 0, duration, 0);
      return;
    }

    const current = duration > 0 ? clamp(Number(media.currentTime) || 0, 0, duration) : 0;
    const fraction = duration > 0 ? current / duration : 0;
    ui.seekSlider.value = String(Math.round(fraction * 1000));
    paintProgress(fraction, current, duration, getBufferedFraction(duration));
  }

  function setDurationValue(id, duration) {
    if (!Number.isFinite(duration) || duration <= 0) return;
    const rounded = Math.round(duration * 1000) / 1000;
    const previous = state.durationById.get(id) || 0;
    if (Math.abs(previous - rounded) < 0.05) return;
    state.durationById.set(id, rounded);
    settings.mediaDurations = { ...settings.mediaDurations, [id]: rounded };
    if (state.durationPersistTimer !== null) window.clearTimeout(state.durationPersistTimer);
    state.durationPersistTimer = window.setTimeout(() => {
      state.durationPersistTimer = null;
      persist({ mediaDurations: { ...settings.mediaDurations } });
    }, 400);
    updateTrackDurationUI(id, rounded);
    if (queue.currentId === id && state.loadedId === id) updateProgressUI();
    scheduleDurationSort();
  }

  function captureDuration() {
    const item = queue.currentItem;
    if (!item || state.loadedId !== item.id) return;
    if (Number.isFinite(media.duration) && media.duration > 0) {
      setDurationValue(item.id, media.duration);
    }
  }

  /* ------------------------------------------------------------------------
     Error overlay & auto-skip
     ------------------------------------------------------------------------ */

  function clearErrorTimers() {
    if (state.errorSkipTimer !== null) {
      window.clearTimeout(state.errorSkipTimer);
      state.errorSkipTimer = null;
    }
    if (state.errorTickTimer !== null) {
      window.clearInterval(state.errorTickTimer);
      state.errorTickTimer = null;
    }
  }

  function hideErrorOverlay() {
    clearErrorTimers();
    ui.errorOverlay.hidden = true;
    ui.errorCountdown.textContent = '';
    ui.errorSkipBtn.disabled = false;
  }

  function describeMediaError(code) {
    if (code === 1) return '载入过程被中断了。请再试一次，或用系统播放器打开。';
    if (code === 2) return '读取这个文件时出错，它可能已被移动、重命名，或当前没有访问权限。';
    if (code === 3) return '这个文件解码失败，可能已损坏，或使用了当前系统不支持的视频 / 音频编码。';
    if (code === 4) return '内置播放器不支持这个文件的封装格式或编解码器（例如 HEVC、部分 MKV / AVI / FLAC 变体）。可以用系统播放器打开，或转换为 MP4（H.264 + AAC）/ MP3 后再试。';
    return '文件可能缺少当前系统支持的编解码器。可以用系统播放器打开，或转换为 MP4（H.264 + AAC）/ MP3 后再试。';
  }

  function handleMediaError() {
    const item = queue.currentItem;
    if (!item || state.loadedId !== item.id || state.mediaState === 'error') return;
    clearErrorTimers();
    const code = media.error && typeof media.error.code === 'number' ? media.error.code : 0;
    state.mediaState = 'error';
    state.errorStreak += 1;
    state.isSeeking = false;
    ui.surface.classList.remove('is-seeking');

    ui.errorTitle.textContent = code === 2 ? '找不到或无法读取这个文件' : '这个文件没能播放';
    ui.errorMessage.textContent = describeMediaError(code);
    ui.errorFile.textContent = item.relativePath || item.name;
    ui.errorFile.title = item.path;

    const next = queue.peekNext();
    const canSkip = Boolean(next && next.id !== item.id);
    const autoSkip = canSkip && state.errorStreak < queue.length;
    ui.errorSkipBtn.disabled = !canSkip;
    ui.errorOverlay.hidden = false;

    if (autoSkip) {
      const deadline = Date.now() + ERROR_SKIP_DELAY_MS;
      const paintCountdown = () => {
        const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        ui.errorCountdown.textContent = `约 ${remaining} 秒后自动跳过`;
      };
      paintCountdown();
      state.errorTickTimer = window.setInterval(paintCountdown, 300);
      state.errorSkipTimer = window.setTimeout(() => {
        clearErrorTimers();
        if (state.mediaState === 'error' && queue.currentId === item.id) advanceAfterError();
      }, ERROR_SKIP_DELAY_MS);
    } else if (queue.length > 1) {
      ui.errorCountdown.textContent = '已自动尝试其余曲目，请用系统播放器打开，或换一个文件夹。';
    } else {
      ui.errorCountdown.textContent = '没有可以自动继续播放的下一首，请用系统播放器打开或更换文件。';
    }

    syncPlaybackUI();
    updateProgressUI();
  }

  function advanceAfterError() {
    if (state.mediaState !== 'error') return;
    const item = queue.currentItem;
    clearErrorTimers();
    const result = queue.selectNext({ auto: false });
    if (result.item) {
      state.isSeeking = false;
      ui.surface.classList.remove('is-seeking');
      startItem(result.item, { autoplay: true });
    } else {
      ui.errorCountdown.textContent = '没有可以继续播放的下一首。';
      ui.errorSkipBtn.disabled = true;
      if (item) ui.errorFile.title = item.path;
    }
  }

  /* ------------------------------------------------------------------------
     Core playback
     ------------------------------------------------------------------------ */

  function resetMediaPlayback() {
    cancelVideoClick();
    state.loadSequence += 1;
    state.isSeeking = false;
    ui.surface.classList.remove('is-seeking');
    state.loadedId = null;
    state.mediaState = 'idle';
    state.errorStreak = 0;
    hideErrorOverlay();
    try {
      media.pause();
    } catch {
      // Ignore pause errors on an already-reset media element.
    }
    media.removeAttribute('src');
    try {
      media.load();
    } catch {
      // Ignore load errors on an empty source.
    }
  }

  function handlePlayRejection(error, sequence) {
    if (sequence !== state.loadSequence) return;
    if (!error || error.name === 'AbortError') return;
    if (error.name === 'NotAllowedError') {
      if (state.mediaState !== 'error') {
        state.mediaState = 'paused';
        syncPlaybackUI();
      }
      return;
    }
    if (error.name === 'NotSupportedError' || error.name === 'NotReadableError') {
      if (state.mediaState !== 'error') handleMediaError();
      return;
    }
    if (state.mediaState === 'error' || state.mediaState === 'idle') return;
    if (!media.error) {
      state.mediaState = media.paused ? 'paused' : 'playing';
      syncPlaybackUI();
      showToast('播放没有成功开始，请再试一次。', 'error', 2600);
    }
  }

  function requestPlayback() {
    const sequence = state.loadSequence;
    let promise;
    try {
      promise = media.play();
    } catch (error) {
      handlePlayRejection(error, sequence);
      return;
    }
    if (promise && typeof promise.catch === 'function') {
      promise.catch((error) => handlePlayRejection(error, sequence));
    }
  }

  function startItem(item, { autoplay = true } = {}) {
    if (!item || !item.url) return;
    const selected = queue.playItem(item.id);
    if (!selected) return;

    cancelVideoClick();
    clearErrorTimers();
    ui.errorOverlay.hidden = true;
    ui.errorCountdown.textContent = '';
    ui.errorSkipBtn.disabled = false;
    state.isSeeking = false;
    ui.surface.classList.remove('is-seeking');

    state.loadSequence += 1;
    const sequence = state.loadSequence;
    state.loadedId = item.id;
    state.mediaState = autoplay ? 'loading' : 'paused';

    try {
      media.pause();
    } catch {
      // Changing source below resets the element regardless.
    }
    media.src = item.url;
    media.load();
    applyVolumeSettings();
    applyPlaybackRate();
    renderNowPlaying(item, { animate: true });
    persist({ lastItemId: item.id });
    recordStartedItem(item);
    updateProgressUI();
    syncPlaybackUI();

    if (autoplay) {
      let promise;
      try {
        promise = media.play();
      } catch (error) {
        handlePlayRejection(error, sequence);
        promise = null;
      }
      if (promise && typeof promise.catch === 'function') {
        promise.catch((error) => handlePlayRejection(error, sequence));
      }
    }
  }

  function togglePlayback() {
    cancelVideoClick();
    const item = queue.currentItem;
    if (!item) return;
    if (state.loadedId !== item.id) {
      state.errorStreak = 0;
      startItem(item, { autoplay: true });
      return;
    }
    if (state.mediaState === 'error') return;
    if (state.mediaState === 'ended' || media.ended) {
      state.isSeeking = false;
      ui.surface.classList.remove('is-seeking');
      try {
        media.currentTime = 0;
      } catch {
        startItem(item, { autoplay: true });
        return;
      }
      state.mediaState = 'buffering';
      updateProgressUI();
      syncPlaybackUI();
      requestPlayback();
      return;
    }
    if (media.paused) {
      state.mediaState = 'buffering';
      syncPlaybackUI();
      requestPlayback();
    } else {
      state.mediaState = 'paused';
      syncPlaybackUI();
      media.pause();
    }
  }

  function onVideoClick(event) {
    if (event.button !== 0 || event.target !== media) return;
    if (!ui.surface.classList.contains('is-video-view')) return;
    if (!queue.currentItem || state.loadedId !== queue.currentId || state.mediaState === 'error') return;
    event.preventDefault();
    // A pending single click never blocks a second click from toggling fullscreen.
    state.clickGesture.click();
  }

  function replayCurrent() {
    const item = queue.currentItem;
    if (!item) return;
    if (state.loadedId !== item.id || media.error || !media.currentSrc) {
      startItem(item, { autoplay: true });
      return;
    }
    state.isSeeking = false;
    ui.surface.classList.remove('is-seeking');
    try {
      media.currentTime = 0;
    } catch {
      startItem(item, { autoplay: true });
      return;
    }
    state.mediaState = 'buffering';
    updateProgressUI();
    syncPlaybackUI();
    requestPlayback();
  }

  function nextTrack() {
    cancelVideoClick();
    if (state.mediaState === 'error') {
      advanceAfterError();
      return;
    }
    if (!queue.length) return;
    const result = queue.selectNext({ auto: false });
    if (result.item) {
      state.errorStreak = 0;
      startItem(result.item, { autoplay: true });
    } else {
      showToast('已经是最后一首了', 'info', 1600);
    }
  }

  function previousTrack() {
    cancelVideoClick();
    if (!queue.length) return;
    const result = queue.selectPrevious();
    if (result.item) {
      state.errorStreak = 0;
      startItem(result.item, { autoplay: true });
    } else {
      showToast('已经是第一首了', 'info', 1600);
    }
  }

  function seekBy(seconds) {
    const item = queue.currentItem;
    if (!item || state.loadedId !== item.id || state.mediaState === 'error') return;
    const duration = getDuration(item);
    if (!(duration > 0)) return;
    const next = clamp((Number(media.currentTime) || 0) + seconds, 0, duration);
    try {
      media.currentTime = next;
    } catch {
      return;
    }
    updateProgressUI();
  }

  function onMediaEnded() {
    if (state.renameBusy) return;
    if (!queue.currentItem || state.loadedId !== queue.currentId) return;
    if (state.mediaState === 'error' || state.mediaState === 'idle') return;
    state.errorStreak = 0;
    state.isSeeking = false;
    ui.surface.classList.remove('is-seeking');
    const result = queue.selectNext({ auto: true });
    if (result.replay) {
      replayCurrent();
    } else if (result.item) {
      startItem(result.item, { autoplay: true });
    } else {
      state.mediaState = 'ended';
      syncPlaybackUI();
      updateProgressUI();
    }
  }

  /* ------------------------------------------------------------------------
     External player / system folders
     ------------------------------------------------------------------------ */

  async function openExternalCurrent() {
    const item = queue.currentItem;
    if (!item) return;
    try {
      const result = await window.suibo.openExternal(item.path);
      if (result && result.ok === false) {
        showToast(result.message || '无法用系统播放器打开这个文件。', 'error');
      }
    } catch {
      showToast('无法用系统播放器打开这个文件。', 'error');
    }
  }

  async function revealCurrent() {
    const item = queue.currentItem;
    if (!item) return;
    try {
      const result = await window.suibo.showInFolder(item.path);
      if (result && result.ok === false) showToast('这个文件可能已被移动或删除。', 'error');
    } catch {
      showToast('无法打开文件所在的文件夹。', 'error');
    }
  }

  /* ------------------------------------------------------------------------
     Background metadata / thumbnail prefetch
     ------------------------------------------------------------------------ */

  function probeAudioDuration(item, generation) {
    return new Promise((resolve) => {
      if (generation !== state.scanGeneration) {
        resolve();
        return;
      }
      const audio = document.createElement('audio');
      audio.preload = 'metadata';
      audio.muted = true;
      let finished = false;
      const timer = window.setTimeout(() => finish(false), 7000);

      function finish(ok) {
        if (finished) return;
        finished = true;
        window.clearTimeout(timer);
        audio.removeEventListener('loadedmetadata', onMetadata);
        audio.removeEventListener('error', onError);
        audio.removeAttribute('src');
        try {
          audio.load();
        } catch {
          // The detached probe element is disposable.
        }
        resolve(ok);
      }

      function onMetadata() {
        if (generation !== state.scanGeneration) {
          finish(false);
          return;
        }
        const duration = audio.duration;
        if (Number.isFinite(duration) && duration > 0) setDurationValue(item.id, duration);
        finish(true);
      }

      function onError() {
        finish(false);
      }

      audio.addEventListener('loadedmetadata', onMetadata);
      audio.addEventListener('error', onError);
      audio.src = item.url;
      audio.load();
    });
  }

  function generateVideoThumbnail(item, generation) {
    return new Promise((resolve) => {
      if (generation !== state.scanGeneration) {
        resolve();
        return;
      }
      const video = document.createElement('video');
      video.preload = 'auto';
      video.muted = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      let finished = false;
      let seekPending = false;
      const timer = window.setTimeout(() => finish(false), 9000);

      function finish(ok) {
        if (finished) return;
        finished = true;
        window.clearTimeout(timer);
        video.removeEventListener('loadedmetadata', onMetadata);
        video.removeEventListener('loadeddata', onData);
        video.removeEventListener('seeked', onSeeked);
        video.removeEventListener('error', onError);
        try {
          video.pause();
        } catch {
          // Ignore pause failures on detached video probes.
        }
        video.removeAttribute('src');
        try {
          video.load();
        } catch {
          // The detached probe element is disposable.
        }
        resolve(ok);
      }

      function onMetadata() {
        if (generation !== state.scanGeneration) {
          finish(false);
          return;
        }
        const duration = video.duration;
        if (Number.isFinite(duration) && duration > 0) setDurationValue(item.id, duration);
      }

      function onData() {
        if (generation !== state.scanGeneration) {
          finish(false);
          return;
        }
        const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
        if (duration <= 0) {
          captureFrame();
          return;
        }
        const target = Math.min(0.6, duration * 0.12);
        if (target <= 0.04) {
          captureFrame();
          return;
        }
        seekPending = true;
        try {
          video.currentTime = Math.min(target, Math.max(0, duration - 0.05));
        } catch {
          finish(false);
        }
      }

      function onSeeked() {
        if (!seekPending) return;
        seekPending = false;
        if (generation !== state.scanGeneration) {
          finish(false);
          return;
        }
        captureFrame();
      }

      function onError() {
        finish(false);
      }

      function captureFrame() {
        if (generation !== state.scanGeneration) {
          finish(false);
          return;
        }
        try {
          const width = video.videoWidth;
          const height = video.videoHeight;
          if (!width || !height) {
            finish(false);
            return;
          }
          const canvas = document.createElement('canvas');
          canvas.width = 320;
          canvas.height = Math.max(1, Math.round((320 * height) / width));
          const context = canvas.getContext('2d');
          if (!context) {
            finish(false);
            return;
          }
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.74);
          if (generation === state.scanGeneration) {
            state.thumbCache.set(item.id, dataUrl);
            updateTrackThumbUI(item.id, dataUrl);
          }
          finish(true);
        } catch {
          // A tainted canvas or an unsupported frame simply leaves the fallback artwork in place.
          finish(false);
        }
      }

      video.addEventListener('loadedmetadata', onMetadata);
      video.addEventListener('loadeddata', onData, { once: true });
      video.addEventListener('seeked', onSeeked);
      video.addEventListener('error', onError);
      video.src = item.url;
      video.load();
    });
  }

  function cancelPendingPrefetch() {
    state.prefetchEpoch += 1;
    if (state.prefetchTimer !== null) {
      window.clearTimeout(state.prefetchTimer);
      state.prefetchTimer = null;
    }
    if (state.prefetchIdleHandle !== null && typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(state.prefetchIdleHandle);
      state.prefetchIdleHandle = null;
    }
  }

  function whenBrowserIsIdle(callback) {
    if (typeof window.requestIdleCallback === 'function') {
      state.prefetchIdleHandle = window.requestIdleCallback(() => {
        state.prefetchIdleHandle = null;
        callback();
      }, { timeout: PREFETCH_IDLE_TIMEOUT_MS });
    } else {
      // Older engines still get a deferred, cancellable slot.
      state.prefetchTimer = window.setTimeout(() => {
        state.prefetchTimer = null;
        callback();
      }, 80);
    }
  }

  function startPrefetch(items, generation) {
    cancelPendingPrefetch();
    const epoch = state.prefetchEpoch;
    const stillWanted = () => generation === state.scanGeneration && epoch === state.prefetchEpoch;
    const tasks = [];
    for (const item of items) {
      // The primary <audio>/<video> already reads the playing item's metadata.
      // Probing it again at startup wastes a second decoder for no new result.
      if (item.id === queue.currentId) continue;
      if (item.kind === 'video') {
        if (!state.thumbCache.has(item.id)) tasks.push(() => generateVideoThumbnail(item, generation));
      } else if (item.kind === 'audio') {
        if (!(state.durationById.get(item.id) > 0)) tasks.push(() => probeAudioDuration(item, generation));
      }
    }
    if (!tasks.length || !stillWanted()) return;
    startupTimeline.prefetchTasks = tasks.length;

    const beginWhenReady = () => {
      if (!stillWanted()) return;
      // While the first item is still loading/buffering, let the main media
      // element have the decoder and disk queue to itself.
      if (queue.currentId && ['loading', 'buffering'].includes(state.mediaState)) {
        state.prefetchTimer = window.setTimeout(() => {
          state.prefetchTimer = null;
          beginWhenReady();
        }, 100);
        return;
      }
      whenBrowserIsIdle(() => {
        if (!stillWanted()) return;
        markStartup('prefetchStart');
        let nextIndex = 0;
        const worker = async () => {
          while (nextIndex < tasks.length) {
            if (!stillWanted()) return;
            const task = tasks[nextIndex];
            nextIndex += 1;
            try {
              await task();
            } catch {
              // A broken preview must never interfere with playback.
            }
            if (!stillWanted()) return;
            if (nextIndex < tasks.length) await new Promise((resolve) => window.setTimeout(resolve, 40));
          }
          markStartup('prefetchDone');
        };
        const workerCount = Math.min(PREFETCH_CONCURRENCY, tasks.length);
        for (let index = 0; index < workerCount; index += 1) worker();
      });
    };

    state.prefetchTimer = window.setTimeout(() => {
      state.prefetchTimer = null;
      beginWhenReady();
    }, PREFETCH_START_DELAY_MS);
  }

  /* ------------------------------------------------------------------------
     Loading folders
     ------------------------------------------------------------------------ */

  function chooseTarget(items, { intent, preferredId, focusPath }) {
    if (preferredId) {
      const preferred = items.find((item) => item.id === preferredId);
      if (preferred) return preferred;
    }
    if (focusPath) {
      const focused = items.find((item) => sameFsPath(item.path, focusPath));
      if (focused) return focused;
    }
    if (intent === 'restore' && settings.lastItemId) {
      const remembered = items.find((item) => item.id === settings.lastItemId);
      if (remembered) return remembered;
    }
    return items[0];
  }

  function applySuccessfulScan(data, { intent, autoPlay, preferredId }) {
    const naturalItems = Array.isArray(data.items) ? data.items : [];
    const items = sortFolderItems(naturalItems, data.folder);
    const counts = data.counts && typeof data.counts === 'object'
      ? {
          all: Number(data.counts.all) || naturalItems.length,
          video: Number(data.counts.video) || 0,
          audio: Number(data.counts.audio) || 0
        }
      : computeCounts(naturalItems);
    const previousFolder = state.folderPath || '';
    const sameFolder = Boolean(previousFolder) && folderKey(previousFolder) === folderKey(data.folder);
    const preserveCurrent = sameFolder && intent !== 'restore' && intent !== 'startup';
    // Rescanning refreshes the folder library only. A live favorites or recent
    // queue must survive that refresh without being replaced.
    const keepFavoriteQueue = (state.queueSource === 'favorites' || state.queueSource === 'recent') && intent === 'rescan';

    const priorCurrentId = queue.currentId;
    const priorLoadedId = state.loadedId;
    const priorState = state.mediaState;
    const wasActivelyPlaying = Boolean(priorCurrentId) && priorLoadedId === priorCurrentId && ['playing', 'buffering', 'loading'].includes(priorState);

    state.scanning = false;
    state.scan = { ...data, items, counts };
    state.naturalItems = naturalItems;
    state.items = items;
    state.folderPath = data.folder;
    state.lastScanError = '';
    rememberRecentFolder(state.folderPath, (data.folderName || (data.folderInfo && data.folderInfo.name) || ''));
    state.scanGeneration += 1;
    const generation = state.scanGeneration;

    const validIds = new Set(items.map((item) => item.id));
    for (const id of Array.from(state.thumbCache.keys())) {
      if (!validIds.has(id)) state.thumbCache.delete(id);
    }
    state.searchTextById = new Map(items.map((item) => [
      item.id,
      `${item.title || ''}\n${item.name || ''}\n${item.relativePath || ''}\n${item.parentFolder || ''}`.toLocaleLowerCase('zh-CN')
    ]));

    if (!preserveCurrent && !keepFavoriteQueue) {
      state.search = '';
      state.filter = 'all';
      state.errorStreak = 0;
      ui.searchInput.value = '';
      queue.clearCurrent();
    }

    let current = queue.currentItem;
    let startedFresh = false;
    const requestedTarget = preferredId && autoPlay && intent === 'open'
      ? items.find((item) => item.id === preferredId)
      : null;

    if (!keepFavoriteQueue) {
      state.queueSource = 'folder';
      queue.setItems(items);
      current = queue.currentItem;

      if (requestedTarget) {
        const alreadyPlayingTarget = current && current.id === requestedTarget.id
          && state.loadedId === current.id
          && ['playing', 'buffering', 'loading'].includes(state.mediaState);
        if (!alreadyPlayingTarget) {
          state.errorStreak = 0;
          queue.playItem(requestedTarget.id);
          current = requestedTarget;
          startItem(current, { autoplay: true });
          startedFresh = true;
        }
      } else if (!current) {
        resetMediaPlayback();
        if (items.length) {
          const target = chooseTarget(items, { intent, preferredId, focusPath: data.focusPath });
          queue.playItem(target.id);
          current = target;
          if (preserveCurrent) {
            if (wasActivelyPlaying) {
              startItem(current, { autoplay: true });
              startedFresh = true;
            } else {
              state.loadedId = null;
              state.mediaState = 'idle';
              renderNowPlaying(current, { animate: true });
            }
          } else if (intent === 'restore' && !autoPlay) {
            state.loadedId = null;
            state.mediaState = 'idle';
            renderNowPlaying(current, { animate: true });
          } else {
            startItem(current, { autoplay: autoPlay === true });
            startedFresh = true;
          }
        } else {
          renderNowPlaying(null);
        }
      } else if (intent === 'open' && autoPlay) {
        state.errorStreak = 0;
        if (state.loadedId === current.id && ['playing', 'buffering', 'loading'].includes(state.mediaState)) {
          // Re-selecting the folder that is already playing simply continues it.
        } else if (state.loadedId === current.id && state.mediaState === 'paused' && media.currentSrc) {
          state.mediaState = 'buffering';
          syncPlaybackUI();
          requestPlayback();
        } else {
          startItem(current, { autoplay: true });
        }
      }
    }

    // If no startItem() ran, refresh the now-playing view for the preserved or idle selection.
    if (!startedFresh) renderNowPlaying(queue.currentItem, { animate: false });

    persist(keepFavoriteQueue
      ? { lastFolder: state.folderPath }
      : { lastFolder: state.folderPath, lastItemId: queue.currentId || '' });

    updateFolderHeader();
    updateFilterTabs();
    updateSortControls();
    if (items.length) {
      setEmptyCopy('welcome');
      setReadyLibraryStatus();
    } else {
      setEmptyCopy('no-media');
      setLibraryStatus('error', '未发现可播放的影音');
    }
    renderPlaylist({ focusCurrent: true });
    syncModeUI();
    syncPlaybackUI();
    updateProgressUI();
    markStartup('folderRendered');
    startPrefetch(items, generation);

    if (intent === 'rescan') {
      if (items.length) showToast(`已重新扫描，共 ${items.length} 项`, 'success', 2200);
      else showToast('没有在这个文件夹里发现可播放的影音。', 'info', 3200);
    } else if (intent === 'open' && !items.length) {
      showToast('这个文件夹里没有可播放的视频或音乐。', 'info', 3800);
    }
    if (data.truncated) {
      showToast(`文件较多，仅载入了前 ${data.limit || items.length} 项。`, 'info', 4600);
    }

    return {
      preserved: preserveCurrent && Boolean(priorCurrentId) && queue.currentId === priorCurrentId,
      count: items.length
    };
  }

  async function loadFolder(targetPath, { intent = 'open', autoPlay = false, preferredId = null } = {}) {
    if (typeof targetPath !== 'string' || !targetPath.trim()) return false;
    const token = ++state.scanToken;
    state.scanning = true;
    updateFolderHeader();
    setLibraryStatus('busy', '正在读取文件夹…');
    if (!state.items.length) renderPlaylist();

    let response;
    try {
      markStartup('scanRequested');
      response = await window.suibo.scanPath(targetPath);
      markStartup('scanReady');
    } catch (error) {
      response = {
        ok: false,
        error: { message: `无法读取文件夹：${(error && error.message) || '请稍后再试。'}` }
      };
    }
    if (token !== state.scanToken) return false;

    state.scanning = false;

    if (!response || !response.ok) {
      const message = (response && response.error && response.error.message) || '扫描文件夹失败。';
      state.lastScanError = message;
      updateFolderHeader();
      if (!state.scan) {
        setLibraryStatus('error', intent === 'restore' ? '上次的文件夹不可用' : '读取文件夹失败');
        setEmptyCopy(intent === 'restore' ? 'restore-error' : 'error', message);
        renderNowPlaying(null);
        renderPlaylist();
      } else {
        setReadyLibraryStatus();
      }
      showToast(message, 'error', 4800);
      return false;
    }

    applySuccessfulScan(response.data, { intent, autoPlay, preferredId });
    return true;
  }

  async function chooseFolder() {
    try {
      const result = await window.suibo.pickFolder();
      if (!result || result.canceled || !result.path) return;
      await loadFolder(result.path, { intent: 'open', autoPlay: true });
    } catch (error) {
      showToast(`打开文件夹失败：${(error && error.message) || '请稍后再试。'}`, 'error');
    }
  }

  async function rescanFolder() {
    if (state.scanning || !state.folderPath) return;
    await loadFolder(state.folderPath, { intent: 'rescan', autoPlay: false });
  }

  function recentRefreshMessage() {
    const count = settings.recentPlayed.length;
    return count ? `已按最近播放刷新顺序（${count} 项）` : '还没有最近播放，播过的内容会出现在这里。';
  }

  async function refreshCurrentList() {
    if (state.filter === 'recent') {
      activateRecentQueue();
      renderPlaylist();
      showToast(recentRefreshMessage(), 'info', 1700);
      return;
    }
    await rescanFolder();
  }

  /* ------------------------------------------------------------------------
     Window chrome
     ------------------------------------------------------------------------ */

  function applyWindowState(windowState) {
    if (!windowState || typeof windowState !== 'object') return;
    const maximized = Boolean(windowState.maximized);
    const fullscreen = Boolean(windowState.fullscreen);
    document.body.classList.toggle('is-maximized', maximized);
    document.body.classList.toggle('is-window-fullscreen', fullscreen);
    ui.fullscreenBtn.setAttribute('aria-label', fullscreen ? '退出全屏' : '进入全屏');
    ui.fullscreenBtn.title = fullscreen ? '退出全屏（F / Esc）' : '全屏（F）';
    ui.maxBtn.setAttribute('aria-label', maximized ? '还原窗口' : '最大化窗口');
    ui.maxBtn.title = maximized ? '还原窗口' : '最大化窗口';
  }

  async function refreshWindowState() {
    try {
      applyWindowState(await window.suibo.windowGetState());
    } catch {
      // Window state is cosmetic; ignore IPC glitches here.
    }
  }

  async function setWindowFullscreen(fullscreen) {
    cancelVideoClick();
    if (!queue.currentItem) {
      showToast('先选择并播放一首，再进入全屏。', 'info', 1800);
      return;
    }
    if (state.fullscreenBusy) return;
    state.fullscreenBusy = true;
    try {
      await window.suibo.windowSetFullscreen(Boolean(fullscreen));
      await refreshWindowState();
    } catch {
      showToast('切换全屏失败。', 'error');
    } finally {
      state.fullscreenBusy = false;
    }
  }

  async function toggleFullscreen() {
    await setWindowFullscreen(!document.body.classList.contains('is-window-fullscreen'));
  }

  /* ------------------------------------------------------------------------
     Search, filters, list clicks & keyboard
     ------------------------------------------------------------------------ */

  function clearSearch({ focus = true } = {}) {
    state.search = '';
    ui.searchInput.value = '';
    updateFilterTabs();
    renderPlaylist();
    if (focus) ui.searchInput.focus();
  }

  async function playFromList(id) {
    if (state.filter === 'favorites') {
      const isKnownFavorite = settings.favorites.some((record) => sameFsPath(record.path, id));
      if (!isKnownFavorite) return;
      if (state.queueSource !== 'favorites') {
        const savedScroll = ui.playlist.scrollTop;
        activateFavoriteQueue();
        renderPlaylist();
        ui.playlist.scrollTop = savedScroll;
      }
    } else if (state.filter === 'recent') {
      const isKnownRecent = settings.recentPlayed.some((record) => sameFsPath(record.path, id));
      if (!isKnownRecent) return;
      if (state.queueSource !== 'recent') {
        const savedScroll = ui.playlist.scrollTop;
        activateRecentQueue();
        renderPlaylist();
        ui.playlist.scrollTop = savedScroll;
      }
    } else if (isFolderFilter() && state.queueSource !== 'folder') {
      // Choosing an item from the folder list hands playback back to the
      // folder queue, keeping the current track anchored when it is present.
      const savedScroll = ui.playlist.scrollTop;
      state.queueSource = 'folder';
      queue.setItems(state.items);
      syncPlaybackUI();
      updateQueuePosition();
      renderPlaylist();
      ui.playlist.scrollTop = savedScroll;
    }

    const item = queue.byId.get(id);
    if (!item) {
      const record = findMediaRecord(id);
      if (!record) return;
      const targetFolder = record.folderPath || folderFromMediaPath(record.path);
      if (!targetFolder) {
        showToast('找不到这个曲目原来的文件夹，请重新选择文件夹。', 'info', 3000);
        return;
      }
      const opened = await loadFolder(targetFolder, {
        intent: 'open',
        autoPlay: true,
        preferredId: record.path
      });
      if (!opened && state.lastScanError && /找不到|不存在|不是文件夹/.test(state.lastScanError)) {
        settings.recentFolders = Library.removeRecentFolder(settings.recentFolders, targetFolder);
        persist({ recentFolders: settings.recentFolders });
        renderRecentFolders();
        showToast('原文件夹已经不可用，已从最近记录移除。', 'error', 4200);
      }
      return;
    }
    if (id === queue.currentId) {
      if (state.loadedId !== id || state.mediaState === 'error') {
        state.errorStreak = 0;
        startItem(item, { autoplay: true });
      } else {
        togglePlayback();
      }
      return;
    }
    state.errorStreak = 0;
    const selected = queue.playItem(id);
    if (selected) startItem(selected, { autoplay: true });
  }

  function movePlaylistFocus(currentRow, key) {
    const rows = Array.from(ui.playlist.querySelectorAll('.track-card'));
    if (!rows.length) return;
    const index = rows.indexOf(currentRow);
    if (index < 0) return;
    let next = index;
    if (key === 'ArrowDown') next = Math.min(rows.length - 1, index + 1);
    else if (key === 'ArrowUp') next = Math.max(0, index - 1);
    else if (key === 'Home') next = 0;
    else if (key === 'End') next = rows.length - 1;
    rows[next].focus();
    rows[next].scrollIntoView({ block: 'nearest' });
  }

  function trapConfirmFocus(event) {
    const buttons = [ui.confirmCancelBtn, ui.confirmAcceptBtn];
    const index = buttons.indexOf(document.activeElement);
    const next = event.shiftKey
      ? (index <= 0 ? buttons.length - 1 : index - 1)
      : (index < 0 || index >= buttons.length - 1 ? 0 : index + 1);
    event.preventDefault();
    buttons[next].focus();
  }

  function onDocumentKeydown(event) {
    if (event.defaultPrevented || event.isComposing) return;
    const key = event.key;
    if (state.shortcutCaptureAction) {
      handleShortcutCaptureKey(event);
      return;
    }
    if (ui.trackMenu && !ui.trackMenu.hidden) {
      const items = [ui.trackMenuRename, ui.trackMenuReveal];
      if (key === 'Escape') {
        event.preventDefault();
        closeTrackMenu();
      } else if (key === 'Tab') {
        event.preventDefault();
        closeTrackMenu();
      } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
        event.preventDefault();
        const current = items.indexOf(document.activeElement);
        let next = 0;
        if (key === 'ArrowDown') next = (current + 1) % items.length;
        else if (key === 'ArrowUp') next = (current - 1 + items.length) % items.length;
        else if (key === 'End') next = items.length - 1;
        items[next].focus({ preventScroll: true });
      }
      return;
    }
    if (ui.renameOverlay && !ui.renameOverlay.hidden) {
      if (key === 'Escape') {
        event.preventDefault();
        if (!state.renameBusy) closeRenameDialog();
      } else if (key === 'Tab') {
        trapRenameFocus(event);
      }
      return;
    }
    if (ui.confirmOverlay && !ui.confirmOverlay.hidden) {
      if (key === 'Escape') {
        event.preventDefault();
        closeConfirmRecent();
      } else if (key === 'Tab') {
        trapConfirmFocus(event);
      }
      return;
    }
    if (ui.settingsOverlay && !ui.settingsOverlay.hidden) {
      if (key === 'Escape') {
        event.preventDefault();
        closeSettings();
      } else if (key === 'Tab') {
        trapSettingsFocus(event);
      }
      return;
    }
    const lower = key.length === 1 ? key.toLowerCase() : key;
    const target = event.target instanceof Element ? event.target : null;

    if ((event.ctrlKey || event.metaKey) && !event.altKey && lower === 'o') {
      event.preventDefault();
      chooseFolder();
      return;
    }

    const isTextInput = Boolean(target && (
      (target instanceof HTMLInputElement && ['text', 'search', 'email', 'url', 'password', 'number'].includes(target.type)) ||
      target instanceof HTMLTextAreaElement ||
      target.isContentEditable
    ));

    if (isTextInput) {
      if (key === 'Escape' && target === ui.searchInput) {
        event.preventDefault();
        if (state.search) clearSearch({ focus: true });
        else ui.searchInput.blur();
      }
      return;
    }

    if (key === 'Escape') {
      if (document.body.classList.contains('is-window-fullscreen')) {
        event.preventDefault();
        window.suibo.windowSetFullscreen(false).then(refreshWindowState).catch(() => {});
      } else if (target && typeof target.blur === 'function' && target.matches('input, button, [role="button"]')) {
        target.blur();
      }
      return;
    }

    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const isButton = Boolean(target && target.closest('button, a, [role="button"]'));
    if ((key === ' ' || key === 'Enter') && isButton) return;

    if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
      && (event.code === 'Comma' || event.code === 'Period')) {
      event.preventDefault();
      cyclePlaybackRate(event.code === 'Period' ? 1 : -1);
      return;
    }

    const isRange = target instanceof HTMLInputElement && target.type === 'range';
    const nativeRangeKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'];
    if (isRange && nativeRangeKeys.includes(key)) return;

    if (event.repeat && !nativeRangeKeys.includes(key)) return;

    switch (lower) {
      case ' ':
        event.preventDefault();
        togglePlayback();
        break;
      case 'ArrowLeft':
        event.preventDefault();
        seekBy(-5);
        break;
      case 'ArrowRight':
        event.preventDefault();
        seekBy(5);
        break;
      case 'ArrowUp':
        event.preventDefault();
        adjustVolume(0.05);
        break;
      case 'ArrowDown':
        event.preventDefault();
        adjustVolume(-0.05);
        break;
      case 'm':
        toggleMute();
        break;
      case 's':
        toggleShuffleMode();
        break;
      case 'r':
        cyclePlaybackMode();
        break;
      case 'n':
        nextTrack();
        break;
      case 'p':
        previousTrack();
        break;
      case 'f':
        toggleFullscreen();
        break;
      default:
        break;
    }
  }

  /* ------------------------------------------------------------------------
     Drag & drop
     ------------------------------------------------------------------------ */

  function dragHasFiles(event) {
    const transfer = event.dataTransfer;
    if (!transfer) return false;
    try {
      return Array.from(transfer.types || []).includes('Files');
    } catch {
      return false;
    }
  }

  function showDropOverlay() {
    document.body.classList.add('is-dragging');
    ui.dropOverlay.setAttribute('aria-hidden', 'false');
  }

  function hideDropOverlay() {
    state.dragDepth = 0;
    document.body.classList.remove('is-dragging');
    ui.dropOverlay.setAttribute('aria-hidden', 'true');
  }

  async function handleDroppedFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) {
      showToast('没有收到文件夹，请拖入一个本地文件夹。', 'error');
      return;
    }
    const paths = files.map((file) => {
      try {
        return window.suibo.getPathForFile(file);
      } catch {
        return '';
      }
    }).filter(Boolean);
    if (!paths.length) {
      showToast('无法读取拖入的文件夹路径。', 'error');
      return;
    }
    if (paths.length > 1) showToast('一次播放一个文件夹，已打开拖入的第一项。', 'info', 2400);
    await loadFolder(paths[0], { intent: 'open', autoPlay: true });
  }

  /* ------------------------------------------------------------------------
     Media element events
     ------------------------------------------------------------------------ */

  media.addEventListener('loadstart', () => {
    if (state.loadedId !== queue.currentId) return;
  });

  media.addEventListener('loadedmetadata', () => {
    captureDuration();
    updateProgressUI();
  });

  media.addEventListener('loadeddata', () => {
    captureDuration();
    updateProgressUI();
  });

  media.addEventListener('durationchange', () => {
    captureDuration();
    updateProgressUI();
  });

  media.addEventListener('timeupdate', () => {
    updateProgressUI();
  });

  media.addEventListener('progress', () => {
    if (state.loadedId === queue.currentId) updateProgressUI();
  });

  media.addEventListener('play', () => {
    if (!queue.currentItem || state.loadedId !== queue.currentId) return;
    if (state.mediaState === 'idle' || state.mediaState === 'error') return;
    if (state.mediaState !== 'buffering') {
      state.mediaState = 'buffering';
      syncPlaybackUI();
    }
  });

  media.addEventListener('playing', () => {
    if (!queue.currentItem || state.loadedId !== queue.currentId) return;
    state.mediaState = 'playing';
    state.errorStreak = 0;
    ui.errorOverlay.hidden = true;
    markStartup('firstPlaying');
    syncPlaybackUI();
    updateProgressUI();
  });

  media.addEventListener('waiting', () => {
    if (!queue.currentItem || state.loadedId !== queue.currentId) return;
    if (state.mediaState === 'playing') {
      state.mediaState = 'buffering';
      syncPlaybackUI();
    }
  });

  media.addEventListener('pause', () => {
    if (state.mediaState === 'loading' || state.mediaState === 'idle' || state.mediaState === 'error') return;
    if (media.ended) return;
    if (state.mediaState !== 'paused') {
      state.mediaState = 'paused';
      syncPlaybackUI();
    }
  });

  media.addEventListener('ended', onMediaEnded);

  media.addEventListener('error', () => {
    if (state.mediaState === 'idle' || state.mediaState === 'error') return;
    if (!queue.currentItem || state.loadedId !== queue.currentId) return;
    handleMediaError();
  });

  /* ------------------------------------------------------------------------
     Event bindings
     ------------------------------------------------------------------------ */

  function bindEvents() {
    ui.openFolderBtn.addEventListener('click', chooseFolder);
    ui.emptyOpenBtn.addEventListener('click', chooseFolder);
    ui.changeFolderBtn.addEventListener('click', chooseFolder);
    ui.rescanBtn.addEventListener('click', refreshCurrentList);
    ui.refreshBtn.addEventListener('click', refreshCurrentList);

    ui.recentFolderList.addEventListener('click', async (event) => {
      const button = event.target instanceof Element ? event.target.closest('button[data-action]') : null;
      const card = button ? button.closest('.recent-card') : null;
      if (!button || !card) return;
      const key = Library.normalizePathKey(card.dataset.path || '');
      const entry = settings.recentFolders.find((item) => Library.normalizePathKey(item.path) === key);
      if (!entry) return;
      const action = button.dataset.action;
      if (action === 'open-recent') {
        const opened = await loadFolder(entry.path, {
          intent: 'open',
          autoPlay: true,
          preferredId: entry.lastItemId || null
        });
        if (!opened && state.lastScanError && /找不到|不存在|不是文件夹|无法打开这个文件夹|已被移动|删除/.test(state.lastScanError)) {
          settings.recentFolders = Library.removeRecentFolder(settings.recentFolders, entry.path);
          persist({ recentFolders: settings.recentFolders });
          renderRecentFolders();
          showToast('这个文件夹已经找不到了，已从最近记录移除。', 'error', 3800);
        }
      } else if (action === 'pin-recent') {
        const pinned = !entry.pinned;
        settings.recentFolders = Library.pinRecentFolder(settings.recentFolders, entry.path, pinned);
        persist({ recentFolders: settings.recentFolders });
        renderRecentFolders();
        showToast(pinned ? `已置顶「${entry.name}」` : `已取消置顶「${entry.name}」`, 'info', 1600);
      } else if (action === 'remove-recent') {
        settings.recentFolders = Library.removeRecentFolder(settings.recentFolders, entry.path);
        persist({ recentFolders: settings.recentFolders });
        renderRecentFolders();
        showToast(`已从最近记录移除「${entry.name}」`, 'info', 1700);
      }
    });

    ui.clearRecentFoldersBtn.addEventListener('click', () => {
      if (!settings.recentFolders.length) return;
      settings.recentFolders = [];
      persist({ recentFolders: [] });
      renderRecentFolders();
      showToast('已清空最近打开的文件夹', 'info', 1700);
    });

    ui.sortSelect.addEventListener('change', onSortKeyChange);
    ui.sortDirectionBtn.addEventListener('click', toggleSortDirection);

    ui.clearRecentPlayedBtn.addEventListener('click', openConfirmClearRecent);
    ui.confirmCancelBtn.addEventListener('click', () => closeConfirmRecent());
    ui.confirmAcceptBtn.addEventListener('click', () => {
      if (state.confirmAction === 'clear-recent') clearRecentPlayed();
      closeConfirmRecent();
    });
    ui.confirmOverlay.addEventListener('mousedown', (event) => {
      if (event.target === ui.confirmOverlay) closeConfirmRecent();
    });

    ui.settingsBtn.addEventListener('click', openSettings);
    ui.settingsCloseBtn.addEventListener('click', () => closeSettings());
    ui.settingsOverlay.addEventListener('mousedown', (event) => {
      if (event.target === ui.settingsOverlay) closeSettings();
    });
    ui.closeToTrayToggle.addEventListener('change', () => {
      persist({ closeToTray: ui.closeToTrayToggle.checked });
      void syncDesktopSettings();
      showToast(ui.closeToTrayToggle.checked ? '关闭窗口时将收起到托盘并继续播放' : '关闭窗口时将直接退出随播', 'info', 2000);
    });
    ui.minimizeToTrayToggle.addEventListener('change', () => {
      persist({ minimizeToTray: ui.minimizeToTrayToggle.checked });
      void syncDesktopSettings();
      showToast(ui.minimizeToTrayToggle.checked ? '最小化时将收起到托盘' : '最小化时将保留在任务栏', 'info', 2000);
    });
    ui.globalShortcutsToggle.addEventListener('change', () => {
      persist({ globalShortcuts: ui.globalShortcutsToggle.checked });
      renderSettingsUI();
      void syncDesktopSettings();
      showToast(ui.globalShortcutsToggle.checked ? '已启用全局快捷键' : '已关闭全局快捷键', 'info', 1800);
    });
    ui.shortcutList.addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest('.shortcut-capture') : null;
      if (!button || button.disabled) return;
      beginShortcutCapture(button.dataset.shortcutAction);
    });
    ui.resetShortcutsBtn.addEventListener('click', () => {
      state.shortcutCaptureAction = null;
      persist({ shortcuts: Library.normalizeShortcuts({}) });
      renderSettingsUI();
      void syncDesktopSettings();
      showToast('已恢复默认快捷键', 'info', 1700);
    });
    ui.quitAppBtn.addEventListener('click', () => {
      if (window.suibo && typeof window.suibo.quitApp === 'function') window.suibo.quitApp();
      else window.close();
    });

    ui.minBtn.addEventListener('click', () => window.suibo.windowMinimize());
    ui.maxBtn.addEventListener('click', () => window.suibo.windowToggleMaximize());
    ui.closeBtn.addEventListener('click', () => window.suibo.windowClose());

    ui.fullscreenBtn.addEventListener('click', toggleFullscreen);
    ui.rateBtn.addEventListener('click', () => cyclePlaybackRate(1));
    ui.rateOptions.addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest('.rate-option') : null;
      if (!button || !ui.rateOptions.contains(button)) return;
      setPlaybackRate(Number(button.dataset.rate), { announce: true });
    });
    ui.playBtn.addEventListener('click', togglePlayback);
    ui.media.addEventListener('click', onVideoClick);
    ui.prevBtn.addEventListener('click', previousTrack);
    ui.nextBtn.addEventListener('click', nextTrack);
    ui.modeBtn.addEventListener('click', cyclePlaybackMode);
    ui.muteBtn.addEventListener('click', toggleMute);

    ui.volumeSlider.addEventListener('input', () => {
      setVolumeValue((Number(ui.volumeSlider.value) || 0) / 100);
    });

    ui.seekSlider.addEventListener('pointerdown', () => {
      if (ui.seekSlider.disabled) return;
      cancelVideoClick();
      state.isSeeking = true;
      ui.surface.classList.add('is-seeking');
    });

    ui.seekSlider.addEventListener('input', () => {
      const item = queue.currentItem;
      if (!item || state.loadedId !== item.id) return;
      const duration = getDuration(item);
      if (!(duration > 0)) return;
      const fraction = clamp((Number(ui.seekSlider.value) || 0) / 1000, 0, 1);
      const target = clamp(duration * fraction, 0, duration);
      try {
        media.currentTime = target;
      } catch {
        return;
      }
      if (state.isSeeking) {
        paintProgress(fraction, target, duration, getBufferedFraction(duration));
      } else {
        updateProgressUI();
      }
    });

    const finishSeeking = () => {
      if (!state.isSeeking) return;
      state.isSeeking = false;
      ui.surface.classList.remove('is-seeking');
      updateProgressUI();
    };
    window.addEventListener('pointerup', finishSeeking);
    window.addEventListener('pointercancel', finishSeeking);
    window.addEventListener('blur', () => {
      finishSeeking();
      cancelVideoClick();
      closeTrackMenu({ restoreFocus: false });
    });
    ui.seekSlider.addEventListener('change', finishSeeking);

    ui.searchInput.addEventListener('input', () => {
      state.search = ui.searchInput.value;
      updateFilterTabs();
      renderPlaylist();
    });
    ui.clearSearchBtn.addEventListener('click', () => clearSearch({ focus: true }));

    ui.filterRow.addEventListener('click', (event) => {
      const tab = event.target instanceof Element ? event.target.closest('.filter-tab') : null;
      if (!tab) return;
      const filter = tab.dataset.filter;
      const wasActive = filter === state.filter;
      selectFilter(filter, { refreshActive: true });
      if (wasActive && filter === 'recent') showToast(recentRefreshMessage(), 'info', 1700);
    });

    ui.filterRow.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const tabs = Array.from(ui.filterRow.querySelectorAll('.filter-tab'));
      const currentIndex = tabs.indexOf(document.activeElement);
      if (currentIndex < 0) return;
      event.preventDefault();
      event.stopPropagation();
      let nextIndex = currentIndex;
      if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
      else if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = tabs.length - 1;
      const nextTab = tabs[nextIndex];
      selectFilter(nextTab.dataset.filter);
      nextTab.focus();
    });

    ui.playlist.addEventListener('click', (event) => {
      const action = event.target instanceof Element ? event.target.closest('.track-action') : null;
      if (action && ui.playlist.contains(action)) {
        const id = action.dataset.id;
        if (action.dataset.action === 'favorite') toggleFavorite(id);
        else if (action.dataset.action === 'play-next') playNextFromList(id);
        else if (action.dataset.action === 'remove-recent-played') removeRecentPlayed(id);
        return;
      }
      const row = event.target instanceof Element ? event.target.closest('.track-card') : null;
      if (!row || !ui.playlist.contains(row)) return;
      void playFromList(row.dataset.id);
    });

    ui.playlist.addEventListener('contextmenu', (event) => {
      const row = event.target instanceof Element ? event.target.closest('.track-row') : null;
      if (!row || !ui.playlist.contains(row) || !row.dataset.id) return;
      event.preventDefault();
      const bounds = row.getBoundingClientRect();
      const x = event.clientX || Math.round(bounds.left + 32);
      const y = event.clientY || Math.round(bounds.top + 24);
      showTrackMenu(row.dataset.id, x, y, row.querySelector('.track-card'));
    });

    ui.trackMenu.addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest('[data-track-action]') : null;
      if (!button || !ui.trackMenu.contains(button)) return;
      const id = state.menuTargetId;
      const returnFocus = state.menuReturnFocus;
      const action = button.dataset.trackAction;
      if (!id) return;
      closeTrackMenu({ restoreFocus: false });
      if (action === 'rename') openRenameDialog(id, returnFocus);
      else if (action === 'reveal') void revealListedItem(id);
      else if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
    });

    ui.renameForm.addEventListener('submit', submitRename);
    ui.renameInput.addEventListener('input', () => setRenameError(''));
    ui.renameCancelBtn.addEventListener('click', () => closeRenameDialog());
    ui.renameOverlay.addEventListener('mousedown', (event) => {
      if (event.target === ui.renameOverlay && !state.renameBusy) closeRenameDialog();
    });

    document.addEventListener('pointerdown', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      // Keep a pending click when the second press lands on the video itself.
      const onVideo = Boolean(target && target.closest('#media'));
      if (!onVideo || event.button !== 0) cancelVideoClick();
      if (ui.trackMenu && !ui.trackMenu.hidden && !(target && target.closest('#trackMenu'))) {
        closeTrackMenu({ restoreFocus: false });
      }
    }, true);
    window.addEventListener('resize', () => closeTrackMenu({ restoreFocus: false }));
    ui.playlist.addEventListener('scroll', () => closeTrackMenu({ restoreFocus: false }));

    ui.playlist.addEventListener('keydown', (event) => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const row = event.target instanceof Element ? event.target.closest('.track-card') : null;
      if (!row || !ui.playlist.contains(row)) return;
      event.preventDefault();
      event.stopPropagation();
      movePlaylistFocus(row, event.key);
    });

    ui.playlist.addEventListener('dragstart', onPlaylistDragStart);
    ui.playlist.addEventListener('dragover', onPlaylistDragOver);
    ui.playlist.addEventListener('drop', onPlaylistDrop);
    ui.playlist.addEventListener('dragend', resetManualDrag);
    ui.playlist.addEventListener('dragleave', (event) => {
      if (!state.manualDragId) return;
      const next = event.relatedTarget;
      if (!(next instanceof Node) || !ui.playlist.contains(next)) clearDropIndicators();
    });

    ui.errorOpenBtn.addEventListener('click', openExternalCurrent);
    ui.errorSkipBtn.addEventListener('click', advanceAfterError);
    ui.externalBtn.addEventListener('click', openExternalCurrent);
    ui.revealBtn.addEventListener('click', revealCurrent);

    document.addEventListener('keydown', onDocumentKeydown);

    // After a mouse click, return focus to the document so media shortcut keys (Space, M, R…) work immediately.
    document.addEventListener('click', (event) => {
      if (event.detail <= 0) return;
      const button = event.target instanceof Element ? event.target.closest('button') : null;
      if (!button) return;
      window.setTimeout(() => {
        try {
          button.blur();
        } catch {
          // Ignore detached elements.
        }
      }, 0);
    });

    window.addEventListener('dragenter', (event) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault();
      state.dragDepth += 1;
      showDropOverlay();
    });
    window.addEventListener('dragover', (event) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault();
      try {
        event.dataTransfer.dropEffect = 'copy';
      } catch {
        // Some drag sources expose a read-only dataTransfer.
      }
    });
    window.addEventListener('dragleave', (event) => {
      if (!dragHasFiles(event)) return;
      state.dragDepth = Math.max(0, state.dragDepth - 1);
      if (state.dragDepth === 0) hideDropOverlay();
    });
    window.addEventListener('drop', (event) => {
      if (!dragHasFiles(event) && !(event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length)) return;
      event.preventDefault();
      const files = event.dataTransfer ? event.dataTransfer.files : null;
      hideDropOverlay();
      handleDroppedFiles(files).catch(() => {
        showToast('读取拖入的文件夹失败，请再试一次。', 'error');
      });
    });
    window.addEventListener('dragend', hideDropOverlay);
  }

  /* ------------------------------------------------------------------------
     Startup
     ------------------------------------------------------------------------ */

  async function init() {
    markStartup('initStart');
    state.clickGesture = new VideoClickGesture({
      delay: state.doubleClickMs,
      onSingle: () => togglePlayback(),
      onDouble: () => {
        void setWindowFullscreen(!document.body.classList.contains('is-window-fullscreen'));
      }
    });
    for (const [id, duration] of Object.entries(settings.mediaDurations)) {
      if (Number.isFinite(duration) && duration > 0) state.durationById.set(id, duration);
    }
    applyVolumeSettings();
    syncModeUI();
    updateFolderHeader();
    updateSortControls();
    renderRecentFolders();
    renderSettingsUI();
    setEmptyCopy('welcome');
    updateFilterTabs();
    setLibraryStatus('idle', '尚未选择文件夹');
    resetMediaPlayback();
    renderPlaylist();
    renderNowPlaying(null, { animate: false });
    syncPlaybackUI();
    updateProgressUI();
    bindEvents();
    registerMediaSessionHandlers();

    try {
      window.suibo.onWindowState(applyWindowState);
    } catch {
      // State subscription is optional in test environments.
    }
    try {
      window.suibo.onOpenFolder((folder, preferredId) => {
        if (typeof folder === 'string' && folder) {
          loadFolder(folder, {
            intent: 'open',
            autoPlay: true,
            preferredId: typeof preferredId === 'string' ? preferredId : null
          }).catch(() => {
            showToast('打开文件夹失败，请再试一次。', 'error');
          });
        }
      });
    } catch {
      // State subscription is optional in test environments.
    }
    try {
      if (window.suibo && typeof window.suibo.onDesktopCommand === 'function') {
        window.suibo.onDesktopCommand(onDesktopCommand);
      }
    } catch {
      // Desktop commands are only available inside Electron.
    }
    markStartup('baseUiReady');

    let options = {};
    try {
      options = (await window.suibo.getLaunchOptions()) || {};
    } catch {
      options = {};
    }
    markStartup('launchOptionsReady');
    try {
      if (window.suibo && typeof window.suibo.getDoubleClickTime === 'function') {
        const interval = Number(await window.suibo.getDoubleClickTime());
        if (Number.isFinite(interval) && interval >= 0) {
          state.doubleClickMs = Math.min(Math.round(interval), 1000);
          state.clickGesture.setDelay(state.doubleClickMs);
        }
      }
    } catch {
      // Keep the built-in 220 ms gesture window when the desktop API is unavailable.
    }

    // Window chrome and tray/shortcut registration are secondary to getting
    // the folder list and first media on screen. Kick them off right after
    // the scan request, without blocking playback on those round trips.
    const warmDesktopServices = () => {
      Promise.all([refreshWindowState(), syncDesktopSettings()]).catch(() => {
        // The player remains fully usable if an optional desktop service fails.
      });
    };

    if (typeof options.folder === 'string' && options.folder) {
      const loading = loadFolder(options.folder, {
        intent: 'startup',
        autoPlay: true,
        preferredId: typeof options.preferredId === 'string' ? options.preferredId : null
      });
      warmDesktopServices();
      await loading;
      return;
    }

    if (settings.lastFolder) {
      const loading = loadFolder(settings.lastFolder, {
        intent: 'restore',
        autoPlay: false,
        preferredId: settings.lastItemId || null
      });
      warmDesktopServices();
      await loading;
      return;
    }

    await Promise.all([refreshWindowState(), syncDesktopSettings()]);
  }

  init().catch((error) => {
    // Surface startup faults instead of leaving a silently empty window.
    setLibraryStatus('error', '初始化遇到问题');
    setEmptyCopy('error', (error && error.message) || '播放器没有成功启动，请重新打开应用。');
    console.error('[SuiBo] init failed', error);
  });
})();
