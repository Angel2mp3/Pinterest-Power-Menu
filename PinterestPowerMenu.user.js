// ==UserScript==
// @name         Pinterest Power Menu
// @description  All-in-one Pinterest power tool: original quality, download fixer, closeup image/video downloads, visible text translation, GIF hover/auto-play, remove videos, hide UI elements, declutter, AI content filter
// @version      2.1.0
// @author       Angel
// @namespace    https://github.com/Angel2mp3
// @homepageURL  https://angelmakes.software
// @icon         https://www.pinterest.com/favicon.ico
// @match        https://www.pinterest.com/*
// @match        https://pinterest.com/*
// @match        https://*.pinterest.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_setClipboard
// @grant        GM_download
// @connect      *
// @run-at       document-start
// @updateURL    https://raw.githubusercontent.com/Angel2mp3/Pinterest-Power-Menu/main/PinterestPowerMenu.user.js
// @downloadURL  https://raw.githubusercontent.com/Angel2mp3/Pinterest-Power-Menu/main/PinterestPowerMenu.user.js
// ==/UserScript==

// Boot gate. Pinterest's service worker often answers a page load with an
// "instant loading" app shell whose inline loadApp() script fetches the real
// page and document.open()/write()s it over the shell about half a second
// later. document.open() throws away the DOM and erases every document and
// window event listener, so anything started on the shell silently dies
// (early declutter CSS, html classes, theme, context menu, observers). Start
// on the real document instead: right away on a normal load, after the
// rewrite on a shell load.
(function bootPowerMenu(main) {
  'use strict';
  const SHELL_RE = /quick-instant-loading-indicator-app-shell|function loadApp\(/;
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    main();
  };
  // The shell's loader is its first script; once that or <body> is parsed we
  // can tell which kind of document this is.
  // (The parser can hand us the <script> before all of its text, hence > 30.)
  const canDecide = () => {
    const s = document.scripts[0];
    return !!(document.body || (s && (s.src || (s.textContent || '').length > 30)));
  };
  const isShell = () => SHELL_RE.test(document.scripts[0]?.textContent || '');

  function waitForRewrite() {
    const shellRoot = document.documentElement;
    const obs = new MutationObserver(() => {
      if (document.documentElement && document.documentElement !== shellRoot) {
        obs.disconnect();
        start();
      }
    });
    obs.observe(document, { childList: true });
    // If the shell gives up (fetch error, reload) never leave the script dead.
    setTimeout(() => { obs.disconnect(); start(); }, 10000);
  }

  function decide() {
    if (isShell()) waitForRewrite();
    else start();
  }

  if (canDecide()) {
    decide();
  } else {
    const obs = new MutationObserver(() => {
      if (!canDecide()) return;
      obs.disconnect();
      decide();
    });
    obs.observe(document, { childList: true, subtree: true });
  }
})(function () {
  'use strict';

  // ═══════════════════════════════════════════════════════════════════
  //  SETTINGS
  // ═══════════════════════════════════════════════════════════════════
  const SETTINGS_KEY = 'pe_settings_v1';
  const SCRIPT_VERSION = '2.1.0';
  const UPDATE_NOTES_HIGHLIGHTS = [
    'Version 2.1.0',
    'Ads are hidden again after Pinterest\'s latest update, on desktop and mobile',
    'Hidden pins (ads, AI, keywords, videos, shopping) no longer flash on screen before disappearing',
    'Video downloads fixed on pins that only worked on mobile, and right-click Open / Copy / Save now work on videos',
    'Board downloads now include pins inside sections, single-section downloads are much faster, and boards with more than 25 sections show them all',
    'New: Less AI in Search turns on Pinterest\'s own "Less AI" filter for you',
    'New: Hide AI Insights hides the AI-written blurb on pin pages',
    'New: Media Brightness dims images, GIFs, and videos independently of the background theme',
    'Rebuilt Background Theme: lighter, no white flash on load, and menus and pop-ups now match',
    'New: Stop Grid Video Autoplay keeps grid videos still until you open them (saves a lot of data). The old Auto-Play Videos toggle is gone: Pinterest does that itself now',
    'Auto-translate works again, features no longer randomly fail to load, plus lots of smaller fixes',
  ];

  // ── Mobile / touch detection ─────────────────────────────────────────
  // Declared early so DEFAULTS can reference it (contextMenu off on mobile).
  // Gates features that are mouse-only or cause jank on touch devices.
  const IS_MOBILE = /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent)
    || (navigator.maxTouchPoints > 1 && /macintel/i.test(navigator.platform));
  const USER_LANG = ((navigator.language || navigator.userLanguage || 'en').split('-')[0] || 'en').toLowerCase();

  function isMobilePinCloseupPage() {
    return IS_MOBILE && /\/pin\/\d/i.test(location.pathname);
  }

  function isPinCloseupPage() {
    return /\/pin\/\d/i.test(location.pathname);
  }

  // Whether GIF playback should use /originals/ quality.
  // Closeup pages use originalQualityCloseup; grid pages use originalQualityGrid.
  function shouldUseOriginalGifQuality(img) {
    if (get('originalQualityGrid')) return true;
    return isPinCloseupPage() && get('originalQualityCloseup') && isInsideCloseupRoot(img);
  }

  const DEFAULTS = {
    originalQualityGrid: false,
    originalQualityCloseup: true,
    downloadFixer:    true,
    filenameStrategy:      'titleAndCode',  // grid + closeup single-pin downloads
    boardFilenameStrategy: 'pinCode',       // board downloader batch
    _settingsVersion: 4,
    boardDownloadTrack:   false,     // opt-in: remember which pins were downloaded per board
    boardBackupNotify:    false,     // toast when a board has new pins since last backup
    boardBackupAutoStart: false,     // automatically start "Download New as ZIP" when new pins are found
    boardBackupCooldown:  '1day',    // 'session' | '1day' — how often to notify per board
    convertWebpToPng: false,         // re-encode WebP image downloads as PNG before saving
    gifHover:         true,
    hideVisitSite:    false,
    boardDownloader:  true,
    declutter:        true,
    declutterShopTheLook: false,
    declutterSearchAdvisory: false,
    contextMenu:      !IS_MOBILE,  // mouse-only feature; off by default on mobile
    hideUpdates:      false,
    hideMessages:     false,
    hideShare:        false,
    gifAutoPlay:      false,
    stopGridVideoAutoplay: false,
    infiniteLoopVideo: false,
    removeVideos:     false,
    hideShopPosts:    false,
    hideAiContent:    false,
    searchLessAi:     false,   // turn on Pinterest's own "Less AI" search filter
    hideAiInsights:   false,   // hide Pinterest's AI-written closeup blurb
    aiContentAggressiveness: 'balanced',  // 'conservative' | 'balanced' | 'aggressive'
    aiContentKeywords: '',                 // comma-separated, user-supplied
    titleBlockEnabled: false,              // hide pins whose title/auto-name matches
    titleBlockKeywords: '',                // comma-separated blocklist words
    // ── Duplicate / already-downloaded pin detection ──────────────────
    // Both modes require boardDownloadTrack to be enabled so we know what
    // you've actually saved. Grey-out is safer (still scannable); hide is the
    // stronger option for huge boards.
    greyOutDownloadedPins: false,          // CSS dim downloaded pins
    hideDownloadedPins:    false,          // collapse downloaded pins
    // ── Board Downloader / Export: date range & section filters ─────────
    boardDateRange:   'all',               // 'all' | 'today' | '7days' | '30days' | '90days' | 'custom'
    boardDateRangeDays: 30,                // used when boardDateRange === 'custom'
    // Section selection is UI-state (per-board session), not a global default;
    // we copy the chosen id into this slot on the board page so the FAB menu
    // can pre-select the last used section. Reset to 'all' on every new board.
    boardSectionFilter:    'all',
    boardSectionLabel:     '',             // human label, shown in the dropdown
    // ── Pin Metadata Export ───────────────────────────────────────────
    pinMetadataIncludeDescription: true,
    pinMetadataIncludeLink:        true,
    pinMetadataIncludePinner:      true,
    pinMetadataIncludeCreatedAt:   true,
    pinMetadataIncludeSection:     true,
    pinMetadataIncludeVideoUrls:   true,
    pinMetadataExportFormat:   'json',     // 'json' | 'csv' — remember last used
    pinMetadataIncludeImageUrls: true,
    hideComments:     false,
    hideCommentButton: false,
    hideReactButton:  false,
    hideReactionCount: false,
    hideUploadImageButton: false,
    hideSearchImageButton: false,
    hideSearchSuggestions: false,
    hideViewLargerButton: false,
    hideMoreOptionsButton: false,
    hideReverseImageSearchButton: false,
    hideCommentEmojiButton: false,
    hideCommentStickerButton: false,
    hideCommentPhotoButton: false,
    hideProactiveOutreach: false,
    commentBlockEnabled: false,            // hide comments that contain listed phrases
    commentBlockKeywords: '',              // comma-separated phrases
    autoTranslateTitles: false,
    autoTranslateDescriptions: false,
    autoTranslateComments: false,
    autoTranslateCommentMode: 'visible',
    autoTranslateTarget: 'browser',
    titleTranslationDisplay: 'translated',
    translationProvider: 'google',
    libreTranslateInstanceUrl: 'https://libretranslate.de',
    customPinterestLogoUrl: '',
    customPinterestLogoSize: 32,
    customPinterestLogoCircle: true,
    // Per-button custom images. Keyed by NAV_BUTTONS id ->
    // { url:'', size:32, circle:true }. Nested so adding buttons doesn't bloat
    // DEFAULTS; loadCfg/get/set serialize the whole config so no extra plumbing.
    customNavImages: {},
    // Custom site background / theme (solid color only, experimental / beta).
    themeEnabled: false,     // master switch; off by default
    themePreset: 'default',  // 'default' | THEME_PRESETS id
    themeColor: '#0f2027', // solid hex color used when theme is enabled
    mediaBrightness: 100,    // 20-100%; 100 leaves images/GIFs/videos untouched
    reverseImageSearchButton: true,
    updateNotesDisabled: false,
    lastUpdateNotesVersion: '',
    // Manual translate buttons (currently disabled by default).
    showManualTranslateButtons: false,
    // Debug logging toggle (off by default).
    debugLogging: false,
    // Hide specific pins by their numeric pin ID.
    hideByPinIdEnabled: false,
    // Hide pins the user has already opened/viewed.
    hideSeenPins: false,
    // All-time statistics. Each stat is opt-in (off by default); counting only
    // happens while its show flag is on. Counts are cumulative across sessions.
    statShowAdsBlocked: false,
    statShowAiBlocked: false,
    statShowImagesDownloaded: false,
    statShowVideosDownloaded: false,
    statShowCommentsTranslated: false,
    statCountAdsBlocked: 0,
    statCountAiBlocked: 0,
    statCountImagesDownloaded: 0,
    statCountVideosDownloaded: 0,
    statCountCommentsTranslated: 0,
  };

  let _cfg = null;

  // Persistence with a localStorage fallback.  Some userscript engines (notably
  // Hermit on Android) declare @grant for GM_setValue/GM_getValue but don't
  // actually persist them across page loads, so settings + the changelog-dismiss
  // flag would reset every time.  We prefer GM storage when it returns a value
  // and always mirror to localStorage (Pinterest is a single origin, so it
  // survives reloads).  The PE_ prefix avoids colliding with Pinterest's keys.
  function storageRead(key) {
    try {
      if (typeof GM_getValue === 'function') {
        const v = GM_getValue(key, null);
        if (v != null) return v;
      }
    } catch (e) { if (_cfg) debugLog('warn', 'storageRead GM_getValue failed for', key, e); }
    try { return localStorage.getItem('PE_' + key); } catch (e) { if (_cfg) debugLog('warn', 'storageRead localStorage failed for', key, e); return null; }
  }

  function storageWrite(key, val) {
    let gmOk = true;
    try { if (typeof GM_setValue === 'function') GM_setValue(key, val); } catch (e) {
      gmOk = false;
      try { debugLog('warn', 'storageWrite: GM_setValue failed for', key, e); } catch (_) {}
    }
    function writeToLocal(k, v) { localStorage.setItem('PE_' + k, v); }
    function isQuotaError(e) { return e && (e.name === 'QuotaExceededError' || e.code === 22 || e.number === 22 || (e.message && e.message.indexOf('quota') !== -1)); }
    function trimBoardStorage(val, dropRatio) {
      try {
        const parsed = JSON.parse(val);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
        const entries = Object.entries(parsed);
        if (!entries.length) return null;
        const trimmed = {};
        // Board history stores arrays of pin IDs; trim oldest IDs from each board.
        // Backup meta stores objects per board; drop whole boards if necessary.
        if (dropRatio > 0 && entries.every(([, v]) => Array.isArray(v))) {
          for (const [k, list] of entries) {
            const arr = Array.isArray(list) ? list : [];
            const keep = Math.max(1, Math.ceil(arr.length * (1 - dropRatio)));
            trimmed[k] = arr.slice(-keep);
          }
        } else if (dropRatio > 0) {
          const keep = Math.max(1, Math.ceil(entries.length * (1 - dropRatio)));
          for (let i = 0; i < keep; i++) trimmed[entries[i][0]] = entries[i][1];
        }
        return JSON.stringify(trimmed);
      } catch (_) { return null; }
    }
    try { writeToLocal(key, val); } catch (e) {
      // Board history / backup meta can grow very large on huge boards. If we
      // hit the localStorage quota, trim the oldest entries and retry rather
      // than silently losing the whole update.
      if (isQuotaError(e) && (key === 'pe_board_history' || key === 'pe_board_backup_meta')) {
        let saved = false;
        for (const ratio of [0.25, 0.50, 0.75]) {
          const trimmed = trimBoardStorage(val, ratio);
          if (!trimmed) break;
          try { writeToLocal(key, trimmed); saved = true; break; } catch (_) {}
        }
        if (saved) {
          try { debugLog('warn', 'storageWrite: trimmed oldest board entries for', key, 'to fit localStorage quota'); } catch (_) {}
          return;
        }
      }
      // Always log the failure so users know their data was not persisted.
      try { debugLog('warn', 'storageWrite: localStorage.setItem failed for', key, e); } catch (_) {}
    }
  }

  function loadCfg() {
    try {
      const raw = storageRead(SETTINGS_KEY);
      const saved = raw ? JSON.parse(raw) : {};
      _cfg = { ...DEFAULTS, ...saved };
      if (saved.autoTranslate === true) {
        if (saved.autoTranslateTitles === undefined) _cfg.autoTranslateTitles = true;
        if (saved.autoTranslateDescriptions === undefined) _cfg.autoTranslateDescriptions = true;
        if (saved.autoTranslateComments === undefined) _cfg.autoTranslateComments = true;
      }
      if (saved.hideComments === true && saved.hideCommentButton === undefined) _cfg.hideCommentButton = true;
      if (saved.autoTranslateTarget === undefined) _cfg.autoTranslateTarget = DEFAULTS.autoTranslateTarget;
      if (saved.autoTranslateCommentMode === undefined) _cfg.autoTranslateCommentMode = DEFAULTS.autoTranslateCommentMode;
      // One-time migration for the new download-filename defaults introduced in v1.9.0.
      // Only users who never changed the old defaults ('title') are moved to the new defaults;
      // anyone who picked a different strategy keeps their choice.
      if (!saved._settingsVersion || saved._settingsVersion < 2) {
        if (saved.filenameStrategy === 'title') _cfg.filenameStrategy = 'titleAndCode';
        if (saved.boardFilenameStrategy === 'title') _cfg.boardFilenameStrategy = 'pinCode';
        _cfg._settingsVersion = 2;
        saveCfg();
      }
      // The old "Keep Visit Site Button" / "Hide Visit Site Button" declutter-scoped
      // toggles were folded into the global "Hide Visit Site" setting; drop the old keys.
      if (Object.prototype.hasOwnProperty.call(saved, 'declutterKeepVisitSite') ||
          Object.prototype.hasOwnProperty.call(saved, 'declutterHideVisitSite')) {
        delete _cfg.declutterKeepVisitSite;
        delete _cfg.declutterHideVisitSite;
        saveCfg();
      }
      // Split the single originalQuality toggle into grid vs closeup settings.
      // Existing users get closeup enabled and grid disabled so the homepage/
      // search feeds stay fast.
      if (!saved._settingsVersion || saved._settingsVersion < 3) {
        if (Object.prototype.hasOwnProperty.call(saved, 'originalQuality')) {
          const wasOn = !!saved.originalQuality;
          _cfg.originalQualityCloseup = wasOn;
          _cfg.originalQualityGrid = false;
          delete _cfg.originalQuality;
          saveCfg();
        }
        _cfg._settingsVersion = 3;
        saveCfg();
      }
      // The script's own video auto-play toggles were removed: Pinterest
      // auto-plays grid videos itself now. Drop their saved values.
      if ('videoAutoPlay' in _cfg || 'videoAutoPlayNonCloseup' in _cfg) {
        delete _cfg.videoAutoPlay;
        delete _cfg.videoAutoPlayNonCloseup;
        saveCfg();
      }
      if (!saved._settingsVersion || saved._settingsVersion < 4) {
        _cfg._settingsVersion = 4;
        saveCfg();
      }
      rememberMissingDefaultPrefs(saved);
    } catch (e) {
      _cfg = { ...DEFAULTS };
      debugLog('warn', 'loadCfg failed, resetting to defaults:', e);
    }
  }

  function saveCfg() {
    try { storageWrite(SETTINGS_KEY, JSON.stringify(_cfg)); } catch (e) { debugLog('warn', 'saveCfg failed:', e); }
  }

  // Export / import a JSON backup of settings, hidden pin IDs, and board history.
  // Useful when a userscript engine or iOS WebView does not persist GM_/localStorage
  // data across launches.
  function exportPowerMenuData() {
    loadCfg();
    return {
      version: SCRIPT_VERSION,
      exportedAt: new Date().toISOString(),
      settings: { ..._cfg },
      hiddenPinIds: [...getHiddenPinIds()],
      boardHistory: getBoardHistory(),
      boardBackupMeta: getBoardBackupMeta(),
    };
  }

  function importPowerMenuData(jsonString, { merge = false } = {}) {
    let data;
    try {
      data = JSON.parse(jsonString);
    } catch (e) {
      return { success: false, error: 'Invalid JSON: ' + e.message };
    }
    if (!data || typeof data !== 'object') {
      return { success: false, error: 'Backup file is not a JSON object.' };
    }
    if (!data.settings || typeof data.settings !== 'object') {
      return { success: false, error: 'Backup file does not contain settings.' };
    }
    if (data.version && typeof data.version !== 'string') {
      return { success: false, error: 'Backup version is not a string.' };
    }

    if (merge) {
      _cfg = sanitizeImportedSettings({ ..._cfg, ...data.settings });
    } else {
      _cfg = sanitizeImportedSettings(data.settings);
    }
    saveCfg();

    if (Array.isArray(data.hiddenPinIds)) {
      const existing = merge ? getHiddenPinIds() : new Set();
      data.hiddenPinIds.forEach(id => existing.add(String(id)));
      saveHiddenPinIds(existing);
    }

    if (data.boardHistory && typeof data.boardHistory === 'object' && !Array.isArray(data.boardHistory)) {
      const existing = merge ? getBoardHistory() : {};
      const merged = { ...existing, ...data.boardHistory };
      storageWrite(BOARD_HISTORY_KEY, JSON.stringify(merged));
    }

    if (data.boardBackupMeta && typeof data.boardBackupMeta === 'object' && !Array.isArray(data.boardBackupMeta)) {
      const existing = merge ? getBoardBackupMeta() : {};
      const merged = { ...existing, ...data.boardBackupMeta };
      storageWrite(BOARD_BACKUP_META_KEY, JSON.stringify(merged));
    }

    return {
      success: true,
      imported: {
        settings: true,
        hiddenPinIds: Array.isArray(data.hiddenPinIds),
        boardHistory: !!(data.boardHistory && typeof data.boardHistory === 'object' && !Array.isArray(data.boardHistory)),
        boardBackupMeta: !!(data.boardBackupMeta && typeof data.boardBackupMeta === 'object' && !Array.isArray(data.boardBackupMeta)),
      },
    };
  }

  function rememberMissingDefaultPrefs(saved) {
    let changed = false;
    Object.keys(DEFAULTS).forEach(key => {
      if (Object.prototype.hasOwnProperty.call(saved, key)) return;
      if (_cfg[key] === undefined) _cfg[key] = DEFAULTS[key];
      changed = true;
    });
    if (changed) saveCfg();
  }

  // Validate and normalize settings imported from a JSON backup. Keeps only keys
  // present in DEFAULTS, coerces types, clamps enums, and re-normalizes image URLs.
  function sanitizeImportedSettings(raw) {
    const out = { ...DEFAULTS };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;

    const enumMap = {
      filenameStrategy: ['titleAndCode', 'pinCode', 'title', 'random'],
      boardFilenameStrategy: ['pinCode', 'title', 'titleAndCode', 'random'],
      boardBackupCooldown: ['session', '1day'],
      aiContentAggressiveness: ['conservative', 'balanced', 'aggressive'],
      autoTranslateCommentMode: ['visible', 'conservative', 'aggressive'],
      autoTranslateTarget: ['browser', 'en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'zh'],
      titleTranslationDisplay: ['translated', 'both'],
      translationProvider: ['google', 'libretranslate'],
      boardDateRange: ['all', 'today', '7days', '30days', '90days', 'custom'],
      pinMetadataExportFormat: ['json', 'csv'],
    };
    const urlKeys = new Set(['customPinterestLogoUrl']);
    const validThemePresets = new Set(THEME_PRESETS.map(p => p.id));
    const validNavIds = new Set(VISIBLE_NAV_BUTTONS.map(b => b.id));

    for (const key of Object.keys(raw)) {
      if (!(key in DEFAULTS)) continue;
      const def = DEFAULTS[key];
      const val = raw[key];

      if (key === 'customNavImages') {
        const sanitized = {};
        if (val && typeof val === 'object' && !Array.isArray(val)) {
          for (const id of Object.keys(val)) {
            if (!id || typeof id !== 'string') continue;
            const entry = val[id];
            if (!entry || typeof entry !== 'object') continue;
            const size = Number(entry.size);
            sanitized[id] = {
              url: normalizeImageUrl(entry.url),
              size: Number.isFinite(size) ? Math.max(8, Math.round(size)) : 32,
              circle: entry.circle !== false,
            };
          }
        }
        out[key] = sanitized;
      } else if (key === 'mediaBrightness') {
        out[key] = typeof val === 'number' && Number.isFinite(val) ? normalizeMediaBrightness(val) : def;
      } else if (key === 'themePreset') {
        out[key] = validThemePresets.has(val) ? val : def;
      } else if (urlKeys.has(key)) {
        out[key] = normalizeImageUrl(val);
      } else if (key === 'libreTranslateInstanceUrl') {
        out[key] = normalizeHttpUrl(val) || def;
      } else if (enumMap[key]) {
        out[key] = enumMap[key].includes(val) ? val : def;
      } else if (typeof def === 'boolean') {
        out[key] = typeof val === 'boolean' ? val : def;
      } else if (typeof def === 'number') {
        out[key] = Number.isFinite(val) ? val : def;
      } else if (typeof def === 'string') {
        out[key] = typeof val === 'string' ? val : def;
      } else if (typeof def === 'object' && def !== null && !Array.isArray(def)) {
        out[key] = (val && typeof val === 'object' && !Array.isArray(val)) ? val : { ...def };
      }
    }

    // Always reset to the current version; don't replay old migrations from a backup.
    out._settingsVersion = DEFAULTS._settingsVersion;
    return out;
  }

  function get(key) {
    if (!_cfg) loadCfg();
    return key in _cfg ? _cfg[key] : DEFAULTS[key];
  }

  function set(key, val) {
    if (!_cfg) loadCfg();
    _cfg[key] = val;
    saveCfg();
  }

  // Debug logging helper. Only emits when the debugLogging setting is enabled.
  function debugLog(level, ...args) {
    if (!get('debugLogging')) return;
    const fn = console[level] || console.log;
    try { fn('[Pinterest Power Menu]', ...args); } catch (_) {}
  }

  // ── All-time statistics counters ──────────────────────────────────
  // Updates the live count shown in the settings panel, if it's open.
  // Keep the counter cell compact at high counts: commas under 100k, then a
  // compact "12.3K" / "1.2M" form so the row never grows or wraps. The exact
  // number is preserved in the element's title.
  function formatStatCount(n) {
    const num = Number(n) || 0;
    if (num < 100000) return num.toLocaleString();
    try {
      return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(num);
    } catch (_) {
      return String(num);
    }
  }

  function updateStatDisplay(countKey) {
    const el = document.getElementById('pe-stat-val-' + countKey);
    if (el) {
      const num = Number(get(countKey)) || 0;
      el.textContent = formatStatCount(num);
      el.title = num.toLocaleString();
    }
  }

  // Increment a counter only while its stat is enabled. Persistence is
  // debounced so high-frequency events (filtering, translating) don't
  // serialize the whole config on every hit.
  const ADS_BLOCKED_MILESTONES = [5000, 10000, 25000, 50000, 75000, 100000];
  let _statsSaveTimer = null;
  function bumpStat(showKey, countKey) {
    if (!get(showKey)) return;
    if (!_cfg) loadCfg();
    const newValue = (Number(get(countKey)) || 0) + 1;
    _cfg[countKey] = newValue;
    updateStatDisplay(countKey);
    clearTimeout(_statsSaveTimer);
    _statsSaveTimer = setTimeout(saveCfg, 1000);
    if (countKey === 'statCountAdsBlocked' && ADS_BLOCKED_MILESTONES.includes(newValue)) {
      showAdsMilestonePopup(newValue);
    }
  }

  // Flush any pending stat save immediately so counts are not lost when the
  // user closes or background the tab.
  function flushPendingStats() {
    if (!_statsSaveTimer) return;
    clearTimeout(_statsSaveTimer);
    _statsSaveTimer = null;
    saveCfg();
  }

  function shouldShowUpdateNotes() {
    return !get('updateNotesDisabled') && get('lastUpdateNotesVersion') !== SCRIPT_VERSION;
  }

  function escapeUpdateNoteText(value) {
    return escapeAttr(value);
  }

  function dismissUpdateNotesPopup() {
    document.getElementById('pe-update-notes-layer')?.remove();
    set('lastUpdateNotesVersion', SCRIPT_VERSION);
  }

  function disableUpdateNotesForever() {
    document.getElementById('pe-update-notes-layer')?.remove();
    set('updateNotesDisabled', true);
    set('lastUpdateNotesVersion', SCRIPT_VERSION);
  }

  function dismissAdsMilestonePopup() {
    document.getElementById('pe-milestone-layer')?.remove();
  }

  // Celebratory popup shown once per Ads Blocked milestone (see
  // ADS_BLOCKED_MILESTONES). Reuses the update-notes card's visual pattern.
  function showAdsMilestonePopup(count) {
    if (!document.body) return;
    document.getElementById('pe-milestone-layer')?.remove();

    const layer = document.createElement('div');
    layer.id = 'pe-milestone-layer';
    layer.setAttribute('data-pe-ui', 'true');
    layer.innerHTML = `
      <div id="pe-milestone-card" role="dialog" aria-modal="false" aria-label="Ads blocked milestone">
        <button id="pe-milestone-close" type="button" aria-label="Close">
          <svg viewBox="0 0 14 14" aria-hidden="true" width="14" height="14"><path d="M2 2 L12 12 M12 2 L2 12" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>
        </button>
        <div id="pe-milestone-eyebrow">Milestone reached</div>
        <div id="pe-milestone-title">${formatStatCount(count)} ads blocked!</div>
      </div>
    `;

    layer.addEventListener('click', e => {
      if (e.target === layer) dismissAdsMilestonePopup();
    });
    layer.querySelector('#pe-milestone-close')?.addEventListener('click', dismissAdsMilestonePopup);
    document.body.appendChild(layer);
    if (isPinterestDarkTheme()) layer.querySelector('#pe-milestone-card')?.classList.add('pe-dark');
    setTimeout(dismissAdsMilestonePopup, 6000);
  }

  function createUpdateNotesPopup() {
    if (!document.body || !shouldShowUpdateNotes()) return;
    if (document.getElementById('pe-update-notes-layer')) return;

    const layer = document.createElement('div');
    layer.id = 'pe-update-notes-layer';
    layer.setAttribute('data-pe-ui', 'true');
    layer.innerHTML = `
      <div id="pe-update-notes-card" role="dialog" aria-modal="false" aria-label="Pinterest Power Menu update">
        <button id="pe-update-notes-close" type="button" aria-label="Close update notes">
          <svg viewBox="0 0 14 14" aria-hidden="true" width="14" height="14"><path d="M2 2 L12 12 M12 2 L2 12" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>
        </button>
        <div id="pe-update-notes-eyebrow">Updated to ${escapeUpdateNoteText(SCRIPT_VERSION)}</div>
        <div id="pe-update-notes-title">What's new</div>
        <ul id="pe-update-notes-list">
          ${UPDATE_NOTES_HIGHLIGHTS.map(note => `<li>${escapeUpdateNoteText(note)}</li>`).join('')}
        </ul>
        <p id="pe-update-notes-footer">If anything looks out of place or isn't working, please <a href="https://github.com/Angel2mp3/Pinterest-Power-Menu/issues" target="_blank" rel="noopener">open an issue on GitHub</a>.</p>
        <button id="pe-update-notes-never" type="button">Never show me updates</button>
      </div>
    `;

    layer.addEventListener('click', e => {
      if (e.target === layer) dismissUpdateNotesPopup();
    });
    layer.querySelector('#pe-update-notes-close')?.addEventListener('click', dismissUpdateNotesPopup);
    layer.querySelector('#pe-update-notes-never')?.addEventListener('click', disableUpdateNotesForever);
    document.body.appendChild(layer);

    layer.querySelector('#pe-update-notes-card')?.classList.add('pe-dark');
  }

  loadCfg();

  function injectEarlyDeclutterStyles() {
    if (document.getElementById('pe-declutter-early-styles')) return;
    const style = document.createElement('style');
    style.id = 'pe-declutter-early-styles';
    style.textContent = `
      html.pe-declutter-enabled div[role="list"] > div[role="listitem"]:has(div[title="Sponsored"]),
      html.pe-declutter-enabled div[role="list"] > div[role="listitem"]:has(div[title="Partner Content"]),
      html.pe-declutter-enabled div[role="list"] > div[role="listitem"]:has(div[title="Sponsored Content"]),
      html.pe-declutter-enabled div[role="list"] > div[role="listitem"]:has([aria-label="Shoppable Pin indicator"]),
      html.pe-declutter-enabled div[role="list"] > div[role="listitem"]:has([data-test-id="product-price-text"]),
      html.pe-declutter-enabled div[role="list"] > div[role="listitem"]:has([data-test-id="pincard-product-with-link"]),
      /* "Shop <query>" carousel injected into search results. */
      html.pe-declutter-enabled div[role="list"] > div[role="listitem"]:has([data-test-id="shop_tab_upsell"]),
      /* Remove Videos, before first paint (the JS pass is debounced, so cards
         used to show for a few frames). isVideoPin still catches idea-pin
         videos, which CSS cannot tell from image idea pins. Never the open
         closeup, which is itself a list item now. */
      html.pe-remove-videos-enabled div[role="list"] > div[role="listitem"]:has([data-test-id^="pincard-video"]):not(:has([data-test-id="closeup-body"])),
      /* Promoted pins carry no label in the grid any more; their id is an
         opaque token instead of digits. See hasPromotedPinId. */
      html.pe-declutter-enabled div[role="list"] > div[role="listitem"]:has([data-test-pin-id]:not([data-test-pin-id=""]):not([data-test-pin-id^="0"]):not([data-test-pin-id^="1"]):not([data-test-pin-id^="2"]):not([data-test-pin-id^="3"]):not([data-test-pin-id^="4"]):not([data-test-pin-id^="5"]):not([data-test-pin-id^="6"]):not([data-test-pin-id^="7"]):not([data-test-pin-id^="8"]):not([data-test-pin-id^="9"])) {
        height: 0 !important;
        width: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        border: none !important;
        overflow: hidden !important;
        opacity: 0 !important;
        min-height: 0 !important;
        min-width: 0 !important;
        pointer-events: none !important;
      }
      html.pe-declutter-enabled.pe-declutter-shop-look-enabled [data-test-id="duplo-shopping-module"],
      html.pe-declutter-enabled.pe-declutter-shop-look-enabled [data-test-id="ShopTheLookSimilarProducts"],
      html.pe-declutter-enabled.pe-declutter-shop-look-enabled [data-test-id="visual-search-shopping-bar"],
      html.pe-declutter-enabled.pe-declutter-shop-look-enabled [data-test-id="related-products"],
      html.pe-declutter-enabled.pe-declutter-shop-look-enabled [data-test-id="ShopTheLookAnnotations"],
      html.pe-declutter-enabled.pe-declutter-shop-look-enabled [data-test-id="shopping-module"] {
        height: 0 !important;
        width: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        border: none !important;
        overflow: hidden !important;
        opacity: 0 !important;
        min-height: 0 !important;
        min-width: 0 !important;
        pointer-events: none !important;
      }
      html.pe-declutter-enabled.pe-declutter-advisory-enabled [data-test-id="search-advisory"],
      html.pe-declutter-enabled.pe-declutter-advisory-enabled [data-test-id="fresh-search-advisory"] {
        height: 0 !important;
        width: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        border: none !important;
        overflow: hidden !important;
        opacity: 0 !important;
        min-height: 0 !important;
        min-width: 0 !important;
        pointer-events: none !important;
      }
      /* Keep the downloaded marker paint-only and cheap while scrolling.
         Avoid CSS filter/opacity on the whole card: those force compositing
         layers for every treated pin and can look like a dark shadow. An
         inset outline does not change layout and does not create an overlay. */
      html body .pe-downloaded-pin {
        position: relative;
        outline: 2px solid rgba(230, 0, 35, 0.7);
        outline-offset: -2px;
      }
      html body .pe-downloaded-pin::after {
        content: 'Downloaded';
        position: absolute;
        top: 6px;
        left: 6px;
        z-index: 2;
        padding: 2px 6px;
        border-radius: 4px;
        background: rgba(17, 17, 17, 0.78);
        color: #fff;
        font: 600 10px/1.2 system-ui, -apple-system, 'Segoe UI', sans-serif;
        letter-spacing: 0.02em;
        pointer-events: none;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function applyDeclutterToggle() {
    document.documentElement.classList.toggle('pe-declutter-enabled', get('declutter'));
    document.documentElement.classList.toggle('pe-declutter-shop-look-enabled', get('declutter') && get('declutterShopTheLook'));
    document.documentElement.classList.toggle('pe-declutter-advisory-enabled', get('declutter') && get('declutterSearchAdvisory'));
    document.documentElement.classList.toggle('pe-remove-videos-enabled', !!get('removeVideos'));
  }

  injectEarlyDeclutterStyles();
  applyDeclutterToggle();

  // Stop grid video autoplay. Pinterest has its own switch for this: while
  // localStorage._video_autoplay_state is 0 it does not create grid <video>s
  // at all, so no HLS segments are downloaded, and the opened pin's video
  // still plays. Pinterest copies the account's (hidden) autoplay setting
  // over the key once at startup, so keep re-pinning it for the first
  // seconds of each page load.
  // On mobile the same switch also stops the opened pin's video, with no
  // play control, so pin pages there get autoplay back (set on navigation,
  // before Pinterest renders the route).
  const PIN_AUTOPLAY_KEY = '_video_autoplay_state';
  const PE_AUTOPLAY_MARK = '__pe_autoplay_off';
  function syncGridVideoAutoplayKey() {
    const want = IS_MOBILE && isPinCloseupPage() ? '1' : '0';
    try {
      if (localStorage.getItem(PIN_AUTOPLAY_KEY) !== want) localStorage.setItem(PIN_AUTOPLAY_KEY, want);
    } catch (_) {}
  }
  (function initStopGridVideoAutoplay() {
    try {
      if (!get('stopGridVideoAutoplay')) {
        // Turned off: hand the key back to Pinterest if we set it.
        if (localStorage.getItem(PE_AUTOPLAY_MARK)) {
          localStorage.removeItem(PE_AUTOPLAY_MARK);
          localStorage.removeItem(PIN_AUTOPLAY_KEY);
        }
        return;
      }
      localStorage.setItem(PE_AUTOPLAY_MARK, '1');
    } catch (_) { return; }
    syncGridVideoAutoplayKey();
    let ticks = 0;
    const timer = setInterval(() => {
      syncGridVideoAutoplayKey();
      if (++ticks >= 100) clearInterval(timer);
    }, 100);
    // Backstop while the key may still be overwritten: pause a grid video
    // that starts anyway. Also covers Chrome on cellular, where Pinterest
    // reads the account setting instead (Firefox has no navigator.connection).
    // Limited to that window so a video the user starts later is left alone.
    document.addEventListener('play', e => {
      if (ticks >= 100 || isPinCloseupPage()) return;
      const v = e.target;
      if (!v || v.tagName !== 'VIDEO' || !isRealVideo(v)) return;
      if (v.closest(CLOSEUP_VIDEO_SELECTOR)) return;
      syncGridVideoAutoplayKey();
      try { v.pause(); } catch (_) {}
    }, true);
  })();

  // "Less AI in Search": a page load on a search URL goes straight to the same
  // URL with Pinterest's filter_genai=true before anything renders (later, the
  // pill ignores clicks for seconds while the app hydrates). Once per query
  // per tab, so a parameter the server strips cannot loop. In-app searches
  // are handled by initSearchLessAi.
  (function redirectSearchToLessAi() {
    if (!get('searchLessAi') || !/^\/search\//.test(location.pathname)) return;
    const url = new URL(location.href);
    const q = url.searchParams.get('q');
    if (!q || url.searchParams.get('filter_genai') === 'true') return;
    const key = url.pathname + '|' + q;
    try {
      if (sessionStorage.getItem('pe-less-ai-redirect') === key) return;
      sessionStorage.setItem('pe-less-ai-redirect', key);
    } catch (_) { return; }
    url.searchParams.set('filter_genai', 'true');
    location.replace(url.href);
  })();

  // ─── Video URL interceptor ──────────────────────────────────────────────
  // On desktop, Pinterest uses HLS.js which sets video.src to a blob:
  // MediaSource URL — findPinterestVideoSrc() cannot read the actual CDN URL
  // from the DOM.  Intercept XHR/fetch at document-start to capture
  // v1.pinimg.com video URLs as they are requested by HLS.js, then use them
  // as a fallback for the Quick Download button.
  function extractPinterestVideoHashFromText(value) {
    const text = String(value || '');
    const path = text.match(/(?:^|\/)([a-f0-9]{2})\/([a-f0-9]{2})\/([a-f0-9]{2})\/([a-f0-9]{32})(?=[._/?#]|$)/i);
    if (path) return `${path[1].toLowerCase()}/${path[2].toLowerCase()}/${path[3].toLowerCase()}/${path[4].toLowerCase()}`;
    const bare = text.match(/\b([a-f0-9]{32})\b/i)?.[1];
    if (!bare) return '';
    const hash = bare.toLowerCase();
    return `${hash.slice(0, 2)}/${hash.slice(2, 4)}/${hash.slice(4, 6)}/${hash}`;
  }

  function getPinterestVideoCdnBucket(value) {
    return String(value || '').match(/v1\.pinimg\.com\/videos\/(mc|iht)\//i)?.[1]?.toLowerCase() || '';
  }

  const _interceptedVideoUrls = [];   // most-recently-seen first
  const _interceptedVideoUrlsByHash = new Map();
  const MAX_INTERCEPTED_VIDEO_HASHES = 500;
  const _mobilePinVideoDownloadCache = new Map();
  let _onVideoUrlCapture = null;      // set by Quick Download startup
  (function () {
    function captureVideoUrl(url) {
      if (typeof url !== 'string') return;
      if (!/v1\.pinimg\.com\/videos/i.test(url)) return;
      const idx = _interceptedVideoUrls.indexOf(url);
      if (idx !== -1) _interceptedVideoUrls.splice(idx, 1);
      _interceptedVideoUrls.unshift(url);                // newest first
      if (_interceptedVideoUrls.length > 20) _interceptedVideoUrls.pop();
      const hash = extractPinterestVideoHashFromText(url);
      if (hash) {
        const urls = _interceptedVideoUrlsByHash.get(hash) || [];
        const hashIdx = urls.indexOf(url);
        if (hashIdx !== -1) urls.splice(hashIdx, 1);
        urls.unshift(url);
        if (urls.length > 8) urls.pop();
        _interceptedVideoUrlsByHash.set(hash, urls);
        while (_interceptedVideoUrlsByHash.size > MAX_INTERCEPTED_VIDEO_HASHES) {
          _interceptedVideoUrlsByHash.delete(_interceptedVideoUrlsByHash.keys().next().value);
        }
      }
      if (typeof _onVideoUrlCapture === 'function') _onVideoUrlCapture();
    }
    const _xOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, url, ...a) {
      try { captureVideoUrl(String(url)); } catch (e) {
        try { debugLog('warn', 'video URL intercept failed', e); } catch (_) {}
      }
      return _xOpen.call(this, m, url, ...a);
    };
    const _oFetch = window.fetch;
    if (typeof _oFetch === 'function') {
      window.fetch = function (input, ...init) {
        let urlStr = '';
        if (typeof input === 'string') urlStr = input;
        else if (input instanceof URL) urlStr = input.href;
        else if (typeof Request !== 'undefined' && input instanceof Request) urlStr = input.url;
        else if (input && input.url) urlStr = input.url;
        try { captureVideoUrl(urlStr); } catch (e) {
          try { debugLog('warn', 'video URL intercept failed', e); } catch (_) {}
        }
        return _oFetch.call(window, input, ...init);
      };
    }
  })();

  // Utility: returns a debounced version of fn (resets timer on every call).
  // maxWait (optional): run at least this often while calls keep coming, so a
  // page that never goes quiet (Pinterest while loading) cannot starve it.
  // The timer is only moved later, never re-armed at the same deadline:
  // clearing it on every call starves it when calls come every few ms.
  function debounce(fn, ms, maxWait = 0) {
    let t = null;
    let first = 0;
    let dueAt = 0;
    let lastArgs = [];
    function debounced(...args) {
      lastArgs = args;
      const now = Date.now();
      if (!first) first = now;
      const due = maxWait ? Math.min(now + ms, first + maxWait) : now + ms;
      if (t && due <= dueAt) return;
      clearTimeout(t);
      dueAt = due;
      t = setTimeout(() => {
        t = null;
        first = 0;
        fn(...lastArgs);
      }, due - now);
    }
    debounced.cancel = () => {
      if (t) clearTimeout(t);
      t = null;
      first = 0;
    };
    return debounced;
  }

  // Yield to the browser's event loop. Uses the modern scheduler.yield() when
  // available; otherwise falls back to a zero-timeout so long tasks can break
  // up their work without blocking scroll / paint.
  function schedulerYield() {
    if (typeof scheduler !== 'undefined' && typeof scheduler.yield === 'function') {
      return scheduler.yield();
    }
    return new Promise(resolve => setTimeout(resolve, 0));
  }

  function isPowerMenuNode(node) {
    if (!node || node.nodeType !== 1) return false;
    const id = node.id;
    if (node.dataset?.peUi) return true;
    if (id === 'pe-settings-wrap' || id === 'pe-ctx-menu' || id === 'pe-bd-fab' ||
        id === 'pe-reverse-image-search-menu' || id === 'pe-toast') return true;
    return !!node.closest?.(
      '[data-pe-ui="true"], #pe-settings-wrap, #pe-ctx-menu, #pe-bd-fab, ' +
      '#pe-reverse-image-search-menu, #pe-toast'
    );
  }

  function isPowerMenuEvent(e) {
    return isPowerMenuNode(e?.target);
  }

  function hasOnlyPowerMenuMutations(records) {
    if (!records?.length) return false;
    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      if (isPowerMenuNode(record.target)) continue;
      let hasElement = false;
      const added = record.addedNodes;
      for (let j = 0; j < added.length; j++) {
        const node = added[j];
        if (node.nodeType !== 1) continue;
        hasElement = true;
        if (!isPowerMenuNode(node)) return false;
      }
      const removed = record.removedNodes;
      for (let j = 0; j < removed.length; j++) {
        const node = removed[j];
        if (node.nodeType !== 1) continue;
        hasElement = true;
        if (!isPowerMenuNode(node)) return false;
      }
      if (!hasElement) return false;
    }
    return true;
  }

  // Development aid: warn when brittle obfuscated-class selectors no longer
  // match anything. These classes change every Pinterest deploy, so a zero-match
  // is a strong signal that a hide rule needs updating.
  const _BRITTLE_SELECTORS = [
    { sel: 'body.pe-hide-share [data-test-id="closeup-share-button"]', setting: 'hideShare' },
    { sel: 'body.pe-hide-share [data-test-id="share-button-no-animation"]', setting: 'hideShare' },
    { sel: 'body.pe-hide-share button[aria-label="Send"]', setting: 'hideShare' },
    { sel: 'body.pe-hide-react [data-test-id="react-button"]', setting: 'hideReactButton' },
    { sel: 'body.pe-hide-react button[aria-label="React"]', setting: 'hideReactButton' },
    { sel: 'body.pe-hide-search-suggestions [data-test-id="search-advisory"]', setting: 'hideSearchSuggestions' },
    { sel: 'body.pe-hide-search-suggestions [data-test-id="fresh-search-advisory"]', setting: 'hideSearchSuggestions' },
    { sel: 'body.pe-hide-more-options [data-test-id="closeup-more-options"]', setting: 'hideMoreOptionsButton' },
    { sel: 'body.pe-hide-more-options [data-test-id="context-menu-button"]', setting: 'hideMoreOptionsButton' },
    { sel: 'body.pe-hide-comment-button [data-test-id="comment-button"]', setting: 'hideCommentButton' },
    { sel: 'body.pe-hide-comment-button button[aria-label="Comments"]', setting: 'hideCommentButton' },
    { sel: '.PinCard__imageWrapper', setting: 'boardDownloader' },
    { sel: '[data-test-id="pin"] [data-test-id="pinrep-image"]', setting: 'boardDownloader' },
    { sel: '[data-test-id="pinWrapper"]', setting: 'boardDownloader' },
  ];
  function checkSelectorHealth() {
    if (!document.querySelectorAll) return;
    _BRITTLE_SELECTORS.forEach(({ sel, setting }) => {
      if (!get(setting)) return;
      try {
        if (document.querySelectorAll(sel).length === 0) {
          debugLog('warn', 'Selector matched zero elements (may need update):', sel);
        }
      } catch (_) {}
    });
    learnActionBarClasses();
    debugLog('log', 'Action-bar slot class learned:', _learnedActionSlotClass || '(not yet learned)');
  }

  // Shared mutation bus: one observer on document.documentElement notifies all
  // subscribers. This avoids the cost of running many independent observers.
  const _sharedMutationSubscribers = [];
  let _sharedMutationObs = null;
  function subscribeSharedMutations(callback) {
    if (!_sharedMutationObs) {
      _sharedMutationObs = new MutationObserver(records => {
        if (hasOnlyPowerMenuMutations(records)) return;
        _sharedMutationSubscribers.slice().forEach(cb => {
          try { cb(records); } catch (e) { debugLog('warn', 'shared mutation subscriber failed:', e); }
        });
      });
      _sharedMutationObs.observe(document.documentElement, { childList: true, subtree: true });
      registerObserver('sharedMutationBus', _sharedMutationObs, { target: document.documentElement, persistent: true });
    }
    _sharedMutationSubscribers.push(callback);
    return () => {
      const idx = _sharedMutationSubscribers.indexOf(callback);
      if (idx !== -1) _sharedMutationSubscribers.splice(idx, 1);
      if (_sharedMutationSubscribers.length === 0 && _sharedMutationObs) {
        unregisterObserver('sharedMutationBus');
        _sharedMutationObs.disconnect();
        _sharedMutationObs = null;
      }
    };
  }

  // Observer registry: track every MutationObserver so SPA navigation can
  // disconnect per-route observers and recreate them cleanly. Persistent
  // observers (shared bus, original quality) survive navigation.
  const _observerRegistry = new Map();
  function registerObserver(name, observer, options = {}) {
    const { target = null, persistent = false } = options;
    const existing = _observerRegistry.get(name);
    if (existing && existing.observer !== observer) {
      try { existing.observer.disconnect(); } catch (_) {}
    }
    _observerRegistry.set(name, { observer, target, persistent });
    return observer;
  }
  function unregisterObserver(name) {
    const entry = _observerRegistry.get(name);
    if (!entry) return;
    try { entry.observer.disconnect(); } catch (_) {}
    _observerRegistry.delete(name);
  }
  function hasObserver(name) {
    const entry = _observerRegistry.get(name);
    return !!(entry && entry.observer);
  }
  function isObserverConnected(name) {
    const entry = _observerRegistry.get(name);
    if (!entry || !entry.observer) return false;
    // MutationObserver has no isConnected; we approximate by checking whether
    // the observed target is still in the document and the observer is in the map.
    if (entry.target && !document.contains(entry.target)) return false;
    return true;
  }
  function disconnectObservers({ persistent = false } = {}) {
    for (const [name, entry] of _observerRegistry) {
      if (entry.persistent && !persistent) continue;
      try { entry.observer.disconnect(); } catch (_) {}
      _observerRegistry.delete(name);
    }
  }
  function disconnectAllOnNavigation() {
    // Release removed navigation nodes before React replaces the route. They
    // are not restored because React owns the current route tree.
    stopMessagesRemover({ restore: false });
    stopHideComments();
    stopCommentBlocker();
    // Run module teardown functions before dropping registry entries so their
    // sets, queues, element flags, and trailing debounced work do not survive
    // into the next SPA route.
    stopGifAutoPlay();
    stopInfiniteLoopVideo();
    stopNativeMenuHideItem();
    stopCustomPinterestLogo();
    stopCustomNavImages();
    cancelOqFlush();
    stopDeclutter();
    stopAutoTranslate();
    stopManualTranslateButtons();
    stopRemoveVideos();
    stopDownloadedPinDetection();
    disconnectObservers({ persistent: false });
    _pinCardQuickDownloadRescan?.cancel?.();
    _mobileCloseupActionRefresh?.cancel?.();
    _nativeMenuHideScan?.cancel?.();
    _closeupImageDlRetry?.cancel?.();
    _reverseImageSearchRetry?.cancel?.();
    _customLogoRescan?.cancel?.();
    _customNavRescan?.cancel?.();
    // Content-filter and shop-post observers are tracked in module-level Maps as
    // well as in the registry; clear those Maps so detached DOM nodes can be
    // garbage-collected after navigation.
    stopContentFilter({ restore: true });
    stopHideShopPosts({ restore: true });
    // gifAutoIO/gifAutoMO are non-persistent and just got disconnected above,
    // but the "already observed" flags they stamp on individual elements
    // aren't cleared by disconnect() alone. Without this, GIFs still present
    // in the retained feed DOM after an SPA navigation are skipped by the
    // fresh IntersectionObserver that initGifAutoPlay() creates on re-init, so
    // they never resume auto-play until a full page reload.
    document.querySelectorAll(GIF_PIN_CONTAINER_SEL).forEach(wrapper => { wrapper.__peAutoObs = false; });
    // Translation observers were fully stopped above. Clear per-element flags
    // so reused DOM nodes can be re-observed and re-translated.
    try {
      document.querySelectorAll(AUTO_TRANSLATE_SELECTORS).forEach(el => {
        el.__peTranslateObserved = false;
        el.__peTranslateState = null;
      });
    } catch (_) {}
    if (get('debugLogging')) {
      debugLog('log', 'Observers after navigation cleanup:', [..._observerRegistry.keys()]);
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  //  SHARED PIN-LIST DISCOVERY
  // ═══════════════════════════════════════════════════════════════════
  // Several modules (declutter, remove-videos, hide-shop-posts,
  // content-filter) need to discover new div[role="list"] containers as
  // Pinterest renders them. Instead of each module running its own
  // document-level MutationObserver, this utility shares one observer
  // and broadcasts discovered lists to all subscribers.
  const _pinListsSubscribers = new Map();
  let _pinListDiscoveryObs = null;
  let _pinListDiscoveryTick = null;
  function notifyPinListsSubscribers() {
    if (!_pinListsSubscribers.size) return;
    const lists = document.querySelectorAll('div[role="list"]');
    if (!lists.length) return;
    const callbacks = Array.from(_pinListsSubscribers.entries());
    for (let i = 0; i < callbacks.length; i++) {
      const [name, cb] = callbacks[i];
      try { cb(lists); } catch (e) { debugLog('warn', 'onPinListsFound callback failed for', name, e); }
    }
  }
  function onPinListsFound(callback, { name } = {}) {
    const key = name || String(callback);
    if (_pinListsSubscribers.has(key)) {
      debugLog('warn', 'onPinListsFound: duplicate subscriber name', key);
      return () => { _pinListsSubscribers.delete(key); };
    }
    _pinListsSubscribers.set(key, callback);

    if (!_pinListDiscoveryObs) {
      _pinListDiscoveryTick = debounce(notifyPinListsSubscribers, 200, 400);
      _pinListDiscoveryObs = new MutationObserver(records => {
        if (hasOnlyPowerMenuMutations(records)) return;
        // A new grid list (Pinterest swaps one in while it hydrates) gets its
        // filters before it paints; anything else takes the debounced pass.
        const newList = records.some(r => {
          for (const n of r.addedNodes) {
            if (n.nodeType === 1 && (n.matches('div[role="list"]') || n.querySelector('div[role="list"]'))) return true;
          }
          return false;
        });
        if (newList) {
          _pinListDiscoveryTick.cancel();
          notifyPinListsSubscribers();
          return;
        }
        _pinListDiscoveryTick();
      });
      _pinListDiscoveryObs.observe(document.documentElement, { childList: true, subtree: true });
      // Keep it alive across SPA navigation teardowns; subscribers decide when
      // to detach via the returned unsubscribe function.
      registerObserver('sharedPinListObserver', _pinListDiscoveryObs, { target: document.documentElement, persistent: true });
    }

    // Run immediately on already-present lists so callers don't miss any
    // that rendered before they subscribed.
    notifyPinListsSubscribers();

    return function unsubscribe() {
      _pinListsSubscribers.delete(key);
      if (_pinListsSubscribers.size === 0 && _pinListDiscoveryObs) {
        unregisterObserver('sharedPinListObserver');
        try { _pinListDiscoveryObs.disconnect(); } catch (_) {}
        _pinListDiscoveryObs = null;
        _pinListDiscoveryTick?.cancel();
        _pinListDiscoveryTick = null;
      }
    };
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: ORIGINAL QUALITY  (fast – no probe, no popup)
  // ═══════════════════════════════════════════════════════════════════
  // Directly rewrite pinimg.com thumbnail URLs → /originals/ with
  // an inline onerror fallback to /736x/ so zero extra requests are
  // made upfront and the "Optimizing…" overlay is never shown.

  const OQ_RE = /^(https?:\/\/i\.pinimg\.com)\/\d+x(\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{32}\.(?:jpg|jpeg|png|gif|webp))$/i;
  const PINIMG_IMAGE_URL_RE = /^https:\/\/i\.pinimg\.com\//i;

  // Build a list of /originals/ URLs to try for a sized thumbnail path.
  // Pinterest sometimes stores the original as PNG/WebP even though the
  // thumbnail URL ends in .jpg, so on the closeup page we try the original
  // extension first, then PNG, then WebP, before falling back to the sized
  // thumbnail. In grid mode (potentially hundreds of images per feed) we
  // only try one guess plus the sized fallback to avoid extra requests.
  function pinimgOriginalCandidates(base, path, isCloseup) {
    const currentExt = (path.match(/\.(jpg|jpeg|png|gif|webp)$/i)?.[1] || 'jpg').toLowerCase();
    const primaryExt = currentExt === 'jpeg' ? 'jpg' : currentExt;
    if (!isCloseup) {
      return [
        base + '/originals' + path.replace(/\.[^.]+$/, '.' + primaryExt),
        base + '/736x' + path,
      ];
    }
    const exts = new Set([primaryExt, 'png', 'webp', 'jpg']);
    const candidates = [];
    exts.forEach(ext => {
      candidates.push(base + '/originals' + path.replace(/\.[^.]+$/, '.' + ext));
    });
    candidates.push(base + '/736x' + path);
    return candidates.filter((u, i, a) => a.indexOf(u) === i);
  }

  function upgradeImg(img) {
    if (img.tagName !== 'IMG' || !img.src) return;
    if (img.__peOQ) {
      // Pinterest's virtualized lists sometimes reuse this <img> node for a
      // different pin. If the current src isn't one of our own candidates,
      // Pinterest just set it — reset our state instead of leaving a stale
      // onerror wired to the previous pin's candidate list.
      if (img.__peOQCandidates && img.__peOQCandidates.includes(img.src)) return;
      img.__peOQ = false;
      img.onerror = null;
      img.__peOQCandidates = null;
      img.__peOQIdx = 0;
    }
    // Only treat an image as "closeup" if it's actually inside the closeup
    // media area — the "More to explore" grid under an open pin lives on a
    // closeup URL too but should follow the Grid setting, not Closeup.
    const isCloseup = isPinCloseupPage() && isInsideCloseupRoot(img);
    // Grid applies original quality to every pin everywhere. Closeup applies it
    // only to the opened pin inside the closeup root when Grid is off.
    const enabled = isCloseup
      ? (get('originalQualityGrid') || get('originalQualityCloseup'))
      : get('originalQualityGrid');
    if (!enabled) return;
    const m = img.src.match(OQ_RE);
    if (!m) return;
    img.__peOQ = true;
    const candidates = pinimgOriginalCandidates(m[1], m[2], isCloseup);
    img.__peOQCandidates = candidates;
    img.__peOQIdx = 0;
    img.onerror = function () {
      let next = (img.__peOQIdx || 0) + 1;
      if (next >= candidates.length) { img.onerror = null; return; }
      img.__peOQIdx = next;
      img.src = candidates[next];
    };
    if (img.getAttribute('data-src') === img.src) img.setAttribute('data-src', candidates[0]);
    // Pinterest now ships a srcset (736x/1200x) on closeup and grid images, and
    // browsers pick srcset over src, so the upgrade was invisible. GIF srcsets
    // are left alone: the GIF modules read them for the animated URL.
    const srcset = img.getAttribute('srcset');
    if (srcset && !/\.gif/i.test(srcset)) {
      img.__peOQOrigSrcset = srcset;
      img.removeAttribute('srcset');
    }
    img.src = candidates[0];
  }

  function scanOQ(node) {
    if (!node || node.nodeType !== 1) return;
    if (node.tagName === 'IMG') {
      upgradeImg(node);
      return;
    }
    const images = 'img[src*="pinimg.com"]';
    const selector = get('originalQualityGrid') ? images : `:is(${CLOSEUP_ROOT_SELECTORS}) ${images}`;
    node.querySelectorAll(selector).forEach(upgradeImg);
  }

  // Start MutationObserver immediately (document-start) so we catch
  // images before they fire their first load event.
  // On mobile we queue work and flush it in small synchronous batches so we
  // don't block scroll/paint while still keeping the callback itself fast
  // and non-overlapping.
  let _oqPending = [];
  let _oqFlushTimer = null;
  let _oqFlushCancel = null;
  function flushOqQueue() {
    _oqFlushTimer = null;
    _oqFlushCancel = null;
    if (!oqShouldScanPage()) {
      _oqPending = [];
      return;
    }
    const queue = _oqPending;
    _oqPending = [];
    const len = queue.length;
    for (let i = 0; i < len; i++) {
      const r = queue[i];
      if (r.attributeName === 'src') upgradeImg(r.target);
      else r.addedNodes.forEach(scanOQ);
    }
  }
  function cancelOqFlush() {
    if (_oqFlushCancel) {
      try { _oqFlushCancel(); } catch (_) {}
    }
    _oqFlushTimer = null;
    _oqFlushCancel = null;
    _oqPending = [];
  }
  function scheduleOqFlush() {
    if (_oqFlushTimer) return;
    // Prevent unbounded queue growth on fast scroll or busy main thread.
    if (_oqPending.length > 500) {
      flushOqQueue();
      return;
    }
    if (IS_MOBILE && typeof requestIdleCallback === 'function') {
      _oqFlushTimer = requestIdleCallback(flushOqQueue, { timeout: 100 });
      _oqFlushCancel = () => { if (typeof cancelIdleCallback === 'function') cancelIdleCallback(_oqFlushTimer); };
    } else if (typeof requestAnimationFrame === 'function') {
      _oqFlushTimer = requestAnimationFrame(flushOqQueue);
      _oqFlushCancel = () => cancelAnimationFrame?.(_oqFlushTimer);
    } else {
      _oqFlushTimer = setTimeout(flushOqQueue, 0);
      _oqFlushCancel = () => clearTimeout(_oqFlushTimer);
    }
  }
  const oqObs = new MutationObserver(records => {
    if (!oqShouldScanPage()) return;
    // Batch on both mobile and desktop to avoid blocking scroll/paint while
    // Pinterest's virtualized grid is churning. Desktop uses requestAnimationFrame
    // for lower latency; mobile keeps requestIdleCallback to stay off the critical path.
    //
    // Store only the minimal data we need and convert live NodeLists to plain
    // arrays immediately. Holding the raw MutationRecord objects keeps whole
    // detached subtrees alive until the flush runs, which causes memory to
    // balloon during fast scrolling.
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      if (r.attributeName === 'src' && r.target.tagName !== 'IMG') continue;
      _oqPending.push({
        attributeName: r.attributeName,
        target: r.target,
        addedNodes: r.addedNodes ? Array.from(r.addedNodes) : []
      });
    }
    scheduleOqFlush();
  });
  function oqEnabled() {
    return !!(get('originalQualityGrid') || get('originalQualityCloseup'));
  }
  function oqShouldScanPage() {
    return get('originalQualityGrid') || (isPinCloseupPage() && get('originalQualityCloseup'));
  }
  function startOqObserver() {
    if (hasObserver('originalQuality')) return;
    if (!document.documentElement) return;
    oqObs.observe(document.documentElement, {
      childList: true, subtree: true,
      attributes: true, attributeFilter: ['src'],
    });
    registerObserver('originalQuality', oqObs, { target: document.documentElement, persistent: true });
  }
  function stopOqObserver() {
    cancelOqFlush();
    oqObs.disconnect();
    unregisterObserver('originalQuality');
  }
  function applyOriginalQualityToggle() {
    if (oqEnabled()) {
      startOqObserver();
      if (oqShouldScanPage()) scanOQ(document.documentElement);
    } else {
      stopOqObserver();
    }
  }
  if (oqEnabled()) startOqObserver();

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: HIDE VISIT SITE
  // ═══════════════════════════════════════════════════════════════════
  // Uses CSS classes on <body> so toggles are instant and zero-cost.
  function applyVisitSiteToggle() {
    if (!document.body) return;
    document.body.classList.toggle('pe-hide-visit', get('hideVisitSite'));
  }

  function applyNavToggles() {
    if (!document.body) return;
    applyDeclutterToggle();
    document.body.classList.toggle('pe-hide-updates',    get('hideUpdates'));
    document.body.classList.toggle('pe-hide-messages',   get('hideMessages'));
    document.body.classList.toggle('pe-hide-share',      get('hideShare'));
    document.body.classList.toggle('pe-hide-comments',   get('hideComments'));
    document.body.classList.toggle('pe-hide-comment-button', get('hideCommentButton'));
    document.body.classList.toggle('pe-hide-react',      get('hideReactButton'));
    document.body.classList.toggle('pe-hide-reaction-count', get('hideReactionCount'));
    document.body.classList.toggle('pe-hide-upload-image', !IS_MOBILE && get('hideUploadImageButton'));
    document.body.classList.toggle('pe-hide-search-image', get('hideSearchImageButton'));
    document.body.classList.toggle('pe-hide-search-suggestions', get('hideSearchSuggestions'));
    document.body.classList.toggle('pe-hide-view-larger', get('hideViewLargerButton'));
    document.body.classList.toggle('pe-hide-more-options', get('hideMoreOptionsButton'));
    document.body.classList.toggle('pe-hide-reverse-image-search', get('hideReverseImageSearchButton'));
    document.body.classList.toggle('pe-hide-comment-emoji', get('hideCommentEmojiButton'));
    document.body.classList.toggle('pe-hide-comment-sticker', get('hideCommentStickerButton'));
    document.body.classList.toggle('pe-hide-comment-photo', get('hideCommentPhotoButton'));
    document.body.classList.toggle('pe-hide-proactive-outreach', get('hideProactiveOutreach'));
    document.body.classList.toggle('pe-hide-ai-insights', get('hideAiInsights'));
  }

  // Physically removes the Messages nav button from the DOM (not just hidden with CSS).
  // Subscribes to the shared mutation bus so it re-removes whenever Pinterest
  // re-renders the nav (SPA navigation).
  let _messagesRemoverUnsub = null;
  const _removedMessages = new Map();
  const MAX_REMOVED_MESSAGES = 50;
  function stopMessagesRemover({ restore = true } = {}) {
    if (_messagesRemoverUnsub) {
      _messagesRemoverUnsub();
      _messagesRemoverUnsub = null;
    }
    if (restore) {
      _removedMessages.forEach((record, node) => {
        if (!record.parent?.isConnected) return;
        const before = record.next && record.next.parentNode === record.parent ? record.next : null;
        record.parent.insertBefore(node, before);
      });
    }
    _removedMessages.clear();
  }
  function initMessagesRemover() {
    if (!get('hideMessages')) return;
    if (_messagesRemoverUnsub) return; // already running
    const SELS = [
      'div[aria-label="Messages"]',
      '[data-test-id="nav-bar-speech-ellipsis"]',
    ];
    function removeNow(root) {
      SELS.forEach(sel => {
        (root.querySelectorAll ? root.querySelectorAll(sel) : []).forEach(el => {
          if (!_removedMessages.has(el)) {
            _removedMessages.set(el, { parent: el.parentNode, next: el.nextSibling });
            while (_removedMessages.size > MAX_REMOVED_MESSAGES) {
              _removedMessages.delete(_removedMessages.keys().next().value);
            }
          }
          el.remove();
        });
      });
    }
    removeNow(document);
    _messagesRemoverUnsub = subscribeSharedMutations(recs => {
      if (!get('hideMessages')) {
        stopMessagesRemover();
        return;
      }
      recs.forEach(r => r.addedNodes.forEach(n => { if (n.nodeType === 1) removeNow(n); }));
    });
  }

  // JS-based "Visit site" link removal – catches links that CSS alone misses
  // (e.g. <a rel="nofollow"><div>Visit site</div></a>)
  let _visitSiteHiderUnsub = null;
  let _vshTimer = null;
  let _vshPending = [];
  function initVisitSiteHider() {
    if (!get('hideVisitSite') || _visitSiteHiderUnsub) return;
    function hideInTree(root) {
      if (!get('hideVisitSite') || !root) return;
      const links = root.querySelectorAll ? root.querySelectorAll('a') : [];
      links.forEach(a => {
        if (a.__peVisitHidden) return;
        const text = a.textContent.trim();
        if (/^visit\s*site$/i.test(text)) {
          a.__peVisitHidden = true;
          if (!('__peVisitOriginalDisplay' in a)) {
            a.__peVisitOriginalDisplay = a.style.getPropertyValue('display');
            a.__peVisitOriginalPriority = a.style.getPropertyPriority('display');
          }
          a.style.setProperty('display', 'none', 'important');
        }
      });
    }
    function flushVsh() {
      _vshTimer = null;
      const roots = _vshPending;
      _vshPending = [];
      roots.forEach(hideInTree);
    }
    function scheduleVsh(root) {
      if (root) _vshPending.push(root);
      if (_vshTimer) return;
      _vshTimer = setTimeout(flushVsh, 50);
    }
    hideInTree(document);
    _visitSiteHiderUnsub = subscribeSharedMutations(recs => {
      if (!get('hideVisitSite')) return;
      recs.forEach(r => r.addedNodes.forEach(n => {
        if (n.nodeType === 1) scheduleVsh(n);
      }));
    });
  }
  function stopVisitSiteHider() {
    if (_visitSiteHiderUnsub) { _visitSiteHiderUnsub(); _visitSiteHiderUnsub = null; }
    if (_vshTimer) { clearTimeout(_vshTimer); _vshTimer = null; }
    _vshPending = [];
    // Restore visibility for any links we previously hid so turning the setting
    // off takes effect without requiring a page reload.
    document.querySelectorAll('a').forEach(a => {
      if (a.__peVisitHidden) {
        a.__peVisitHidden = false;
        const original = a.__peVisitOriginalDisplay;
        if (original === null || original === undefined || original === '') {
          a.style.removeProperty('display');
        } else {
          a.style.setProperty('display', original, a.__peVisitOriginalPriority || '');
        }
        a.__peVisitOriginalDisplay = undefined;
        a.__peVisitOriginalPriority = undefined;
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: SHARE URL OVERRIDE
  // ═══════════════════════════════════════════════════════════════════
  // Replaces Pinterest's shortened pin.it URLs in the share dialog
  // with the actual pin URL.  On closeup pages that's location.href;
  // on the grid we walk up from the share button to find the pin link.
  // Also intercepts "Copy link" and clicks on the URL input box.

  let _shareOverrideInited = false;
  function initShareOverride() {
    if (_shareOverrideInited) return;
    _shareOverrideInited = true;
    // Some userscript sandboxes restrict access to native prototype descriptors.
    // Fall back to direct property assignment if the native setter is unavailable.
    function setInputValue(input, value) {
      try {
        const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        if (descriptor && typeof descriptor.set === 'function') {
          descriptor.set.call(input, value);
          return;
        }
      } catch (_) {}
      input.value = value;
    }

    let _sharePinUrl = null;

    // 1) Track share/send button clicks to capture the pin's real URL
    document.addEventListener('click', e => {
      if (isPowerMenuEvent(e)) return;
      const shareBtn = e.target.closest(
        '[data-test-id="sendPinButton"], button[aria-label="Send"], ' +
        '[data-test-id="closeup-share-button"], div[aria-label="Share"], ' +
        'button[aria-label="Share"]'
      );
      if (!shareBtn) return;

      // On a pin closeup page, location.href IS the pin URL
      if (/\/pin\/\d+/.test(location.pathname)) {
        _sharePinUrl = location.href;
        return;
      }

      // On grid: walk up from the share button to find the pin card link
      _sharePinUrl = null;
      let el = shareBtn;
      for (let i = 0; i < 30 && el; i++) {
        if (el.querySelector) {
          const link = el.querySelector('a[href*="/pin/"]');
          if (link) {
            _sharePinUrl = new URL(link.href, location.origin).href;
            break;
          }
        }
        el = el.parentElement;
      }
      if (!_sharePinUrl) _sharePinUrl = location.href;
    }, true);

    // 2) Watch for the share-popup URL input and override its value
    function fixShareInputs() {
      const realUrl = _sharePinUrl || location.href;
      document.querySelectorAll(
        'input#url-text, ' +
        '[data-test-id="copy-link-share-icon-auth"] input[type="text"], ' +
        'input[readonly][value*="pin.it"], ' +
        'input[readonly][value*="pinterest.com/pin/"]'
      ).forEach(input => {
        // Always re-fix if value doesn't match
        if (input.value !== realUrl) {
          setInputValue(input, realUrl);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        if (!input.__peShareClick) {
          input.__peShareClick = true;
          // Intercept clicks on the input box itself
          input.addEventListener('click', ev => {
            ev.stopPropagation();
            const url = _sharePinUrl || location.href;
            if (navigator.clipboard?.writeText) {
              navigator.clipboard.writeText(url).catch(() => {});
            } else {
              // Synchronous fallback while still inside the user gesture.
              const ta = document.createElement('textarea');
              ta.value = url;
              ta.style.cssText = 'position:fixed;left:-9999px';
              document.body.appendChild(ta);
              ta.select();
              try { document.execCommand('copy'); } catch (_) {}
              ta.remove();
            }
          }, true);
          // Re-fix if React re-renders the value
          // Share inputs are rechecked by the shared mutation bus. Avoid one
          // MutationObserver per React-created input: those observers multiply
          // on long SPA sessions and retain detached input nodes until their
          // observer is collected.
          input.__peShareObs = true;
        }
      });
    }

    const shareOverrideUnsub = subscribeSharedMutations(() => fixShareInputs());
    registerObserver('shareOverride', { disconnect: shareOverrideUnsub }, { target: document.documentElement, persistent: true });

    // 3) Intercept "Copy link" button clicks
    document.addEventListener('click', e => {
      if (isPowerMenuEvent(e)) return;
      const copyBtn = e.target.closest(
        'button[aria-label="Copy link"], ' +
        '[data-test-id="copy-link-share-icon-auth"] button'
      );
      if (!copyBtn) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const realUrl = _sharePinUrl || location.href;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(realUrl).then(() => {
          const txt = copyBtn.querySelector('div');
          if (txt) {
            const orig = txt.textContent;
            txt.textContent = 'Copied!';
            setTimeout(() => { txt.textContent = orig; }, 1500);
          }
        }).catch(() => {});
      } else {
        // Synchronous fallback while still inside the user gesture.
        const ta = document.createElement('textarea');
        ta.value = realUrl;
        ta.style.cssText = 'position:fixed;left:-9999px';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); } catch (_) {}
        ta.remove();
      }
    }, true);
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: GIF / VIDEO HOVER PLAY
  // ═══════════════════════════════════════════════════════════════════
  // In the pin grid, Pinterest renders GIFs as static <img> elements
  // (showing a .jpg thumbnail) with the real .gif URL hidden in
  // srcset at "4x".  There is no <video> in the grid.
  //
  // Strategy:
  //  • On mouseover – walk up to [data-test-id="pinWrapper"], find
  //    img[srcset*=".gif"], extract the .gif URL, swap img.src to it.
  //  • On mouseout – restore the original .jpg src.
  //  • Only ONE gif plays at a time (previous is restored before new starts).
  //  • <video> elements (pin closeup / detail page) are still kept paused
  //    via the MutationObserver so they don't auto-play in the background.

  // Selector matching any img that carries a GIF URL in srcset, live src, or lazy data-src.
  // Used by both hover-play and auto-play modules.
  const GIF_IMG_SEL = 'img[srcset*=".gif"], img[src*=".gif"], img[data-src*=".gif"]';
  const GIF_PIN_CONTAINER_SEL = [
    '[data-test-id="pinWrapper"]',
    '[data-grid-item="true"]',
    '[data-test-id="pin"]',
    'div[role="listitem"]',
    '[data-test-id="pin-closeup-image"]',
  ].join(', ');

  let _gifActiveImg     = null;   // <img> currently showing a .gif
  let _gifActiveCont    = null;   // pinWrapper of the active gif
  let _gifActiveVid     = null;   // <video> currently playing a GIF (mobile hover/tap)

  // Cap concurrent auto-play GIFs to keep CPU/memory usage under control.
  const MAX_AUTO_PLAY_GIFS = 6;
  let _autoPlayingWrappers = new Set();
  // Track wrappers that are currently visible but may be waiting for a free slot.

  let _gifVisibleWrappers = new Set();

  // Remove references to wrappers that have been detached from the DOM.

  function cleanupDetachedAutoGifs() {
    [..._autoPlayingWrappers].forEach(w => {
      if (!document.contains(w)) _autoPlayingWrappers.delete(w);
    });
    [..._gifVisibleWrappers].forEach(w => {
      if (!document.contains(w)) _gifVisibleWrappers.delete(w);
    });
  }

  // Start visible GIFs that are waiting for a free slot.

  // The guard prevents re-entrant recursion when startGifInView evicts a wrapper.

  let _startingQueuedGifs = false;
  function startQueuedVisibleGifs() {
    if (!_gifVisibleWrappers.size || _startingQueuedGifs) return;
    _startingQueuedGifs = true;
    try {
      cleanupDetachedAutoGifs();
      for (const w of [..._gifVisibleWrappers]) {
        if (!_autoPlayingWrappers.has(w)) {
          startGifInView(w);
          if (_autoPlayingWrappers.size >= MAX_AUTO_PLAY_GIFS) break;
        }
      }
    } finally {
      _startingQueuedGifs = false;
    }
  }

  // Pinterest uses different card wrappers across home/search/closeup pages,
  // especially on mobile. Resolve the nearest usable pin container defensively.
  function findGifContainer(node) {
    if (!node || node.nodeType !== 1) return null;
    return node.closest(GIF_PIN_CONTAINER_SEL);
  }

  // Resolve a video source even when Pinterest lazy-loads into data-* attrs.
  function getVideoSrc(video) {
    if (!video) return '';
    const source = video.querySelector && video.querySelector('source');
    return video.src
      || video.getAttribute('src')
      || video.getAttribute('data-src')
      || (source && (source.src || source.getAttribute('src') || source.getAttribute('data-src')))
      || '';
  }

  // Ensure lazy mobile GIF videos have a concrete src before play() attempts.
  function hydrateVideoSource(video) {
    if (!video) return;
    if (!video.getAttribute('src')) {
      const ds = video.getAttribute('data-src');
      if (ds) video.setAttribute('src', ds);
    }
    const source = video.querySelector && video.querySelector('source');
    if (source && !source.getAttribute('src')) {
      const ds = source.getAttribute('data-src');
      if (ds) source.setAttribute('src', ds);
    }
  }

  // Classify whether a <video> is a GIF-like pin media.
  // Some mobile layouts use i.pinimg.com sources, others expose only
  // a PinTypeIdentifier badge with text "GIF".
  function isGifVideo(video, container) {
    if (!video) return false;
    const src = getVideoSrc(video);
    // Only treat it as a GIF if the URL is actually a GIF or the container/card
    // explicitly identifies itself as one. Previously any i.pinimg.com video was
    // classified as a GIF, which broke real-video auto-play.
    if (/\.gif(\?|$)/i.test(src)) return true;
    const wrap = container || findGifContainer(video);
    if (isMobileGifPin(wrap)) return true;
    const badge = wrap && wrap.querySelector('[data-test-id="PinTypeIdentifier"]');
    if (!badge) return false;
    const t = (badge.textContent || '').trim().toLowerCase();
    if (t === 'gif' || t.includes('animated')) return true;
    if (t === 'video' || t.includes('watch')) return false;
    return false;
  }

  // Detect the mobile/touch layout GIF pin — Pinterest renders these with
  // JPEG-only srcset; the GIF container data-test-ids identify them reliably.
  function isMobileGifPin(container) {
    if (!container) return false;
    if (container.querySelector('[data-test-id="inp-perf-pinType-gif"]')) return true;
    if (container.querySelector('[data-test-id="pincard-gif-without-link"]')) return true;
    const badge = container.querySelector('[data-test-id="PinTypeIdentifier"]');
    if (badge) {
      const t = (badge.textContent || '').trim().toLowerCase();
      if (t === 'gif' || t.includes('animated')) return true;
    }
    return false;
  }

  // Convert a pinimg.com JPEG/WebP thumbnail URL to the /originals/ GIF URL.
  // e.g. …/236x/ab/cd/ef/hash.jpg → …/originals/ab/cd/ef/hash.gif
  function deriveGifUrl(jpegUrl) {
    if (!jpegUrl) return null;
    const m = jpegUrl.match(/^(https?:\/\/i\.pinimg\.com)\/\d+x(\/.+?)(?:\.jpe?g|\.webp)(\?.*)?$/i);
    if (!m) return null;
    return m[1] + '/originals' + m[2] + '.gif';
  }

  // Convert a pinimg.com JPEG/WebP thumbnail URL to a same-sized GIF URL.
  // e.g. …/236x/ab/cd/ef/hash.jpg → …/236x/ab/cd/ef/hash.gif
  function deriveSizedGifUrl(jpegUrl) {
    if (!jpegUrl) return null;
    const m = jpegUrl.match(/^(https?:\/\/i\.pinimg\.com)\/(\d+x)(\/.+?)(?:\.jpe?g|\.webp)(\?.*)?$/i);
    if (m) return m[1] + '/' + m[2] + m[3] + '.gif';
    // Fallback: any i.pinimg.com JPEG/WebP can be turned into a .gif by extension swap.
    if (/^https?:\/\/i\.pinimg\.com\/.+\.(?:jpe?g|webp)(?:[?#].*)?$/i.test(jpegUrl)) {
      return jpegUrl.replace(/\.(?:jpe?g|webp)((?:[?#].*)?)$/i, '.gif$1');
    }
    return null;
  }

  // Pick the best GIF URL from a list of candidates.
  // When useOriginals is true, prefer /originals/; otherwise prefer the
  // largest sized (non-originals) URL so we don't force full-quality GIFs
  // unless the user has enabled original quality.
  function pickBestGifUrl(candidates, useOriginals) {
    const unique = candidates.filter((u, i, a) => a.indexOf(u) === i);
    const scored = unique.map(u => {
      const sizeMatch = u.match(/\/(\d+)x\//);
      const size = sizeMatch ? parseInt(sizeMatch[1], 10) : 0;
      const isOriginal = /\/originals\//.test(u);
      return { url: u, size, isOriginal };
    });
    if (useOriginals) {
      const orig = scored.find(x => x.isOriginal);
      if (orig) return orig.url;
    }
    const nonOriginal = scored
      .filter(x => !x.isOriginal)
      .sort((a, b) => b.size - a.size)[0];
    if (nonOriginal) return nonOriginal.url;
    const fallback = scored.sort((a, b) => b.size - a.size)[0];
    return fallback ? fallback.url : candidates[0];
  }

  // Extract the .gif URL from an img element, checking srcset, live src, and data-src.
  // On mobile Pinterest uses JPEG-only srcset for GIF pins; derive the .gif URL when needed.
  // Extract the .gif URL from an img element, checking srcset, live src, and data-src.
  // On mobile Pinterest uses JPEG-only srcset for GIF pins; derive the .gif URL when needed.
  // When original quality is disabled for the current page, the largest *sized*
  // GIF is returned instead of /originals/ so we don't force full-quality GIFs
  // unless the user has enabled original quality.
  function getGifSrcFromImg(img, { preferOriginals = false } = {}) {
    if (!img) return null;
    const useOriginals = preferOriginals || shouldUseOriginalGifQuality(img);
    const srcset = img.getAttribute('srcset') || img.__peAutoOrigSrcset || '';
    const candidates = [];
    for (const part of srcset.split(',')) {
      const url = part.trim().split(/\s+/)[0];
      if (url && /\.gif(\?|$)/i.test(url)) candidates.push(url);
    }
    if (/\.gif(\?|$)/i.test(img.src)) candidates.push(img.src);
    const ds = img.getAttribute('data-src') || '';
    if (/\.gif(\?|$)/i.test(ds)) candidates.push(ds);
    if (candidates.length) {
      return pickBestGifUrl(candidates, useOriginals);
    }
    // Mobile layout: GIF pins have JPEG-only srcset but carry inp-perf-pinType-gif /
    // pincard-gif-without-link in their container. Derive the .gif URL when needed.
    const wrap = img.closest('[data-test-id="pinWrapper"], [data-grid-item="true"], [data-test-id="pin"]');
    if (isMobileGifPin(wrap)) {
      const jpegSrc = img.getAttribute('src') || img.src || '';
      if (jpegSrc) {
        const d = useOriginals ? deriveGifUrl(jpegSrc) : deriveSizedGifUrl(jpegSrc);
        if (d) return d;
      }
      const parts = srcset.split(',').map(p => p.trim().split(/\s+/)[0]).filter(Boolean);
      for (let i = parts.length - 1; i >= 0; i--) {
        const d = useOriginals ? deriveGifUrl(parts[i]) : deriveSizedGifUrl(parts[i]);
        if (d) return d;
      }
    }
    return null;
  }

  function pauseActiveGif() {
    // If Pinterest's virtualized lists or SPA navigation removed the active
    // element from the document, we can't restore it — just clear state.
    if (_gifActiveImg && !document.contains(_gifActiveImg)) {
      _gifActiveImg = null;
      _gifActiveCont = null;
    }
    if (_gifActiveCont && !document.contains(_gifActiveCont)) {
      _gifActiveImg = null;
      _gifActiveCont = null;
    }
    if (_gifActiveImg) {
      // Restore srcset FIRST so the browser doesn't re-pick from it
      // before we restore src. Keep the originals on the element itself
      // so a state desync can't leave a static image permanently stuck.
      if (_gifActiveImg.__peGifOrigSrcset != null) _gifActiveImg.setAttribute('srcset', _gifActiveImg.__peGifOrigSrcset);
      if (_gifActiveImg.__peGifOrigSrc != null) _gifActiveImg.src = _gifActiveImg.__peGifOrigSrc;
      _gifActiveImg.__peGifOrigSrc = null;
      _gifActiveImg.__peGifOrigSrcset = null;
    }
    if (_gifActiveVid) {
      try { _gifActiveVid.pause(); } catch (e) { debugLog('warn', 'pauseActiveGif pause failed:', e); }
      _gifActiveVid = null;
    }
    const prevCont    = _gifActiveCont;
    _gifActiveImg     = null;
    _gifActiveCont    = null;
    // If GIF auto-play is active, let it take over this wrapper
    if (prevCont && get('gifAutoPlay') && _gifAutoIO) {
      setTimeout(() => {
        const r = prevCont.getBoundingClientRect();
        if (r.top < window.innerHeight && r.bottom > 0) startGifInView(prevCont);
      }, 50);
    }
  }

  // Keep any <video> elements (pin detail/closeup page) paused so they
  // don't auto-play in the background.
  function pauseVidOnAdd(v) {
    if (v.__pePaused || v.__peGifVid) return;
    // GIFs rendered as <video src="i.pinimg.com/…"> on mobile must NOT be paused here —
    // the GIF hover / auto-play modules manage those independently.
    const getSrc = () => getVideoSrc(v);
    const src = getSrc();
    const initialWrap = findGifContainer(v);
    if (isGifVideo(v, initialWrap)) {
      v.__peGifVid = true;
      return;
    }
    // src not yet assigned (lazy-load): observe for when it is set before deciding to pause.
    // Without this, Pinterest's async src assignment races with auto-play on mobile —
    // the deferred kill() calls would pause the video after auto-play had already started it.
    if (!src) {
      if (v.__peVidSrcObs) return; // observer already attached
      v.__peVidSrcObs = true;
      const obs = new MutationObserver(() => {
        const s = getSrc();
        if (!s) return; // still not set – keep waiting
        obs.disconnect();
        v.__peVidSrcObs = false;
        const wrap = findGifContainer(v);
        if (isGifVideo(v, wrap)) {
          // It's a mobile GIF video – let hover / auto-play manage it; never pause it
          v.__peGifVid = true;
          const pw = wrap;
          if (pw && _gifAutoIO) { pw.__peAutoObs = false; observeGifPins(); }
        } else {
          pauseVidOnAdd(v); // real video – go ahead and pause it
        }
      });
      obs.observe(v, { attributes: true, attributeFilter: ['src'], childList: true });
      return;
    }
    v.__pePaused = true;
    v.muted = true;
    // With Stop Grid Video Autoplay, Pinterest's own switch keeps grid videos
    // from loading, and it starts the opened pin's video once without retrying,
    // so pausing it here would leave the closeup frozen on its first frame.
    if (get('stopGridVideoAutoplay')) return;
    const kill = () => {
      try { v.pause(); } catch (_) {}
    };
    kill(); setTimeout(kill, 60); setTimeout(kill, 250);
  }

  const videoPauseUnsub = subscribeSharedMutations(records => {
    records.forEach(r => r.addedNodes.forEach(function scan(n) {
      if (!n || n.nodeType !== 1) return;
      if (n.tagName === 'VIDEO') pauseVidOnAdd(n);
      n.querySelectorAll && n.querySelectorAll('video').forEach(pauseVidOnAdd);
    }));
  });
  registerObserver('videoPause', { disconnect: videoPauseUnsub }, { target: document.documentElement, persistent: true });

  let _gifHoverInited = false;
  function initGifHover() {
    if (_gifHoverInited) return;
    _gifHoverInited = true;
    document.addEventListener('mouseover', e => {
      if (!get('gifHover')) return;

      const pinWrapper = findGifContainer(e.target);
      if (!pinWrapper || pinWrapper === _gifActiveCont) return;

      // Look for a GIF image inside this pin card (incl. mobile JPEG-srcset GIF pins)
      const img = pinWrapper.querySelector(GIF_IMG_SEL)
               || (isMobileGifPin(pinWrapper) ? pinWrapper.querySelector('img') : null);
      if (!img) return;
      const gifUrl = getGifSrcFromImg(img);
      if (!gifUrl) return;

      // Stop the previous gif first
      pauseActiveGif();

      // Start the new one.
      // IMPORTANT: browsers use srcset over src, so we must clear srcset
      // before setting src to the gif URL, otherwise src change is ignored.
      _gifActiveImg     = img;
      img.__peGifOrigSrc    = img.src;
      img.__peGifOrigSrcset = img.getAttribute('srcset');
      _gifActiveCont    = pinWrapper;
      img.removeAttribute('srcset');   // prevent srcset overriding our src
      img.src = gifUrl;
    }, { passive: true });

    document.addEventListener('mouseout', e => {
      if (!get('gifHover') || !_gifActiveCont) return;
      const to = e.relatedTarget;
      // If the mouse moved to another element still inside the pin wrapper, keep playing
      if (to && _gifActiveCont.contains(to)) return;
      pauseActiveGif();
    }, { passive: true });

    // ── Touch: tap to preview GIF on mobile ──────────────────────────
    // First tap on a GIF pin starts playback; second tap (or tap elsewhere) stops it.
    // Scrolling never accidentally triggers GIF playback.
    let _gifTouchStartY = 0, _gifTouchScrolled = false;

    document.addEventListener('touchstart', e => {
      _gifTouchStartY   = e.touches[0].clientY;
      _gifTouchScrolled = false;
    }, { passive: true });

    document.addEventListener('touchmove', e => {
      if (Math.abs(e.touches[0].clientY - _gifTouchStartY) > 8) _gifTouchScrolled = true;
    }, { passive: true });

    document.addEventListener('touchend', e => {
      if (!get('gifHover') || _gifTouchScrolled) return;
      // Don't interfere when the context menu is open
      if (document.getElementById('pe-ctx-menu')) return;
      const touch = e.changedTouches[0];
      const el = document.elementFromPoint(touch.clientX, touch.clientY);
      if (!el) return;
      const pinWrapper = findGifContainer(el);
      if (!pinWrapper) { pauseActiveGif(); return; }
      const img    = pinWrapper.querySelector(GIF_IMG_SEL)
                  || (isMobileGifPin(pinWrapper) ? pinWrapper.querySelector('img') : null);
      const gifUrl = img ? getGifSrcFromImg(img) : null;
      if (!gifUrl) {
        // No img-based GIF – check for a mobile video-based GIF
        const vid   = pinWrapper.querySelector('video');
        if (vid) hydrateVideoSource(vid);
        if (!vid || !isGifVideo(vid, pinWrapper)) { pauseActiveGif(); return; }
        // Second tap on the same video GIF = stop
        if (pinWrapper === _gifActiveCont) { pauseActiveGif(); return; }
        pauseActiveGif();
        _gifActiveCont = pinWrapper;
        _gifActiveVid  = vid;
        vid.muted = true;
        vid.loop  = true;
        vid.playsInline = true;
        if (vid.readyState === 0) {
          try { vid.load(); } catch (_) {}
        }
        try { vid.play(); } catch (_) {}
        return;
      }
      // Second tap on the same GIF pin = stop
      if (pinWrapper === _gifActiveCont) { pauseActiveGif(); return; }
      pauseActiveGif();
      _gifActiveImg     = img;
      img.__peGifOrigSrc    = img.src;
      img.__peGifOrigSrcset = img.getAttribute('srcset');
      _gifActiveCont    = pinWrapper;
      img.removeAttribute('srcset');
      img.src = gifUrl;
    }, { passive: true });
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: GIF AUTO-PLAY (viewport-based)
  // ═══════════════════════════════════════════════════════════════════
  // Uses IntersectionObserver to play all GIFs currently visible on
  // screen and stop them when scrolled out of view to save CPU/memory.

  let _gifAutoIO = null;   // IntersectionObserver
  let _gifAutoUnsub = null; // shared mutation bus unsubscribe

  function startGifInView(wrapper) {
    if (!wrapper || wrapper.__peAutoPlayingWrapper) return;
    // Ensure the cap isn't permanently held by DOM nodes Pinterest has removed.
    cleanupDetachedAutoGifs();
    // ── img-based GIF (desktop + most mobile, including mobile JPEG-srcset GIFs) ──
    const img = wrapper.querySelector(GIF_IMG_SEL)
             || (isMobileGifPin(wrapper) ? wrapper.querySelector('img') : null);
    if (img && !img.__peAutoPlaying) {
      const gifUrl = getGifSrcFromImg(img);
      if (gifUrl) {
        // Limit concurrent auto-playing GIFs to keep CPU/memory usage reasonable.
        // If we're at the cap, stop the oldest still-attached wrapper to make room.
        if (_autoPlayingWrappers.size >= MAX_AUTO_PLAY_GIFS) {
          for (const old of _autoPlayingWrappers) {
            if (old && old !== wrapper && document.contains(old)) {
              stopGifInView(old, { triggerQueue: false });
              break;
            }
          }
        }
        _autoPlayingWrappers.add(wrapper);
        wrapper.__peAutoPlayingWrapper = true;
        img.__peAutoOrigSrc    = img.src;
        img.__peAutoOrigSrcset = img.getAttribute('srcset');
        img.removeAttribute('srcset');
        img.src = gifUrl;
        img.__peAutoPlaying = true;
        return;
      }
    }
    // ── video-based GIF (mobile) ──
    const vid = wrapper.querySelector('video');
    if (vid && !vid.__peAutoPlaying) {
      hydrateVideoSource(vid);
      if (isGifVideo(vid, wrapper)) {
        vid.__peAutoPlaying = true;
        vid.muted = true;
        vid.loop  = true;
        vid.playsInline = true;
        if (vid.readyState === 0) {
          try { vid.load(); } catch (_) {}
        }
        try { vid.play(); } catch (_) {}
      }
    }
  }

  function stopGifInView(wrapper, { triggerQueue = true } = {}) {
    if (!wrapper) return;
    const wasPlaying = _autoPlayingWrappers.delete(wrapper);
    wrapper.__peAutoPlayingWrapper = false;
    wrapper.querySelectorAll('img').forEach(img => {
      if (!img.__peAutoPlaying) return;
      // Don't interfere if hover is currently managing this img
      if (img === _gifActiveImg) { img.__peAutoPlaying = false; return; }
      if (img.__peAutoOrigSrcset) img.setAttribute('srcset', img.__peAutoOrigSrcset);
      if (img.__peAutoOrigSrc)    img.src = img.__peAutoOrigSrc;
      img.__peAutoPlaying = false;
    });
    // Stop video-based GIFs (mobile)
    wrapper.querySelectorAll('video').forEach(vid => {
      if (!vid.__peAutoPlaying) return;
      vid.__peAutoPlaying = false;
      if (vid === _gifActiveVid) return; // hover/tap is managing this video
      try { vid.pause(); } catch (_) {}
    });
    // After a slot frees up, start any visible GIFs that were waiting.
    if (wasPlaying && triggerQueue) startQueuedVisibleGifs();
  }

  function observeGifPin(wrapper) {
    if (!_gifAutoIO || !wrapper || wrapper.__peAutoObs) return;
    // Detect img-based GIF, video-based GIF, or mobile JPEG-srcset GIF
    const hasGifImg = !!wrapper.querySelector(GIF_IMG_SEL);
    const hasGifVid = (() => {
      const vid = wrapper.querySelector('video');
      if (!vid) return false;
      if (vid.__peGifVid) return true; // already confirmed as a GIF video
      return isGifVideo(vid, wrapper);
    })();
    const hasMobileGif = !hasGifImg && !hasGifVid && isMobileGifPin(wrapper);
    if (!hasGifImg && !hasGifVid && !hasMobileGif) return;
    wrapper.__peAutoObs = true;
    _gifAutoIO.observe(wrapper);
  }

  function observeGifPins(root = document) {
    if (!_gifAutoIO) return;
    if (root.matches && root.matches(GIF_PIN_CONTAINER_SEL)) observeGifPin(root);
    if (root.querySelectorAll) root.querySelectorAll(GIF_PIN_CONTAINER_SEL).forEach(observeGifPin);
  }

  function initGifAutoPlay() {
    if (hasObserver('gifAutoIO')) return;
    _gifAutoIO = new IntersectionObserver(entries => {
      // Skip when feature is off or tab is hidden (avoids playing on inactive tabs)
      if (!get('gifAutoPlay') || document.hidden) return;
      entries.forEach(entry => {
        const target = entry.target;
        if (entry.isIntersecting) {
          _gifVisibleWrappers.add(target);
          startGifInView(target);
        } else {
          _gifVisibleWrappers.delete(target);
          stopGifInView(target);
        }
      });
    }, { threshold: 0.1, rootMargin: '50px' });

    registerObserver('gifAutoIO', _gifAutoIO);

    observeGifPins();
    if (_gifAutoUnsub) _gifAutoUnsub();
    _gifAutoUnsub = subscribeSharedMutations(records => {
      records.forEach(r => r.addedNodes.forEach(n => {
        if (n && n.nodeType === 1) observeGifPins(n);
      }));
    });
    registerObserver('gifAutoMO', { disconnect: () => { if (_gifAutoUnsub) _gifAutoUnsub(); } }, { target: document.documentElement });
  }

  function stopGifAutoPlay() {
    if (_gifAutoIO) { _gifAutoIO.disconnect(); _gifAutoIO = null; }
    if (_gifAutoUnsub) { _gifAutoUnsub(); _gifAutoUnsub = null; }
    unregisterObserver('gifAutoIO');
    unregisterObserver('gifAutoMO');
    _autoPlayingWrappers.clear();
    _gifVisibleWrappers.clear();

    document.querySelectorAll(GIF_PIN_CONTAINER_SEL).forEach(wrapper => {
      stopGifInView(wrapper);
      wrapper.__peAutoObs = false;
    });
  }

  // Pause all auto-playing GIFs when the tab/window is hidden to save resources,
  // and resume them when the user comes back.
  document.addEventListener('visibilitychange', () => {
    if (!get('gifAutoPlay')) return;
    if (document.hidden) {
      document.querySelectorAll(GIF_PIN_CONTAINER_SEL).forEach(stopGifInView);
    } else if (_gifAutoIO) {
      // Re-start GIFs that are still in the viewport
      document.querySelectorAll(GIF_PIN_CONTAINER_SEL).forEach(wrapper => {
        if (!wrapper.__peAutoObs) return;
        const r = wrapper.getBoundingClientRect();
        if (r.top < window.innerHeight && r.bottom > 0) startGifInView(wrapper);
      });
    }
  });

  // ═══════════════════════════════════════════════════════════════════
  //  VIDEO HELPERS
  // ═══════════════════════════════════════════════════════════════════

  // A real pin video — not a GIF rendered as <video>, not our own chrome.
  function isRealVideo(v) {
    if (!v || v.tagName !== 'VIDEO') return false;
    if (v.__peGifVid) return false;
    const wrap = findGifContainer(v);
    if (isMobileGifPin(wrap)) return false;
    const badge = wrap?.querySelector('[data-test-id="PinTypeIdentifier"]');
    if (badge) {
      const t = (badge.textContent || '').trim().toLowerCase();
      if (t === 'gif' || t.includes('animated')) return false;
    }
    return true;
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: VIDEO MUTE-STATE PRESERVATION + INFINITE LOOP
  // ═══════════════════════════════════════════════════════════════════
  // Pinterest resets `muted = true` when a closeup video replays via the
  // "Watch again" button. We track the user's last explicit unmute via
  // volumechange, then restore it on play. Always on — fixes native bug.
  //
  // initInfiniteLoopVideo: opt-in setting that sets video.loop=true on
  // every real closeup video so the "Watch again" overlay never appears.

  // Desktop closeup containers PLUS the mobile/story closeup containers.
  // The mobile pin-closeup wraps the <video> in visual-content-container /
  // story-pin-video-block / [data-video-signature] (NOT the desktop
  // closeup-visual-container), so without these the loop flag was never
  // applied on mobile and Pinterest's "Watch again / Share" end-screen showed.
  const CLOSEUP_VIDEO_SELECTOR =
    '[data-test-id="closeup-visual-container"], ' +
    '[data-test-id="closeup-video-with-visibility"], ' +
    '[data-test-id="visual-content-container"], ' +
    '[data-test-id="story-pin-video-block"], ' +
    '[data-test-id="story-pin-full-bleed-slideshow-mweb"], ' +
    '[data-test-id="closeup-body-image-container"], ' +
    '[data-test-id="pin-closeup-image"], ' +
    '[data-video-signature]';

  let _loopVideoObs = null;
  const _loopVideoOriginalState = new Map();

  function setLoopVideoOriginalState(video, value) {
    if (!_loopVideoOriginalState.has(video) && _loopVideoOriginalState.size >= 200) {
      const firstKey = _loopVideoOriginalState.keys().next().value;
      _loopVideoOriginalState.delete(firstKey);
    }
    _loopVideoOriginalState.set(video, value);
  }

  function applyLoopFlagToVideo(v) {
    if (!v || v.tagName !== 'VIDEO') return;
    if (!isRealVideo(v)) return;
    if (!v.closest || !v.closest(CLOSEUP_VIDEO_SELECTOR)) return;
    if (!_loopVideoOriginalState.has(v)) setLoopVideoOriginalState(v, v.loop);
    if (v.loop) return;
    try { v.loop = true; } catch (_) {}
  }

  function applyLoopFlagToAllVideos(root) {
    const scope = root || document;
    if (!scope.querySelectorAll) return;
    scope.querySelectorAll('video').forEach(applyLoopFlagToVideo);
  }

  let _videoMuteStateInited = false;
  function trackCloseupVideoMuteState() {
    if (_videoMuteStateInited) return;
    _videoMuteStateInited = true;
    // Snapshot mute state at end. Pinterest's "Watch again" handler resets
    // `muted = true` *before* the next play event fires, so reading the
    // current value at play() time is too late — we must capture on ended.
    document.addEventListener('ended', e => {
      const v = e.target;
      if (!v || v.tagName !== 'VIDEO' || !isRealVideo(v)) return;
      v.__peWasUnmutedBeforeEnd = !v.muted;
    }, true);

    document.addEventListener('play', e => {
      const v = e.target;
      if (!v || v.tagName !== 'VIDEO' || !isRealVideo(v)) return;
      if (v.__peWasUnmutedBeforeEnd && v.muted) {
        try { v.muted = false; } catch (_) {}
      }
      v.__peWasUnmutedBeforeEnd = false;
    }, true);
  }

  // Native video.loop is the primary mechanism, but Pinterest's mobile player
  // drives playback through its own React/HLS layer and can pause at the end
  // (showing the "Watch again / Share" end-screen) instead of honoring the
  // attribute — in that case an `ended` event still fires. Force a replay so
  // the closeup video loops regardless of how Pinterest stopped it.
  let _loopEndedBound = false;

  function bindLoopEndedFallback() {
    if (_loopEndedBound) return;
    _loopEndedBound = true;
    const restart = e => {
      if (!get('infiniteLoopVideo')) return;
      const v = e.target;
      if (!v || v.tagName !== 'VIDEO') return;
      // Desktop closeups stream HLS through MediaSource, which never reaches a
      // real end: playback freezes on the last frame, `ended` never fires and
      // native `loop` does nothing. Treat the last half-second as the end.
      if (e.type !== 'ended' && !(v.duration > 1 && v.currentTime >= v.duration - 0.5)) return;
      if (e.type === 'timeupdate' && v.paused) return;
      if (!isRealVideo(v) || !v.closest || !v.closest(CLOSEUP_VIDEO_SELECTOR)) return;
      try {
        v.loop = true;
        v.currentTime = 0;
        const p = v.play();
        if (p && p.catch) p.catch(() => {});
      } catch (_) {}
    };
    // Media events do not bubble; capture-phase listeners still see them.
    ['ended', 'timeupdate', 'waiting', 'stalled'].forEach(t => document.addEventListener(t, restart, true));
  }

  function initInfiniteLoopVideo() {
    applyLoopFlagToAllVideos();
    bindLoopEndedFallback();
    if (hasObserver('loopVideo')) return;
    _loopVideoObs = new MutationObserver(records => {
      for (const r of records) {
        for (const n of r.addedNodes) {
          if (!n || n.nodeType !== 1) continue;
          if (n.tagName === 'VIDEO') applyLoopFlagToVideo(n);
          else applyLoopFlagToAllVideos(n);
        }
      }
    });
    _loopVideoObs.observe(document.documentElement, { childList: true, subtree: true });
    registerObserver('loopVideo', _loopVideoObs, { target: document.documentElement });
  }

  function stopInfiniteLoopVideo() {
    if (_loopVideoObs) { _loopVideoObs.disconnect(); _loopVideoObs = null; }
    unregisterObserver('loopVideo');
    _loopVideoOriginalState.forEach((wasLooping, v) => {
      try { v.loop = wasLooping; } catch (_) {}
    });
    _loopVideoOriginalState.clear();
  }

  function applyInfiniteLoopVideoToggle() {
    const on = !!get('infiniteLoopVideo');
    document.body && document.body.classList.toggle('pe-loop-video', on);
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: DECLUTTER  (no ads, no shopping, no blank spaces)
  // ═══════════════════════════════════════════════════════════════════
  // Collapses unwanted elements to zero size instead of display:none
  // so the masonry grid reflows cleanly with no empty slots.
  // Sets grid-auto-flow:dense on pin-list containers once per container.

  const COLLAPSE_STYLE_PROPS = [
    'height', 'width', 'margin', 'padding', 'border', 'overflow',
    'opacity', 'min-height', 'min-width',
  ];
  function captureCollapseStyle(el) {
    const style = {};
    COLLAPSE_STYLE_PROPS.forEach(prop => {
      style[prop] = {
        value: el.style.getPropertyValue(prop),
        priority: el.style.getPropertyPriority(prop),
      };
    });
    return style;
  }
  function restoreCollapseStyle(el, snapshot) {
    if (!el?.style || !snapshot) return;
    COLLAPSE_STYLE_PROPS.forEach(prop => {
      const prior = snapshot[prop] || { value: '', priority: '' };
      if (prior.value) el.style.setProperty(prop, prior.value, prior.priority);
      else el.style.removeProperty(prop);
    });
  }
  const _collapseStylesByOwner = new Map();
  const _collapseGridStylesByOwner = new Map();
  function collapseForOwner(el, owner) {
    if (!el || !owner) return;
    let snapshots = _collapseStylesByOwner.get(owner);
    if (!snapshots) {
      snapshots = new Map();
      _collapseStylesByOwner.set(owner, snapshots);
    }
    // Do not retain virtualized cards after Pinterest detaches them.
    for (const [node] of snapshots) {
      if (!node?.isConnected) snapshots.delete(node);
    }
    if (!snapshots.has(el)) {
      let baseline = null;
      for (const [otherOwner, otherSnapshots] of _collapseStylesByOwner) {
        if (otherOwner !== owner && otherSnapshots.has(el)) {
          baseline = otherSnapshots.get(el);
          break;
        }
      }
      snapshots.set(el, baseline || captureCollapseStyle(el));
    }
    const grid = el.closest?.('div[role="list"]');
    const gridSnapshotsForOwner = _collapseGridStylesByOwner.get(owner);
    if (gridSnapshotsForOwner) {
      for (const [node] of gridSnapshotsForOwner) {
        if (!node?.isConnected) gridSnapshotsForOwner.delete(node);
      }
    }
    if (grid) {
      let gridSnapshots = _collapseGridStylesByOwner.get(owner);
      if (!gridSnapshots) {
        gridSnapshots = new Map();
        _collapseGridStylesByOwner.set(owner, gridSnapshots);
      }
      if (!gridSnapshots.has(grid)) {
        let baseline = null;
        for (const [otherOwner, otherGridSnapshots] of _collapseGridStylesByOwner) {
          if (otherOwner !== owner && otherGridSnapshots.has(grid)) {
            baseline = otherGridSnapshots.get(grid);
            break;
          }
        }
        gridSnapshots.set(grid, baseline || {
          value: grid.style.getPropertyValue('grid-auto-flow'),
          priority: grid.style.getPropertyPriority('grid-auto-flow'),
          denseMarker: grid.dataset.peDense === '1',
        });
      }
    }
    collapseEl(el);
  }
  function reapplyActiveCollapseOwners(el) {
    for (const snapshots of _collapseStylesByOwner.values()) {
      if (snapshots.has(el) && el?.isConnected) collapseEl(el);
    }
  }
  function restoreCollapseOwner(owner) {
    const snapshots = _collapseStylesByOwner.get(owner);
    if (snapshots) {
      snapshots.forEach((snapshot, el) => {
        if (el?.isConnected) restoreCollapseStyle(el, snapshot);
      });
      _collapseStylesByOwner.delete(owner);
    }
    const gridSnapshots = _collapseGridStylesByOwner.get(owner);
    if (gridSnapshots) {
      gridSnapshots.forEach((snapshot, grid) => {
        if (!grid?.isConnected) return;
        if (snapshot.value) grid.style.setProperty('grid-auto-flow', snapshot.value, snapshot.priority);
        else grid.style.removeProperty('grid-auto-flow');
        if (snapshot.denseMarker) grid.dataset.peDense = '1';
        else delete grid.dataset.peDense;
      });
      _collapseGridStylesByOwner.delete(owner);
    }
    // If another active feature also collapsed the same element/grid, reapply its
    // collapse after this owner is removed instead of exposing the card.
    for (const remaining of _collapseStylesByOwner.values()) {
      for (const el of remaining.keys()) {
        if (el?.isConnected) collapseEl(el);
      }
    }
    for (const remaining of _collapseGridStylesByOwner.values()) {
      for (const grid of remaining.keys()) {
        if (grid?.isConnected) grid.style.setProperty('grid-auto-flow', 'dense', 'important');
      }
    }
  }
  function collapseEl(el) {
    if (!el) return;
    el.style.setProperty('height',     '0',       'important');
    el.style.setProperty('width',      '0',       'important');
    el.style.setProperty('margin',     '0',       'important');
    el.style.setProperty('padding',    '0',       'important');
    el.style.setProperty('border',     'none',    'important');
    el.style.setProperty('overflow',   'hidden',  'important');
    el.style.setProperty('opacity',    '0',       'important');
    el.style.setProperty('min-height', '0',       'important');
    el.style.setProperty('min-width',  '0',       'important');
    // Make the parent grid fill the gap
    const grid = el.closest('div[role="list"]');
    if (grid && !grid.dataset.peDense) {
      grid.style.setProperty('grid-auto-flow', 'dense', 'important');
      grid.dataset.peDense = '1';
    }
  }

  const SHOP_THE_LOOK_DIRECT_SELECTORS = [
    '[data-test-id="duplo-shopping-module"]',
    '[data-test-id="ShopTheLookSimilarProducts"]',
    '[data-test-id="visual-search-shopping-bar"]',
    '[data-test-id="related-products"]',
    '[data-test-id="ShopTheLookAnnotations"]',
    '[data-test-id="shopping-module"]',
  ];

  function isShopTheLookDeclutterEnabled() {
    return !!get('declutter') && !!get('declutterShopTheLook');
  }

  function isSafeShopTheLookRoot(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (el.matches?.('[data-test-id="closeup-body"], [data-test-id="closeup-body-style"], [data-test-id="closeup-lego-container"], [data-test-id="description-content-container"]')) return false;
    if (el.querySelector?.('[data-test-id="closeup-visual-container"]') && el.querySelector?.('[data-test-id="description-content-container"]')) return false;
    return true;
  }

  function textLooksLikeShopTheLook(text) {
    return /^(shop the look|shop similar|shop products|more products)\b/i.test(String(text || '').trim());
  }

  function getShopTheLookModuleRoot(el) {
    if (!el || el.nodeType !== 1) return null;
    const direct = el.closest?.(SHOP_THE_LOOK_DIRECT_SELECTORS.join(','));
    if (direct) {
      if (direct.matches('[data-test-id="shopping-module"]')) {
        return direct.closest('div[role="listitem"]') || direct.closest('[data-grid-item="true"]') || direct;
      }
      if (direct.parentElement && direct.parentElement.children.length === 1 && isSafeShopTheLookRoot(direct.parentElement)) {
        return direct.parentElement;
      }
      return direct;
    }

    const titleNode = el.matches?.('div[title="Shop the look"]') ? el : el.querySelector?.('div[title="Shop the look"]');
    if (titleNode) {
      const titleRoot = titleNode.closest('[data-test-id="duplo-shopping-module"], [data-test-id="collapsible-layout"]');
      if (titleRoot && isSafeShopTheLookRoot(titleRoot)) return titleRoot;
    }

    const headings = [
      ...(el.matches?.('h2,[data-test-id="collapsible-header"]') ? [el] : []),
      ...Array.from(el.querySelectorAll?.('h2,[data-test-id="collapsible-header"]') || []),
    ];
    const shopHeading = headings.find(node => textLooksLikeShopTheLook(node.textContent));
    if (!shopHeading) return null;

    const moduleRoot = shopHeading.closest('[data-test-id="duplo-shopping-module"]');
    if (moduleRoot && isSafeShopTheLookRoot(moduleRoot)) return moduleRoot;

    const layout = shopHeading.closest('[data-test-id="collapsible-layout"]');
    if (layout && isSafeShopTheLookRoot(layout.parentElement)) return layout.parentElement;
    if (layout && isSafeShopTheLookRoot(layout)) return layout;
    return null;
  }

  function collapseShopTheLookModule(el) {
    const root = getShopTheLookModuleRoot(el);
    if (!root || root.__peShopTheLookHidden) return false;
    root.__peShopTheLookHidden = true;
    collapseForOwner(root, 'declutter');
    return true;
  }

  function hideShopTheLookModules(root = document) {
    if (!isShopTheLookDeclutterEnabled()) return false;
    const scope = root?.nodeType === 1 ? root : document;
    let matched = false;
    if (scope.matches?.(SHOP_THE_LOOK_DIRECT_SELECTORS.join(',')) || scope.matches?.('div[title="Shop the look"], h2, [data-test-id="collapsible-header"]')) {
      matched = collapseShopTheLookModule(scope) || matched;
    }
    scope.querySelectorAll?.(`${SHOP_THE_LOOK_DIRECT_SELECTORS.join(',')}, div[title="Shop the look"]`).forEach(el => {
      matched = collapseShopTheLookModule(el) || matched;
    });
    if (scope !== document || !isMobilePinCloseupPage()) {
      scope.querySelectorAll?.('h2, [data-test-id="collapsible-header"]').forEach(el => {
        matched = collapseShopTheLookModule(el) || matched;
      });
    }
    return matched;
  }

  // True only for genuine ads (Sponsored / Partner / Promoted), used by the
  // "Ads blocked" stat — a stricter subset of isDeclutterPin.
  // Pinterest stopped labelling promoted pins in the grid (no "Sponsored"
  // title, no footer text). Organic pins use numeric IDs; promoted pins use
  // opaque tokens in their links and data-test-pin-id. The API marks these with
  // `promoter` + `pin_promotion_id` even when `is_promoted` is false.
  function hasPromotedPinId(pin) {
    const idEl = pin.querySelector('[data-test-pin-id]');
    const id = idEl
      ? idEl.getAttribute('data-test-pin-id')
      : (String(pin.querySelector('a[href^="/pin/"]')?.getAttribute('href') || '').match(/^\/pin\/([^/?#]+)/) || [])[1];
    return !!id && id.length >= 20 && !/^\d+$/.test(id);
  }

  // Creator-sponsored pins carry a plain-text "Paid partnership" label (no
  // attribute to hook in CSS) and a normal numeric pin id. Match the label
  // element exactly so a title that mentions the phrase is not caught.
  function hasPaidPartnershipLabel(pin) {
    if (!/paid partnership/i.test(pin.textContent || '')) return false;
    for (const el of pin.querySelectorAll('span, div')) {
      if (el.childElementCount === 0 && /^\s*paid partnership\s*$/i.test(el.textContent || '')) return true;
    }
    return false;
  }

  function isSponsoredPin(pin) {
    if (hasPromotedPinId(pin) || hasPaidPartnershipLabel(pin)) return true;
    if (pin.querySelector('div[title="Sponsored"]')) return true;
    if (pin.querySelector('div[title="Partner Content"], div[title="Sponsored Content"], div[title="Promoted"]')) return true;
    const typeId = pin.querySelector('[data-test-id="PinTypeIdentifier"]');
    if (typeId && /partner content|sponsored content|promoted|sponsored/i.test(typeId.textContent || '')) return true;
    return false;
  }

  function isDeclutterPin(pin) {
    // Sponsored
    if (hasPromotedPinId(pin) || hasPaidPartnershipLabel(pin)) return true;
    if (pin.querySelector('div[title="Sponsored"]')) return true;
    // Partner / Sponsored Content pin-type labels
    if (pin.querySelector('div[title="Partner Content"], div[title="Sponsored Content"]')) return true;
    const typeId = pin.querySelector('[data-test-id="PinTypeIdentifier"]');
    if (typeId && /partner content|sponsored content/i.test(typeId.textContent || '')) return true;
    // Shoppable Pin indicator
    if (pin.querySelector('[aria-label="Shoppable Pin indicator"]')) return true;
    // Shopping cards / "Shop" headings
    const h2 = pin.querySelector('h2#comments-heading');
    if (h2 && h2.textContent.trim().toLowerCase().startsWith('shop')) return true;
    for (const heading of pin.querySelectorAll('h2')) {
      if ((heading.textContent || '').trim().toLowerCase().startsWith('shop')) return true;
    }
    const aLink = pin.querySelector('a');
    if (aLink && (aLink.getAttribute('aria-label') || '').toLowerCase().startsWith('shop')) return true;
    // Featured boards / window shopping promos
    const text = pin.textContent.trim().toLowerCase();
    if (text.startsWith('explore featured boards')) return true;
    if (text.startsWith('still window shopping'))  return true;
    // Quiz posts
    if (/\bquiz\b/i.test(pin.textContent)) return true;
    // Deleted / unavailable pins
    if (pin.querySelector('[data-test-id="unavailable-pin"]')) return true;
    // Product cards with price tags (individual Shop the look items)
    if (pin.querySelector('[data-test-id="product-price-text"]')) return true;
    if (pin.querySelector('[data-test-id="pincard-product-with-link"]')) return true;
    if (pin.querySelector('div[title="Shop the look"]')) return true;
    return false;
  }

  function collapseDeclutterPin(pin) {
    if (!pin || pin.__peDecluttered) return false;
    if (isOpenCloseupItem(pin) || !isDeclutterPin(pin)) return false;
    pin.__peDecluttered = true;
    if (isSponsoredPin(pin)) bumpStat('statShowAdsBlocked', 'statCountAdsBlocked');
    collapseForOwner(pin, 'declutter');
    return true;
  }

  function scanDeclutterNode(node) {
    if (!node || node.nodeType !== 1) return false;
    let matched = false;
    matched = hideShopTheLookModules(node) || matched;
    const closestPin = node.closest?.('div[role="listitem"]');
    if (closestPin) matched = collapseDeclutterPin(closestPin) || matched;
    if (node.matches?.('div[role="listitem"]')) matched = collapseDeclutterPin(node) || matched;
    node.querySelectorAll?.('div[role="listitem"]').forEach(pin => {
      matched = collapseDeclutterPin(pin) || matched;
    });
    return matched;
  }

  // List items a batch of mutation records added or changed. Grid filters
  // check these in the observer callback, which runs before the browser
  // paints, so a matching card is never shown; their debounced full pass is
  // only the safety net.
  function touchedPins(records) {
    const pins = new Set();
    for (const record of records) {
      if (record.type === 'attributes') {
        const pin = record.target.closest?.('div[role="listitem"]');
        if (pin) pins.add(pin);
        continue;
      }
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        const pin = node.closest('div[role="listitem"]');
        if (pin) pins.add(pin);
        else node.querySelectorAll('div[role="listitem"]').forEach(p => pins.add(p));
      }
    }
    return pins;
  }

  function scanDeclutterMutationRecords(records) {
    let matched = false;
    records.forEach(record => {
      if (record.type === 'attributes') {
        matched = hideShopTheLookModules(record.target) || matched;
        matched = collapseDeclutterPin(record.target.closest?.('div[role="listitem"]')) || matched;
        return;
      }
      record.addedNodes.forEach(node => {
        matched = scanDeclutterNode(node) || matched;
      });
    });
    return matched;
  }

  function filterPins(container) {
    if (!get('declutter')) return;
    hideShopTheLookModules(container);
    container.querySelectorAll('div[role="listitem"]').forEach(pin => {
      collapseDeclutterPin(pin);
    });
  }

  function getDirectChildOf(parent, node) {
    let current = node;
    while (current && current.parentElement !== parent) current = current.parentElement;
    return current || null;
  }

  function removeDeclutterOneoffs() {
    if (!get('declutter')) return;
    hideShopTheLookModules(document);
    if (isMobilePinCloseupPage()) return;
    // Shop tab on board tools bar
    document.querySelectorAll('[data-test-id="board-tools"] [data-test-id="Shop"]')
      .forEach(el => collapseForOwner(el.closest('div'), 'declutter'));
    // Shop-by / sf-header banners
    document.querySelectorAll('[data-test-id="sf-header-heading"]').forEach(el => {
      collapseForOwner(el.closest('div[role="listitem"]') || el.parentElement, 'declutter');
    });
    // Download upsell popover
    document.querySelectorAll('[data-test-id="post-download-upsell-popover"]')
      .forEach(el => collapseForOwner(el, 'declutter'));
    // Ad blocker modal
    document.querySelectorAll('div[aria-label="Ad blocker modal"]').forEach(el => {
      collapseForOwner(el, 'declutter');
      if (document.body.style.overflow === 'hidden') document.body.style.overflow = '';
    });
    // Explore-tab notification badge
    const todayTab = document.querySelector('a[data-test-id="today-tab"]');
    if (todayTab) {
      const iconWrap = todayTab.closest('div');
      const sidebarItem = iconWrap?.parentElement?.parentElement;
      const badge = sidebarItem?.parentElement?.querySelector('.MIw[style*="pointer-events: none"]');
      if (badge) collapseForOwner(badge, 'declutter');
    }
    // Pin card notification badges (the floating status dot on pins)
    document.querySelectorAll('[aria-label="Notifications"][role="status"]').forEach(el => {
      collapseForOwner(el.parentElement || el, 'declutter');
    });
    // Shopping spotlight carousel section
    document.querySelectorAll('[data-test-id="carousel-bubble-wrapper-shopping_spotlight"]').forEach(el => {
      collapseForOwner(el.closest('div[role="listitem"]') || el.parentElement?.parentElement?.parentElement || el.parentElement || el, 'declutter');
    });
    // Shop the look sections that Pinterest renders outside normal pin cards
    document.querySelectorAll('div[title="Shop the look"]').forEach(el => {
      if (collapseShopTheLookModule(el)) return;
      const buttonWrapper = el.closest('[role="button"]');
      collapseForOwner(buttonWrapper?.parentElement || el.closest('div[role="listitem"]') || el.parentElement || el, 'declutter');
    });
    // Board/search product banners
    document.querySelectorAll('h2').forEach(el => {
      const text = (el.textContent || '').trim().toLowerCase();
      if (!text.startsWith('more products') && !text.startsWith('shop products')) return;
      const baseGrid = el.closest('[data-test-id="base-board-pin-grid"]');
      collapseForOwner(
        (baseGrid && getDirectChildOf(baseGrid, el)) ||
        el.closest('div[role="listitem"]') ||
        el.closest('[data-grid-item="true"]') ||
        el.parentElement ||
        el,
        'declutter'
      );
    });
    // Curated spotlight section (search page immersive header carousel)
    document.querySelectorAll('[data-test-id="search-story-suggestions-container"]:has([data-test-id="search-suggestion-curated-board-bubble"])').forEach(el => {
      collapseForOwner(el, 'declutter');
    });
    // Shop similar / Shop the look sections on pin closeup
    document.querySelectorAll(
      '[data-test-id="ShopTheLookSimilarProducts"],' +
      '[data-test-id="visual-search-shopping-bar"],' +
      '[data-test-id="related-products"],' +
      '[data-test-id="ShopTheLookAnnotations"]'
    ).forEach(el => {
      if (collapseShopTheLookModule(el)) return;
      collapseForOwner(el.closest('div[role="listitem"]') || el.parentElement || el, 'declutter');
    });
    // Shop the look carousel grid items (full-width shopping module in feed)
    document.querySelectorAll('[data-test-id="shopping-module"]').forEach(el => {
      if (collapseShopTheLookModule(el)) return;
      collapseForOwner(el.closest('div[role="listitem"]') || el.closest('[data-grid-item="true"]') || el.parentElement || el, 'declutter');
    });
  }

  let _declutterListUnsub = null;
  let _declutterListCounter = 0;
  const _declutterListObservers = new Map();
  const _declutterListDebounces = new Map();
  function stopDeclutter() {
    if (_declutterListUnsub) {
      _declutterListUnsub();
      _declutterListUnsub = null;
    }
    _declutterListObservers.forEach((obs, listEl) => {
      _declutterListDebounces.get(listEl)?.cancel?.();
      try { obs.disconnect(); } catch (_) {}
      if (listEl) {
        if (listEl.__peDeclutterObserverName) unregisterObserver(listEl.__peDeclutterObserverName);
        delete listEl.__peDeclutterObs;
        delete listEl.__peDeclutterObserverName;
      }
    });
    _declutterListObservers.clear();
    _declutterListDebounces.clear();
    const snapshots = _collapseStylesByOwner.get('declutter');
    snapshots?.forEach((_, el) => {
      delete el.__peShopTheLookHidden;
      delete el.__peDecluttered;
    });
    restoreCollapseOwner('declutter');
    _collapseStylesByOwner.delete('declutter');
    _collapseGridStylesByOwner.delete('declutter');
    unregisterObserver('declutter');
  }

  function initDeclutter() {
    if (!get('declutter')) return;
    if (_declutterListUnsub) return;

    // Observe the pin grid list(s) for new list items
    function attachListObserver(listEl) {
      for (const [oldList, oldObs] of _declutterListObservers) {
        if (!oldList.isConnected) {
          _declutterListDebounces.get(oldList)?.cancel?.();
          try { oldObs.disconnect(); } catch (_) {}
          if (oldList.__peDeclutterObserverName) unregisterObserver(oldList.__peDeclutterObserverName);
          _declutterListObservers.delete(oldList);
          _declutterListDebounces.delete(oldList);
        }
      }
      if (listEl.__peDeclutterObs) return;
      listEl.__peDeclutterObs = true;
      filterPins(listEl);
      const onMutate = debounce(() => filterPins(listEl), IS_MOBILE ? 350 : 200, 600);
      const listObs = new MutationObserver(records => {
        if (hasOnlyPowerMenuMutations(records)) return;
        const matched = scanDeclutterMutationRecords(records);
        if (matched) return;
        onMutate();
      });
      listObs.observe(listEl, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['title', 'aria-label', 'data-test-id', 'data-test-pin-id'],
      });
      const listName = 'declutter-list-' + (++_declutterListCounter);
      listEl.__peDeclutterObserverName = listName;
      registerObserver(listName, listObs, { target: listEl });
      _declutterListObservers.set(listEl, listObs);
      _declutterListDebounces.set(listEl, onMutate);
    }

    // Attach to any already-present lists, then subscribe to the shared
    // discovery observer for new lists added by SPA navigation or lazy load.
    document.querySelectorAll('div[role="list"]').forEach(attachListObserver);
    removeDeclutterOneoffs();

    _declutterListUnsub = onPinListsFound(lists => {
      lists.forEach(attachListObserver);
      removeDeclutterOneoffs();
    }, { name: 'declutter' });
    registerObserver('declutter', { disconnect: () => {} }, { target: document.documentElement });
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: REMOVE VIDEOS (collapse to avoid blank spaces)
  // ═══════════════════════════════════════════════════════════════════
  // Detects video pins via their duration label (PinTypeIdentifier)
  // and collapses them using the same technique as Declutter to
  // avoid blank spaces in the grid.

  function isVideoPin(pin) {
    // PinTypeIdentifier badge appears on both GIFs and videos — check its text
    const badge = pin.querySelector('[data-test-id="PinTypeIdentifier"]');
    if (badge) {
      const t = badge.textContent.trim().toLowerCase();
      if (t === 'gif' || t.includes('animated')) return false; // it's a GIF, not a video
      if (t === 'video' || t.includes('watch')) return true;
      // Current grid badge is just the duration, e.g. "0:08" or "1:02:15".
      if (/^\d{1,2}(?::\d{2}){1,2}$/.test(t)) return true;
    }
    if (pin.querySelector('[data-test-id^="pincard-video"]')) return true;
    // <video> elements: GIFs use i.pinimg.com, real videos use v1.pinimg.com
    const vid = pin.querySelector('video');
    if (vid) {
      const src = vid.src
        || (vid.querySelector('source') && vid.querySelector('source').src)
        || '';
      if (/v\d*\.pinimg\.com/i.test(src)) return true;  // Pinterest-hosted video
      if (/i\.pinimg\.com/i.test(src)) return false; // GIF rendered as video
      // Unknown CDN (e.g. YouTube embed inside an iframe) — treat as video
      if (src) return true;
    }
    // Explicit video-only indicators
    if (pin.querySelector('[data-test-id="video-pin-indicator"], [data-test-id="PinVideoIdentifier"]')) return true;
    return false;
  }

  const _removedVideoPins = new WeakMap();
  function hideRemovedVideoPin(pin) {
    if (!_removedVideoPins.has(pin)) {
      _removedVideoPins.set(pin, {
        display: pin.style.display,
        visibility: pin.style.visibility,
        height: pin.style.height,
        width: pin.style.width,
        margin: pin.style.margin,
        padding: pin.style.padding,
        border: pin.style.border,
        overflow: pin.style.overflow,
        opacity: pin.style.opacity,
        minHeight: pin.style.minHeight,
        minWidth: pin.style.minWidth,
        collapse: captureCollapseStyle(pin),
      });
    }
    pin.__peVideoRemoved = true;
    collapseForOwner(pin, 'removeVideos');
  }
  function restoreRemovedVideoPins() {
    document.querySelectorAll('div[role="listitem"]').forEach(pin => {
      const style = _removedVideoPins.get(pin);
      if (!style) return;
      restoreCollapseStyle(pin, style.collapse);
      reapplyActiveCollapseOwners(pin);
      delete pin.__peVideoRemoved;
      _removedVideoPins.delete(pin);
    });
  }
  function filterVideoPins(container) {
    if (!get('removeVideos')) return;
    container.querySelectorAll('div[role="listitem"]').forEach(pin => {
      if (!pin.__peVideoRemoved && !isOpenCloseupItem(pin) && isVideoPin(pin)) hideRemovedVideoPin(pin);
    });
  }

  let _removeVideosObs = null;
  const _removeVideosListObservers = new Map();
  const _removeVideosListDebounces = new Map();

  let _removeVideosListUnsub = null;

  function stopRemoveVideos() {
    document.documentElement.classList.remove('pe-remove-videos-enabled');
    if (_removeVideosListUnsub) {
      _removeVideosListUnsub();
      _removeVideosListUnsub = null;
    }
    _removeVideosListObservers.forEach((obs, listEl) => {
      _removeVideosListDebounces.get(listEl)?.cancel?.();
      try { obs.disconnect(); } catch (_) {}
      if (listEl) delete listEl.__peVideoObs;
    });
    _removeVideosListObservers.clear();
    _removeVideosListDebounces.clear();
    restoreRemovedVideoPins();
    restoreCollapseOwner('removeVideos');
    unregisterObserver('removeVideos');
  }

  function initRemoveVideos() {
    document.documentElement.classList.toggle('pe-remove-videos-enabled', !!get('removeVideos'));
    if (!get('removeVideos') || _removeVideosListUnsub) return;

    function attachListObserver(listEl) {
      for (const [oldList, oldObs] of _removeVideosListObservers) {
        if (!oldList.isConnected) {
          _removeVideosListDebounces.get(oldList)?.cancel?.();
          try { oldObs.disconnect(); } catch (_) {}
          _removeVideosListObservers.delete(oldList);
          _removeVideosListDebounces.delete(oldList);
        }
      }
      if (listEl.__peVideoObs) return;
      listEl.__peVideoObs = true;
      filterVideoPins(listEl);
      const onMutate = debounce(() => filterVideoPins(listEl), IS_MOBILE ? 350 : 200, 600);
      const obs = new MutationObserver(records => {
        if (hasOnlyPowerMenuMutations(records)) return;
        touchedPins(records).forEach(pin => {
          if (pin.isConnected && !pin.__peVideoRemoved && !isOpenCloseupItem(pin) && isVideoPin(pin)) hideRemovedVideoPin(pin);
        });
        onMutate();
      });
      obs.observe(listEl, { childList: true, subtree: true });
      _removeVideosListObservers.set(listEl, obs);
      _removeVideosListDebounces.set(listEl, onMutate);
    }

    document.querySelectorAll('div[role="list"]').forEach(attachListObserver);

    _removeVideosListUnsub = onPinListsFound(lists => {
      lists.forEach(attachListObserver);
    }, { name: 'removeVideos' });
    registerObserver('removeVideos', { disconnect: () => {} }, { target: document.documentElement });
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: HIDE SHOP POSTS (TeePublic, Redbubble, AliExpress, etc.)
  // ═══════════════════════════════════════════════════════════════════
  const SHOP_DOMAINS = [
    'teepublic.com', 'redbubble.com',
    'aliexpress.com', 'aliexpress.us', 'aliexpress.ru',
    'amazon.com', 'amazon.co.uk', 'amazon.ca', 'amazon.com.au', 'amazon.de',
    'etsy.com',
    'ebay.com', 'ebay.co.uk', 'ebay.ca', 'ebay.com.au',
  ];

  function isShopPost(pin) {
    const links = pin.querySelectorAll('a[href]');
    for (const a of links) {
      const href = (a.href || '').toLowerCase();
      if (SHOP_DOMAINS.some(d => href.includes(d))) return true;
    }
    const text = (pin.textContent || '').toLowerCase();
    return ['teepublic', 'redbubble', 'aliexpress', 'amazon', 'etsy', 'ebay'].some(name => text.includes(name));
  }

  const _hiddenShopPosts = new Map();
  const _hideShopPostListObservers = new Map();
  const _hideShopPostListDebounces = new Map();
  let _hideShopPostsObs = null;
  let _hideShopPostsListCounter = 0;
  const MAX_HIDDEN_POSTS_CACHE = 2000;

  function pruneHiddenPostsCache(map, max = MAX_HIDDEN_POSTS_CACHE) {
    if (map.size <= max) return;
    let removed = 0;
    for (const [pin] of map) {
      if (!pin || !pin.isConnected) {
        map.delete(pin);
        if (++removed >= Math.max(1, Math.floor(max * 0.1))) break;
      }
    }
  }

  function hideShopPin(pin) {
    if (pin.__peShopHidden) return;
    pruneHiddenPostsCache(_hiddenShopPosts);
    pin.__peShopHidden = true;
    _hiddenShopPosts.set(pin, {
      display: pin.style.display,
      visibility: pin.style.visibility,
      height: pin.style.height,
      minHeight: pin.style.minHeight,
      overflow: pin.style.overflow,
      collapse: captureCollapseStyle(pin),
    });
    collapseForOwner(pin, 'shopPosts');
  }

  function restoreShopPosts() {
    _hiddenShopPosts.forEach((style, pin) => {
      if (!pin || !pin.style) return;
      pin.style.display = style.display;
      pin.style.visibility = style.visibility;
      pin.style.height = style.height;
      pin.style.minHeight = style.minHeight;
      restoreCollapseStyle(pin, style.collapse);
      reapplyActiveCollapseOwners(pin);
      delete pin.__peShopHidden;
    });
    _hiddenShopPosts.clear();
    restoreCollapseOwner('shopPosts');
  }

  function filterShopPosts(container) {
    if (!get('hideShopPosts') || !get('declutter')) return;
    container.querySelectorAll('div[role="listitem"]').forEach(pin => {
      if (!isOpenCloseupItem(pin) && isShopPost(pin)) hideShopPin(pin);
    });
  }

  function attachShopPostListObserver(listEl) {
    for (const [oldList, oldObs] of _hideShopPostListObservers) {
      if (!oldList.isConnected) {
        _hideShopPostListDebounces.get(oldList)?.cancel?.();
        try { oldObs.disconnect(); } catch (_) {}
        if (oldList.__peShopObserverName) unregisterObserver(oldList.__peShopObserverName);
        _hideShopPostListObservers.delete(oldList);
        _hideShopPostListDebounces.delete(oldList);
      }
    }
    if (_hideShopPostListObservers.has(listEl)) return;
    filterShopPosts(listEl);
    const onMutate = debounce(() => filterShopPosts(listEl), IS_MOBILE ? 200 : 150, 600);
    const obs = new MutationObserver(records => {
      if (hasOnlyPowerMenuMutations(records)) return;
      if (get('hideShopPosts') && get('declutter')) {
        touchedPins(records).forEach(pin => {
          if (pin.isConnected && !isOpenCloseupItem(pin) && isShopPost(pin)) hideShopPin(pin);
        });
      }
      onMutate();
    });
    obs.observe(listEl, { childList: true, subtree: true });
    const listName = 'hideshopposts-list-' + (++_hideShopPostsListCounter);
    listEl.__peShopObserverName = listName;
    registerObserver(listName, obs, { target: listEl });
    _hideShopPostListObservers.set(listEl, obs);
    _hideShopPostListDebounces.set(listEl, onMutate);
  }

  let _hideShopPostsListUnsub = null;

  function stopHideShopPosts({ restore = true } = {}) {
    if (_hideShopPostsListUnsub) { _hideShopPostsListUnsub(); _hideShopPostsListUnsub = null; }
    if (_hideShopPostsObs) { _hideShopPostsObs.disconnect(); _hideShopPostsObs = null; unregisterObserver('hideShopPosts'); }
    _hideShopPostListObservers.forEach((obs, listEl) => {
      _hideShopPostListDebounces.get(listEl)?.cancel?.();
      obs.disconnect();
      if (listEl) {
        if (listEl.__peShopObserverName) unregisterObserver(listEl.__peShopObserverName);
        delete listEl.__peShopObserverName;
      }
    });
    _hideShopPostListObservers.clear();
    _hideShopPostListDebounces.clear();
    if (restore) restoreShopPosts();
    else {
      _hiddenShopPosts.clear();
      restoreCollapseOwner('shopPosts');
    }
    unregisterObserver('hideShopPosts');
  }

  function initHideShopPosts() {
    if (!get('hideShopPosts') || !get('declutter')) return;
    if (_hideShopPostsListUnsub) return;

    document.querySelectorAll('div[role="list"]').forEach(attachShopPostListObserver);

    _hideShopPostsListUnsub = onPinListsFound(lists => {
      lists.forEach(attachShopPostListObserver);
    }, { name: 'hideShopPosts' });
    registerObserver('hideShopPosts', { disconnect: () => {} }, { target: document.documentElement });
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: CONTENT FILTER  (hide AI pins + custom title-keyword blocklist)
  // ═══════════════════════════════════════════════════════════════════
  // A userscript cannot inspect image pixels, so AI detection is heuristic:
  // Pinterest's own AI-disclosure labels (where present in the DOM) plus
  // keyword/hashtag/alt-text matching. Higher aggressiveness = broader
  // matching = more false positives. The same scan engine also powers a
  // user-defined keyword blocklist that hides any pin whose title / Pinterest
  // auto-generated description contains one of the listed words.

  const AI_OPTIONS = [
    { value: 'conservative', label: 'Conservative (labels + explicit tags)' },
    { value: 'balanced',     label: 'Balanced (+ common AI tools/terms)' },
    { value: 'aggressive',   label: 'Aggressive (+ loose signals, more false positives)' },
  ];

  // Substring phrases — specific enough to match directly.
  const AI_PHRASES_CONSERVATIVE = [
    '#aigenerated', 'ai generated', 'ai-generated', 'aigenerated',
    'generative ai', 'genai', 'made with ai', 'created with ai',
    'created using ai', 'ai created', 'generated with ai', 'generated by ai',
  ];
  const AI_PHRASES_BALANCED = [
    'midjourney', 'dall-e', 'dall·e', 'dalle', 'stable diffusion',
    'ai art', 'ai-art', 'aiart', 'ai image', 'ai images', 'ai artwork',
    'ai generated art', 'ai illustration', 'adobe firefly', 'nightcafe',
    'leonardo ai', 'leonardo.ai', 'ai model', 'text to image', 'text-to-image',
    'sora ai', 'flux ai', 'comfyui', 'automatic1111', 'gpt image',
    'ai video', 'ai videos', 'ai animation', 'kling ai', 'veo 3', 'veo3',
  ];
  // Aggressive-only loose signals (word-boundary regex to limit false hits).
  const AI_REGEX_AGGRESSIVE = [
    /\bai\b/, /#ai\b/, /\ba\.i\.\b/, /\bprompt:/, /\bai prompt\b/, /\bai tool\b/,
  ];

  function getAiKeywordSets() {
    const level = get('aiContentAggressiveness');
    const phrases = [...AI_PHRASES_CONSERVATIVE];
    if (level === 'balanced' || level === 'aggressive') phrases.push(...AI_PHRASES_BALANCED);
    String(get('aiContentKeywords') || '')
      .split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
      .forEach(kw => phrases.push(kw));
    const regexes = level === 'aggressive' ? AI_REGEX_AGGRESSIVE : [];
    return { phrases, regexes };
  }

  // Pinterest's own AI-disclosure label (strongest signal, used at every tier).
  function findAiDisclosureLabel(pin) {
    if (pin.querySelector(
      '[data-test-id*="gen-ai" i],[data-test-id*="genai" i],' +
      '[data-test-id*="ai-label" i],[data-test-id*="ai-disclosure" i],' +
      '[data-test-id*="generative-ai" i],[data-test-id*="ai-generated-label" i],' +
      '[data-test-id*="ai-modified-label" i]'
    )) return true;
    const labelRe = /\b(ai[\s-]?generated|generative ai|made with ai|created with ai|ai[\s-]?modified)\b/i;
    for (const el of pin.querySelectorAll('[aria-label],[title]')) {
      if (labelRe.test(el.getAttribute('aria-label') || '') || labelRe.test(el.getAttribute('title') || '')) {
        return true;
      }
    }
    return false;
  }

  // Pinterest auto-names many pins (image alt / link aria-label) with a short
  // machine description of the media even when the user set no title — e.g.
  // "a picture of a cake with a blue background". We harvest those so keyword
  // matching works on title-less pins too.
  function getPinTitleText(pin) {
    const parts = [];
    // Scope to pin-page links only — board/profile/avatar links also carry
    // aria-label/alt text (board names, usernames) that would trigger aggressive
    // mode on pins that have nothing to do with AI.
    pin.querySelectorAll('a[href*="/pin/"][aria-label]').forEach(a => {
      parts.push((a.getAttribute('aria-label') || '').replace(/\s*pin page\s*$/i, ''));
    });
    pin.querySelectorAll('img[alt]').forEach(img => {
      // Comment avatars / user images inside comment sections can have alt text
      // that matches AI keywords or the title blocklist, which would collapse the
      // whole closeup post when comments open.
      if (img.closest('[data-test-id*="comment"], [data-test-id="closeup-comments"], [data-test-id="comment-list"], [data-test-id="comment-feed"], #canonical-card, [data-test-id="comment-editor-container"]')) return;
      parts.push(img.getAttribute('alt') || '');
    });
    return parts.join(' \n ').toLowerCase();
  }

  function collectAiText(pin) {
    // Use only attribute-based text (alt, aria-label, title) so comments written
    // by other users never contribute to AI detection and cause false positives.
    return getPinTitleText(pin);
  }

  function isAiPin(pin) {
    if (!pin || pin.nodeType !== 1) return false;
    if (findAiDisclosureLabel(pin)) return true;
    const { phrases, regexes } = getAiKeywordSets();
    if (!phrases.length && !regexes.length) return false;
    const text = collectAiText(pin);
    if (!text) return false;
    if (phrases.some(p => text.includes(p))) return true;
    if (regexes.some(r => r.test(text))) return true;
    return false;
  }

  // User-defined title/keyword blocklist (independent of the AI filter).
  function getTitleBlockWords() {
    if (!get('titleBlockEnabled')) return [];
    return String(get('titleBlockKeywords') || '')
      .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  }

  function matchesTitleBlock(pin) {
    const words = getTitleBlockWords();
    if (!words.length) return false;
    const text = getPinTitleText(pin);
    if (!text) return false;
    return words.some(w => text.includes(w));
  }

  function isContentFilterActive() {
    return !!get('hideAiContent') ||
      getTitleBlockWords().length > 0 ||
      !!get('hideByPinIdEnabled') ||
      !!get('hideSeenPins');
  }

  // Pinterest's own "Less AI" search filter: a pill on some search pages that
  // adds filter_genai=true. Page loads are redirected at document-start (see
  // redirectSearchToLessAi). Searches made inside the app click the pill once
  // if Pinterest shows it for that query; without the pill nothing happens.
  // A query the user switches back off is left alone.
  let _lessAiTimer = null;
  let _lessAiLastHref = '';
  const _lessAiHandled = new Set();

  function applySearchLessAi() {
    if (!get('searchLessAi') || !/^\/search\//.test(location.pathname)) return;
    const url = new URL(location.href);
    const q = url.searchParams.get('q');
    if (!q || url.searchParams.get('filter_genai') === 'true') return;
    const key = url.pathname + '|' + q;
    if (_lessAiHandled.has(key)) return;
    _lessAiHandled.add(key);
    let tries = 0;
    (function tryPill() {
      // Done, or the user moved on to another page/query.
      const now = new URL(location.href);
      if (now.searchParams.get('filter_genai') === 'true') return;
      if (now.pathname !== url.pathname || now.searchParams.get('q') !== q) return;
      const pill = [...document.querySelectorAll('[data-test-id="one-bar-pill"]')]
        .find(p => /^less ai$/i.test((p.textContent || '').trim()));
      if (pill && pill.getAttribute('aria-pressed') !== 'true') pill.click();
      if (++tries < 8) setTimeout(tryPill, 500);
    })();
  }

  // Polls location.href (a string compare) because a new search keeps the
  // same pathname, which the SPA watcher ignores. Runs only while enabled.
  function initSearchLessAi() {
    if (_lessAiTimer) { clearInterval(_lessAiTimer); _lessAiTimer = null; }
    if (!get('searchLessAi')) return;
    _lessAiLastHref = location.href;
    applySearchLessAi();
    _lessAiTimer = setInterval(() => {
      if (location.href === _lessAiLastHref) return;
      _lessAiLastHref = location.href;
      applySearchLessAi();
    }, 700);
  }

  // Persist opened pin IDs across React re-renders. React replaces feed card
  // DOM elements when the URL changes (closeup opens/closes), so a per-element
  // flag alone doesn't survive. Storing the numeric pin ID in a capped Map means a
  // freshly-rendered card for the same pin is still protected.
  const MAX_OPENED_PINS = 5000;
  const SEEN_PIN_IDS_KEY = 'pe_seen_pin_ids';
  const _openedPinIds = new Map();
  let _openedPinIdsLoaded = false;
  let _pinClickTrackerAdded = false;

  function loadOpenedPinIds() {
    if (_openedPinIdsLoaded) return;
    _openedPinIdsLoaded = true;
    try {
      const arr = JSON.parse(storageRead(SEEN_PIN_IDS_KEY) || '[]');
      if (!Array.isArray(arr)) return;
      for (const raw of arr) {
        const id = raw == null ? '' : String(raw);
        if (!id) continue;
        if (_openedPinIds.size >= MAX_OPENED_PINS) break;
        _openedPinIds.set(id, true);
      }
    } catch (_) {}
  }

  function persistOpenedPinIdsNow() {
    if (!get('hideSeenPins')) return;
    try {
      storageWrite(SEEN_PIN_IDS_KEY, JSON.stringify([..._openedPinIds.keys()]));
    } catch (_) {}
  }
  const persistOpenedPinIds = debounce(persistOpenedPinIdsNow, 400);

  function rememberOpenedPinId(id) {
    loadOpenedPinIds();
    if (!id || _openedPinIds.has(id)) return;
    if (_openedPinIds.size >= MAX_OPENED_PINS) {
      _openedPinIds.delete(_openedPinIds.keys().next().value);
    }
    _openedPinIds.set(id, true);
    persistOpenedPinIds();
  }

  const CLOSEUP_ROOT_SELECTORS = [
    '[data-test-id="pin-closeup-image"]',
    '[data-test-id="closeup-body-image-container"]',
    '[data-test-id="visual-content-container"]',
    '[data-test-id="story-pin-closeup"]',
    '[data-test-id="closeup-image"]',
    '[data-test-id="pin-closeup"]',
    '#canonical-card',
  ].join(', ');

  function isInsideCloseupRoot(el) {
    if (!el || !el.closest) return false;
    return !!el.closest(CLOSEUP_ROOT_SELECTORS);
  }

  // The open pin's closeup is now itself a masonry list item, so grid filters
  // walking div[role="listitem"] reach it. True for that item (or anything in
  // it), so filters never hide the pin the user is looking at.
  const CLOSEUP_ITEM_MARKERS = '[data-test-id="closeup-body"], [data-test-id="closeup-media-container"], [data-test-id="closeup-layout"]';
  function isOpenCloseupItem(pin) {
    if (!pin || !pin.querySelector) return false;
    return isInsideCloseupRoot(pin) || !!pin.querySelector(CLOSEUP_ITEM_MARKERS);
  }

  function protectCurrentCloseupPinId() {
    const m = location.pathname.match(/\/pin\/(\d+)/);
    if (m) rememberOpenedPinId(m[1]);
  }

  function ensurePinClickTracker() {
    if (_pinClickTrackerAdded) return;
    _pinClickTrackerAdded = true;
    document.addEventListener('click', e => {
      const link = e.target.closest('a[href*="/pin/"]');
      if (!link) return;
      const m = (link.getAttribute('href') || '').match(/\/pin\/(\d+)/);
      if (m) rememberOpenedPinId(m[1]);
      const listitem = link.closest('div[role="listitem"]');
      if (listitem) listitem.__peUserOpened = true;
    }, true);
    // Direct navigation to a pin URL should also protect that pin.
    protectCurrentCloseupPinId();
    window.addEventListener('popstate', protectCurrentCloseupPinId);
  }

  function getPinIdFromCard(pin) {
    const a = pin.querySelector('a[href*="/pin/"]');
    if (!a) return null;
    const m = (a.getAttribute('href') || '').match(/\/pin\/(\d+)/);
    return m ? m[1] : null;
  }

  function getCurrentCloseupPinId() {
    const m = location.pathname.match(/\/pin\/(\d+)/);
    return m ? m[1] : null;
  }

  function shouldHideForFilter(pin, currentCloseupId) {
    loadOpenedPinIds();
    if (pin.__peUserOpened) return false;
    const id = getPinIdFromCard(pin);
    // Protect opened pins from AI/title filters unless the user explicitly
    // enabled Hide Seen Pins. Never hide the currently-open closeup pin.
    if (id && _openedPinIds.has(id) && !get('hideSeenPins')) return false;
    // Never hide the main closeup pin on a /pin/ page. Comments and related
    // content rendered inside/near that container should not collapse the post
    // the user explicitly opened.
    if (/\/pin\/\d+/.test(location.pathname) && isOpenCloseupItem(pin)) return false;

    if (get('hideByPinIdEnabled') && id && isPinIdHidden(id)) {
      return true;
    }

    if (get('hideSeenPins') && id && _openedPinIds.has(id) && id !== currentCloseupId) {
      return true;
    }

    if (get('hideAiContent') && isAiPin(pin)) {
      if (id && !_aiBlockedPinIds.has(id)) {
        if (_aiBlockedPinIds.size >= MAX_AI_BLOCKED_PINS) {
          _aiBlockedPinIds.delete(_aiBlockedPinIds.values().next().value);
        }
        _aiBlockedPinIds.add(id);
        bumpStat('statShowAiBlocked', 'statCountAiBlocked');
      }
      return true;
    }
    if (matchesTitleBlock(pin)) return true;
    return false;
  }

  const _hiddenFilterPosts = new Map();
  const _contentFilterListObservers = new Map();
  const _contentFilterListDebounces = new Map();
  const MAX_AI_BLOCKED_PINS = 5000;
  const _aiBlockedPinIds = new Set();
  let _contentFilterObs = null;
  let _contentFilterListCounter = 0;
  const MAX_BLOCKED_CACHE = 2000;

  function hideFilteredPin(pin) {
    if (pin.__peFilterHidden) return;
    pruneHiddenPostsCache(_hiddenFilterPosts, MAX_BLOCKED_CACHE);
    pin.__peFilterHidden = true;
    _hiddenFilterPosts.set(pin, {
      display: pin.style.display,
      visibility: pin.style.visibility,
      height: pin.style.height,
      minHeight: pin.style.minHeight,
      overflow: pin.style.overflow,
      collapse: captureCollapseStyle(pin),
    });
    collapseForOwner(pin, 'contentFilter');
  }

  function restoreFilteredPosts() {
    _hiddenFilterPosts.forEach((style, pin) => {
      if (!pin || !pin.style) return;
      pin.style.display = style.display;
      pin.style.visibility = style.visibility;
      pin.style.height = style.height;
      pin.style.minHeight = style.minHeight;
      restoreCollapseStyle(pin, style.collapse);
      reapplyActiveCollapseOwners(pin);
      delete pin.__peFilterHidden;
    });
    _hiddenFilterPosts.clear();
    restoreCollapseOwner('contentFilter');
  }

  async function filterContentPosts(container) {
    if (!isContentFilterActive()) return;

    // Safety restore: anything that was already hidden inside the closeup root
    // should never stay hidden once the user is viewing the pin.
    if (/\/pin\/\d+/.test(location.pathname)) {
      _hiddenFilterPosts.forEach((style, pin) => {
        if (pin && pin.isConnected && isOpenCloseupItem(pin)) {
          pin.style.display = style.display;
          pin.style.visibility = style.visibility;
          pin.style.height = style.height;
          pin.style.minHeight = style.minHeight;
          restoreCollapseStyle(pin, style.collapse);
          reapplyActiveCollapseOwners(pin);
          delete pin.__peFilterHidden;
          _hiddenFilterPosts.delete(pin);
        }
      });
    }

    const currentCloseupId = getCurrentCloseupPinId();
    const pins = container.querySelectorAll('div[role="listitem"]');
    for (let i = 0; i < pins.length; i++) {
      filterContentPin(pins[i], currentCloseupId);
      if (IS_MOBILE && i % 8 === 7) await schedulerYield();
    }
  }

  function filterContentPin(pin, currentCloseupId) {
    if (!pin.isConnected || pin.__peFilterHidden) return;
    // Skip list items that are actually comments or comment threads, and skip
    // any list item that doesn't link to a pin (so comments aren't treated as pins).
    if (pin.closest('[data-test-id*="comment"], [data-test-id="closeup-comments"], [data-test-id="comment-list"], [data-test-id="comment-feed"], #canonical-card, [data-test-id="comment-editor-container"]')) return;
    // Skip anything rendered inside the main closeup container on a pin page.
    if (/\/pin\/\d+/.test(location.pathname) && isOpenCloseupItem(pin)) return;
    if (!pin.querySelector('a[href*="/pin/"]')) return;
    if (shouldHideForFilter(pin, currentCloseupId)) hideFilteredPin(pin);
  }

  function attachContentFilterListObserver(listEl) {
    for (const [oldList, oldObs] of _contentFilterListObservers) {
      if (!oldList.isConnected) {
        _contentFilterListDebounces.get(oldList)?.cancel?.();
        try { oldObs.disconnect(); } catch (_) {}
        if (oldList.__peFilterObserverName) unregisterObserver(oldList.__peFilterObserverName);
        _contentFilterListObservers.delete(oldList);
        _contentFilterListDebounces.delete(oldList);
      }
    }
    if (_contentFilterListObservers.has(listEl)) return;
    // Don't observe comment sections — comment text / author names would cause
    // aggressive-mode false positives that collapse the whole post.
    if (listEl.closest(
      '[data-test-id*="comment"],[data-test-id="closeup-comments"],' +
      '[data-test-id="comment-list"],[data-test-id="comment-feed"]'
    )) return;
    filterContentPosts(listEl);
    // On mobile, throttle more aggressively and let the filter work yield;
    // attribute changes are still observed so lazy-filled titles are caught,
    // but the debounce keeps the cost off the critical scroll path.
    const onMutate = debounce(() => filterContentPosts(listEl), IS_MOBILE ? 350 : 200, 600);
    const obs = new MutationObserver(records => {
      if (hasOnlyPowerMenuMutations(records)) return;
      const touched = touchedPins(records);
      if (touched.size && isContentFilterActive()) {
        const currentCloseupId = getCurrentCloseupPinId();
        touched.forEach(pin => filterContentPin(pin, currentCloseupId));
      }
      onMutate();
    });
    // Watch attribute changes too: Pinterest lazily fills in alt / aria-label /
    // title after the card mounts, so a childList-only observer would miss pins
    // until something else re-rendered them (the "only hides after I click it" bug).
    obs.observe(listEl, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['alt', 'aria-label', 'title', 'data-test-id'],
    });
    const listName = 'contentfilter-list-' + (++_contentFilterListCounter);
    listEl.__peFilterObserverName = listName;
    registerObserver(listName, obs, { target: listEl });
    _contentFilterListObservers.set(listEl, obs);
    _contentFilterListDebounces.set(listEl, onMutate);
  }

  let _contentFilterListUnsub = null;

  function stopContentFilter({ restore = true } = {}) {
    if (_contentFilterListUnsub) { _contentFilterListUnsub(); _contentFilterListUnsub = null; }
    if (_contentFilterObs) { _contentFilterObs.disconnect(); _contentFilterObs = null; unregisterObserver('contentFilter'); }
    _contentFilterListObservers.forEach((obs, listEl) => {
      _contentFilterListDebounces.get(listEl)?.cancel?.();
      obs.disconnect();
      if (listEl && listEl.__peFilterObserverName) unregisterObserver(listEl.__peFilterObserverName);
      if (listEl) delete listEl.__peFilterObserverName;
    });
    _contentFilterListObservers.clear();
    _contentFilterListDebounces.clear();
    if (restore) restoreFilteredPosts();
    else {
      _hiddenFilterPosts.clear();
      restoreCollapseOwner('contentFilter');
    }
    unregisterObserver('contentFilter');
  }

  function initContentFilter() {
    if (!isContentFilterActive()) return;
    if (_contentFilterListUnsub) return;
    ensurePinClickTracker();

    document.querySelectorAll('div[role="list"]').forEach(attachContentFilterListObserver);

    _contentFilterListUnsub = onPinListsFound(lists => {
      lists.forEach(attachContentFilterListObserver);
    }, { name: 'contentFilter' });
    registerObserver('contentFilter', { disconnect: () => {} }, { target: document.documentElement });
  }

  // Re-evaluate every pin after a toggle / aggressiveness / keyword change.
  function refreshContentFilter() {
    stopContentFilter({ restore: true });
    if (isContentFilterActive()) initContentFilter();
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: HIDE COMMENTS
  // ═══════════════════════════════════════════════════════════════════
  const _hiddenCommentEditors = new Map();
  function rememberAndHideCommentElement(el) {
    if (!el || _hiddenCommentEditors.has(el)) return;
    _hiddenCommentEditors.set(el, {
      value: el.style.getPropertyValue('display'),
      priority: el.style.getPropertyPriority('display'),
    });
    el.style.setProperty('display', 'none', 'important');
  }
  function restoreHiddenCommentEditors() {
    _hiddenCommentEditors.forEach((style, el) => {
      if (!el?.style) return;
      if (style.value) el.style.setProperty('display', style.value, style.priority);
      else el.style.removeProperty('display');
    });
    _hiddenCommentEditors.clear();
  }
  function stopHideComments() {
    if (_hideCommentsObs) {
      _hideCommentsObs.disconnect();
      _hideCommentsObs = null;
      unregisterObserver('hideComments');
    }
    scheduleHideComments.cancel?.();
    restoreHiddenCommentEditors();
  }
  function hideCommentEditorWrapper() {
    if (!get('hideComments')) return;
    // Walk up from the known comment editor container ID to find
    // its bordered outer wrapper and hide the whole thing
    ['dweb-comment-editor-container', 'mweb-comment-editor-container'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      let p = el.parentElement;
      for (let i = 0; i < 10 && p && p !== document.body; i++) {
        const style = p.getAttribute('style') || '';
        if (style.includes('border-color')) {
          rememberAndHideCommentElement(p);
          return;
        }
        p = p.parentElement;
      }
      rememberAndHideCommentElement(el);
    });
    // Hide mobile comment preview ("View all comments" text + snippet above it)
    document.querySelectorAll('div,span,a').forEach(el => {
      if (!el.children.length && /^view all comments$/i.test(el.textContent.trim())) {
        const container = el.parentElement && el.parentElement.parentElement;
        if (container && container !== document.body) {
          rememberAndHideCommentElement(container);
        } else if (el.parentElement) {
          rememberAndHideCommentElement(el.parentElement);
        }
      }
    });
  }

  let _hideCommentsObs = null;
  const scheduleHideComments = debounce(hideCommentEditorWrapper, 150);

  function initHideComments() {
    if (!get('hideComments')) return;
    hideCommentEditorWrapper();
    if (hasObserver('hideComments')) return;
    _hideCommentsObs = new MutationObserver(records => {
      if (hasOnlyPowerMenuMutations(records)) return;
      scheduleHideComments();
    });
    _hideCommentsObs.observe(document.documentElement, { childList: true, subtree: true });
    registerObserver('hideComments', _hideCommentsObs, { target: document.documentElement });
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: COMMENT KEYWORD BLOCKER
  // ═══════════════════════════════════════════════════════════════════
  // Hides individual comments that contain user-defined words/phrases.
  // Checks both the original text (if auto-translate stored it) and the
  // currently displayed text so it works before or after translation.

  const COMMENT_BLOCK_SELECTOR = [
    '[data-test-id="commentThread-comment"]',
    // Collapsed one-comment preview under the pin (avatar + comment row).
    '[data-test-id="canonical-card-tap-area"] div:has([data-test-id="comment-avatar-container"]):has([data-test-id="author-and-comment-container"]):not(:has([data-test-id="collapsible-header"]))',
  ].join(',');
  const _blockedComments = new Map();
  let _commentBlockerObs = null;
  let _commentBlockerTextObs = null;

  function getCommentBlockPhrases() {
    if (!get('commentBlockEnabled')) return [];
    return String(get('commentBlockKeywords') || '')
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);
  }

  function isCommentBlocked(comment, phrases) {
    if (!phrases.length) return false;
    // The auto-translate module stores the original on the text container child;
    // look there, then fall back to the comment itself.
    const translatedEl = comment.querySelector('[data-pe-auto-translate-original]');
    const original = (
      (comment.getAttribute('data-pe-auto-translate-original') || '') +
      ' ' + (translatedEl?.getAttribute('data-pe-auto-translate-original') || '')
    ).toLowerCase();
    const current = (comment.textContent || '').toLowerCase();
    return phrases.some(p => original.includes(p) || current.includes(p));
  }

  function applyCommentBlock(comment) {
    if (comment.__peCommentBlocked) return;
    comment.__peCommentBlocked = true;
    _blockedComments.set(comment, {
      display: comment.style.display,
    });
    comment.style.setProperty('display', 'none', 'important');
  }

  function restoreBlockedComments() {
    _blockedComments.forEach((style, comment) => {
      if (!comment || !comment.style) return;
      comment.style.display = style.display;
      delete comment.__peCommentBlocked;
    });
    _blockedComments.clear();
  }

  function restoreComment(comment) {
    const style = _blockedComments.get(comment);
    if (!style) return;
    comment.style.display = style.display;
    delete comment.__peCommentBlocked;
    _blockedComments.delete(comment);
  }

  function evaluateComment(comment, phrases) {
    if (!phrases) phrases = getCommentBlockPhrases();
    if (!phrases.length) {
      if (comment.__peCommentBlocked) restoreComment(comment);
      return;
    }
    if (isCommentBlocked(comment, phrases)) {
      applyCommentBlock(comment);
    } else if (comment.__peCommentBlocked) {
      restoreComment(comment);
    }
  }

  function scanCommentBlocker(root = document) {
    const phrases = getCommentBlockPhrases();
    if (!phrases.length) {
      restoreBlockedComments();
      return;
    }
    root.querySelectorAll(COMMENT_BLOCK_SELECTOR).forEach(comment => evaluateComment(comment, phrases));
  }

  function stopCommentBlocker() {
    if (_commentBlockerObs) { _commentBlockerObs.disconnect(); _commentBlockerObs = null; unregisterObserver('commentBlocker'); }
    if (_commentBlockerTextObs) { _commentBlockerTextObs.disconnect(); _commentBlockerTextObs = null; unregisterObserver('commentBlockerText'); }
    restoreBlockedComments();
  }

  function refreshCommentBlocker() {
    if (!get('commentBlockEnabled')) {
      stopCommentBlocker();
      return;
    }
    scanCommentBlocker(document);
    if (hasObserver('commentBlocker')) return;
    _commentBlockerObs = new MutationObserver(records => {
      if (hasOnlyPowerMenuMutations(records)) return;
      const phrases = getCommentBlockPhrases();
      if (!phrases.length) { restoreBlockedComments(); return; }
      records.forEach(r => r.addedNodes.forEach(n => {
        if (n.nodeType !== 1) return;
        if (n.matches && n.matches(COMMENT_BLOCK_SELECTOR)) evaluateComment(n, phrases);
        if (n.querySelectorAll) n.querySelectorAll(COMMENT_BLOCK_SELECTOR).forEach(c => evaluateComment(c, phrases));
      }));
    });
    _commentBlockerObs.observe(document.documentElement, { childList: true, subtree: true });
    registerObserver('commentBlocker', _commentBlockerObs, { target: document.documentElement });

    // Re-check when comment text changes (including after auto-translation).
    if (hasObserver('commentBlockerText')) return;
    _commentBlockerTextObs = new MutationObserver(records => {
      if (hasOnlyPowerMenuMutations(records)) return;
      const phrases = getCommentBlockPhrases();
      const comments = new Set();
      records.forEach(r => {
        const target = r.target.nodeType === 1 ? r.target : r.target.parentElement;
        const comment = target?.closest?.(COMMENT_BLOCK_SELECTOR);
        if (comment) comments.add(comment);
      });
      comments.forEach(c => evaluateComment(c, phrases));
    });
    _commentBlockerTextObs.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    registerObserver('commentBlockerText', _commentBlockerTextObs, { target: document.documentElement });
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: AUTO TRANSLATE
  // ═══════════════════════════════════════════════════════════════════
  const CLOSEUP_TITLE_SELECTORS = [
    '[data-test-id="closeup-title"] h1',
    '[data-test-id="pinTitle"] h1',
    '[data-test-id="closeup-title-card"] h1',
    '[data-test-id="pin-title-wrapper"] h1',
    '[data-test-id="pin-title"]',
  ].join(',');

  const PIN_CARD_TITLE_SELECTORS = [
    '[data-test-id="pinrep-title"]',
    '[data-test-id="pinrep-title"] span',
    '[data-test-id="pinrep-title"] div',
    '[data-test-id="grid-item"] [data-test-id="pin-title"]',
    '[data-grid-item-idx] [data-test-id="pin-title"]',
    '[data-test-id="pin"] [data-test-id="pin-title"]',
    '[data-test-id="pinWrapper"] [data-test-id="pin-title"]',
  ].join(',');

  const TITLE_TRANSLATE_SELECTORS = [
    '[data-test-id="closeup-title"] h1',
    '[data-test-id="pinTitle"] h1',
    '[data-test-id="closeup-title-card"] h1',
    '[data-test-id="pin-title-wrapper"] h1',
    '[data-test-id="pin-title"]',
    PIN_CARD_TITLE_SELECTORS,
  ].join(',');

  const CLOSEUP_DESCRIPTION_SELECTORS = [
    // Leaf text spans only: the blocks also hold hashtag links, which
    // replacing the whole block's textContent would wipe.
    '[data-test-id="structured-description"] span:not(:has(*))',
    '[data-test-id="collapsible-description"] span:not(:has(*))',
    '[data-test-id="description-content-container"] [data-test-id="text-container"]',
    '[data-test-id="rich-pin-information"] [data-test-id="text-container"]',
    '[data-test-id="pin-closeup-description"]',
    '[data-test-id="closeup-description"]',
    '[data-test-id="pin-description"]',
  ].join(',');

  const PIN_CARD_DESCRIPTION_SELECTORS = [
    '[data-test-id="pinrep-description"]',
    '[data-test-id="pinrep-description"] span',
    '[data-test-id="pinrep-description"] div',
    '[data-test-id="grid-item"] [data-test-id="pin-description"]',
    '[data-grid-item-idx] [data-test-id="pin-description"]',
    '[data-test-id="pin"] [data-test-id="pin-description"]',
    '[data-test-id="pinWrapper"] [data-test-id="pin-description"]',
  ].join(',');

  const DESCRIPTION_TRANSLATE_SELECTORS = [
    // Leaf text spans only: the blocks also hold hashtag links, which
    // replacing the whole block's textContent would wipe.
    '[data-test-id="structured-description"] span:not(:has(*))',
    '[data-test-id="collapsible-description"] span:not(:has(*))',
    '[data-test-id="description-content-container"] [data-test-id="text-container"]',
    '[data-test-id="rich-pin-information"] [data-test-id="text-container"]',
    '[data-test-id="pin-closeup-description"]',
    '[data-test-id="closeup-description"]',
    '[data-test-id="pin-description"]',
    PIN_CARD_DESCRIPTION_SELECTORS,
  ].join(',');

  const COMMENT_TRANSLATE_SELECTORS = [
    '[data-test-id="commentThread-comment"] [data-test-id="text-container"]',
    '[data-test-id="comment"] [data-test-id="text-container"]',
  ].join(',');

  const AUTO_TRANSLATE_SELECTORS = [
    TITLE_TRANSLATE_SELECTORS,
    DESCRIPTION_TRANSLATE_SELECTORS,
    COMMENT_TRANSLATE_SELECTORS,
  ].join(',');

  const _translateCache = new Map();
  const _translateQueue = [];
  const TRANSLATE_MAX_CONCURRENT = IS_MOBILE ? 2 : 4;
  const TRANSLATE_CONSERVATIVE_COMMENT_LIMIT = IS_MOBILE ? 1 : 2;
  let _translateActive = 0;
  let _translateGeneration = 0;
  let _autoTranslateIO = null;
  let _autoTranslateMO = null;
  let _autoTranslateRescan = null;
  let _manualTranslateMO = null;
  let _manualTranslateRescan = null;
  // Exponential backoff for translation rate limits (429) and network errors.
  let _translateBackoffUntil = 0;
  let _translateBackoffMs = 2000;
  const TRANSLATE_MAX_BACKOFF_MS = 60000;

  function getAutoTranslateTargetLang() {
    const raw = String(get('autoTranslateTarget') || 'browser').toLowerCase();
    if (raw === 'browser') return USER_LANG || 'en';
    return /^[a-z]{2,3}(?:-[a-z0-9]+)?$/i.test(raw) ? raw.split('-')[0] : 'en';
  }

  function isSameLanguage(detectedLanguage, targetLanguage) {
    const detected = String(detectedLanguage || '').split('-')[0].toLowerCase();
    const target = String(targetLanguage || '').split('-')[0].toLowerCase();
    return !!detected && !!target && detected === target;
  }

  function hasAnyAutoTranslateEnabled() {
    return !!(get('autoTranslateTitles') || get('autoTranslateDescriptions') || get('autoTranslateComments'));
  }

  function getTranslateElementType(el) {
    if (!el?.matches) return null;
    if (el.matches(TITLE_TRANSLATE_SELECTORS)) return 'title';
    if (el.matches(COMMENT_TRANSLATE_SELECTORS)) return 'comment';
    if (el.matches(DESCRIPTION_TRANSLATE_SELECTORS)) return 'description';
    if (el.closest?.('[data-test-id="commentThread-comment"]') && el.matches('[data-test-id="text-container"]')) return 'comment';
    if (el.closest?.('[data-test-id="closeup-title-card"], [data-test-id="pin-title-wrapper"], [data-test-id="pinrep-title"]')) return 'title';
    if (el.closest?.('[data-test-id="description-content-container"], [data-test-id="rich-pin-information"], [data-test-id="pinrep-description"]')) return 'description';
    return null;
  }

  function isAutoTranslateEnabledForType(type) {
    if (type === 'title') return get('autoTranslateTitles');
    if (type === 'description') return get('autoTranslateDescriptions');
    if (type === 'comment') return get('autoTranslateComments');
    return false;
  }

  function shouldShowManualTranslateForType(type) {
    return !!get('showManualTranslateButtons') && !!type;
  }

  function isElementActuallyVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest('[hidden], [aria-hidden="true"]')) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 &&
      rect.bottom > 0 && rect.right > 0 &&
      rect.top < window.innerHeight && rect.left < window.innerWidth;
  }

  function findCommentToggleForList(list) {
    if (list?.id) {
      for (const el of document.querySelectorAll('[aria-controls]')) {
        if (el.getAttribute('aria-controls') === list.id) return el;
      }
    }
    // Try to find a toggle inside the same comment section by proximity.
    const section = list?.closest?.('[data-test-id="comments-section"], [data-test-id="comment-section"], [data-test-id="aggregated-comment-list"], [role="dialog"]');
    if (section) {
      const toggle = section.querySelector('[aria-expanded][aria-controls]');
      if (toggle) return toggle;
    }
    return document.querySelector('[data-test-id="canonical-card-tap-area"][aria-expanded], button[aria-expanded]');
  }

  function isCommentElementRendered(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest('[hidden], [aria-hidden="true"]')) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    return true;
  }

  function isCommentElementTranslatable(el) {
    const comment = el.closest('[data-test-id="commentThread-comment"], [data-test-id="comment"]');
    if (!comment) return true;
    if (get('hideComments')) return false;
    // Aggressive mode translates any loaded comment text, even if the section
    // is collapsed or off-screen, so long as it's actually in the DOM.
    if (get('autoTranslateCommentMode') === 'aggressive') return true;
    const list = el.closest('[data-test-id="aggregated-comment-list"], [data-test-id="comment-list"]');
    if (!list || !isElementActuallyVisible(list)) return false;
    const toggle = findCommentToggleForList(list);
    if (toggle && toggle.getAttribute('aria-expanded') === 'false') return false;
    return isElementActuallyVisible(comment);
  }

  function normalizeTranslateText(el) {
    if (!el || isTranslateCandidateExcluded(el) || el.closest('[contenteditable="true"], textarea, input, [data-test-id="comment-editor-container"], #dweb-comment-editor-container, #mweb-comment-editor-container')) {
      return null;
    }
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (text.length < 3 || text.length > 800) return null;
    if (/^https?:\/\//i.test(text)) return null;
    if (/^[\d\s.,:;!?()[\]{}'"`~_\-+%#/@$&|]+$/.test(text)) return null;
    if (/^(save|reply|share|more|(see|show) (more|less)|comments?|view larger|search image)$/i.test(text)) return null;
    if (/^[\d.,]+[km]?\s+(comments?|likes?|saves?|reactions?)$/i.test(text)) return null;
    return text;
  }

  function isTranslateCandidateExcluded(el) {
    if (!el || !el.isConnected) return true;
    if (el.closest(
      '#pe-settings-wrap, #pe-bd-fab, #pe-ctx-menu, ' +
      '.pe-manual-translate-btn, .pe-manual-translate-mount, ' +
      '[contenteditable="true"], textarea, input, select, option, ' +
      '[data-test-id="closeup-action-items"], [data-test-id="pin-action-bar"], ' +
      '[data-test-id="creator-card-profile"], [data-test-id="creator-avatar"], ' +
      '[data-test-id="creator-profile-link"], [data-test-id="creator-profile-name"], ' +
      '[data-test-id="comment-editor-container"], #dweb-comment-editor-container, #mweb-comment-editor-container'
    )) return true;
    if (el.matches('button, [role="button"], [role="menuitem"], svg, path')) return true;
    const knownText = el.matches(TITLE_TRANSLATE_SELECTORS + ',' + DESCRIPTION_TRANSLATE_SELECTORS + ',' + COMMENT_TRANSLATE_SELECTORS) ||
      el.closest('[data-test-id="pinrep-title"], [data-test-id="pinrep-description"], [data-test-id="pin-title-wrapper"], [data-test-id="description-content-container"], [data-test-id="rich-pin-information"]');
    const control = el.closest('button, [role="button"], [role="menuitem"], [aria-haspopup="true"]');
    if (control && !knownText && !el.closest('[data-test-id="commentThread-comment"]')) return true;
    return false;
  }

  function rememberTranslation(key, value) {
    if (_translateCache.has(key)) _translateCache.delete(key);
    _translateCache.set(key, value);
    while (_translateCache.size > 500) {
      const oldest = _translateCache.keys().next().value;
      _translateCache.delete(oldest);
    }
  }

  function normalizeGoogleTranslationResponse(text, target, responseText) {
    let translatedText = text;
    let detectedLanguage = '';
    try {
      const data = JSON.parse(responseText);
      const parts = Array.isArray(data?.[0]) ? data[0] : [];
      if (!parts.length) return { status: 'bad-response' };
      translatedText = parts.map(part => Array.isArray(part) ? part[0] : '').join('').trim() || text;
      detectedLanguage = String(data?.[2] || data?.[8]?.[0]?.[0] || '').toLowerCase();
    } catch (_) {
      // A captcha / error page is not "unchanged": that would be cached and
      // the element marked done instead of falling back and backing off.
      return { status: 'bad-response' };
    }

    const result = {
      translatedText,
      detectedLanguage,
      targetLanguage: target,
      status: 'translated',
    };
    if (isSameLanguage(result.detectedLanguage, target)) {
      return { ...result, translatedText: text, status: 'same-language' };
    }
    if (!translatedText || translatedText === text) return { ...result, translatedText: text, status: 'unchanged' };
    return result;
  }

  function normalizeLibreTranslationResponse(text, target, responseText) {
    let translatedText = text;
    let detectedLanguage = '';
    try {
      const data = JSON.parse(responseText);
      if (typeof data?.translatedText !== 'string') return { status: 'bad-response' };
      translatedText = data.translatedText.trim() || text;
      detectedLanguage = String(data?.detectedLanguage?.code || data?.detectedSourceLanguage || '').toLowerCase();
    } catch (_) {
      // libretranslate.de now redirects to an HTML landing page; treat any
      // non-JSON answer as a failure so the other provider is tried.
      return { status: 'bad-response' };
    }

    const result = {
      translatedText,
      detectedLanguage,
      targetLanguage: target,
      status: 'translated',
    };
    if (isSameLanguage(result.detectedLanguage, target)) {
      return { ...result, translatedText: text, status: 'same-language' };
    }
    if (!translatedText || translatedText === text) return { ...result, translatedText: text, status: 'unchanged' };
    return result;
  }

  function requestTranslation(text, provider) {
    const target = getAutoTranslateTargetLang();
    const chosenProvider = provider || get('translationProvider') || 'google';
    // Provider-agnostic cache key: the source text and target language are the
    // only things that affect the translated output, so share results across
    // providers and across provider switches.
    const cacheKey = JSON.stringify([target, text]);
    if (_translateCache.has(cacheKey)) return Promise.resolve(_translateCache.get(cacheKey));

    function buildErrorResult() {
      return { translatedText: text, detectedLanguage: '', targetLanguage: target, status: 'error' };
    }

    function doRequest(providerName) {
      return new Promise(resolve => {
        if (providerName === 'libretranslate') {
          let baseUrl = String(get('libreTranslateInstanceUrl') || 'https://libretranslate.de').trim();
          if (!/^https?:\/\//i.test(baseUrl)) baseUrl = 'https://libretranslate.de';
          const url = baseUrl.replace(/\/$/, '') + '/translate';
          GM_xmlhttpRequest({
            method: 'POST',
            url,
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            data: 'q=' + encodeURIComponent(text) + '&source=auto&target=' + encodeURIComponent(target) + '&format=text',
            timeout: 15000,
            onload: r => {
              if (r.status >= 400) {
                debugLog('warn', 'LibreTranslate HTTP error', r.status, 'text length', text.length);
                resolve({ status: 'http-error', httpStatus: r.status });
              } else {
                const result = normalizeLibreTranslationResponse(text, target, r.responseText);
                resolve(result);
              }
            },
            onerror: () => { debugLog('warn', 'LibreTranslate network error'); resolve({ status: 'network-error' }); },
            ontimeout: () => { debugLog('warn', 'LibreTranslate timeout'); resolve({ status: 'timeout' }); },
          });
        } else {
          const url = 'https://translate.googleapis.com/translate_a/single' +
            '?client=gtx&sl=auto&tl=' + encodeURIComponent(target) +
            '&dt=t&q=' + encodeURIComponent(text);
          GM_xmlhttpRequest({
            method: 'GET',
            url,
            timeout: 10000,
            onload: r => {
              // 4xx / 5xx from Google should back off just like network errors.
              if (r.status >= 400) {
                debugLog('warn', 'Google Translate HTTP error', r.status, 'text length', text.length);
                resolve({ status: 'http-error', httpStatus: r.status });
              } else {
                const result = normalizeGoogleTranslationResponse(text, target, r.responseText);
                resolve(result);
              }
            },
            onerror: () => { debugLog('warn', 'Google Translate network error'); resolve({ status: 'network-error' }); },
            ontimeout: () => { debugLog('warn', 'Google Translate timeout'); resolve({ status: 'timeout' }); },
          });
        }
      });
    }

    // Respect global backoff so we don't hammer providers while both are failing.
    if (Date.now() < _translateBackoffUntil) {
      return Promise.resolve(buildErrorResult());
    }

    const providers = chosenProvider === 'google'
      ? ['google', 'libretranslate']
      : ['libretranslate', 'google'];

    return doRequest(providers[0]).then(result => {
      if (result.status === 'translated' || result.status === 'same-language' || result.status === 'unchanged') {
        return result;
      }
      // Primary provider failed; try the fallback provider.
      debugLog('log', 'Translation primary provider', providers[0], 'failed (' + (result?.status || 'unknown') + '), trying fallback', providers[1]);
      return doRequest(providers[1]);
    }).then(result => {
      if (result.status === 'translated' || result.status === 'same-language' || result.status === 'unchanged') {
        // Reset backoff on any successful translation so a temporary outage
        // doesn't leave every future request throttled forever.
        _translateBackoffMs = 2000;
        rememberTranslation(cacheKey, result);
        return result;
      }
      // Both providers failed. Apply exponential backoff and return an error result.
      debugLog('warn', 'Translation failed for both providers; entering backoff for', _translateBackoffMs + 'ms');
      _translateBackoffUntil = Date.now() + _translateBackoffMs;
      _translateBackoffMs = Math.min(_translateBackoffMs * 2, TRANSLATE_MAX_BACKOFF_MS);
      return buildErrorResult();
    });
  }

  function applyTitleTranslation(el, original, translated) {
    const displayMode = get('titleTranslationDisplay');
    if (displayMode === 'both') {
      el.textContent = translated;
      const originalLine = document.createElement('span');
      originalLine.className = 'pe-title-original-line';
      originalLine.textContent = original;
      el.appendChild(originalLine);
      return;
    }
    el.classList.add('pe-title-mode-translated-only');
    el.textContent = translated;
  }

  function applyTranslatedText(el, original, result, options = {}) {
    if (!result) return 'retry';
    const type = options.type || getTranslateElementType(el);
    const source = options.source || 'auto';
    const target = result?.targetLanguage || getAutoTranslateTargetLang();
    if (isSameLanguage(result?.detectedLanguage, target)) {
      return 'done';
    }
    const translated = result?.translatedText || '';
    if (!translated || translated === original || result.status === 'unchanged') return 'done';
    if (result.status === 'error') return 'retry';
    if (result.status !== 'translated') return 'retry';
    if (source !== 'manual' && !isAutoTranslateEnabledForType(type)) return 'done';
    if (!el.isConnected) return 'retry';
    const aggressiveComment = type === 'comment' && get('autoTranslateCommentMode') === 'aggressive';
    if (!isElementActuallyVisible(el) && !aggressiveComment) return 'retry';
    if (!isCommentElementTranslatable(el)) return 'retry';
    const current = normalizeTranslateText(el);
    if (current !== original) return 'retry';
    el.setAttribute('data-pe-auto-translate-original', original);
    el.setAttribute('data-pe-auto-translate-title', el.getAttribute('title') || '');
    el.setAttribute('data-pe-auto-translate-kind', type || '');
    if (type === 'title') applyTitleTranslation(el, original, translated);
    else el.textContent = translated;
    el.title = 'Original: ' + original;
    el.classList.add('pe-translated-text');
    removeManualTranslateButtonFor(el);
    if (type === 'comment') bumpStat('statShowCommentsTranslated', 'statCountCommentsTranslated');
    return 'done';
  }

  function getTranslateConcurrencyLimit(item) {
    if (item?.type === 'comment') {
      const mode = get('autoTranslateCommentMode');
      if (mode === 'conservative') {
        return Math.min(TRANSLATE_MAX_CONCURRENT, TRANSLATE_CONSERVATIVE_COMMENT_LIMIT);
      }
      if (mode === 'aggressive') {
        // Faster than default, but capped to avoid rate limits.
        return IS_MOBILE ? 3 : 5;
      }
    }
    return TRANSLATE_MAX_CONCURRENT;
  }

  function finishQueuedTranslation(item, state) {
    const current = item?.generation === _translateGeneration;
    if (current && item?.el?.isConnected) {
      item.el.__peTranslateState = state === 'done' ? 'done' : null;
    }
    // Requests from a previous route/settings generation must still release
    // their concurrency slot, but they may not mutate the new route's DOM.
    _translateActive = Math.max(0, _translateActive - 1);
    pumpTranslateQueue();
  }

  function pumpTranslateQueue() {
    while (_translateQueue.length) {
      const item = _translateQueue[0];
      if (_translateActive >= getTranslateConcurrencyLimit(item)) return;
      _translateQueue.shift();
      if (!item?.el?.isConnected) continue;
      if (item.source !== 'manual' && !isAutoTranslateEnabledForType(item.type)) {
        item.el.__peTranslateState = null;
        continue;
      }
      _translateActive++;
      requestTranslation(item.text)
        .then(result => item.generation === _translateGeneration
          ? applyTranslatedText(item.el, item.text, result, item)
          : 'retry')
        .then(state => finishQueuedTranslation(item, state))
        .catch(() => finishQueuedTranslation(item, 'retry'));
    }
  }

  function queueTranslateElement(el, source = 'auto') {
    const type = getTranslateElementType(el);
    if (!type) return;
    if (source !== 'manual' && !isAutoTranslateEnabledForType(type)) return;
    if (!el || el.__peTranslateState === 'queued' || el.__peTranslateState === 'done') return;
    if (el.hasAttribute('data-pe-auto-translate-original')) return;
    const aggressive = type === 'comment' && get('autoTranslateCommentMode') === 'aggressive';
    if (aggressive) {
      // Aggressive mode queues any rendered comment, even if it's currently
      // off-screen or in a collapsed section, while still avoiding display:none.
      if (!isCommentElementRendered(el) || !isCommentElementTranslatable(el)) return;
    } else {
      if (!isElementActuallyVisible(el) || !isCommentElementTranslatable(el)) return;
    }
    const text = normalizeTranslateText(el);
    if (!text) return;
    el.__peTranslateState = 'queued';
    _translateQueue.push({ el, text, type, source, generation: _translateGeneration });
    pumpTranslateQueue();
  }

  async function translateElementNow(el, source = 'manual') {
    const type = getTranslateElementType(el);
    if (!type || !el || el.hasAttribute('data-pe-auto-translate-original')) return null;
    if (!isElementActuallyVisible(el) || !isCommentElementTranslatable(el)) return null;
    const text = normalizeTranslateText(el);
    if (!text) return null;
    el.__peTranslateState = 'queued';
    const generation = _translateGeneration;
    const result = await requestTranslation(text);
    const state = generation === _translateGeneration
      ? applyTranslatedText(el, text, result, { type, source })
      : 'retry';
    if (generation === _translateGeneration && el.isConnected) {
      el.__peTranslateState = state === 'done' ? 'done' : null;
    }
    return result;
  }

  function addTranslateCandidate(nodes, el) {
    if (!el || nodes.has(el)) return;
    if (!getTranslateElementType(el)) return;
    if (!normalizeTranslateText(el)) return;
    nodes.add(el);
  }

  function collectExplicitTranslateCandidates(root) {
    const nodes = new Set();
    if (!root) return [];
    if (root.matches?.(AUTO_TRANSLATE_SELECTORS)) addTranslateCandidate(nodes, root);
    if (root.querySelectorAll) {
      root.querySelectorAll(AUTO_TRANSLATE_SELECTORS).forEach(el => addTranslateCandidate(nodes, el));
    }
    return [...nodes];
  }

  function collectHeuristicTranslateCandidates(root) {
    const nodes = new Set();
    if (!root?.querySelectorAll) return [];
    const closeupContainers = [
      '[data-test-id="closeup-title-card"]',
      '[data-test-id="description-content-container"]',
      '[data-test-id="rich-pin-information"]',
    ].join(',');
    const cardContainers = [
      '[data-test-id="pinrep-title"]',
      '[data-test-id="pinrep-description"]',
      '[data-test-id="grid-item"]',
      '[data-grid-item-idx]',
      '[data-test-id="pin"]',
      '[data-test-id="pinWrapper"]',
    ].join(',');
    const containers = new Set();
    if (root.matches?.(closeupContainers + ',' + cardContainers)) containers.add(root);
    root.querySelectorAll(closeupContainers + ',' + cardContainers).forEach(el => containers.add(el));
    containers.forEach(container => {
      container.querySelectorAll?.(
        'h1, h2, h3, [data-test-id="text-container"], [data-test-id*="title" i], [data-test-id*="description" i], [itemprop="name"], [itemprop="description"]'
      ).forEach(el => {
        // Translating replaces textContent, so a wrapper holding a heading,
        // button or another text block (e.g. "product-description" around the
        // "Description" heading and the description) would lose its markup.
        if (el.querySelector('h1, h2, h3, h4, h5, h6, button, [role="button"], [data-test-id="structured-description"], [data-test-id="text-container"]')) return;
        addTranslateCandidate(nodes, el);
      });
    });
    return [...nodes];
  }

  function collectTranslateCandidates(root) {
    const nodes = new Set();
    collectExplicitTranslateCandidates(root).forEach(el => nodes.add(el));
    collectHeuristicTranslateCandidates(root).forEach(el => nodes.add(el));
    return [...nodes];
  }

  function scanAutoTranslateCandidates(root) {
    if (!hasAnyAutoTranslateEnabled() || !root) return;
    const nodes = collectTranslateCandidates(root);

    nodes.forEach(el => {
      if (el.__peTranslateObserved || el.hasAttribute('data-pe-auto-translate-original')) return;
      const type = getTranslateElementType(el);
      if (!isAutoTranslateEnabledForType(type)) return;
      el.__peTranslateObserved = true;
      const aggressive = type === 'comment' && get('autoTranslateCommentMode') === 'aggressive';
      if (_autoTranslateIO) _autoTranslateIO.observe(el);
      if (aggressive) {
        // Queue aggressively for rendered comments even if not yet in view.
        queueTranslateElement(el);
      } else if (!_autoTranslateIO) {
        queueTranslateElement(el);
      }
    });
  }

  function restoreAutoTranslations() {
    document.querySelectorAll('[data-pe-auto-translate-original]').forEach(el => {
      el.textContent = el.getAttribute('data-pe-auto-translate-original') || el.textContent;
      const priorTitle = el.getAttribute('data-pe-auto-translate-title') || '';
      if (priorTitle) el.setAttribute('title', priorTitle);
      else el.removeAttribute('title');
      el.removeAttribute('data-pe-auto-translate-original');
      el.removeAttribute('data-pe-auto-translate-title');
      el.removeAttribute('data-pe-auto-translate-kind');
      el.classList.remove('pe-translated-text');
      el.classList.remove('pe-title-mode-translated-only');
      el.__peTranslateState = null;
      el.__peTranslateObserved = null;
    });
  }

  function clearTranslateCandidateState() {
    document.querySelectorAll(AUTO_TRANSLATE_SELECTORS).forEach(el => {
      el.__peTranslateState = null;
      el.__peTranslateObserved = null;
    });
  }

  function stopAutoTranslate() {
    _translateGeneration++;
    if (_autoTranslateIO) { _autoTranslateIO.disconnect(); _autoTranslateIO = null; unregisterObserver('autoTranslateIO'); }
    if (_autoTranslateMO) { _autoTranslateMO.disconnect(); _autoTranslateMO = null; unregisterObserver('autoTranslateMO'); }
    _translateQueue.length = 0;
    clearTranslateCandidateState();
    restoreAutoTranslations();
  }

  function initAutoTranslate() {
    if (!hasAnyAutoTranslateEnabled()) return;
    if (!_autoTranslateIO && 'IntersectionObserver' in window) {
      const ioRootMargin = get('autoTranslateCommentMode') === 'aggressive' ? '600px 0px' : '220px 0px';
      _autoTranslateIO = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) queueTranslateElement(entry.target);
        });
      }, { rootMargin: ioRootMargin, threshold: 0.01 });
      registerObserver('autoTranslateIO', _autoTranslateIO, {});
    }
    scanAutoTranslateCandidates(document);
    if (hasObserver('autoTranslateMO')) return;
    // Roots pile up until the debounce fires. Passing the root as the debounce
    // argument kept only the last call's, and Pinterest mutates constantly, so
    // new titles/descriptions were usually dropped in favour of some unrelated node.
    const pendingRoots = new Set();
    _autoTranslateRescan = debounce(() => {
      const roots = [...pendingRoots];
      pendingRoots.clear();
      if (roots.includes(document) || roots.length > 20) { scanAutoTranslateCandidates(document); return; }
      roots.forEach(root => { if (root.isConnected) scanAutoTranslateCandidates(root); });
    }, IS_MOBILE ? 700 : 300, IS_MOBILE ? 1400 : 800);
    _autoTranslateMO = new MutationObserver(records => {
      if (hasOnlyPowerMenuMutations(records)) return;
      // Gather the changed roots so we can scan a smaller subtree instead of
      // the whole document on every mutation (reduces lag on long feeds).
      const targets = new Set();
      records.forEach(r => {
        if (r.target?.nodeType === 1) targets.add(r.target);
        r.addedNodes.forEach(n => { if (n.nodeType === 1) targets.add(n); });
        // When a comment section is expanded via an aria-expanded toggle,
        // the comments themselves live under a different root. Make sure we
        // re-scan that controlled list so translation can start immediately.
        if (r.type === 'attributes' && r.attributeName === 'aria-expanded') {
          const target = r.target;
          if (target?.nodeType === 1) {
            const controls = target.getAttribute('aria-controls');
            if (controls) {
              try {
                const list = document.getElementById(controls);
                if (list) targets.add(list);
              } catch (_) {}
            }
            const section = target.closest?.('[data-test-id="comments-section"], [data-test-id="comment-section"], [data-test-id="aggregated-comment-list"]');
            if (section) targets.add(section);
          }
        }
      });
      targets.forEach(t => pendingRoots.add(t));
      _autoTranslateRescan();
    });
    _autoTranslateMO.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-expanded'],
    });
    registerObserver('autoTranslateMO', _autoTranslateMO, { target: document.documentElement });
  }

  function removeManualTranslateButtonFor(el) {
    if (el?.__peManualTranslateButton) {
      const mount = el.__peManualTranslateButton.__peManualTranslateMount;
      if (mount) mount.remove();
      else el.__peManualTranslateButton.remove();
      el.__peManualTranslateButton = null;
    }
  }

  function createManualTranslateButton(el, type) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `pe-manual-translate-btn pe-manual-translate-${type}`;
    btn.setAttribute('data-pe-ui', 'true');
    btn.setAttribute('aria-label', 'Translate');
    btn.title = 'Translate';
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
        <path d="M12.87 15.07 10.33 12l.03-.03A17.5 17.5 0 0 0 14.07 5H17V3h-7V1H8v2H1v2h11.17a15.8 15.8 0 0 1-2.82 5.35A15.2 15.2 0 0 1 7.3 7H5.3a17.5 17.5 0 0 0 2.7 5l-5.08 5.02L4.34 18.43 9.33 13.5l3.11 3.73zM17.5 10h-2L11 22h2l1.12-3h4.74L20 22h2zm-2.62 7 1.62-4.33L18.12 17z"/>
      </svg>`;
    btn.addEventListener('click', async e => {
      e.preventDefault();
      e.stopPropagation();
      if (btn.disabled) return;
      btn.disabled = true;
      btn.classList.add('pe-busy');
      try {
        const result = await translateElementNow(el, 'manual');
        if (result?.status === 'translated') removeManualTranslateButtonFor(el);
      } finally {
        if (btn.isConnected) {
          btn.disabled = false;
          btn.classList.remove('pe-busy');
        }
      }
    });
    return btn;
  }

  function createManualTranslateMount(btn, type) {
    const mount = document.createElement('span');
    mount.className = `pe-manual-translate-mount pe-manual-translate-mount-${type}`;
    mount.setAttribute('data-pe-ui', 'true');
    mount.appendChild(btn);
    btn.__peManualTranslateMount = mount;
    return mount;
  }

  function placeManualTranslateButton(el, btn) {
    const mount = createManualTranslateMount(btn, getTranslateElementType(el));
    const title = getTranslateElementType(el) === 'title';
    if (title && el.parentElement) {
      el.insertAdjacentElement('afterend', mount);
      return;
    }
    el.insertAdjacentElement('afterend', mount);
  }

  function scanManualTranslateCandidates(root) {
    if (!get('showManualTranslateButtons') || !root) return;
    collectTranslateCandidates(root).forEach(el => {
      const type = getTranslateElementType(el);
      if (!shouldShowManualTranslateForType(type) ||
          el.hasAttribute('data-pe-auto-translate-original') ||
          !isElementActuallyVisible(el) ||
          !isCommentElementTranslatable(el)) {
        removeManualTranslateButtonFor(el);
        return;
      }
      if (el.__peManualTranslateButton?.isConnected) return;
      const btn = createManualTranslateButton(el, type);
      el.__peManualTranslateButton = btn;
      placeManualTranslateButton(el, btn);
    });
  }

  function stopManualTranslateButtons() {
    if (_manualTranslateMO) { _manualTranslateMO.disconnect(); _manualTranslateMO = null; unregisterObserver('manualTranslateMO'); }
    document.querySelectorAll('.pe-manual-translate-mount').forEach(mount => mount.remove());
    document.querySelectorAll('.pe-manual-translate-btn').forEach(btn => btn.remove());
    document.querySelectorAll(AUTO_TRANSLATE_SELECTORS).forEach(el => { el.__peManualTranslateButton = null; });
  }

  function initManualTranslateButtons() {
    if (!get('showManualTranslateButtons')) {
      stopManualTranslateButtons();
      return;
    }
    scanManualTranslateCandidates(document);
    if (hasObserver('manualTranslateMO')) return;
    _manualTranslateRescan = debounce(() => scanManualTranslateCandidates(document), IS_MOBILE ? 700 : 300);
    _manualTranslateMO = new MutationObserver(records => {
      if (hasOnlyPowerMenuMutations(records)) return;
      _manualTranslateRescan();
    });
    _manualTranslateMO.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-expanded'],
    });
    registerObserver('manualTranslateMO', _manualTranslateMO, { target: document.documentElement });
  }

  function refreshTranslationFeatures() {
    stopAutoTranslate();
    clearTranslateCandidateState();
    if (hasAnyAutoTranslateEnabled()) initAutoTranslate();
    stopManualTranslateButtons();
    if (get('showManualTranslateButtons')) initManualTranslateButtons();
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: SCROLL PRESERVATION
  //  Saves home-feed scroll position when navigating away and restores
  //  it on browser back (popstate).  Does NOT restore on explicit
  //  home-link clicks so fresh home navigation always goes to top.
  // ═══════════════════════════════════════════════════════════════════
  function initScrollPreservation() {
    let _homeScrollY = 0;
    let _homeClickIntent = false;

    // Continuously save scroll Y while on the home feed
    window.addEventListener('scroll', () => {
      if (location.pathname === '/') _homeScrollY = window.scrollY;
    }, { passive: true });

    // When the user explicitly clicks a home nav link, clear saved scroll
    // so that intentional "go home" always scrolls to top
    document.addEventListener('click', e => {
      if (isPowerMenuEvent(e)) return;
      const homeLink = e.target.closest(
        'a[href="/"], [data-test-id="home-tab"], [aria-label="Home"]'
      );
      if (homeLink) {
        _homeClickIntent = true;
        _homeScrollY = 0;
      }
    }, true);

    // On browser back/forward (popstate), restore scroll if returning to home
    window.addEventListener('popstate', () => {
      if (location.pathname === '/' && _homeScrollY > 0 && !_homeClickIntent) {
        // Delay so React finishes rendering the feed before we scroll
        setTimeout(() => window.scrollTo(0, _homeScrollY), 400);
      }
      _homeClickIntent = false;
    });
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: DOWNLOAD FIXER
  // ═══════════════════════════════════════════════════════════════════
  function detectFileType(arr) {
    if (arr.length < 12) return '.jpg';
    if (arr[0]===0x89 && arr[1]===0x50 && arr[2]===0x4E && arr[3]===0x47) return '.png';
    if (arr[0]===0xFF && arr[1]===0xD8 && arr[2]===0xFF) return '.jpg';
    if (arr[0]===0x47 && arr[1]===0x49 && arr[2]===0x46 && arr[3]===0x38) return '.gif';
    if (arr[0]===0x52 && arr[1]===0x49 && arr[2]===0x46 && arr[3]===0x46 &&
        arr[8]===0x57 && arr[9]===0x45 && arr[10]===0x42 && arr[11]===0x50) return '.webp';
    if (arr[4]===0x66 && arr[5]===0x74 && arr[6]===0x79 && arr[7]===0x70) return '.mp4';
    return '.jpg';
  }

  // Convert an image ArrayBuffer from one raster format to another using a canvas.
  // Falls back to the original buffer on any error (CORS taint, canvas size limits,
  // unsupported source, etc.) so downloads never fail because of conversion.
  async function convertImageBuffer(buf, sourceExt, targetExt) {
    if (!buf || sourceExt === targetExt) return buf;
    if (sourceExt !== '.webp' || targetExt !== '.png') return buf;
    let url = null;
    try {
      const blob = new Blob([buf], { type: 'image/webp' });
      url = URL.createObjectURL(blob);
      const img = new Image();
      // Blob URLs are same-origin; adding crossOrigin can taint the canvas in some
      // browsers, so leave it off for the object-URL path.
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const outBlob = await new Promise((res, rej) => {
        canvas.toBlob(b => b ? res(b) : rej(new Error('toBlob returned null')), 'image/png');
      });
      return await outBlob.arrayBuffer();
    } catch (_) {
      return buf;
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }

  function sanitizeFilename(n) {
    if (!n) return null;
    let s = String(n).replace(/[<>:"/\|?*\x00-\x1f\x80-\x9f]/g, '').trim();
    // Windows reserves these base names regardless of extension.
    const reserved = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)/i;
    if (reserved.test(s)) s = '_' + s;
    // Trailing dots or spaces confuse Windows Explorer / FAT/NTFS.
    s = s.replace(/[\.\s]+$/, '');
    if (s.length > 200) s = s.slice(0, 200).replace(/[\.\s]+$/, '');
    return s.length ? s : null;
  }

  // Remove any trailing known image/video extension from a base name so that
  // the binary-detected extension is always the final (and only) one.
  // e.g. "photo.jpg" → "photo"  |  "photo.jpg.png" → "photo.jpg"  |  "jpg" → "jpg"
  // If stripping would leave an empty string we keep the original to avoid
  // producing a bare extension file (e.g. ".jpg").
  function stripKnownExt(name) {
    if (!name) return name;
    const stripped = name.replace(/\.(jpe?g|png|gif|webp|mp4|webm|ogv|ogg|mov|mkv|bmp|tiff?)$/i, '').trim();
    return stripped.length ? stripped : name;
  }

  function randDigits(len) {
    let r = '';
    for (let i = 0; i < len; i++) r += String(Math.floor(Math.random() * 10));
    return r;
  }

  function makeFallbackPinName() {
    return `Pin-${randDigits(12)}`;
  }

  const FILENAME_STRATEGY_OPTIONS = [
    { value: 'title',       label: 'Pin name' },
    { value: 'pinCode',     label: 'Pin code' },
    { value: 'titleAndCode', label: 'Pin name + code' },
    { value: 'random',      label: 'Random number' },
  ];

  const BOARD_BACKUP_COOLDOWN_OPTIONS = [
    { value: 'session', label: 'Once per session' },
    { value: '1day',    label: 'Once per day' },
  ];

  // Build a download filename per the chosen strategy, with auto-fallback.
  // title: sanitized pin title or '' ; id: pin id string or '' ; strategy: chosen value.
  // When the chosen source is missing it falls through to the other real
  // identifier before finally using a random number.
  function buildPinFilename(title, id, strategy) {
    const code = id ? `Pin-${id}` : '';
    switch (strategy) {
      case 'random':       return makeFallbackPinName();
      case 'pinCode':      return code || title || makeFallbackPinName();
      case 'titleAndCode': return (title && code) ? `${title} - ${code}` : (title || code || makeFallbackPinName());
      case 'title':
      default:             return title || code || makeFallbackPinName();
    }
  }

  const CLOSEUP_PIN_TITLE_SELECTORS = [
    '[data-test-id="closeup-title-card"] h1',
    '[data-test-id="rich-pin-information"] [data-test-id="pin-title-wrapper"] h1',
    '[data-test-id="pin-title-wrapper"] h1',
    '[data-test-id="closeup-title"] h1',
    '[data-test-id="closeup-title"]',
    '[data-test-id="pinTitle"] h1',   // mobile web closeup
    '[data-test-id="pinTitle"]',
    '[data-test-id="pin-title"] h1',
    '[data-test-id="pin-title"]',
    'h1[itemprop="name"]',
  ];

  const PIN_TITLE_SELECTORS = [
    ...CLOSEUP_PIN_TITLE_SELECTORS,
    '[data-test-id="pinrep-footer-organic-title"] a',
    '[data-test-id="pinrep-footer-organic-title"] h2',
  ];

  function getPinTitleTextFromElement(el) {
    if (!el) return null;
    return sanitizeFilename(
      el.getAttribute?.('data-pe-auto-translate-original') ||
      el.getAttribute?.('title')?.replace(/^Original:\s*/i, '') ||
      el.textContent?.trim()
    );
  }

  // Grid cards no longer render a title footer; the pin link's aria-label
  // ("<title> pin page", English UI) is where the title still appears.
  function getGridPinTitleFromLink(card) {
    const label = card?.querySelector?.('a[href*="/pin/"][aria-label]')?.getAttribute('aria-label') || '';
    const m = label.match(/^(.*\S)\s+pin page$/i);
    return m ? sanitizeFilename(m[1]) : null;
  }

  function extractPinTitleFromScope(scope, selectors = PIN_TITLE_SELECTORS) {
    if (!scope || !scope.querySelector) return null;
    for (const s of selectors) {
      const el = scope.querySelector(s);
      const t = getPinTitleTextFromElement(el);
      if (t) return t;
    }
    return null;
  }

  function extractPinTitle() {
    return extractPinTitleFromScope(document);
  }

  // Upgrade any pinimg thumbnail URL to /originals/ for max quality
  function upgradeToOriginal(url) {
    if (!url) return url;
    const m = url.match(OQ_RE);
    return m ? pinimgOriginalCandidates(m[1], m[2])[0] : url;
  }

  function getBestCloseupImageUrl(img) {
    if (!img) return null;
    const gifUrl = getGifSrcFromImg(img, { preferOriginals: true });
    if (gifUrl) return gifUrl;

    const closeupRoot = getFocusedCloseupRoot();
    const gifBadge = closeupRoot
      ? closeupRoot.querySelector('[data-test-id="PinTypeIdentifier"]')
      : document.querySelector('[data-test-id="PinTypeIdentifier"]');
    if (gifBadge && /gif|animated/i.test(gifBadge.textContent)) {
      const derived = deriveGifUrl(img.currentSrc || img.src);
      if (derived) return derived;
    }

    const srcset = img.getAttribute('srcset');
    if (srcset) {
      const best = srcset.split(',')
        .map(p => p.trim().split(/\s+/))
        .filter(p => p[0])
        .sort((a, b) => (parseInt(b[1]) || 0) - (parseInt(a[1]) || 0))[0];
      if (best) return upgradeToOriginal(best[0]);
    }
    return upgradeToOriginal(img.currentSrc || img.src);
  }

  function addPinimgUrl(urls, value) {
    if (!value) return;
    String(value).split(/\s*,\s*/).forEach(piece => {
      const url = piece.trim().split(/\s+/)[0].replace(/&amp;/g, '&');
      if (/^https?:\/\/[iv]\d*\.pinimg\.com\//i.test(url) || /^https?:\/\/i\.pinimg\.com\//i.test(url)) {
        urls.add(upgradeToOriginal(url));
      }
    });
  }

  function addPinimgUrlsFromText(urls, text) {
    if (!text) return;
    const re = /https?:\/\/(?:i|v\d*)\.pinimg\.com\/[^"'()<>\s\\]+/gi;
    let match;
    while ((match = re.exec(String(text)))) addPinimgUrl(urls, match[0]);
  }

  function pinimgDedupeKey(url) {
    const clean = String(url || '').split(/[?#]/)[0];
    const imageMatch = clean.match(/pinimg\.com\/(?:originals|\d+x)\/([0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[^/]+)$/i);
    if (imageMatch) return imageMatch[1].toLowerCase();
    const videoMatch = clean.match(/v\d*\.pinimg\.com\/videos\/[^/]+\/(?:expMp4|720p|hls)\/(.+)$/i);
    return videoMatch ? videoMatch[1].toLowerCase() : clean.toLowerCase();
  }

  function pinimgQualityScore(url) {
    const clean = String(url || '');
    if (/\/originals\//i.test(clean)) return 4000;
    const sized = clean.match(/\/(\d+)x\//i);
    return sized ? Number(sized[1]) || 0 : 0;
  }

  function dedupePinimgUrls(values) {
    const order = [];
    const bestByKey = new Map();
    (values || []).forEach(value => {
      if (!value) return;
      const url = upgradeToOriginal(String(value).replace(/&amp;/g, '&'));
      const key = pinimgDedupeKey(url);
      if (!key) return;
      if (!bestByKey.has(key)) order.push(key);
      const current = bestByKey.get(key);
      if (!current || pinimgQualityScore(url) >= pinimgQualityScore(current)) bestByKey.set(key, url);
    });
    return order.map(key => bestByKey.get(key)).filter(Boolean);
  }

  function getElementArea(el) {
    if (!el?.getBoundingClientRect) return 0;
    const rect = el.getBoundingClientRect();
    return Math.max(0, rect.width) * Math.max(0, rect.height);
  }

  // Pinterest's closeup container test-ids differ by surface and have drifted
  // over time. Desktop uses closeup-body / closeup-image / closeup-visual-container.
  // Current mobile (m-web) nests the focused pin as
  //   CloseupMainPin > closeup-body-portrait > closeup-container >
  //   story-pin-full-bleed-slideshow-mweb
  // and renders the pin video as video[data-test-id="duplo-hls-video"]. The old
  // selectors matched none of these, so on mobile getFocusedCloseupRoot returned
  // null — which killed video detection and the in-DOM video element lookup, and
  // forced document-wide image fallbacks that grabbed the wrong pin's media.
  // Recognise both layouts so the focused-pin scope works everywhere.
  // Closeup-specific containers only — never matches a generic grid-item
  // wrapper, so related/recommended pin tiles below the closeup can't win.
  const FOCUSED_CLOSEUP_ROOT_SPECIFIC_SELECTOR =
    '[data-test-id="closeup-body"], ' +
    '[data-test-id="closeup-body-style"], ' +
    '[data-test-id="closeup-body-portrait"], ' +
    '[data-test-id="CloseupMainPin"], ' +
    '[data-test-id="closeup-container"]';

  const FOCUSED_CLOSEUP_ROOT_SELECTOR =
    '[data-grid-item-idx], ' + FOCUSED_CLOSEUP_ROOT_SPECIFIC_SELECTOR;

  const CLOSEUP_VISUAL_SIGNAL_SELECTOR =
    '[data-test-id="closeup-image"], ' +
    '[data-test-id="closeup-visual-container"], ' +
    '[data-test-id="visual-content-container"], ' +
    '[data-test-id="pin-closeup-image"], ' +
    '[data-test-id="story-pin-full-bleed-slideshow-mweb"], ' +
    '[data-test-id="story-pin-video-block"], ' +
    '[data-test-id="duplo-hls-video"]';

  // Tightest "the pin media lives here" wrapper, used to scope image/video
  // collection to the focused pin (never the whole document, never related pins).
  const CLOSEUP_VISUAL_PART_SELECTOR =
    '[data-test-id="closeup-visual-container"], ' +
    '[data-test-id="visual-content-container"], ' +
    '[data-test-id="story-pin-full-bleed-slideshow-mweb"], ' +
    '[data-test-id="pin-closeup-image"], ' +
    '[data-test-id="closeup-image"]';

  function scoreFocusedCloseupRoot(root) {
    if (!root?.querySelector) return -1;
    if (!root.querySelector(CLOSEUP_VISUAL_SIGNAL_SELECTOR)) return -1;
    let score = 0;
    if (root.matches?.(FOCUSED_CLOSEUP_ROOT_SELECTOR)) score += 6;
    if (root.querySelector('[data-test-id="closeup-action-bar"], [data-test-id="closeup-action-items"], [data-test-id="closeup-pin-action-items"]')) score += 6;
    if (root.querySelector('[data-test-id="closeup-visual-container"], [data-test-id="story-pin-full-bleed-slideshow-mweb"]')) score += 4;
    if (root.querySelector('[data-test-id="closeup-image"] img, [data-test-id="closeup-image"] video, [data-test-id="duplo-hls-video"]')) score += 4;
    if (isElementActuallyVisible(root.querySelector(CLOSEUP_VISUAL_SIGNAL_SELECTOR) || root)) score += 8;
    score += Math.min(8, getElementArea(root) / 100000);
    return score;
  }

  function getFocusedCloseupRoot(anchor) {
    if (anchor?.closest) {
      // Prefer a genuine closeup container over the generic [data-grid-item-idx]
      // wrapper — the latter also matches related/recommended pin tiles, and
      // .closest() would otherwise happily return whichever is nearest, letting
      // a broader wrapper win and leak related-pin media into the focused scope.
      let anchoredRoot = anchor.closest(FOCUSED_CLOSEUP_ROOT_SPECIFIC_SELECTOR);
      while (anchoredRoot) {
        if (scoreFocusedCloseupRoot(anchoredRoot) >= 0) return anchoredRoot;
        anchoredRoot = anchoredRoot.parentElement?.closest?.(FOCUSED_CLOSEUP_ROOT_SPECIFIC_SELECTOR);
      }
      // Fall back to the grid-item wrapper only when no closeup-specific
      // container exists at all (older/alternate mobile layouts).
      anchoredRoot = anchor.closest(FOCUSED_CLOSEUP_ROOT_SELECTOR);
      while (anchoredRoot) {
        if (scoreFocusedCloseupRoot(anchoredRoot) >= 0) return anchoredRoot;
        anchoredRoot = anchoredRoot.parentElement?.closest?.(FOCUSED_CLOSEUP_ROOT_SELECTOR);
      }
    }

    const candidates = new Set();
    document.querySelectorAll(CLOSEUP_VISUAL_SIGNAL_SELECTOR).forEach(el => {
      candidates.add(el);
      const closeupRoot = el.closest(FOCUSED_CLOSEUP_ROOT_SELECTOR);
      if (closeupRoot) candidates.add(closeupRoot);
    });
    document.querySelectorAll(FOCUSED_CLOSEUP_ROOT_SELECTOR).forEach(el => {
      if (el.querySelector(CLOSEUP_VISUAL_SIGNAL_SELECTOR)) candidates.add(el);
    });
    return [...candidates]
      .map(el => ({ el, score: scoreFocusedCloseupRoot(el) }))
      .filter(item => item.score >= 0)
      .sort((a, b) => b.score - a.score)[0]?.el || null;
  }

  function extractFocusedPinTitle(anchor) {
    const focusedRoot = getFocusedCloseupRoot(anchor);
    const title = extractPinTitleFromScope(focusedRoot) ||
      extractPinTitleFromScope(document, CLOSEUP_PIN_TITLE_SELECTORS) || '';
    const pinId = location.pathname.match(/\/pin\/(\d+)/i)?.[1] || '';
    return buildPinFilename(title, pinId, get('filenameStrategy'));
  }

  function getCloseupScopePart(root, selector) {
    if (!root) return null;
    if (root.matches?.(selector)) return root;
    return root.querySelector?.(selector) || null;
  }

  function getCloseupVisualScope(anchor) {
    const focusedRoot = getFocusedCloseupRoot(anchor);
    if (focusedRoot) {
      return getCloseupScopePart(focusedRoot, CLOSEUP_VISUAL_PART_SELECTOR) || focusedRoot;
    }
    return document.querySelector(CLOSEUP_VISUAL_PART_SELECTOR) || document;
  }

  function getCurrentCarouselSlide(scope) {
    const root = scope?.querySelectorAll ? scope : document;
    const scroller = root.querySelector(
      '[data-test-id="closeup-image"] ul[class*="carousel"], ' +
      '[data-test-id="closeup-image"] ul, ' +
      'ul[class*="carousel"]'
    );
    if (!scroller) return null;
    const slides = [...scroller.children].filter(slide =>
      slide.querySelector?.('img[src*="pinimg.com"], img[srcset*="pinimg.com"], video, [style*="pinimg.com"]')
    );
    if (!slides.length) return null;

    const scrollerRect = scroller.getBoundingClientRect();
    const hasLayout = scrollerRect.width > 0 && scrollerRect.height > 0;
    if (hasLayout) {
      const centerX = scrollerRect.left + scrollerRect.width / 2;
      const visible = slides.map(slide => {
        const rect = slide.getBoundingClientRect();
        const overlapWidth = Math.max(0, Math.min(rect.right, scrollerRect.right) - Math.max(rect.left, scrollerRect.left));
        const overlapHeight = Math.max(0, Math.min(rect.bottom, scrollerRect.bottom) - Math.max(rect.top, scrollerRect.top));
        const visibleArea = overlapWidth * overlapHeight;
        const centerDistance = Math.abs((rect.left + rect.width / 2) - centerX);
        return { slide, visibleArea, centerDistance };
      }).sort((a, b) => (b.visibleArea - a.visibleArea) || (a.centerDistance - b.centerDistance));
      if (visible[0]?.visibleArea > 0) return visible[0].slide;
    }

    const transitionSlide = slides.find(slide => slide.querySelector('[style*="view-transition-name: image"]'));
    if (transitionSlide) return transitionSlide;

    const scrollLeft = scroller.scrollLeft || 0;
    return slides
      .map(slide => ({ slide, distance: Math.abs((slide.offsetLeft || 0) - scrollLeft) }))
      .sort((a, b) => a.distance - b.distance)[0]?.slide || slides[0];
  }

  function getLargestVisibleCloseupImage(scope) {
    const root = scope?.querySelectorAll ? scope : document;
    return [...root.querySelectorAll('[data-test-id="closeup-image"] img, [data-test-id="closeup-visual-container"] img, [data-test-id="visual-content-container"] img')]
      .map(img => ({ img, area: isElementActuallyVisible(img) ? getElementArea(img) : 0 }))
      .filter(item => item.area > 0)
      .sort((a, b) => b.area - a.area)[0]?.img || null;
  }

  function findCurrentCloseupImageUrl(anchor) {
    const urls = new Set();
    const scope = getCloseupVisualScope(anchor);
    const currentSlide = getCurrentCarouselSlide(scope);
    if (currentSlide) {
      collectImageUrlsFromScope(currentSlide, urls);
      const currentSlideUrl = dedupePinimgUrls([...urls])[0];
      if (currentSlideUrl) return currentSlideUrl;
    }

    const currentImage = getLargestVisibleCloseupImage(scope);
    if (currentImage) {
      addPinimgUrl(urls, getBestCloseupImageUrl(currentImage));
      addPinimgUrl(urls, currentImage.currentSrc);
      addPinimgUrl(urls, currentImage.src);
      addPinimgUrl(urls, currentImage.getAttribute('srcset'));
      const currentImageUrl = dedupePinimgUrls([...urls])[0];
      if (currentImageUrl) return currentImageUrl;
    }

    collectImageUrlsFromScope(scope, urls);
    return dedupePinimgUrls([...urls])[0] || null;
  }

  function getLoadedPinimgImageUrl(img) {
    const url = img.currentSrc || img.src;
    return img.complete && img.naturalWidth && PINIMG_IMAGE_URL_RE.test(url) ? url : '';
  }

  function findReverseImageSearchUrl(anchor) {
    const scope = getCloseupVisualScope(anchor);
    if (scope === document) return '';
    const root = getCurrentCarouselSlide(scope) || scope;
    const images = root.matches?.('img') ? [root] : [...root.querySelectorAll('img')];
    let bestUrl = '';
    let bestArea = 0;
    for (const img of images) {
      const url = getLoadedPinimgImageUrl(img);
      if (!url || !isElementActuallyVisible(img)) continue;
      const area = getElementArea(img);
      if (area <= bestArea) continue;
      bestArea = area;
      bestUrl = url;
    }
    if (bestUrl) return bestUrl;
    const poster = root.querySelector('video[poster]')?.poster;
    return PINIMG_IMAGE_URL_RE.test(poster) ? poster : '';
  }

  function collectFocusedCarouselSlideUrls(scope, urls) {
    const root = scope?.querySelectorAll ? scope : document;
    root.querySelectorAll('[data-test-id="closeup-image"] ul li, ul[class*="carousel"] li').forEach(slide => {
      collectImageUrlsFromScope(slide, urls);
    });
    return urls;
  }

  function collectImageUrlsFromScope(scope, urls = new Set()) {
    if (!scope) return urls;
    const root = scope.querySelectorAll ? scope : document;
    root.querySelectorAll(
      '[data-test-id="pin-closeup-image"] video, ' +
      '[data-test-id="closeup-image"] video, ' +
      '[elementtiming*="MainPinImage"] ~ video, video'
    ).forEach(video => {
      addPinimgUrl(urls, video.poster);
      addPinimgUrl(urls, video.currentSrc);
      addPinimgUrl(urls, video.src);
    });

    const imgs = new Set();
    if (scope.matches?.('img')) imgs.add(scope);
    [
      '[data-test-id="closeup-image"] img',
      '[data-test-id="closeup-visual-container"] img',
      '[data-test-id="visual-content-container"] img',
      '[data-test-id="pin-closeup-image"] img',
      'img[elementtiming*="MainPinImage"]',
      'img[fetchpriority="high"]',
      'img[src*="pinimg.com"]',
      'img[srcset*="pinimg.com"]',
    ].forEach(selector => {
      root.querySelectorAll(selector).forEach(img => imgs.add(img));
    });

    imgs.forEach(img => {
      addPinimgUrl(urls, getBestCloseupImageUrl(img));
      addPinimgUrl(urls, img.currentSrc);
      addPinimgUrl(urls, img.src);
      addPinimgUrl(urls, img.getAttribute('src'));
      addPinimgUrl(urls, img.getAttribute('srcset'));
      addPinimgUrl(urls, img.getAttribute('data-src'));
      addPinimgUrl(urls, img.getAttribute('data-srcset'));
      [...img.attributes].forEach(attr => {
        if (/src|url|image/i.test(attr.name)) addPinimgUrlsFromText(urls, attr.value);
      });
    });

    root.querySelectorAll?.('[style*="pinimg.com"], source[srcset*="pinimg.com"], source[src*="pinimg.com"], [data-src*="pinimg.com"], [data-srcset*="pinimg.com"]').forEach(el => {
      addPinimgUrl(urls, el.getAttribute('src'));
      addPinimgUrl(urls, el.getAttribute('srcset'));
      addPinimgUrl(urls, el.getAttribute('data-src'));
      addPinimgUrl(urls, el.getAttribute('data-srcset'));
      addPinimgUrlsFromText(urls, el.getAttribute('style'));
    });
    addPinimgUrlsFromText(urls, root.innerHTML);
    return urls;
  }

  function findCarouselScroller(scope) {
    const root = scope?.querySelectorAll ? scope : document;
    const preferred = root.querySelector(
      '[data-test-id="closeup-image"] ul[class*="carousel"], ' +
      '[data-test-id="closeup-image"] ul, ' +
      'ul[class*="carousel"], ' +
      '[data-test-id="closeup-image"] [style*="overflow-x"]'
    );
    if (preferred && preferred.scrollWidth > preferred.clientWidth + 4) return preferred;
    return [...root.querySelectorAll('*')].find(el => {
      const style = getComputedStyle(el);
      return el.scrollWidth > el.clientWidth + 4 && /auto|scroll/.test(style.overflowX || '');
    }) || null;
  }

  function collectCloseupImageUrlsSync() {
    const urls = new Set();
    const scope = getCloseupVisualScope();
    collectFocusedCarouselSlideUrls(scope, urls);
    collectImageUrlsFromScope(scope, urls);
    if (!urls.size && scope !== document && !getFocusedCloseupRoot()) collectImageUrlsFromScope(document, urls);
    return dedupePinimgUrls([...urls]);
  }

  function findMainImageUrl(anchor) {
    return findCurrentCloseupImageUrl(anchor);
  }

  function fetchBinary(url) {
    return new Promise((res, rej) => {
      GM_xmlhttpRequest({
        method: 'GET', url, responseType: 'arraybuffer',
        // Referer is required — without it Pinterest's CDN returns 403
        headers: {
          'Referer': location.href,
          'Accept':  'image/webp,image/apng,image/*,*/*;q=0.8',
        },
        onload:  r => (r.status >= 200 && r.status < 300)
          ? res(r.response)
          : rej(new Error('HTTP ' + r.status)),
        onerror: e => rej(new Error('Network error: ' + (e && e.error || e))),
      });
    });
  }

  function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // Trigger an <a download> click. On iOS Safari / many WebViews the download
  // attribute is ignored for blob URLs, so we also open the URL in a new tab
  // so the user can Share → Save to Files. `revokeMs` controls how long the
  // blob URL is kept alive for that fallback.
  function triggerAnchorDownload(a, url, revokeMs = 10000) {
    a.style.display = 'none';
    document.body.appendChild(a);
    try { a.click(); } catch (_) {}
    if (IS_MOBILE && /iphone|ipad|ipod/i.test(navigator.userAgent)) {
      try { window.open(url, '_blank', 'noopener'); } catch (_) {}
    }
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, revokeMs);
  }

  // Save a Blob/buffer to disk with a verified outcome. Desktop managers with
  // GM_download report per-file success/failure (so backup history only
  // records files that really landed); everything else falls back to the
  // anchor click, which cannot be verified and is assumed to succeed.
  function saveFileVerified(bufOrBlob, filename) {
    return new Promise(resolve => {
      const blob = bufOrBlob instanceof Blob ? bufOrBlob : new Blob([bufOrBlob]);
      const url = URL.createObjectURL(blob);
      let settled = false;
      const anchorFallback = () => {
        if (settled) return;
        settled = true;
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        triggerAnchorDownload(a, url, IS_MOBILE ? 2000 : 10000);
        resolve(true);
      };
      if (!IS_MOBILE && typeof GM_download === 'function') {
        const done = ok => {
          if (settled) return;
          settled = true;
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          resolve(ok);
        };
        try {
          GM_download({
            url,
            name: filename,
            onload:    () => done(true),
            onerror:   () => done(false),
            ontimeout: () => done(false),
          });
          // Some managers never fire callbacks for blob URLs; blob downloads
          // are local so 30s is generous. Assume success rather than hang.
          setTimeout(() => done(true), 30000);
          return;
        } catch (_) { /* fall through to anchor */ }
      }
      anchorFallback();
    });
  }

  // Build a descending-quality URL queue for a pinimg.com image.
  // Tries originals first, then 736x, then 564x so we always get *something*
  // even when the /originals/ path is access-restricted for a given pin.
  // Converts any v1.pinimg.com video URL to the highest reliably available quality.
  // mc channel → 720p direct MP4; iht channel (Idea Pins) → 720w expMp4.
  function getHighestQualityVideoUrl(src) {
    const m = src.match(/v1\.pinimg\.com\/videos\/(mc|iht)\/(?:expMp4|720p|hls)\/([a-f0-9]{2}\/[a-f0-9]{2}\/[a-f0-9]{2}\/[a-f0-9]{32,})/i);
    if (!m) return src;
    const [, channel, hash] = m;
    return channel === 'iht'
      ? `https://v1.pinimg.com/videos/iht/expMp4/${hash}_720w.mp4`
      : `https://v1.pinimg.com/videos/mc/720p/${hash}.mp4`;
  }

  function pinimgFallbackQueue(url) {
    if (!url) return [url];
    const m = url.match(
      /^(https?:\/\/i\.pinimg\.com)\/(?:originals|\d+x)(\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/.+)$/i
    );
    if (m) {
      const [, base, path] = m;
      // Downloads can afford the closeup-style original-extension probe
      // (jpg thumbnails are often stored as png/webp originals). Grid display
      // still uses the short candidate list to avoid extra feed requests.
      // Sized copies are stored as .jpg whatever the original's type, so a
      // .png/.webp seed (a guessed original) still has a size that exists.
      const jpgPath = path.replace(/\.[^.]+$/, '.jpg');
      return [...new Set([...pinimgOriginalCandidates(base, path, true),
        base + '/736x' + jpgPath, base + '/564x' + path, base + '/564x' + jpgPath])];
    }
    // Any other i.pinimg.com image URL (non-standard size prefix or path): still
    // derive smaller-size candidates so a captured pin is never dropped just
    // because its original/current size 403/404s. Best-available beats nothing.
    const g = url.match(/^(https?:\/\/i\.pinimg\.com)\/[^/]+(\/.+)$/i);
    if (g) {
      const [, base, path] = g;
      return [...new Set([url, base + '/736x' + path, base + '/564x' + path, base + '/236x' + path])];
    }
    return [url];
  }

  async function fetchBestImageBuffer(imageUrl) {
    for (const u of pinimgFallbackQueue(imageUrl)) {
      try { return await fetchBinary(u); } catch (_) {}
    }
    return null;
  }

  function buildImageDownloadName(buf, filename, finalExt) {
    const ext = finalExt || detectFileType(new Uint8Array(buf));
    const explicitTitle = stripKnownExt(sanitizeFilename(filename || ''));
    const pageTitle = stripKnownExt(extractPinTitle() || '');
    const basePart = explicitTitle || pageTitle || makeFallbackPinName();
    return basePart + ext;
  }

  async function saveImageBuffer(buf, filename) {
    if (!buf) return false;
    const rawExt = detectFileType(new Uint8Array(buf));
    let finalBuf = buf;
    let finalExt = rawExt;
    if (get('convertWebpToPng') && rawExt === '.webp') {
      finalBuf = await convertImageBuffer(buf, '.webp', '.png');
      if (finalBuf !== buf) finalExt = '.png';
    }
    try {
      const a = document.createElement('a');
      const url = URL.createObjectURL(new Blob([finalBuf]));
      a.href = url;
      a.download = buildImageDownloadName(finalBuf, filename, finalExt);
      triggerAnchorDownload(a, url, 10000);
      bumpStat('statShowImagesDownloaded', 'statCountImagesDownloaded');
      return true;
    } catch (_) {
      return false;
    }
  }

  async function downloadSingle(imageUrl, filename) {
    if (!imageUrl) return false;
    const buf = await fetchBestImageBuffer(imageUrl);
    return saveImageBuffer(buf, filename);
  }

  async function downloadCloseupImages(urls, title, onProgress) {
    urls = dedupePinimgUrls((urls || []).filter(Boolean));
    if (!urls.length) return 0;
    const base = stripKnownExt(sanitizeFilename(title || extractPinTitle() || makeFallbackPinName()));
    let saved = 0;
    for (let i = 0; i < urls.length; i++) {
      const name = urls.length > 1 ? `${base} - ${i + 1}` : base;
      onProgress?.('fetch', i + 1, urls.length);
      if (await downloadSingle(urls[i], name)) saved++;
      onProgress?.('saved', saved, urls.length);
      if (urls.length > 1) await wait(300);
    }
    onProgress?.('done', saved, urls.length);
    return saved;
  }

  function initDownloadFixer() {
    if (!get('downloadFixer')) return;
    document.addEventListener('click', e => {
      if (isPowerMenuEvent(e)) return;
      if (!get('downloadFixer')) return;
      const target = e.target.closest(
        '[data-test-id*="download"], [aria-label*="ownload" i], ' +
        'button[id*="download"], [role="menuitem"]'
      );
      if (!target) return;
      if (target.closest('#pe-closeup-image-dl-slot, #pe-reverse-image-search-slot, #pe-reverse-image-search-menu')) return;
      const text   = (target.textContent || '').toLowerCase();
      const testId = target.getAttribute('data-test-id') || '';
      const aria   = (target.getAttribute('aria-label') || '').toLowerCase();
      const isDownload = text.includes('download') || testId.includes('download') || aria.includes('download');
      if (!isDownload) return;
      if (focusedCloseupIsVideoPin(target)) {
        e.preventDefault();
        e.stopPropagation();
        downloadCurrentCloseupMedia(target).catch(err => debugLog('warn', 'downloadCurrentCloseupMedia failed:', err));
        return;
      }
      const url = findMainImageUrl(target);
      // Only intercept if we found the image URL; otherwise let Pinterest's native handler work
      if (url) {
        e.preventDefault();
        e.stopPropagation();
        downloadSingle(url, extractFocusedPinTitle(target)).catch(err => debugLog('warn', 'downloadSingle failed:', err));
      }
    }, true);
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: QUICK DOWNLOAD BUTTON
  // ═══════════════════════════════════════════════════════════════════
  let _closeupImageDlObs = null;
  let _closeupImageDlRetry = null;
  let _reverseImageSearchRetry = null;
  let _mobileCloseupActionObs = null;
  let _mobileCloseupActionObservedRoot = null;
  let _mobileCloseupActionRefresh = null;
  let _mobileCloseupActionSignature = '';
  let _pinCardQuickDownloadObs = null;
  let _pinCardQuickDownloadRescan = null;
  let _pinCardQuickDownloadPendingRoots = new Set();

  const PIN_CARD_QUICK_DOWNLOAD_SELECTOR = '[data-test-id="pin"], [data-grid-item="true"], [data-test-id="pinWrapper"]';
  const MOBILE_DEFAULT_ACTION_SLOT_SELECTORS = [
    '[data-test-id="react-button"], [data-test-id="reaction-count"]',
    '[data-test-id="comment-button"]',
    '[data-test-id="share-button-group"], [data-test-id="share-button-no-animation"]',
    '[data-test-id="context-menu-button"], [data-test-id="ellipsis-button"], [data-test-id="more-actions-button"]',
  ];

  function getDesktopCloseupActionItems() {
    return document.querySelector(
      '[data-test-id="closeup-action-items"][role="list"], ' +
      '[data-test-id="closeup-action-items"], ' +
      '[data-test-id="closeupActionBar"] [role="list"]'
    );
  }

  function getMobileCloseupActionItems() {
    return document.querySelector('[data-test-id="closeup-pin-action-items"]');
  }

  function getCloseupActionItems() {
    return IS_MOBILE ? getMobileCloseupActionItems() : getDesktopCloseupActionItems();
  }

  function supportsCloseupActionBarEnhancements() {
    return /\/pin\/\d/i.test(location.pathname);
  }

  // Pinterest's obfuscated action-bar class names change every deploy. Learn the
  // current slot wrapper class from a known native button instead of hard-coding
  // .oRZ5_s. Falls back to .oRZ5_s and then to [role="listitem"] if learning fails.
  let _learnedActionSlotClass = '';
  const NATIVE_ACTION_BUTTON_SELECTORS = [
    '[data-test-id="react-button"]',
    '[data-test-id="comment-button"]',
    'button[aria-label="Comments"]',
    '[data-test-id="closeup-share-button"]',
    '[data-test-id="closeup-more-options"]',
    '[data-test-id="context-menu-button"]',
    '[data-test-id="ellipsis-button"]',
    '[data-test-id="more-actions-button"]',
    'button[aria-label="More actions"]',
  ];

  function learnActionBarClasses() {
    if (_learnedActionSlotClass) return;
    const row = getCloseupActionIconRow();
    if (!row) return;
    for (const child of row.children) {
      if (!child.querySelector) continue;
      if (NATIVE_ACTION_BUTTON_SELECTORS.some(sel => child.querySelector(sel))) {
        const firstClass = (child.className || '').split(/\s+/).filter(Boolean)[0];
        if (firstClass) {
          _learnedActionSlotClass = firstClass;
          debugLog('log', 'Learned action-bar slot class:', _learnedActionSlotClass);
        }
        break;
      }
    }
  }

  function getActionSlotSelector() {
    if (_learnedActionSlotClass) return '.' + _learnedActionSlotClass;
    return '.oRZ5_s';
  }

  function getCloseupActionIconRow() {
    const actionItems = getCloseupActionItems();
    if (!actionItems) return null;
    if (IS_MOBILE) return actionItems;
    const rows = [...actionItems.children].filter(el => el.querySelector?.('[role="listitem"]'));
    return rows.find(row => row.querySelector(
      '[data-test-id="react-button"], button[aria-label="Comments"], ' +
      '[data-test-id="closeup-share-button"], [data-test-id="closeup-more-options"]'
    )) || rows[0] || actionItems;
  }

  function findCloseupActionSlot(row, selector) {
    if (!row?.querySelectorAll) return null;
    learnActionBarClasses();
    const slotSelector = getActionSlotSelector();
    for (const slot of row.querySelectorAll(`:scope > ${slotSelector}`)) {
      if (slot.querySelector(selector)) return slot;
    }
    const found = row.querySelector(selector)?.closest(`${slotSelector}, [role="listitem"]`) || null;
    if (!found) return null;
    let direct = found;
    while (direct && direct.parentElement !== row) direct = direct.parentElement;
    return direct || null;
  }

  function isMobileCloseupActionRow(row) {
    return IS_MOBILE && !!row?.matches?.('[data-test-id="closeup-pin-action-items"]');
  }

  function isVisibleActionSlot(slot) {
    if (!slot?.isConnected) return false;
    const style = getComputedStyle(slot);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = slot.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getMobileVisibleDefaultActionSlotCount(row = getMobileCloseupActionItems()) {
    if (!isMobileCloseupActionRow(row)) return 0;
    return MOBILE_DEFAULT_ACTION_SLOT_SELECTORS.reduce((count, selector) => {
      const slot = findCloseupActionSlot(row, selector);
      return count + (isVisibleActionSlot(slot) ? 1 : 0);
    }, 0);
  }

  function getMobileCloseupActionSignature(row = getMobileCloseupActionItems(), wantsDownload = true, wantsReverse = true, showReverse = false) {
    if (!isMobileCloseupActionRow(row)) return 'no-row';
    const defaultCount = getMobileVisibleDefaultActionSlotCount(row);
    const hasDownload = !!document.getElementById('pe-closeup-image-dl-slot');
    const hasReverse = !!document.getElementById('pe-reverse-image-search-slot');
    return [
      defaultCount,
      wantsDownload ? 1 : 0,
      wantsReverse ? 1 : 0,
      showReverse ? 1 : 0,
      hasDownload ? 1 : 0,
      hasReverse ? 1 : 0,
      row.childElementCount,
    ].join(':');
  }

  function shouldShowMobileReverseImageSearchButton(row = getMobileCloseupActionItems()) {
    if (!IS_MOBILE) return true;
    if (!supportsCloseupActionBarEnhancements()) return false;
    if (!get('reverseImageSearchButton') || get('hideReverseImageSearchButton')) return false;
    if (!isMobileCloseupActionRow(row)) return false;
    return getMobileVisibleDefaultActionSlotCount(row) < MOBILE_DEFAULT_ACTION_SLOT_SELECTORS.length;
  }

  function findMobileMoreActionSlot(row) {
    return findCloseupActionSlot(row,
      '[data-test-id="context-menu-button"], [data-test-id="ellipsis-button"], [data-test-id="more-actions-button"], button[aria-label="More actions"]'
    );
  }

  function insertCloseupActionSlot(iconRow, slot, kind) {
    if (isMobileCloseupActionRow(iconRow)) {
      const moreSlot = findMobileMoreActionSlot(iconRow);
      if (kind === 'reverse') {
        const downloadSlot = document.getElementById('pe-closeup-image-dl-slot');
        if (downloadSlot && downloadSlot.parentElement === iconRow) {
          iconRow.insertBefore(slot, downloadSlot.nextSibling);
          return;
        }
      } else {
        const reverseSlot = document.getElementById('pe-reverse-image-search-slot');
        if (reverseSlot && reverseSlot.parentElement === iconRow) {
          iconRow.insertBefore(slot, reverseSlot);
          return;
        }
      }
      iconRow.insertBefore(slot, moreSlot || null);
      return;
    }

    const shareSlot = findCloseupActionSlot(iconRow,
      '[data-test-id="closeup-share-button"], button[aria-label*="Share" i], div[aria-label="Share"]'
    );
    const moreSlot = findCloseupActionSlot(iconRow,
      '[data-test-id="closeup-more-options"], [data-test-id="closeup-action-bar-button"], button[aria-label="More actions"]'
    );
    iconRow.insertBefore(slot, shareSlot || moreSlot || null);
  }

  function stopCloseupActionEvent(e) {
    e.stopPropagation();
    e.stopImmediatePropagation?.();
  }

  function absorbCloseupActionEvents(el) {
    if (!el || el.__peActionEventsAbsorbed) return;
    el.__peActionEventsAbsorbed = true;
    ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend'].forEach(type => {
      el.addEventListener(type, stopCloseupActionEvent, { capture: true });
    });
  }

  function removeCloseupImageDownloadButton() {
    _closeupImageDlRetry?.cancel?.();
    const el = document.getElementById('pe-closeup-image-dl-slot');
    if (el) el.remove();
  }

  function getFocusedCloseupVideoScope(anchor) {
    const focusedRoot = getFocusedCloseupRoot(anchor);
    if (!focusedRoot) return null;
    return getCloseupScopePart(focusedRoot,
      '[data-test-id="closeup-visual-container"], ' +
      '[data-test-id="visual-content-container"], ' +
      '[data-test-id="story-pin-video-block"], ' +
      '[data-test-id="story-pin-full-bleed-slideshow-mweb"], ' +
      '[data-test-id="pin-closeup-image"], ' +
      '[data-test-id="closeup-image"]'
    ) || focusedRoot;
  }

  function getFocusedVideoHash(vid) {
    if (!vid) return '';
    const values = [
      vid.closest?.('[data-video-signature]')?.getAttribute('data-video-signature'),
      vid.getAttribute?.('data-video-signature'),
      vid.getAttribute?.('poster'),
      vid.poster,
      findPinterestVideoSrc(vid),
      getVideoSrc(vid),
    ];
    for (const source of vid.querySelectorAll?.('source') || []) {
      values.push(source.getAttribute('src'), source.getAttribute('data-src'));
    }
    for (const value of values) {
      const hash = extractPinterestVideoHashFromText(value);
      if (hash) return hash;
    }
    return '';
  }

  function getMatchingInterceptedVideoUrls(focusedHash) {
    if (!focusedHash) return [];
    return (_interceptedVideoUrlsByHash.get(focusedHash) || [])
      .filter(url => extractPinterestVideoHashFromText(url) === focusedHash)
      .map(url => getHighestQualityVideoUrl(url))
      .filter((url, i, arr) => url && !/\.m3u8/i.test(url) && arr.indexOf(url) === i);
  }

  function getFocusedCloseupVideoElement(anchor) {
    const scope = getFocusedCloseupVideoScope(anchor);
    if (!scope) return null;
    const selectors = [
      'video[data-test-id="duplo-hls-video"]',
      '[data-test-id="pin-closeup-image"] video',
      '[data-test-id="duplo-hls-video"] video',
      '[data-test-id="story-pin-video-block"] video',
      '[data-test-id="pinrep-video"] video',
      '[data-test-id="closeup-expanded-view"] video',
      '[data-test-id="closeup-image"] video',
      '[data-test-id="closeup-visual-container"] video',
      'video',
    ].join(', ');
    return [...(scope.querySelectorAll?.(selectors) || [])]
      .map(vid => ({
        vid,
        area: getElementArea(vid),
        hasHash: !!getFocusedVideoHash(vid),
        hasUsableSrc: !!(findPinterestVideoSrc(vid) || getVideoSrc(vid)),
        visible: isElementActuallyVisible(vid),
      }))
      .filter(item => item.hasHash || item.hasUsableSrc)
      .sort((a, b) => Number(b.visible) - Number(a.visible) || b.area - a.area)[0]?.vid || null;
  }

  function buildPinterestVideoDownloadUrlsFromHash(focusedHash, preferredBucket) {
    if (!focusedHash) return [];
    const buckets = preferredBucket ? [preferredBucket] : ['mc', 'iht'];
    const urls = [];
    buckets.forEach(bucket => {
      const variants = IS_MOBILE
        ? [
            ...(bucket === 'iht' ? [`https://v1.pinimg.com/videos/iht/expMp4/${focusedHash}_720w.mp4`] : []),
            `https://v1.pinimg.com/videos/${bucket}/expMp4/${focusedHash}_t1.mp4`,
            `https://v1.pinimg.com/videos/${bucket}/expMp4/${focusedHash}_t2.mp4`,
            `https://v1.pinimg.com/videos/${bucket}/expMp4/${focusedHash}_t3.mp4`,
            `https://v1.pinimg.com/videos/${bucket}/expMp4/${focusedHash}_t4.mp4`,
            `https://v1.pinimg.com/videos/${bucket}/720p/${focusedHash}.mp4`,
          ]
        : [
            // Idea-pin (iht) videos usually exist only as _720w/_540w.
            ...(bucket === 'iht' ? [`https://v1.pinimg.com/videos/iht/expMp4/${focusedHash}_720w.mp4`] : []),
            `https://v1.pinimg.com/videos/${bucket}/720p/${focusedHash}.mp4`,
            `https://v1.pinimg.com/videos/${bucket}/expMp4/${focusedHash}_t4.mp4`,
            `https://v1.pinimg.com/videos/${bucket}/expMp4/${focusedHash}_t3.mp4`,
            `https://v1.pinimg.com/videos/${bucket}/expMp4/${focusedHash}_t2.mp4`,
            `https://v1.pinimg.com/videos/${bucket}/expMp4/${focusedHash}_t1.mp4`,
          ];
      if (bucket === 'iht') variants.push(`https://v1.pinimg.com/videos/iht/expMp4/${focusedHash}_540w.mp4`);
      urls.push(...variants);
    });
    return urls.filter((u, i, a) => u && a.indexOf(u) === i);
  }

  function buildPinterestVideoDownloadUrls(rawSrc) {
    const rawText = String(rawSrc || '');
    if (!rawText || (/i\.pinimg\.com/i.test(rawText) && !rawText.toLowerCase().includes('videos/thumbnails/originals'))) return [];
    const bestUrl = getHighestQualityVideoUrl(rawText);
    const safeRawSrc = rawText && !/\.m3u8/i.test(rawText) ? rawText : null;
    const m = rawText.match(/v1\.pinimg\.com\/videos\/(mc|iht)\/(?:expMp4|720p|hls)\/([a-f0-9]{2}\/[a-f0-9]{2}\/[a-f0-9]{2}\/[a-f0-9]{32,})/i);
    const focusedHash = extractPinterestVideoHashFromText(rawText);
    const bucket = getPinterestVideoCdnBucket(rawText);
    if (m && m[1] === 'mc') {
      return (IS_MOBILE
        ? [
            `https://v1.pinimg.com/videos/mc/expMp4/${m[2]}_t1.mp4`,
            `https://v1.pinimg.com/videos/mc/expMp4/${m[2]}_t2.mp4`,
            `https://v1.pinimg.com/videos/mc/expMp4/${m[2]}_t3.mp4`,
            `https://v1.pinimg.com/videos/mc/expMp4/${m[2]}_t4.mp4`,
            `https://v1.pinimg.com/videos/mc/720p/${m[2]}.mp4`,
            safeRawSrc,
          ]
        : [
            `https://v1.pinimg.com/videos/mc/720p/${m[2]}.mp4`,
            `https://v1.pinimg.com/videos/mc/expMp4/${m[2]}_t4.mp4`,
            `https://v1.pinimg.com/videos/mc/expMp4/${m[2]}_t3.mp4`,
            `https://v1.pinimg.com/videos/mc/expMp4/${m[2]}_t2.mp4`,
            `https://v1.pinimg.com/videos/mc/expMp4/${m[2]}_t1.mp4`,
            safeRawSrc,
          ]).filter((u, i, a) => u && a.indexOf(u) === i);
    }
    if (focusedHash) {
      return [...buildPinterestVideoDownloadUrlsFromHash(focusedHash, bucket), bestUrl, safeRawSrc]
        .filter((u, i, a) => u && !/\.m3u8/i.test(u) && !/i\.pinimg\.com/i.test(u) && a.indexOf(u) === i);
    }
    return [bestUrl, safeRawSrc].filter((u, i, a) => u && !/\.m3u8/i.test(u) && a.indexOf(u) === i);
  }

  function getCurrentPinIdFromLocation() {
    return String(location.pathname || '').match(/\/pin\/(\d+)/i)?.[1] || '';
  }

  function parsePinterestRelayCompletedCall(text) {
    const raw = String(text || '');
    const marker = '__PWS_RELAY_REGISTER_COMPLETED_REQUEST__(';
    const start = raw.indexOf(marker);
    if (start === -1) return null;

    const args = [];
    let depth = 0;
    let quote = '';
    let escaped = false;
    let argStart = start + marker.length;

    for (let i = argStart; i < raw.length; i += 1) {
      const ch = raw[i];
      if (quote) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === '{' || ch === '[' || ch === '(') {
        depth += 1;
        continue;
      }
      if (ch === '}' || ch === ']' || ch === ')') {
        if (ch === ')' && depth === 0) {
          args.push(raw.slice(argStart, i).trim());
          break;
        }
        depth = Math.max(0, depth - 1);
        continue;
      }
      if (ch === ',' && depth === 0) {
        args.push(raw.slice(argStart, i).trim());
        argStart = i + 1;
      }
    }

    if (args.length < 2) return null;
    try {
      const requestArg = JSON.parse(args[0]);
      const requestText = typeof requestArg === 'string' ? decodeURIComponent(requestArg) : JSON.stringify(requestArg);
      const request = JSON.parse(requestText);
      const response = JSON.parse(args[1]);
      return { request, variables: request?.variables || {}, response };
    } catch {
      return null;
    }
  }

  function findCurrentPinDataFromRelayScripts(pinId) {
    if (!pinId) return null;
    for (const script of document.querySelectorAll('script[data-relay-completed-request="true"]')) {
      const parsed = parsePinterestRelayCompletedCall(script.textContent || '');
      const variables = parsed?.variables;
      if (String(variables?.pinId || '') !== pinId) continue;
      const candidates = [
        parsed.response?.data?.v3GetPinQueryv2?.data,
        parsed.response?.data?.v3GetPinQuery?.data,
        parsed.response?.data?.pin,
        parsed.response?.resource_response?.data,
      ].filter(Boolean);
      for (const candidate of candidates) {
        if (candidate?.entityId && String(candidate.entityId) !== pinId) continue;
        return candidate;
      }
    }
    return null;
  }

  function collectPinterestDataStrings(pinData) {
    const strings = [];
    const seenObjects = new WeakSet();

    function walk(value) {
      if (!value) return;
      if (typeof value === 'string') {
        strings.push(value);
        return;
      }
      if (typeof value !== 'object') return;
      if (seenObjects.has(value)) return;
      seenObjects.add(value);
      if (Array.isArray(value)) {
        value.forEach(walk);
        return;
      }
      Object.keys(value).forEach(key => walk(value[key]));
    }

    walk(pinData);
    return strings;
  }

  function collectVideoDownloadUrlsFromPinterestData(pinData) {
    if (!pinData) return [];
    const roots = [
      pinData.videoList720P,
      pinData.videoDataV2?.videoList720P,
      pinData.storyPinData,
      pinData.videoDataV2,
      pinData.videos,
      pinData.video,
      // PinResource API (fetchPinResourceData) uses snake_case; the relay
      // data above is camelCase. Idea-pin videos live only in story_pin_data.
      pinData.story_pin_data,
      pinData.video_list,
      pinData.carousel_data,
    ].filter(Boolean);
    const strings = roots.flatMap(collectPinterestDataStrings);

    const directUrls = [];
    const fallbackUrls = [];
    strings.forEach(value => {
      const text = String(value || '');
      if (/v1\.pinimg\.com\/videos/i.test(text)) {
        if (/\.mp4(?:[?#]|$)/i.test(text)) {
          directUrls.push(text, ...buildPinterestVideoDownloadUrls(text));
        } else {
          fallbackUrls.push(...buildPinterestVideoDownloadUrls(text));
        }
      }
      if (/videos\/thumbnails\/originals/i.test(text)) {
        const hash = extractPinterestVideoHashFromText(text);
        if (hash) {
          fallbackUrls.push(
            ...buildPinterestVideoDownloadUrlsFromHash(hash, 'iht'),
            ...buildPinterestVideoDownloadUrlsFromHash(hash, 'mc')
          );
        }
      }
    });

    return [...directUrls, ...fallbackUrls]
      .filter((url, i, arr) => url && !/^blob:/i.test(url) && !/\.m3u8(?:[?#]|$)/i.test(url) && !/i\.pinimg\.com/i.test(url) && arr.indexOf(url) === i);
  }

  // ── Real network API (SPA-safe) ─────────────────────────────────────
  // Embedded relay scripts only describe the originally-loaded pin, so after
  // in-app navigation they have nothing for the tapped pin and the closeup
  // <video> is often not rendered yet. The pin id in the URL is always
  // correct, so fetching Pinterest's own PinResource API by that id resolves
  // the real video regardless of DOM/relay staleness.
  const _apiPinDataCache = new Map();

  function setApiPinDataCache(pinId, value) {
    if (!_apiPinDataCache.has(pinId) && _apiPinDataCache.size >= 500) {
      const firstKey = _apiPinDataCache.keys().next().value;
      _apiPinDataCache.delete(firstKey);
    }
    _apiPinDataCache.set(pinId, value);
  }

  function readCsrfCookie() {
    const m = String(document.cookie || '').match(/(?:^|;\s*)csrftoken=([^;]*)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  // Generic Pinterest internal resource GET. Resolves the resource_response
  // object ({ data, bookmark, … }) or null on any failure.
  function fetchPinterestResource(resourceName, options, { sourceUrl = location.pathname, timeout = 15000 } = {}) {
    return new Promise(resolve => {
      const data = JSON.stringify({ options, context: {} });
      const url = location.origin +
        '/resource/' + resourceName + '/get/?source_url=' +
        encodeURIComponent(sourceUrl) +
        '&data=' + encodeURIComponent(data);
      GM_xmlhttpRequest({
        method: 'GET', url,
        headers: {
          'Accept': 'application/json, text/javascript, */*; q=0.01',
          'X-Requested-With': 'XMLHttpRequest',
          'X-CSRFToken': readCsrfCookie(),
          // Since late 2026 /resource/ answers 403 "Invalid Resource Request"
          // unless the request names a real web-app page handler. It does
          // not have to match the current page, only be a known handler.
          'X-Pinterest-PWS-Handler': /^\/pin\//.test(sourceUrl) ? 'www/pin/[id].js' : 'www/[username]/[slug].js',
          'X-Pinterest-Source-Url': sourceUrl,
          'X-Pinterest-AppState': 'active',
        },
        onload: r => {
          try {
            if (r.status >= 200 && r.status < 300) {
              const json = JSON.parse(r.responseText);
              resolve((json && json.resource_response) || null);
              return;
            }
            debugLog('warn', 'fetchPinterestResource', resourceName, 'returned status', r.status);
          } catch (e) {
            debugLog('warn', 'fetchPinterestResource', resourceName, 'parse error', e);
          }
          resolve(null);
        },
        onerror:   () => { debugLog('warn', 'fetchPinterestResource', resourceName, 'network error'); resolve(null); },
        ontimeout: () => { debugLog('warn', 'fetchPinterestResource', resourceName, 'timeout'); resolve(null); },
        timeout,
      });
    });
  }

  function fetchPinResourceData(pinId) {
    if (!pinId) return Promise.resolve(null);
    if (_apiPinDataCache.has(pinId)) return Promise.resolve(_apiPinDataCache.get(pinId));
    return fetchPinterestResource(
      'PinResource',
      { id: String(pinId), field_set_key: 'detailed' },
      { sourceUrl: '/pin/' + pinId + '/', timeout: 4000 }
    ).then(rr => {
      const parsed = (rr && rr.data) || null;
      if (parsed) setApiPinDataCache(pinId, parsed);
      return parsed;
    });
  }

  // True when the API data clearly describes a video/idea-video pin (used to
  // refuse the poster-image fallback for a confirmed video).
  function apiDataIsVideoPin(pinData) {
    if (!pinData) return false;
    if (collectVideoDownloadUrlsFromPinterestData(pinData).length) return true;
    return collectPinterestDataStrings(pinData).some(text =>
      /videos\/thumbnails\/originals|v1\.pinimg\.com\/videos|videoDataV2|videoList720P/i.test(String(text || '')));
  }

  async function fetchApiVideoDownload(pinId) {
    const pinData = await fetchPinResourceData(pinId);
    if (!pinData) return null;
    const urls = collectVideoDownloadUrlsFromPinterestData(pinData);
    if (!urls.length) return null;
    return { urls, rawSrc: urls[0], pinId, source: 'api' };
  }

  function cacheMobilePinVideoDownload(pinId, download) {
    if (!pinId || !download?.urls?.length) return download;
    _mobilePinVideoDownloadCache.set(pinId, download);
    while (_mobilePinVideoDownloadCache.size > 6) {
      const oldestKey = _mobilePinVideoDownloadCache.keys().next().value;
      _mobilePinVideoDownloadCache.delete(oldestKey);
    }
    return download;
  }

  function findMobileCurrentPinVideoDownload(anchor) {
    if (!IS_MOBILE) return null;
    const pinId = getCurrentPinIdFromLocation();
    if (!pinId) return null;
    const cached = _mobilePinVideoDownloadCache.get(pinId);
    if (cached?.urls?.length) return cached;

    const pinData = findCurrentPinDataFromRelayScripts(pinId);
    const urls = collectVideoDownloadUrlsFromPinterestData(pinData);
    if (!urls.length) return null;
    return cacheMobilePinVideoDownload(pinId, {
      urls,
      rawSrc: urls[0],
      pinId,
      source: 'mobile-relay',
      anchor,
    });
  }

  function findCurrentCloseupVideoDownload(anchor) {
    const vid = getFocusedCloseupVideoElement(anchor);
    if (!vid) return null;
    const rawSrc = findPinterestVideoSrc(vid);
    const focusedHash = getFocusedVideoHash(vid);
    const urls = [
      ...getMatchingInterceptedVideoUrls(focusedHash),
      ...buildPinterestVideoDownloadUrls(rawSrc),
      ...buildPinterestVideoDownloadUrlsFromHash(focusedHash, getPinterestVideoCdnBucket(rawSrc)),
    ].filter((u, i, a) => u && !/^blob:/i.test(u) && !/i\.pinimg\.com/i.test(u) && a.indexOf(u) === i);
    return urls.length ? { urls, rawSrc: rawSrc || urls[0], element: vid, focusedHash } : null;
  }

  function focusedScopeHasGifSignal(scope) {
    if (!scope?.querySelector) return false;
    if (isMobileGifPin(scope)) return true;
    const gifVideo = scope.querySelector('video');
    if (gifVideo && isGifVideo(gifVideo, scope)) return true;
    return false;
  }

  function focusedPinDataHasVideoSignal() {
    const pinId = getCurrentPinIdFromLocation();
    const pinData = findCurrentPinDataFromRelayScripts(pinId);
    if (!pinData) return false;
    if (collectVideoDownloadUrlsFromPinterestData(pinData).length) return true;
    return collectPinterestDataStrings(pinData).some(text => /videos\/thumbnails\/originals|v1\.pinimg\.com\/videos|videoDataV2|videoList720P/i.test(text));
  }

  // Is the focused closeup a video pin? Uses signals available *before* the
  // HLS blob attaches so we can block poster-image fallback while video data resolves.
  function focusedCloseupIsVideoPin(anchor) {
    const scope = getFocusedCloseupVideoScope(anchor) || getFocusedCloseupRoot(anchor);
    if (!scope || !scope.querySelector) return false;
    if (focusedScopeHasGifSignal(scope)) return false;
    if (scope.querySelector(
      'video[data-test-id="duplo-hls-video"], ' +
      '[data-test-id="duplo-hls-video"], ' +
      '[data-video-signature], ' +
      'video[poster], ' +
      'img[src*="/videos/thumbnails/"], ' +
      'img[srcset*="/videos/thumbnails/"]'
    )) return true;
    const badge = scope.querySelector('[data-test-id="PinTypeIdentifier"]');
    if (badge && /video|watch/i.test(badge.textContent || '')) return true;
    try { if (isVideoPin(scope)) return true; } catch (_) {}
    return focusedPinDataHasVideoSignal();
  }

  // Derive the Pinterest video hash from the focused closeup scope directly
  // (signature attr / video poster / thumbnail URL) — synchronously available
  // even before getFocusedCloseupVideoElement can resolve a usable <video>.
  function deriveFocusedCloseupVideoHash(anchor) {
    const scope = getFocusedCloseupVideoScope(anchor) || getFocusedCloseupRoot(anchor);
    if (!scope || !scope.querySelectorAll) return '';
    const vidEl = scope.querySelector('video[data-test-id="duplo-hls-video"], video');
    if (vidEl) { const h = getFocusedVideoHash(vidEl); if (h) return h; }
    const texts = [];
    scope.querySelectorAll('[data-video-signature]')
      .forEach(el => texts.push(el.getAttribute('data-video-signature')));
    scope.querySelectorAll('video[poster], img[src*="/videos/"]')
      .forEach(el => texts.push(el.getAttribute('poster') || el.getAttribute('src')));
    for (const t of texts) { const h = extractPinterestVideoHashFromText(t); if (h) return h; }
    return '';
  }

  // Confirmed-video pins must never fall through to the poster still. Retry
  // briefly: the hash/relay data and the HLS src often appear a few hundred ms
  // after the closeup opens, which is exactly the race that produced random
  // still-frame downloads on mobile.
  async function resolveFocusedVideoDownloadWithRetry(anchor) {
    const pinId = getCurrentPinIdFromLocation();
    for (let attempt = 0; attempt < 6; attempt++) {
      const direct = (IS_MOBILE ? findMobileCurrentPinVideoDownload(anchor) : null)
        || findCurrentCloseupVideoDownload(anchor);
      if (direct?.urls?.length) return direct;
      const hash = deriveFocusedCloseupVideoHash(anchor);
      if (hash) {
        const urls = [
          ...getMatchingInterceptedVideoUrls(hash),
          ...buildPinterestVideoDownloadUrlsFromHash(hash),
        ].filter((u, i, a) => u && !/^blob:/i.test(u) && !/i\.pinimg\.com/i.test(u) && a.indexOf(u) === i);
        if (urls.length) return { urls, rawSrc: urls[0], focusedHash: hash };
      }
      // The in-page hash path covers nearly all cases instantly. Only fall
      // back to the network API on the final attempts so a slow/dead API
      // never stalls the fast path (pin id from URL is SPA-safe).
      if (attempt >= 4) {
        const apiDownload = await fetchApiVideoDownload(pinId);
        if (apiDownload?.urls?.length) return apiDownload;
      }
      await new Promise(r => setTimeout(r, 250));
    }
    return null;
  }

  // Mobile gif closeups render the pin as a static JPEG <img> — no gif badge or
  // test-id distinguishes them from a photo — while the animated file lives at
  // /originals/<hash>.gif. Detect a gif from any available page signal so the
  // download can prefer the animated file instead of saving the still frame.
  function focusedCloseupLooksLikeGif(scope) {
    const root = scope?.querySelectorAll ? scope : null;
    if (root) {
      if (isMobileGifPin(root)) return true;
      for (const img of root.querySelectorAll('img')) {
        const attrs = (img.getAttribute('srcset') || '') + ' ' + (img.currentSrc || '') + ' ' +
          (img.getAttribute('src') || '') + ' ' + (img.getAttribute('data-src') || '');
        if (/\.gif(?:[?"\s]|$)/i.test(attrs)) return true;
      }
      if (/i\.pinimg\.com\/[^"'\\)\s]*\.gif/i.test(root.innerHTML || '')) return true;
      const badge = root.querySelector('[data-test-id="PinTypeIdentifier"]');
      if (badge && /gif|animated/i.test(badge.textContent || '')) return true;
    }
    const pinData = findCurrentPinDataFromRelayScripts(getCurrentPinIdFromLocation());
    if (pinData && collectPinterestDataStrings(pinData).some(s => /\.gif(?:[?"\\]|$)/i.test(String(s || '')))) return true;
    return false;
  }

  // Returns the animated .gif URL to prefer for a gif closeup, or null. Only the
  // /originals/<hash>.gif derived from the still is returned; callers must keep
  // the still as a fallback so a false positive can never break a photo download.
  function resolveFocusedCloseupGifUrl(scope, imageUrl) {
    if (!imageUrl) return null;
    if (/\.gif(?:[?#]|$)/i.test(imageUrl)) return imageUrl; // closeup already exposes the gif
    const derived = deriveGifUrl(imageUrl);
    if (!derived) return null;
    return focusedCloseupLooksLikeGif(scope) ? derived : null;
  }

  // The DOM-derived hash can be the poster image's rather than the video's
  // (they differ on many pins), so every mp4 built from it 403s. When that
  // happens, the pin's own API data lists the real file (e.g. _540w.mp4).
  async function downloadVideoWithApiFallback(videoDownload, pinId, title, btn) {
    const onProgress = (loaded, total) => {
      if (total > 0 && btn?.isConnected) btn.title = `${Math.round(loaded / total * 100)}%`;
    };
    try {
      await downloadVideoFile(videoDownload.urls, title, onProgress);
    } catch (err) {
      if (videoDownload.source === 'api' || !pinId) throw err;
      const api = await fetchApiVideoDownload(pinId);
      const retry = (api?.urls || []).filter(u => !videoDownload.urls.includes(u));
      if (!retry.length) throw err;
      await downloadVideoFile(retry, title, onProgress);
    }
  }

  async function downloadCurrentCloseupMedia(btn) {
    const title = extractFocusedPinTitle(btn);

    // Fast path: a real <video>/intercepted URL already in the DOM.
    let videoDownload = (IS_MOBILE ? findMobileCurrentPinVideoDownload(btn) : null) || findCurrentCloseupVideoDownload(btn);

    // No DOM video yet: use the resolver that derives the video hash straight
    // from the page (signature/poster/thumbnail) and the in-page interceptor,
    // converting the HLS hash to mp4 with no dependence on the network API.
    if (!videoDownload) {
      videoDownload = await resolveFocusedVideoDownloadWithRetry(btn);
    }
    if (videoDownload?.urls?.length) {
      await downloadVideoWithApiFallback(videoDownload, getCurrentPinIdFromLocation(), title, btn);
      return true;
    }

    const currentImageUrl = findCurrentCloseupImageUrl(btn);
    // Never silently save the poster of something that is actually a video.
    const isVideo = focusedCloseupIsVideoPin(btn) ||
      (!!currentImageUrl && /\/videos\/thumbnails\//i.test(currentImageUrl)) ||
      !currentImageUrl;
    if (isVideo) {
      showPowerMenuToast('Could not get the video — tap download again');
      return false;
    }
    if (!currentImageUrl) return false;
    // GIF pins: prefer the animated /originals/.gif, but fall back to the still
    // frame if the derived gif isn't actually available (false positive safety).
    const gifUrl = resolveFocusedCloseupGifUrl(getCloseupVisualScope(btn), currentImageUrl);
    if (gifUrl && gifUrl !== currentImageUrl && await downloadSingle(gifUrl, title)) return true;
    return downloadSingle(currentImageUrl, title);
  }

  function isEligiblePinCardQuickDownloadCard(card) {
    if (IS_MOBILE || !card?.querySelector) return false;
    if (!card.matches?.('[data-test-id="pin"], [data-test-id="pinWrapper"]') &&
        !card.querySelector?.('[data-test-id="pin"], [data-test-id="pinWrapper"], a[href*="/pin/"]')) return false;
    if (card.closest?.(
      '[data-test-id="closeup-action-items"], ' +
      '[data-test-id="closeup-pin-action-items"], ' +
      '[data-test-id="closeup-visual-container"], ' +
      '[data-test-id="closeup-image"]'
    )) return false;
    return !!card.querySelector('img[src*="pinimg.com"], img[srcset*="pinimg.com"], video, [style*="pinimg.com"]');
  }

  function getPinCardQuickDownloadCard(node) {
    if (!node?.closest && !node?.matches) return null;
    const card = node.matches?.('[data-test-id="pin"]')
      ? node
      : node.closest?.('[data-test-id="pin"]') ||
        node.closest?.('[data-grid-item="true"]') ||
        node.closest?.('[data-test-id="pinWrapper"]') ||
        null;
    return isEligiblePinCardQuickDownloadCard(card) ? card : null;
  }

  function getPinCardQuickDownloadCards(root = document) {
    if (IS_MOBILE) return [];
    const cards = new Set();
    const scope = root?.querySelectorAll ? root : document;
    const add = node => {
      const card = getPinCardQuickDownloadCard(node);
      if (card) cards.add(card);
    };
    if (scope.matches?.(PIN_CARD_QUICK_DOWNLOAD_SELECTOR)) add(scope);
    scope.querySelectorAll?.(PIN_CARD_QUICK_DOWNLOAD_SELECTOR).forEach(add);
    return [...cards];
  }

  function getPinCardMediaWrapper(card) {
    if (!card?.querySelector) return null;
    return card.querySelector(
      '.PinCard__imageWrapper, ' +
      '[data-test-id="pinWrapper"], ' +
      '[data-test-id^="pincard-gif"], ' +
      '[data-test-id="pinrep-image"], ' +
      '[data-test-id="non-story-pin-image"]'
    ) || card.querySelector('img[src*="pinimg.com"], img[srcset*="pinimg.com"]')?.closest?.(
      '.PinCard__imageWrapper, [data-test-id="pinWrapper"], [data-test-id="pinrep-image"], [data-test-id="non-story-pin-image"], a'
    ) || null;
  }

  function getPinCardFromDownloadButton(anchor) {
    return anchor?.closest?.('[data-pe-pin-card-download-card="true"]') ||
      getPinCardQuickDownloadCard(anchor) ||
      null;
  }

  function getPinCardVideoElement(anchor) {
    const card = getPinCardFromDownloadButton(anchor);
    if (!card) return null;
    const selectors = [
      'video[data-test-id="duplo-hls-video"]',
      '[data-test-id="duplo-hls-video"] video',
      '[data-test-id="pinrep-video"] video',
      '[data-test-id^="pincard-gif"] video',
      'video',
    ].join(', ');
    return [...card.querySelectorAll(selectors)]
      .map(vid => ({
        vid,
        area: getElementArea(vid),
        hasHash: !!getFocusedVideoHash(vid),
        hasUsableSrc: !!(findPinterestVideoSrc(vid) || getVideoSrc(vid)),
        visible: isElementActuallyVisible(vid),
      }))
      .filter(item => item.hasHash || item.hasUsableSrc)
      .sort((a, b) => Number(b.visible) - Number(a.visible) || b.area - a.area)[0]?.vid || null;
  }

  function findCurrentPinCardVideoDownload(anchor) {
    const vid = getPinCardVideoElement(anchor);
    if (!vid) return null;
    const rawSrc = findPinterestVideoSrc(vid);
    const focusedHash = getFocusedVideoHash(vid);
    const urls = [
      ...getMatchingInterceptedVideoUrls(focusedHash),
      ...buildPinterestVideoDownloadUrls(rawSrc),
      ...buildPinterestVideoDownloadUrlsFromHash(focusedHash, getPinterestVideoCdnBucket(rawSrc)),
    ].filter((u, i, a) => u && !/^blob:/i.test(u) && !/i\.pinimg\.com/i.test(u) && a.indexOf(u) === i);
    return urls.length ? { urls, rawSrc: rawSrc || urls[0], element: vid, focusedHash } : null;
  }

  function findCurrentPinCardImageUrl(anchor) {
    const card = getPinCardFromDownloadButton(anchor);
    if (!card) return null;
    const urls = new Set();
    collectImageUrlsFromScope(card, urls);
    return dedupePinimgUrls([...urls])[0] || null;
  }

  async function downloadCurrentPinCardMedia(btn) {
    const card = getPinCardFromDownloadButton(btn);
    if (!card) return false;
    const title = buildPinFilename(
      extractPinTitleFromScope(card) || getGridPinTitleFromLink(card) || '', getPinIdFromCard(card) || '', get('filenameStrategy'));
    const videoDownload = findCurrentPinCardVideoDownload(btn);
    if (videoDownload) {
      await downloadVideoWithApiFallback(videoDownload, getPinIdFromCard(card), title, btn);
      return true;
    }
    const currentUrl = findCurrentPinCardImageUrl(btn);
    return currentUrl ? downloadSingle(currentUrl, title) : false;
  }

  function stopPinCardQuickDownloadPointerEvent(e) {
    e.stopPropagation();
    e.stopImmediatePropagation?.();
  }

  function absorbPinCardQuickDownloadEvents(el) {
    if (!el || el.__pePinCardDownloadEventsAbsorbed) return;
    el.__pePinCardDownloadEventsAbsorbed = true;
    ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend'].forEach(type => {
      el.addEventListener(type, stopPinCardQuickDownloadPointerEvent, { capture: true });
    });
  }

  function createPinCardQuickDownloadButton(card) {
    if (!isEligiblePinCardQuickDownloadCard(card)) return false;
    const host = getPinCardMediaWrapper(card);
    if (!host) return false;
    card.dataset.pePinCardDownloadCard = 'true';
    host.classList.add('pe-pin-card-download-host');

    const existing = card.querySelector('.pe-pin-card-download-wrap');
    if (existing && existing.parentElement === host) return true;
    existing?.remove();

    const wrap = document.createElement('div');
    wrap.className = 'pe-pin-card-download-wrap';
    wrap.setAttribute('data-pe-ui', 'true');
    absorbPinCardQuickDownloadEvents(wrap);

    const btn = document.createElement('button');
    btn.className = 'pe-pin-card-download-btn';
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Download');
    btn.title = 'Download';
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true">
        <path d="M11 4h2v8.59l2.3-2.3L16.7 11.7 12 16.4l-4.7-4.7 1.4-1.41 2.3 2.3V4zM5 19h14v2H5z"/>
      </svg>
    `;
    btn.addEventListener('click', async e => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      if (btn.disabled) return;
      btn.disabled = true;
      btn.title = 'Downloading...';
      let saved = false;
      try {
        saved = await downloadCurrentPinCardMedia(btn);
      } catch (_) {}
      if (!saved) {
        btn.classList.add('pe-missing');
        btn.title = 'No media found';
        setTimeout(() => {
          btn.classList.remove('pe-missing');
          btn.title = 'Download';
        }, 1200);
        btn.disabled = false;
        return;
      }
      btn.title = 'Downloaded';
      btn.disabled = false;
      setTimeout(() => { if (btn.isConnected) btn.title = 'Download'; }, 1500);
    }, true);
    wrap.appendChild(btn);
    host.appendChild(wrap);
    return true;
  }

  function refreshDesktopPinCardQuickDownloadButtons(root = document) {
    if (IS_MOBILE) return;
    getPinCardQuickDownloadCards(root).forEach(createPinCardQuickDownloadButton);
  }

  function initDesktopPinCardQuickDownloadButton() {
    if (IS_MOBILE) return;
    refreshDesktopPinCardQuickDownloadButtons();
    if (hasObserver('pinCardQuickDownload')) return;
    _pinCardQuickDownloadRescan = debounce(() => {
      const roots = [..._pinCardQuickDownloadPendingRoots];
      _pinCardQuickDownloadPendingRoots.clear();
      roots.forEach(root => refreshDesktopPinCardQuickDownloadButtons(root));
    }, 120);
    _pinCardQuickDownloadObs = new MutationObserver(records => {
      if (hasOnlyPowerMenuMutations(records)) return;
      records.forEach(record => {
        record.addedNodes?.forEach(node => {
          if (node?.nodeType === 1) _pinCardQuickDownloadPendingRoots.add(node);
        });
      });
      if (!_pinCardQuickDownloadPendingRoots.size) return;
      _pinCardQuickDownloadRescan();
    });
    _pinCardQuickDownloadObs.observe(document.documentElement, { childList: true, subtree: true });
    registerObserver('pinCardQuickDownload', _pinCardQuickDownloadObs, { target: document.documentElement });
  }

  function createCloseupImageDownloadButton() {
    if (!supportsCloseupActionBarEnhancements()) {
      removeCloseupImageDownloadButton();
      return;
    }

    const iconRow = getCloseupActionIconRow();
    if (!iconRow) return;

    const existing = document.getElementById('pe-closeup-image-dl-slot');
    if (existing && iconRow.contains(existing)) return;
    if (existing) existing.remove();

    const slot = document.createElement('div');
    slot.id = 'pe-closeup-image-dl-slot';
    slot.className = 'pe-closeup-action-slot';
    if (IS_MOBILE) slot.classList.add('pe-mobile-closeup-action-slot');
    slot.dataset.peCloseupAction = 'download';
    slot.setAttribute('data-pe-ui', 'true');
    absorbCloseupActionEvents(slot);

    const item = document.createElement('div');
    item.className = 'pe-closeup-action-item';
    item.setAttribute('role', 'listitem');
    item.innerHTML = `
      <button id="pe-closeup-image-dl-btn" class="pe-closeup-action-button" type="button" aria-label="Download" title="Download">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true">
          <path d="M11 4h2v8.59l2.3-2.3L16.7 11.7 12 16.4l-4.7-4.7 1.4-1.41 2.3 2.3V4zM5 19h14v2H5z"/>
        </svg>
      </button>
    `;
    slot.appendChild(item);

    const btn = slot.querySelector('#pe-closeup-image-dl-btn');
    btn.addEventListener('click', async e => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      if (btn.disabled) return;
      btn.disabled = true;
      btn.title = 'Downloading...';
      let saved = false;
      try {
        saved = await downloadCurrentCloseupMedia(btn);
      } catch (_) {}
      if (!saved) {
        btn.classList.add('pe-missing');
        btn.title = 'No media found';
        setTimeout(() => {
          btn.classList.remove('pe-missing');
          btn.title = 'Download';
        }, 1200);
        btn.disabled = false;
        return;
      }
      btn.title = 'Downloaded';
      btn.disabled = false;
      setTimeout(() => { if (btn.isConnected) btn.title = 'Download'; }, 1500);
    }, true);

    insertCloseupActionSlot(iconRow, slot, 'download');
  }

  function refreshMobileCloseupActionButtons() {
    if (!IS_MOBILE) return;
    if (!supportsCloseupActionBarEnhancements()) {
      removeCloseupImageDownloadButton();
      removeReverseImageSearchButton();
      disconnectMobileCloseupActionObserver();
      _mobileCloseupActionSignature = '';
      return;
    }
    const wantsDownload = true;
    const wantsReverse = !!get('reverseImageSearchButton') && !get('hideReverseImageSearchButton');
    const row = getMobileCloseupActionItems();
    const showReverse = wantsReverse && shouldShowMobileReverseImageSearchButton(row);
    const signature = getMobileCloseupActionSignature(row, wantsDownload, wantsReverse, showReverse);
    if (signature === _mobileCloseupActionSignature) return;
    createCloseupImageDownloadButton();
    if (showReverse) createReverseImageSearchButton();
    else removeReverseImageSearchButton();
    observeMobileCloseupActionBar();
    _mobileCloseupActionSignature = getMobileCloseupActionSignature(row, wantsDownload, wantsReverse, showReverse);
  }

  function scheduleMobileCloseupActionButtonsRefresh() {
    if (!IS_MOBILE) return;
    if (!_mobileCloseupActionRefresh)
      _mobileCloseupActionRefresh = debounce(refreshMobileCloseupActionButtons, 250);
    _mobileCloseupActionRefresh();
  }

  function disconnectMobileCloseupActionObserver() {
    if (_mobileCloseupActionObs) _mobileCloseupActionObs.disconnect();
    _mobileCloseupActionObs = null;
    _mobileCloseupActionObservedRoot = null;
    _mobileCloseupActionSignature = '';
    unregisterObserver('mobileCloseupAction');
  }

  function observeMobileCloseupActionBar() {
    if (!IS_MOBILE) return false;
    const row = getMobileCloseupActionItems();
    const root = row?.closest?.('[data-test-id="closeup-pin-action-bar-container"]') || row;
    if (!root) return false;
    if (hasObserver('mobileCloseupAction') && _mobileCloseupActionObservedRoot === root) return true;
    disconnectMobileCloseupActionObserver();
    _mobileCloseupActionObservedRoot = root;
    _mobileCloseupActionObs = new MutationObserver(records => {
      if (hasOnlyPowerMenuMutations(records)) return;
      scheduleMobileCloseupActionButtonsRefresh();
    });
    _mobileCloseupActionObs.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'],
    });
    registerObserver('mobileCloseupAction', _mobileCloseupActionObs, { target: root });
    return true;
  }

  function initMobileCloseupActionButtons() {
    refreshMobileCloseupActionButtons();
    observeMobileCloseupActionBar();
  }

  function initCloseupImageDownloadButton() {
    if (!supportsCloseupActionBarEnhancements()) {
      removeCloseupImageDownloadButton();
      return;
    }
    if (IS_MOBILE) {
      initMobileCloseupActionButtons();
      return;
    }
    createCloseupImageDownloadButton();
    if (hasObserver('closeupImageDl')) return;
    const retry = debounce(createCloseupImageDownloadButton, 150);
    _closeupImageDlRetry = retry;
    _closeupImageDlObs = new MutationObserver(records => {
      if (hasOnlyPowerMenuMutations(records)) return;
      retry();
    });
    _closeupImageDlObs.observe(document.documentElement, { childList: true, subtree: true });
    registerObserver('closeupImageDl', _closeupImageDlObs, { target: document.documentElement });
  }

  const REVERSE_IMAGE_SEARCH_PROVIDERS = [
    {
      id: 'google-lens',
      name: 'Google Lens',
      build: url => 'https://www.google.com/searchbyimage?image_url=' + encodeURIComponent(url) + '&hl=' + encodeURIComponent(USER_LANG || 'en'),
    },
    {
      id: 'yandex',
      name: 'Yandex',
      build: url => 'https://yandex.com/images/search?rpt=imageview&url=' + encodeURIComponent(url),
    },
    {
      id: 'saucenao',
      name: 'SauceNAO',
      build: url => 'https://saucenao.com/search.php?url=' + encodeURIComponent(url),
    },
    {
      id: 'tineye',
      name: 'TinEye',
      build: url => 'https://www.tineye.com/search/?url=' + encodeURIComponent(url),
    },
  ];
  let _reverseImageSearchObs = null;

  function getReverseImageSearchProvider(providerId) {
    return REVERSE_IMAGE_SEARCH_PROVIDERS.find(p => p.id === providerId) || REVERSE_IMAGE_SEARCH_PROVIDERS[0];
  }

  function copyTextToClipboard(text) {
    if (!text) return Promise.resolve(false);
    try {
      if (typeof GM_setClipboard === 'function') {
        GM_setClipboard(text, 'text');
        return Promise.resolve(true);
      }
    } catch (_) {}
    if (navigator.clipboard?.writeText) {
      return navigator.clipboard.writeText(text).then(() => true).catch(() => false);
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return Promise.resolve(!!ok);
    } catch (_) {
      return Promise.resolve(false);
    }
  }

  function showPowerMenuToast(message) {
    if (!message) return;
    document.getElementById('pe-toast')?.remove();
    const toast = document.createElement('div');
    toast.id = 'pe-toast';
    toast.setAttribute('data-pe-ui', 'true');
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2600);
  }

  function openReverseImageSearchProvider(providerId, imageUrl) {
    const provider = getReverseImageSearchProvider(providerId);
    window.open(provider.build(imageUrl), '_blank', 'noopener');
  }

  function removeReverseImageSearchMenu() {
    document.getElementById('pe-reverse-image-search-menu')?.remove();
  }

  function removeReverseImageSearchButton() {
    _reverseImageSearchRetry?.cancel?.();
    removeReverseImageSearchMenu();
    document.getElementById('pe-reverse-image-search-slot')?.remove();
  }

  // ─── Inject Hide/Unhide item into Pinterest native 3-dot/More menus ───
  const NATIVE_MENU_TRIGGER_SELECTOR = [
    '[data-test-id="context-menu-button"]',
    '[data-test-id="ellipsis-button"]',
    '[data-test-id="more-actions-button"]',
    '[data-test-id="closeup-more-options"]',
    '[data-test-id="closeup-action-bar-button"]',
    'button[aria-label="More actions"]',
  ].join(', ');

  // A comment's 3-dot menu reuses the same ellipsis/context-menu test-ids as a
  // pin's, so we must explicitly exclude comment contexts before injecting the
  // "Hide pin" item (a comment is not a pin).
  const NATIVE_MENU_COMMENT_SELECTOR = [
    '[data-test-id="commentThread-comment"]',
    '[data-test-id*="comment"]',
    '[data-test-id="closeup-comments"]',
    '[data-test-id="comment-list"]',
    '[data-test-id="comment-feed"]',
    '[data-test-id="comment-editor-container"]',
  ].join(', ');

  let _nativeMenuHideObs = null;
  let _nativeMenuHideScan = null;
  let _nativeMenuHideClickHandler = null;
  let _lastNativeMenuTrigger = null;
  // Raw last-clicked element (any click). Menus are portaled out of the comment
  // DOM, so the click target is the only reliable signal of whether the open
  // menu belongs to a comment vs. a pin.
  let _lastNativeMenuClickTarget = null;

  function isNativeMenuVisible(menu) {
    if (!menu?.isConnected) return false;
    const style = getComputedStyle(menu);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  function cleanupNativeMenuHideItems(root) {
    root.querySelectorAll?.('[data-pe-native-menu-item="hide-pin"]').forEach(el => el.remove());
  }

  function resolveNativeMenuPinId(trigger) {
    if (!trigger) return currentPinIdFromLocation();
    const card = trigger.closest?.('[data-test-id="pin"], [data-test-id="pinWrapper"], [data-grid-item="true"]');
    if (card) return getPinIdFromCard(card) || currentPinIdFromLocation();
    if (trigger.closest?.(
      '[data-test-id="closeup-action-items"], ' +
      '[data-test-id="closeup-pin-action-items"], ' +
      '[data-test-id="closeup-visual-container"], ' +
      '[data-test-id="closeup-image"]'
    )) return currentPinIdFromLocation();
    return currentPinIdFromLocation();
  }

  function injectHidePinNativeMenuItem(menu) {
    if (!menu?.querySelector) return;
    if (!isNativeMenuVisible(menu)) return;
    cleanupNativeMenuHideItems(menu);

    // The menu that just opened belongs to whatever was last clicked. If that
    // was a comment's 3-dot button, this is a comment menu, not a pin menu —
    // don't inject "Hide pin" (would otherwise fall back to the page pin id).
    if (_lastNativeMenuClickTarget?.closest?.(NATIVE_MENU_COMMENT_SELECTOR)) return;

    const pinId = resolveNativeMenuPinId(_lastNativeMenuTrigger);
    if (!pinId) return;

    const hidden = isPinIdHidden(pinId);
    const item = document.createElement('div');
    item.setAttribute('role', 'menuitem');
    item.setAttribute('tabindex', '0');
    item.setAttribute('data-pe-ui', 'true');
    item.setAttribute('data-pe-native-menu-item', 'hide-pin');
    item.className = 'pe-native-menu-item';
    item.innerHTML = `
      <div class="pe-native-menu-item-inner">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/><line x1="4.22" y1="4.22" x2="19.78" y2="19.78"/>
        </svg>
        <span>${hidden ? 'Unhide pin' : 'Hide pin'}</span>
      </div>
    `;

    function doAction(e) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      if (hidden) unhidePinId(pinId);
      else {
        hidePinId(pinId);
        if (!get('hideByPinIdEnabled')) set('hideByPinIdEnabled', true);
      }
      refreshContentFilter();
      showPowerMenuToast(hidden ? 'Pin unhidden' : 'Pin hidden');
      // Close the native menu by dispatching Escape and blurring focus.
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      document.activeElement?.blur();
    }

    item.addEventListener('click', doAction, true);
    item.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        doAction(e);
      }
    });

    // Append at the end of the menu, inside a list if one exists.
    const list = menu.matches('[role="menu"]') ? menu : menu.querySelector('[role="menu"]');
    if (list) list.appendChild(item);
  }

  function scanNativeMenusForHideItem() {
    const seen = new Set();
    document.querySelectorAll('[role="menu"]').forEach(menu => {
      seen.add(menu);
      injectHidePinNativeMenuItem(menu);
    });
    // Some Pinterest menus expose menuitems without a wrapping role="menu".
    document.querySelectorAll('[role="menuitem"]').forEach(item => {
      const menu = item.closest('[role="menu"], [data-test-id*="menu"], [data-test-id*="dropdown"]') || item.parentElement;
      if (menu && !seen.has(menu)) {
        seen.add(menu);
        injectHidePinNativeMenuItem(menu);
      }
    });
  }

  function resolveNativeMenuTrigger(target) {
    if (!target) return null;
    // A comment's 3-dot button shares the same ellipsis test-ids as a pin's;
    // bail so "Hide pin" never gets injected into a comment menu.
    if (target.closest?.(NATIVE_MENU_COMMENT_SELECTOR)) return null;
    // 1) Hard-coded Pinterest selectors (current)
    const direct = target.closest?.(NATIVE_MENU_TRIGGER_SELECTOR);
    if (direct) return direct;
    // 2) Structural fallback: a button inside a closeup action bar whose label
    //    or text suggests "More actions". Pinterest changes data-test-ids often,
    //    but the action-bar context and aria-label are more stable.
    const actionBar = target.closest?.('[data-test-id="closeup-action-items"], [data-test-id="closeup-pin-action-items"]');
    if (actionBar) {
      const btn = target.closest?.('button');
      if (btn) {
        const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
        if (aria.includes('more') || aria.includes('actions')) return btn;
      }
    }
    // 3) Heuristic fallback: any button whose visible text or aria-label says More.
    const btn = target.closest?.('button');
    if (btn) {
      const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
      const text = (btn.textContent || '').trim().toLowerCase();
      if (aria.includes('more actions') || text === 'more' || text === '...' || text === '…') return btn;
    }
    return null;
  }

  function stopNativeMenuHideItem() {
    if (_nativeMenuHideObs) {
      _nativeMenuHideObs.disconnect();
      _nativeMenuHideObs = null;
    }
    _nativeMenuHideScan?.cancel?.();
    _nativeMenuHideScan = null;
    if (_nativeMenuHideClickHandler) {
      document.removeEventListener('click', _nativeMenuHideClickHandler, true);
      _nativeMenuHideClickHandler = null;
    }
    _lastNativeMenuTrigger = null;
    _lastNativeMenuClickTarget = null;
    unregisterObserver('nativeMenuHide');
  }

  function initNativeMenuHideItem() {
    if (hasObserver('nativeMenuHide')) return;
    _nativeMenuHideClickHandler = e => {
      _lastNativeMenuClickTarget = e.target;
      const trigger = resolveNativeMenuTrigger(e.target);
      if (!trigger) return;
      _lastNativeMenuTrigger = trigger;
      if (!_nativeMenuHideScan) _nativeMenuHideScan = debounce(scanNativeMenusForHideItem, 50);
      _nativeMenuHideScan();
    };
    document.addEventListener('click', _nativeMenuHideClickHandler, true);
    _nativeMenuHideObs = new MutationObserver(records => {
      let shouldScan = false;
      records.forEach(record => {
        record.addedNodes?.forEach(node => {
          if (node.nodeType !== 1) return;
          if (node.matches?.('[role="menu"]') ||
              node.querySelector?.('[role="menu"]') ||
              node.querySelector?.('[role="menuitem"]')) {
            shouldScan = true;
          }
        });
      });
      if (shouldScan) {
        if (!_nativeMenuHideScan) _nativeMenuHideScan = debounce(scanNativeMenusForHideItem, 50);
        _nativeMenuHideScan();
      }
    });
    _nativeMenuHideObs.observe(document.documentElement, { childList: true, subtree: true });
    registerObserver('nativeMenuHide', _nativeMenuHideObs, { target: document.documentElement });
  }

  function showReverseImageSearchMenu(anchor, imageUrl) {
    removeReverseImageSearchMenu();
    if (!imageUrl) return;
    const menu = document.createElement('div');
    menu.id = 'pe-reverse-image-search-menu';
    menu.setAttribute('data-pe-ui', 'true');
    menu.innerHTML = REVERSE_IMAGE_SEARCH_PROVIDERS.map(provider => `
      <button type="button" data-provider="${escapeAttr(provider.id)}">${escapeAttr(provider.name)}</button>
    `).join('') + '<button type="button">Copy image URL</button>';
    document.body.appendChild(menu);
    const rect = anchor.getBoundingClientRect();
    menu.style.top = Math.max(8, rect.bottom + 6) + 'px';
    menu.style.left = Math.max(8, Math.min(Math.max(8, window.innerWidth - 184), rect.left - 64)) + 'px';
    menu.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', async e => {
        e.preventDefault();
        e.stopPropagation();
        removeReverseImageSearchMenu();
        if (btn.dataset.provider) {
          openReverseImageSearchProvider(btn.dataset.provider, imageUrl);
        } else {
          const copied = await copyTextToClipboard(imageUrl);
          showPowerMenuToast(copied ? 'Image URL copied.' : 'Could not copy the image URL.');
        }
      });
    });
    setTimeout(() => {
      document.addEventListener('click', removeReverseImageSearchMenu, { once: true, capture: true });
    }, 0);
  }

  function createReverseImageSearchButton() {
    if (!supportsCloseupActionBarEnhancements() || !get('reverseImageSearchButton') || get('hideReverseImageSearchButton')) {
      removeReverseImageSearchButton();
      return;
    }

    const iconRow = getCloseupActionIconRow();
    if (!iconRow) return;
    if (IS_MOBILE && !shouldShowMobileReverseImageSearchButton(iconRow)) {
      removeReverseImageSearchButton();
      return;
    }

    const existing = document.getElementById('pe-reverse-image-search-slot');
    if (existing && iconRow.contains(existing)) return;
    if (existing) existing.remove();

    const slot = document.createElement('div');
    slot.id = 'pe-reverse-image-search-slot';
    slot.className = 'pe-closeup-action-slot';
    if (IS_MOBILE) slot.classList.add('pe-mobile-closeup-action-slot');
    slot.dataset.peCloseupAction = 'reverse-search';
    slot.setAttribute('data-pe-ui', 'true');
    absorbCloseupActionEvents(slot);

    const item = document.createElement('div');
    item.className = 'pe-closeup-action-item';
    item.setAttribute('role', 'listitem');
    item.innerHTML = `
      <button id="pe-reverse-image-search-btn" class="pe-closeup-action-button" type="button" aria-label="Reverse image search" title="Reverse image search">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true">
          <path d="M10.5 4a6.5 6.5 0 0 1 5.17 10.44l4.45 4.45-1.41 1.41-4.45-4.45A6.5 6.5 0 1 1 10.5 4zm0 2a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zm8.5-4 .46 1.54L21 4l-1.54.46L19 6l-.46-1.54L17 4l1.54-.46z"/>
        </svg>
      </button>
    `;
    slot.appendChild(item);

    const btn = slot.querySelector('#pe-reverse-image-search-btn');
    btn.addEventListener('click', async e => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        const imageUrl = findReverseImageSearchUrl(btn);
        if (imageUrl) showReverseImageSearchMenu(btn, imageUrl);
        else showPowerMenuToast('No loaded image to search.');
      } finally {
        btn.disabled = false;
      }
    }, true);

    insertCloseupActionSlot(iconRow, slot, 'reverse');
  }

  function initReverseImageSearchButton() {
    if (!supportsCloseupActionBarEnhancements()) {
      removeReverseImageSearchButton();
      return;
    }
    if (IS_MOBILE) {
      initMobileCloseupActionButtons();
      return;
    }
    if (!get('reverseImageSearchButton') || get('hideReverseImageSearchButton')) {
      removeReverseImageSearchButton();
      return;
    }
    createReverseImageSearchButton();
    if (hasObserver('reverseImageSearch')) return;
    const retry = debounce(createReverseImageSearchButton, 150);
    _reverseImageSearchRetry = retry;
    _reverseImageSearchObs = new MutationObserver(records => {
      if (hasOnlyPowerMenuMutations(records)) return;
      retry();
    });
    _reverseImageSearchObs.observe(document.documentElement, { childList: true, subtree: true });
    registerObserver('reverseImageSearch', _reverseImageSearchObs, { target: document.documentElement });
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: BOARD DOWNLOADER
  // ═══════════════════════════════════════════════════════════════════
  // ─── Board download history (separate from pe_settings_v1 to stay small) ───
  const BOARD_HISTORY_KEY = 'pe_board_history';

  function getBoardHistory() {
    try { return JSON.parse(storageRead(BOARD_HISTORY_KEY) || '{}'); } catch { return {}; }
  }

  function saveBoardHistory(boardKey, newIds) {
    const hist = getBoardHistory();
    const existing = new Set(hist[boardKey] || []);
    for (const id of newIds) if (id) existing.add(id);
    hist[boardKey] = [...existing];
    storageWrite(BOARD_HISTORY_KEY, JSON.stringify(hist));
    // Keep the active board's detection cache in sync without forcing the
    // document observer to reread and parse storage on every mutation.
    if (_downloadedPinIdsKey === boardKey) {
      for (const id of newIds) if (id) _downloadedPinIds.add(String(id));
    }
    // Grey out / hide the just-downloaded pins now, not on the next reload.
    if (downloadedPinDetectionActive() && currentBoardKey() === boardKey) {
      scanDownloadedPinsInScope(document, getDownloadedPinIdsForCurrentBoard());
    }
  }

  // ─── Backup metadata (timestamps + counts, separate from ID history) ───
  const BOARD_BACKUP_META_KEY = 'pe_board_backup_meta';

  function getBoardBackupMeta() {
    try { return JSON.parse(storageRead(BOARD_BACKUP_META_KEY) || '{}'); } catch { return {}; }
  }

  function updateBoardBackupMeta(boardKey, { saved = 0, failed = 0 } = {}) {
    const meta = getBoardBackupMeta();
    meta[boardKey] = {
      ...(meta[boardKey] || {}),
      lastBackedUpAt: new Date().toISOString(),
      lastSavedCount: saved,
      lastFailedCount: failed,
    };
    storageWrite(BOARD_BACKUP_META_KEY, JSON.stringify(meta));
  }

  function shouldNotifyForBoard(boardKey) {
    const cooldown = get('boardBackupCooldown');
    if (cooldown === 'session') {
      // Check only — the slot is consumed by markBoardNotified() once new
      // pins are actually found, so a no-new-pins visit doesn't burn it.
      return !(_boardNotifySession && _boardNotifySession.has(boardKey));
    }
    // Use lastNotifiedAt, not lastBackedUpAt: the latter is only set by a
    // *completed* download, so a notify-only user (or an auto-start that
    // bails before finishing) would otherwise see the toast/backup re-fire
    // on every single board visit instead of once per cooldown window.
    const entry = getBoardBackupMeta()[boardKey];
    if (!entry || !entry.lastNotifiedAt) return true;
    const last = new Date(entry.lastNotifiedAt).getTime();
    const day = 24 * 60 * 60 * 1000;
    return (Date.now() - last) > day;
  }

  let _boardNotifySession = null;

  function markBoardNotified(boardKey) {
    if (get('boardBackupCooldown') === 'session') {
      if (!_boardNotifySession) _boardNotifySession = new Set();
      _boardNotifySession.add(boardKey);
      return;
    }
    const meta = getBoardBackupMeta();
    meta[boardKey] = { ...(meta[boardKey] || {}), lastNotifiedAt: new Date().toISOString() };
    storageWrite(BOARD_BACKUP_META_KEY, JSON.stringify(meta));
  }

  // ─── Hidden pin IDs ("Don't show again") ───
  const HIDDEN_PIN_IDS_KEY = 'pe_hidden_pin_ids';
  let _hiddenPinIdsCache = null;

  function loadHiddenPinIdsCache() {
    try {
      const arr = JSON.parse(storageRead(HIDDEN_PIN_IDS_KEY) || '[]');
      _hiddenPinIdsCache = new Set(Array.isArray(arr) ? arr : []);
    } catch { _hiddenPinIdsCache = new Set(); }
    return _hiddenPinIdsCache;
  }

  function getHiddenPinIds() {
    return _hiddenPinIdsCache || loadHiddenPinIdsCache();
  }

  function saveHiddenPinIds(set) {
    try {
      _hiddenPinIdsCache = new Set([...set].filter(Boolean));
      storageWrite(HIDDEN_PIN_IDS_KEY, JSON.stringify([..._hiddenPinIdsCache]));
    } catch (_) {}
  }

  function hidePinId(id) {
    if (!id) return;
    const set = getHiddenPinIds();
    if (set.has(id)) return;
    set.add(id);
    saveHiddenPinIds(set);
  }

  function unhidePinId(id) {
    if (!id) return;
    const set = getHiddenPinIds();
    if (!set.has(id)) return;
    set.delete(id);
    saveHiddenPinIds(set);
  }

  function isPinIdHidden(id) {
    if (!id) return false;
    return getHiddenPinIds().has(id);
  }

  function clearHiddenPinIds() {
    saveHiddenPinIds(new Set());
  }

  function currentPinIdFromLocation() {
    return location.pathname.match(/\/pin\/(\d+)/i)?.[1] || '';
  }

  function currentBoardKey() {
    return location.pathname.replace(/\/$/, '').split('/').filter(Boolean).slice(0, 2).join('/');
  }

  function getBoardDisplayName() {
    const header = document.querySelector(
      '[data-test-id="board-header-with-image"] h1, [data-test-id="board-header-details"] h1, [data-test-id="board-tools"] h1'
    );
    // Pinterest dropped the test ids from the board header; the board name is
    // now the page's first <h1>. Never fall back to "user/board" as-is: the
    // slash is not valid in a ZIP file name.
    const fromDom = (header || document.querySelector('h1'))?.textContent?.trim();
    const fallback = currentBoardKey().replace(/\//g, ' - ');
    if (fromDom) return sanitizeFilename(fromDom) || fallback;
    return fallback;
  }

  function isBoardPage() {
    // URL heuristic: /username/boardname/ (with any number of optional trailing
    // segments for sections). Pinterest has used 2, 3, and occasionally more
    // path segments for boards, so we accept any depth once the first two
    // non-empty segments look like a user and a board.
    const parts = location.pathname.replace(/\/$/, '').split('/').filter(Boolean);
    const skip  = new Set([
      'search','pin','_','settings','ideas','today','following',
      'explore','business','login','logout','create','about',
      'help','careers','news','collage-creation-tool',
    ]);
    // Profile tabs (/username/pins/, /username/_saved/, …) are 2-segment URLs
    // but not boards.
    const skipTab = new Set(['pins', 'boards', '_saved', '_created', '_profile', 'followers', 'following', 'activity']);
    if (parts.length < 2) return false;
    if (skip.has(parts[0])) return false;
    if (skipTab.has(parts[1])) return false;
    return true;
  }

  // ─── API-based board pin collection ─────────────────────────────────
  // Pinterest's virtualized grid recycles DOM nodes, so scroll-scraping can
  // miss pins, and video pins render as static <img> covers (no <video> in
  // the grid at all). The internal BoardFeedResource API enumerates every
  // pin with exact image + video URLs, so it is tried first;
  // autoScrollAndCollect remains as the fallback.

  async function resolveBoardId() {
    const [username, rawSlug] = currentBoardKey().split('/');
    if (!username || !rawSlug) return '';
    let slug = rawSlug;
    try { slug = decodeURIComponent(rawSlug); } catch (_) {}
    const rr = await fetchPinterestResource('BoardResource', {
      username, slug, field_set_key: 'detailed',
    });
    const id = rr?.data?.id;
    return id ? String(id) : '';
  }

  // Page a list resource, invoking onItem for every feed item.
  async function pagePinterestResource(resourceName, baseOptions, onItem, onPage) {
    let bookmark = null;
    for (let page = 0; page < 200; page++) {
      const options = { ...baseOptions };
      if (bookmark) options.bookmarks = [bookmark];
      const rr = await fetchPinterestResource(resourceName, options);
      if (!Array.isArray(rr?.data)) {
        if (page === 0) throw new Error(resourceName + ' returned no data');
        break;
      }
      rr.data.forEach(onItem);
      if (onPage) onPage();
      bookmark = rr.bookmark;
      if (!bookmark || bookmark === '-end-') break;
      // Pinterest's own site loads the next page as you scroll; firing pages
      // back to back is what rate limits / bot checks look for.
      await wait(250);
    }
  }

  // Map a BoardFeedResource / BoardSectionPinsResource item to our shape.
  // Returns null for non-pin feed items (stories, ads, sensitivity screens).
  // The optional `section` argument is merged into the result so callers can
  // surface which board section each pin came from in the metadata export.
  function mapBoardFeedItem(item, section) {
    if (!item || typeof item !== 'object') return null;
    if (item.type && item.type !== 'pin') return null;
    const pinId = item.id ? String(item.id) : '';
    if (!pinId) return null;
    const title = String(item.grid_title || item.title || '').trim();
    // Exact video URLs from the pin data (snake_case keys shimmed onto the
    // camelCase roots collectVideoDownloadUrlsFromPinterestData expects).
    const videoUrls = collectVideoDownloadUrlsFromPinterestData({
      videos: item.videos,
      video: item.video,
      storyPinData: item.story_pin_data,
    });
    const imageUrl = upgradeToOriginal(
      item.images?.orig?.url || item.images?.['736x']?.url || item.image_large_url || ''
    );
    // Optional metadata used only by the metadata exporter — keep this
    // defensive because Pinterest occasionally drops fields on certain pin
    // types (e.g. story pins, native video pins) and we'd rather render a
    // partial record than crash the export.
    const description = String(item.description || item.seo_description || '').trim();
    const link        = String(item.link || item.destination_url || item.url || '').trim();
    const pinner      = String(item.pinner?.username || item.pinner?.full_name || item.created_by_name || '').trim();
    const domain      = String(item.domain || item.source_domain || item.website_url || '').trim();
    const createdAt   = String(item.pin_join?.created_at || item.created_at || item.createdAt || '').trim();
    const closeupUrl  = `${location.origin}/pin/${pinId}/`;
    return {
      pinId, title, imageUrl, videoUrls,
      description, link, pinner, domain, createdAt, closeupUrl,
      section: section?.title || '',
      sectionId: section?.id || '',
      type: videoUrls.length ? 'video' : 'image',
    };
  }

  // ── Pin Metadata Export helpers ──────────────────────────────────
  // Date filter logic: converts the human-readable range into an upper bound
  // (most-recent timestamp). feeding in boardDateRange including the optional
  // customDays. Returns true when the pin's createdAt is recent enough to keep.
  const BOARD_DATE_RANGE_OPTIONS = [
    { value: 'all',    label: 'All time' },
    { value: 'today',  label: 'Today' },
    { value: '7days',  label: 'Last 7 days' },
    { value: '30days', label: 'Last 30 days' },
    { value: '90days', label: 'Last 90 days' },
    { value: 'custom', label: 'Custom…' },
  ];

  function dateMsFor(createdAt) {
    if (!createdAt) return null;
    // Pinterest returns ISO 8601 strings; tolerate numeric epoch too.
    if (typeof createdAt === 'number') return createdAt;
    const ms = Date.parse(createdAt);
    return Number.isFinite(ms) ? ms : null;
  }

  function dateRangeCutoff(range, customDays) {
    if (!range || range === 'all') return 0;
    const day = 24 * 60 * 60 * 1000;
    if (range === '7days')   return Date.now() -  7 * day;
    if (range === '30days')  return Date.now() - 30 * day;
    if (range === '90days')  return Date.now() - 90 * day;
    if (range === 'custom') {
      const n = Math.max(1, parseInt(customDays, 10) || 30);
      return Date.now() - n * day;
    }
    return 0;
  }

  // Compare calendar dates in the user's local timezone so "today" means
  // the current local day regardless of where the pin was created.
  function localDateString(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }

  function matchDateRange(createdAt, range, customDays) {
    if (!range || range === 'all') return true;
    const ms = dateMsFor(createdAt);
    // Pins without a known createdAt are EXCLUDED when the range is
    // restrictive. Surfacing the filter's promise honestly is more useful
    // than silently downloading pins the user said "skip" — the count
    // shows up in the completion popup under "skipped" so the user still
    // sees how many pins were left out of this round.
    if (ms == null) return false;
    // "today" means the current local calendar day, not the last 24 hours.
    if (range === 'today') return localDateString(ms) === localDateString(Date.now());
    return ms >= dateRangeCutoff(range, customDays);
  }

  // Match an array of section IDs against the user's selection. 'all' short-
  // circuits. If the user picked a specific section id that does not exist
  // on the current board, no items match (not 'all', not a known id).
  function matchSection(sectionId, sectionFilterId) {
    if (!sectionFilterId || sectionFilterId === 'all') return true;
    return String(sectionId || '') === String(sectionFilterId);
  }

  // Concatenate child metadata rows into a single flat array, applying the
  // current date + section filter. Used by both downloadBoardFolder and the
  // JSON/CSV exporter so they can't silently disagree.
  // (filterBoardPins removed: zero callers, body contained a confused
  //  ternary that meant nothing. downloadBoardFolder filters inline
  //  against the rich metaPins array it has already built.)

  // ── CSV escape correctly handling commas / quotes / newlines ──────────
  function csvEscape(value) {
    const s = value == null ? '' : String(value);
    // Always quote (cheap, defensive); double up any embedded quotes.
    return `"${s.replace(/"/g, '""')}"`;
  }

  function buildMetadataCsv(rows, columns) {
    const header = columns.map(csvEscape).join(',');
    const body   = rows.map(row => columns.map(c => csvEscape(row[c])).join(',')).join('\r\n');
    // Prepend a UTF-8 BOM so Excel on Windows opens non-ASCII titles /
    // descriptions / pinner names as readable text instead of mojibake.
    // Other spreadsheets (LibreOffice, Numbers, Sheets) ignore the BOM.
    return `\uFEFF${header}\r\n${body}\r\n`;
  }

  function buildMetadataJson(rows, { sectionLabel, boardKey, extraColumns }) {
    return JSON.stringify({
      exportedAt: new Date().toISOString(),
      scriptVersion: SCRIPT_VERSION,
      board: { key: boardKey, name: getBoardDisplayName() },
      sectionsIncluded: sectionLabel || 'all',
      columns: extraColumns,
      pinCount: rows.length,
      pins: rows,
    }, null, 2);
  }

  // ── Download a Blob with a sensible filename ─────────────────────────
  function downloadBlob(blob, filename) {
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = filename;
    triggerAnchorDownload(a, url, 10000);
  }

  function timestampSuffix() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }

  // Collect every pin on the current board (main feed + all sections) via
  // the API. Returns the same shape as autoScrollAndCollect, with vidItems
  // additionally carrying exact `urls`. Also returns `sections` (the
  // board's section list — used by the FAB menu's section dropdown and the
  // per-section filter) and `metaPins` (the rich array consumed by the
  // metadata exporter). Throws / returns null on failure so the caller can
  // fall back to scroll collection.
  // Pins coming from the main feed (not a section) carry an empty
  // sectionId/section so the exporter omits the section columns on those rows.
  // onlySectionId: fetch just that section (plus the section list for its
  // title) instead of the whole board, for single-section downloads/exports.
  async function collectBoardPinsViaApi(setStatus, { onlySectionId = '' } = {}) {
    const boardId = await resolveBoardId();
    if (!boardId) return null;

    const urls = [];
    const names = new Map();
    const ids = new Map();
    const vidItems = [];
    const metaPins = [];
    const seenPinIds = new Set();
    let sections = [];
    let currentSection = null;

    const onItem = raw => {
      const pin = mapBoardFeedItem(raw, currentSection);
      if (!pin || seenPinIds.has(pin.pinId)) return;
      seenPinIds.add(pin.pinId);
      // Track rich metadata for the metadata exporter regardless of type.
      metaPins.push(pin);
      if (pin.videoUrls.length) {
        const joined = pin.videoUrls.join(' ');
        vidItems.push({
          channel: getPinterestVideoCdnBucket(joined) || 'mc',
          hash: extractPinterestVideoHashFromText(joined),
          title: pin.title,
          pinId: pin.pinId,
          urls: pin.videoUrls,
        });
      } else if (pin.imageUrl) {
        urls.push(pin.imageUrl);
        names.set(pin.imageUrl, pin.title);
        ids.set(pin.imageUrl, pin.pinId);
      }
    };
    const onPage = () => setStatus('scroll', urls.length + vidItems.length, 0);

    const sectionOnly = onlySectionId && onlySectionId !== 'all';
    if (!sectionOnly) {
      await pagePinterestResource('BoardFeedResource', { board_id: boardId, page_size: 250 }, onItem, onPage);
    }

    // Section pins live in separate feeds, one per section.
    try {
      sections = await fetchAllBoardSections(boardId);
    } catch (e) {
      sections = [];
      debugLog('warn', 'Board sections fetch failed', e);
    }
    for (const section of sections) {
      if (sectionOnly && section.id !== String(onlySectionId)) continue;
      currentSection = section;
      try {
        // Section feeds reject page_size above 50 (HTTP 400), which used to drop
        // every sectioned pin from "Download All" without a visible error.
        await pagePinterestResource('BoardSectionPinsResource',
          // grid_item adds created_at, which the default field set omits for
          // section pins; without it every date range dropped them.
          { section_id: section.id, page_size: 50, field_set_key: 'grid_item' }, onItem, onPage);
      } catch (e) {
        console.warn('[Pinterest Power Menu] Section pin fetch failed for', section.title || section.id, e);
      }
    }
    currentSection = null;

    return { urls, names, ids, vidItems, sections, metaPins };
  }

  // Quick visible-only scan to see if a board has pins that are not yet in the
  // backup history. Used for the "new pins available" notification / auto-start.
  function findVisibleNewPinIds() {
    const seen = new Set();
    const urls = [];
    const names = new Map();
    const ids = new Map();
    const vidSeen = new Set();
    const vidItems = [];
    snapshotPinUrls(seen, urls, names, ids);
    snapshotVideoUrls(vidSeen, vidItems);
    const history = getBoardHistory()[currentBoardKey()] || [];
    const seenIds = new Set(history);
    const newIds = [];
    for (const [url, id] of ids.entries()) {
      if (id && !seenIds.has(id)) newIds.push({ id, title: names.get(url) || '', type: 'image' });
    }
    for (const vi of vidItems) {
      if (vi.pinId && !seenIds.has(vi.pinId)) newIds.push({ id: vi.pinId, title: vi.title || '', type: 'video' });
    }
    return newIds;
  }

  // API-first new-pin check: one BoardFeedResource page sees new pins anywhere
  // near the top of the board, not just those currently rendered in the DOM.
  async function findNewPinIds() {
    try {
      const boardId = await resolveBoardId();
      if (boardId) {
        const rr = await fetchPinterestResource('BoardFeedResource', { board_id: boardId, page_size: 250 });
        if (Array.isArray(rr?.data)) {
          const seenIds = new Set(getBoardHistory()[currentBoardKey()] || []);
          const newIds = [];
          for (const raw of rr.data) {
            const pin = mapBoardFeedItem(raw);
            if (pin && !seenIds.has(pin.pinId)) {
              newIds.push({ id: pin.pinId, title: pin.title, type: pin.videoUrls.length ? 'video' : 'image' });
            }
          }
          return newIds;
        }
      }
    } catch (_) {}
    return findVisibleNewPinIds();
  }

  // Pick the highest-quality pinimg URL available for an <img>:
  // prefer srcset (largest descriptor), then data-src, then current src.
  function getBestPinimgUrl(img) {
    const candidates = [];
    const srcset = img.getAttribute('srcset');
    if (srcset) {
      let bestUrl = '', bestVal = 0;
      srcset.split(',').forEach(part => {
        const [url, desc] = part.trim().split(/\s+/);
        if (!url || !url.includes('i.pinimg.com')) return;
        const val = parseFloat(desc) || 0;
        if (val > bestVal) { bestVal = val; bestUrl = url; }
      });
      if (bestUrl) candidates.push(bestUrl);
    }
    const dataSrc = img.getAttribute('data-src');
    if (dataSrc && dataSrc.includes('i.pinimg.com')) candidates.push(dataSrc);
    if (img.src && img.src.includes('i.pinimg.com')) candidates.push(img.src);

    // Prefer the largest dimensions in the URL path among the candidates.
    let best = candidates[0] || '';
    let bestSize = 0;
    for (const url of candidates) {
      const sizeMatch = url.match(/\/i\.pinimg\.com\/(\d+)x/);
      const size = sizeMatch ? parseInt(sizeMatch[1], 10) : 0;
      if (size > bestSize) { bestSize = size; best = url; }
    }

    // Upgrade sized URL to /originals/.
    const m = best.match(OQ_RE);
    return m ? m[1] + '/originals' + m[2] : best;
  }

  // True for tiles belonging to Pinterest's "Ideas you might love" / "More
  // ideas" recommendation widget, which is injected into the board pin grid
  // as if it were a real grid item. Its inner tiles link out to a search
  // query (unlike real pins, which link to /pin/<id>/), which is the most
  // reliable signal; the heading-text check is a defense-in-depth fallback.
  function isRecommendationTile(el) {
    if (el.closest('a[href*="/search/pins/"]')) return true;
    const gridItem = el.closest('[data-grid-item="true"]');
    if (gridItem && /ideas you might love/i.test(gridItem.querySelector('h2')?.textContent || '')) return true;
    return false;
  }

  // Snapshot whatever pin images are currently in the DOM into the
  // accumulator set.  Called repeatedly while scrolling so we catch
  // images before Pinterest's virtual list recycles those DOM nodes.
  // Also captures pin titles from title elements in each pin card.
  function snapshotPinUrls(seen, urls, names, ids) {
    document.querySelectorAll('img[src*="i.pinimg.com"], img[data-src*="i.pinimg.com"]').forEach(img => {
      // Skip tiny avatars/icons
      const w = img.naturalWidth || img.width;
      if (w && w < 80) return;
      // Skip images inside the "More Ideas" / suggested section at the bottom of boards
      if (img.closest('.moreIdeasOnBoard, [href*="more-ideas"], [href*="/_tools/"]')) return;
      if (isRecommendationTile(img)) return;
      const url = getBestPinimgUrl(img);
      if (!url || seen.has(url)) return;
      const pinScope = img.closest(
        '[data-test-id="pinWrapper"], [data-grid-item="true"], [data-test-id="pin"], div[role="listitem"]'
      );
      seen.add(url);
      urls.push(url);
      names.set(url, extractPinTitleFromScope(pinScope));
      if (ids) ids.set(url, pinScope ? getPinIdFromCard(pinScope) : null);
    });
  }

  // Snapshot video pins currently in the DOM into the accumulator.
  // Called alongside snapshotPinUrls so videos are captured before virtual-list recycling.
  function snapshotVideoUrls(vidSeen, vidItems) {
    document.querySelectorAll('video').forEach(vid => {
      if (isRecommendationTile(vid)) return;
      const src = findPinterestVideoSrc(vid);
      if (!src || /i\.pinimg\.com/.test(src)) return; // skip GIFs
      const m = src.match(/v1\.pinimg\.com\/videos\/(mc|iht)\/(?:expMp4|720p|hls)\/([a-f0-9]{2}\/[a-f0-9]{2}\/[a-f0-9]{2}\/[a-f0-9]{32,})/i);
      if (!m) return;
      const key = m[1] + '/' + m[2];
      if (vidSeen.has(key)) return;
      vidSeen.add(key);
      const pinScope = vid.closest(
        '[data-test-id="pinWrapper"], [data-grid-item="true"], [data-test-id="pin"], div[role="listitem"]'
      );
      vidItems.push({ channel: m[1], hash: m[2], title: extractPinTitleFromScope(pinScope), pinId: pinScope ? getPinIdFromCard(pinScope) : null });
    });
  }

  // Scroll to the bottom, snapshotting URLs as the DOM changes so virtualised
  // DOM nodes are captured before they get removed. Uses MutationObserver to
  // react to Pinterest's lazy loading instead of polling on a fixed interval.
  // Stall threshold is intentionally generous (12 idle scrolls) because lazy
  // load can pause for several seconds.
  // Also builds `metaPins` (rich rows from DOM scraping) so the metadata
  // exporter still works when the BoardFeedResource API is unavailable or
  // throws — DOM-only rows won't have description / link / createdAt / pinner,
  // but at least title and imageUrl are filled in.
  async function autoScrollAndCollect(setStatus) {
    const seen     = new Set();
    const urls     = [];
    const names    = new Map();
    const ids      = new Map();
    const vidSeen  = new Set();
    const vidItems = [];
    const metaPins = [];
    return new Promise(resolve => {
      let stall = 0;
      let lastCount = 0;
      let idleTimer = null;
      let finished = false;

      function snap() {
        snapshotPinUrls(seen, urls, names, ids);
        snapshotVideoUrls(vidSeen, vidItems);
      }

      function finish() {
        if (finished) return;
        finished = true;
        clearTimeout(idleTimer);
        obs.disconnect();
        snap();   // final grab
        // Build best-effort DOM-only metadata rows so the exporter has
        // something to render when the API path failed. Track URL and
        // pin-id dedup with two Sets in separate namespaces so that
        // accidentally cross-typed keys can't silently collide.
        const seenUrl = new Set();
        const seenPinId = new Set();
        for (let i = 0; i < urls.length; i++) {
          const u = urls[i];
          if (seenUrl.has(u)) continue;
          seenUrl.add(u);
          metaPins.push({
            pinId: ids.get(u) || '',
            title: names.get(u) || '',
            imageUrl: u,
            videoUrls: [],
            type: 'image',
            description: '',
            link: '',
            pinner: '',
            domain: '',
            createdAt: '',
            closeupUrl: ids.get(u) ? `${location.origin}/pin/${ids.get(u)}/` : '',
            section: '',
            sectionId: '',
          });
        }
        for (const vi of vidItems) {
          if (!vi.pinId || seenPinId.has(vi.pinId)) continue;
          seenPinId.add(vi.pinId);
          metaPins.push({
            pinId: vi.pinId,
            title: vi.title || '',
            imageUrl: '',
            videoUrls: vi.urls || [],
            type: 'video',
            description: '',
            link: '',
            pinner: '',
            domain: '',
            createdAt: '',
            closeupUrl: `${location.origin}/pin/${vi.pinId}/`,
            section: '',
            sectionId: '',
          });
        }
        window.scrollTo(0, 0);
        resolve({ urls, names, ids, vidItems, sections: [], metaPins });
      }

      // Step down by most of a viewport (not a jump to the bottom) so every row
      // of Pinterest's virtualized grid mounts and gets snapshotted before it
      // can be recycled. Jumping straight to scrollHeight skips mounting the
      // intermediate viewports, which is why some pins were never captured.
      function tick() {
        if (finished) return;
        clearTimeout(idleTimer);
        snap();
        const count = urls.length + vidItems.length;
        setStatus('scroll', count, 0);

        const before = window.scrollY;
        window.scrollBy(0, Math.max(200, Math.round(window.innerHeight * 0.8)));
        const atBottom = window.scrollY + window.innerHeight >= document.body.scrollHeight - 2;
        const movedNothing = window.scrollY === before;

        if (count > lastCount) {
          // New pins appeared — keep the loop alive even if height plateaued.
          stall = 0;
          lastCount = count;
        } else if (atBottom || movedNothing) {
          // Nothing new and we can't scroll further: wait for lazy load, then bail.
          stall++;
          if (stall >= 12) { finish(); return; }
        } else {
          // Still scrolling through already-seen content; keep going.
          stall = 0;
        }
        idleTimer = setTimeout(tick, 500);
      }

      // Supplemental: snapshot when Pinterest lazily inserts nodes between ticks,
      // debounced so we don't re-scan the whole DOM on every mutation.
      const obsSnap = debounce(() => { if (!finished) snap(); }, 200);
      const obs = new MutationObserver(() => { if (!finished) obsSnap(); });
      obs.observe(document.documentElement, { childList: true, subtree: true });

      tick();
    });
  }

  // ─── collect + scroll helpers (shared by both download modes + export) ───
  async function collectAllPins(setStatus, { sectionId = '' } = {}) {
    setStatus('scroll', 0, 0);
    try {
      const apiResult = await collectBoardPinsViaApi(setStatus, { onlySectionId: sectionId });
      if (apiResult && (apiResult.urls.length || apiResult.vidItems.length || (apiResult.metaPins && apiResult.metaPins.length))) return apiResult;
      // An empty section is a real answer; scrolling the whole board would
      // only collect pins the section filter then drops.
      if (apiResult && sectionId && sectionId !== 'all') return apiResult;
    } catch (e) {
      debugLog('warn', 'Board API collection failed, falling back to scroll:', e);
    }
    return autoScrollAndCollect(setStatus);
  }

  // Fetch up to `concurrency` image URLs in parallel, trying originals first
  // and falling back to smaller sizes when the original is unavailable.
  async function fetchParallel(urls, concurrency, onProgress) {
    const results = new Array(urls.length).fill(null);
    let nextIdx = 0, finished = 0;
    async function worker() {
      while (nextIdx < urls.length) {
        const i = nextIdx++;
        try { results[i] = await fetchBestImageBuffer(urls[i]); } catch (_) {}
        onProgress(++finished, urls.length);
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
    return results;
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MINIMAL ZIP WRITER (STORE + raw DEFLATE when available)
  // ═══════════════════════════════════════════════════════════════════
  // Generates a valid .zip file from an array of { name, buffer } entries.
  // Uses STORE (compression method 0) by default, but compresses with raw
  // DEFLATE (method 8) via CompressionStream when the browser supports it
  // and the result is smaller. Falls back to STORE on older browsers.

  function makeCrc32Table() {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  }
  const _crc32Table = makeCrc32Table();

  function crc32(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
      crc = _crc32Table[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function writeUint16(v) { return new Uint8Array([v & 0xFF, (v >>> 8) & 0xFF]); }

  // MS-DOS packed time/date for ZIP headers (0 is an invalid DOS date that
  // makes some unzippers warn).
  function dosDateTime(d = new Date()) {
    return {
      time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
      date: (((d.getFullYear() - 1980) & 0x7F) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    };
  }
  function writeUint32(v) { return new Uint8Array([v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF]); }

  // Normalize a value from GM_xmlhttpRequest / fetch to an ArrayBuffer.
  function toArrayBuffer(value) {
    if (value instanceof ArrayBuffer) return value;
    if (ArrayBuffer.isView(value)) {
      return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
    }
    return null;
  }

  function concatArrays(arrays) {
    let total = 0;
    arrays.forEach(a => { total += a.byteLength || a.length; });
    const out = new Uint8Array(total);
    let offset = 0;
    arrays.forEach(a => {
      const src = a instanceof Uint8Array ? a : new Uint8Array(a);
      out.set(src, offset);
      offset += src.byteLength;
    });
    return out;
  }

  // Compress a single entry using the browser's raw DEFLATE stream when
  // available and when it actually reduces size. Falls back to STORE.
  function supportsRawDeflate() {
    if (typeof CompressionStream !== 'function') return false;
    try {
      new CompressionStream('deflate-raw');
      return true;
    } catch (_) {
      return false;
    }
  }

  async function compressZipEntry(data) {
    if (typeof CompressionStream === 'function') {
      try {
        const cs = new CompressionStream('deflate-raw');
        const writer = cs.writable.getWriter();
        writer.write(data);
        writer.close();
        const chunks = [];
        const reader = cs.readable.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
        }
        const compressed = concatArrays(chunks);
        if (compressed.byteLength < data.byteLength) {
          return { data: compressed, method: 8 };
        }
      } catch (_) {}
    }
    return { data, method: 0 };
  }

  // Streaming ZIP writer: add entries one at a time and finalize at the end.
  // This keeps peak memory low because source buffers can be released between
  // chunks instead of holding every file in memory until the archive is built.
  class StreamingZipWriter {
    constructor() {
      this.parts = [];
      this.centralHeaders = [];
      this.centralOffset = 0;
      this.entryCount = 0;
      this.totalUncompressed = 0;
    }

    async addEntry(name, buffer) {
      const nameBytes = new TextEncoder().encode(name);
      const raw = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
      const uncompressedSize = raw.byteLength;
      this.totalUncompressed += uncompressedSize;
      const checksum = crc32(raw);
      const dos = dosDateTime();
      const { data: compressedData, method } = await compressZipEntry(raw);
      const compressedSize = compressedData.byteLength;

      const localHeader = concatArrays([
        writeUint32(0x04034B50),
        writeUint16(20),
        writeUint16(method === 8 ? 2 : 0),
        writeUint16(method),
        writeUint16(dos.time),
        writeUint16(dos.date),
        writeUint32(checksum),
        writeUint32(compressedSize),
        writeUint32(uncompressedSize),
        writeUint16(nameBytes.length),
        writeUint16(0),
        nameBytes,
      ]);
      this.parts.push(localHeader, compressedData);

      const centralHeader = concatArrays([
        writeUint32(0x02014B50),
        writeUint16(20),
        writeUint16(20),
        writeUint16(method === 8 ? 2 : 0),
        writeUint16(method),
        writeUint16(dos.time),
        writeUint16(dos.date),
        writeUint32(checksum),
        writeUint32(compressedSize),
        writeUint32(uncompressedSize),
        writeUint16(nameBytes.length),
        writeUint16(0),
        writeUint16(0),
        writeUint16(0),
        writeUint16(0),
        writeUint32(0),
        writeUint32(this.centralOffset),
        nameBytes,
      ]);
      this.centralHeaders.push(centralHeader);
      this.centralOffset += localHeader.byteLength + compressedSize;
      this.entryCount++;
    }

    finalize() {
      const centralDir = concatArrays(this.centralHeaders);
      const eocd = concatArrays([
        writeUint32(0x06054B50),
        writeUint16(0),
        writeUint16(0),
        writeUint16(this.entryCount),
        writeUint16(this.entryCount),
        writeUint32(centralDir.byteLength),
        writeUint32(this.centralOffset),
        writeUint16(0),
      ]);
      this.parts.push(centralDir, eocd);
      return new Blob(this.parts, { type: 'application/zip' });
    }
  }

  // Build a zip Blob from entries. Names should be forward-slash paths.
  // Uses Blob parts instead of one giant Uint8Array to avoid memory mishaps.
  // Compresses entries with raw DEFLATE when supported, otherwise STORE.
  async function createZip(entries) {
    const parts = [];
    const centralHeaders = [];
    let centralOffset = 0;

    for (const entry of entries) {
      const nameBytes = new TextEncoder().encode(entry.name);
      const buf = toArrayBuffer(entry.buffer);
      if (!buf) throw new Error('invalid buffer for ' + entry.name);
      const raw = new Uint8Array(buf);
      const uncompressedSize = raw.byteLength;
      const checksum = crc32(raw);
      const dos = dosDateTime();
      const { data: compressedData, method } = await compressZipEntry(raw);
      const compressedSize = compressedData.byteLength;

      const localHeader = concatArrays([
        writeUint32(0x04034B50),      // Local file header signature
        writeUint16(20),              // Version needed (2.0)
        writeUint16(method === 8 ? 2 : 0), // General purpose bit flag
        writeUint16(method),          // Compression method
        writeUint16(dos.time),        // File last modification time
        writeUint16(dos.date),        // File last modification date
        writeUint32(checksum),        // CRC-32
        writeUint32(compressedSize),  // Compressed size
        writeUint32(uncompressedSize),// Uncompressed size
        writeUint16(nameBytes.length),// File name length
        writeUint16(0),               // Extra field length
        nameBytes,
      ]);
      parts.push(localHeader, compressedData);

      const centralHeader = concatArrays([
        writeUint32(0x02014B50),      // Central directory header signature
        writeUint16(20),              // Version made by
        writeUint16(20),              // Version needed
        writeUint16(method === 8 ? 2 : 0), // Flags
        writeUint16(method),          // Compression method
        writeUint16(dos.time),        // Modification time
        writeUint16(dos.date),        // Modification date
        writeUint32(checksum),
        writeUint32(compressedSize),
        writeUint32(uncompressedSize),
        writeUint16(nameBytes.length),
        writeUint16(0),               // Extra field length
        writeUint16(0),               // Comment length
        writeUint16(0),               // Disk number start
        writeUint16(0),               // Internal file attributes
        writeUint32(0),               // External file attributes
        writeUint32(centralOffset),   // Relative offset of local header
        nameBytes,
      ]);
      centralHeaders.push(centralHeader);
      centralOffset += localHeader.byteLength + compressedSize;
    }

    const centralDir = concatArrays(centralHeaders);
    const eocd = concatArrays([
      writeUint32(0x06054B50),        // EOCD signature
      writeUint16(0),                 // Disk number
      writeUint16(0),                 // Disk with central directory
      writeUint16(entries.length),    // Central directory entries on this disk
      writeUint16(entries.length),    // Total central directory entries
      writeUint32(centralDir.byteLength),
      writeUint32(centralOffset),
      writeUint16(0),                 // Comment length
    ]);

    parts.push(centralDir, eocd);
    return new Blob(parts, { type: 'application/zip' });
  }

  // Ordered download URL queue for a collected video item: exact API URLs
  // first (when collected via BoardFeedResource), guessed CDN patterns last.
  function videoUrlQueueFor(vi) {
    const guesses = !vi.hash ? [] : (vi.channel === 'mc'
      ? [
          `https://v1.pinimg.com/videos/mc/720p/${vi.hash}.mp4`,
          `https://v1.pinimg.com/videos/mc/expMp4/${vi.hash}_t4.mp4`,
          `https://v1.pinimg.com/videos/mc/expMp4/${vi.hash}_t3.mp4`,
          `https://v1.pinimg.com/videos/mc/expMp4/${vi.hash}_t2.mp4`,
          `https://v1.pinimg.com/videos/mc/expMp4/${vi.hash}_t1.mp4`,
        ]
      : [`https://v1.pinimg.com/videos/iht/expMp4/${vi.hash}_720w.mp4`]);
    return [...(vi.urls || []), ...guesses].filter((u, i, a) => u && a.indexOf(u) === i);
  }

  // Large-board safety limits.
  const BOARD_ZIP_MAX_PINS = 2000;
  const BOARD_ZIP_MAX_BYTES = 1.5 * 1024 * 1024 * 1024; // 1.5 GB uncompressed
  const BOARD_ZIP_CHUNK_SIZE = 100;

  // ─── Save all board images + videos as named downloads ──────────
  // Filters supported:
  //   newOnly   – skip pins already recorded in the board download history
  //               (only when boardDownloadTrack is enabled, like before).
  //   zip       – bundle results into a single .zip via StreamingZipWriter.
  //   sectionId – only pins whose sectionId matches (and any 'all' for no filter).
  //   dateRange – one of 'all', 'today', '7days', '30days', '90days', 'custom'.
  //   customDays – number of days when dateRange === 'custom'.
  // Filters compose with AND: a pin must pass every active filter.
  async function downloadBoardFolder(setStatus, { newOnly = false, zip = false, sectionId = '', dateRange = 'all', customDays = 30 } = {}) {
    const boardKey = currentBoardKey();
    const { urls, names, ids, vidItems, metaPins } = await collectAllPins(setStatus, { sectionId });
    if (!urls.length && !vidItems.length) { alert('[Pinterest Power Menu] No images or videos found on this board.'); return; }

    // Build a lookup from the rich metaPins array so the section + date-range
    // filters below can pull metadata without a quadratic nested scan.
    const metaById = new Map();
    (metaPins || []).forEach(p => { if (p && p.pinId) metaById.set(p.pinId, p); });

    let dlUrls = urls, dlVids = vidItems, skipped = 0;

    // Date-range + section filter from the FAB menu. Always applied when
    // either filter is active — these don't require boardDownloadTrack.
    const filterIsActive = (sectionId && sectionId !== 'all') || (dateRange && dateRange !== 'all');
    let missingMetaSkipped = 0;
    if (filterIsActive) {
      // When the user sets a date/section filter, pins with no metadata
      // would otherwise slip through silently (filter returns true).
      // Drop them and count them in `skipped` so the summary popup
      // honestly reports how many didn't get filtered against.
      const metaFilter = (meta) => {
        if (!meta) { missingMetaSkipped++; return false; }
        return matchSection(meta.sectionId, sectionId)
            && matchDateRange(meta.createdAt, dateRange, customDays);
      };
      let filtered = 0;
      dlUrls = urls.filter(u => {
        const id = ids.get(u);
        const meta = id ? metaById.get(id) : null;
        const ok = metaFilter(meta);
        if (!ok) filtered++;
        return ok;
      });
      dlVids = vidItems.filter(vi => {
        const meta = vi.pinId ? metaById.get(vi.pinId) : null;
        const ok = metaFilter(meta);
        if (!ok) filtered++;
        return ok;
      });
      skipped += filtered;
      if (missingMetaSkipped > 0) {
        const tail = `${missingMetaSkipped} pin${missingMetaSkipped === 1 ? '' : 's'} skipped: no metadata to filter against`;
        showPowerMenuToast('Filtered board downloads \u2014 ' + tail);
        try { debugLog('warn', 'downloadBoardFolder: skipped', missingMetaSkipped, 'pins with no metadata while a filter was active'); } catch (_) {}
      }
    }

    // Filter to only new pins when requested and tracking is enabled.
    const tracking = get('boardDownloadTrack');
    if (newOnly && tracking) {
      const seen = new Set(getBoardHistory()[boardKey] || []);
      dlUrls = dlUrls.filter(u => { const id = ids.get(u); if (id && seen.has(id)) { skipped++; return false; } return true; });
      dlVids = dlVids.filter(vi => { if (vi.pinId && seen.has(vi.pinId)) { skipped++; return false; } return true; });
    }

    const totalItems = dlUrls.length + dlVids.length;
    // Skip reasons now include: board-tracking overlap (newOnly=true), date-
    // range mismatch, and section mismatch. Surface the count so the user
    // knows the filter is doing work, not silently passing pins through.
    if (!totalItems && skipped > 0) {
      showPowerMenuToast(`Nothing to download this round — ${skipped} pin${skipped === 1 ? '' : 's'} skipped by date / section / already-saved filters.`);
      setStatus('done', { saved: 0, failed: 0, skipped, failures: [] });
      return;
    }
    if (!totalItems) { alert('[Pinterest Power Menu] No images or videos found on this board.'); return; }

    if (totalItems > BOARD_ZIP_MAX_PINS) {
      alert(`[Pinterest Power Menu] This board has ${totalItems} items, which exceeds the safety limit of ${BOARD_ZIP_MAX_PINS}. Please use "Download All" to save files individually, or narrow the board.`);
      setStatus('done', { saved: 0, failed: 0, skipped, failures: [] });
      return;
    }

    let useZip = zip;

    // On mobile, if raw DEFLATE is unsupported we fall back to individual
    // downloads rather than produce a potentially broken zip.
    if (useZip && IS_MOBILE && !supportsRawDeflate()) {
      useZip = false;
      showPowerMenuToast('ZIP compression is not supported on this browser. Downloading files individually.');
    }

    // Prefer the pin title, then the ID from the grid card link, as on the
    // single-pin page. Only use a random name when neither is available.
    function makeFileName(url, ext) {
      let pinName = buildPinFilename(
        stripKnownExt(sanitizeFilename(names.get(url) || '')) || '',
        ids.get(url) || '', get('boardFilenameStrategy'));
      if (pinName.length > 120) pinName = pinName.slice(0, 120).trimEnd();
      return `${pinName}${ext}`;
    }
    function makeVideoFileName(vi, ext = '.mp4') {
      let pinName = buildPinFilename(
        stripKnownExt(sanitizeFilename(vi.title || '')) || '',
        vi.pinId || '', get('boardFilenameStrategy'));
      if (pinName.length > 120) pinName = pinName.slice(0, 120).trimEnd();
      return `${pinName}${ext}`;
    }

    // Ensure unique filenames inside a zip by appending (1), (2), etc.
    function uniqueFileName(name, used) {
      if (!used.has(name)) { used.add(name); return name; }
      const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')) : '';
      const base = ext ? name.slice(0, -ext.length) : name;
      let n = 1;
      let candidate;
      do { candidate = `${base} (${n++})${ext}`; } while (used.has(candidate));
      used.add(candidate);
      return candidate;
    }

    let saved = 0, failed = 0;
    const savedIds = [];
    const failures = [];

    function recordFailure({ pinId, title, url, reason, phase }) {
      failed++;
      failures.push({
        pinId: pinId || '',
        title: title || '',
        url: url || '',
        reason: reason || 'unknown',
        phase: phase || 'download',
      });
    }

    function markRemainingFailed(items, phase, startIndex, reason) {
      for (let i = startIndex; i < items.length; i++) {
        const item = items[i];
        if (phase === 'image') {
          recordFailure({ pinId: ids.get(item), title: names.get(item), url: item, reason, phase });
        } else if (phase === 'video') {
          recordFailure({ pinId: item.pinId, title: item.title, url: (item.urls && item.urls[0]) || (item.hash ? `https://v1.pinimg.com/videos/mc/720p/${item.hash}.mp4` : ''), reason, phase });
        }
      }
    }

    if (useZip) {
      // ── Streaming ZIP: process images and videos in chunks so we never hold
      //    every file in memory at once. Source buffers go out of scope after
      //    each chunk.
      const writer = new StreamingZipWriter();
      const usedNames = new Set();
      let sizeLimitHit = false;

      imageChunks:
      for (let start = 0; start < dlUrls.length; start += BOARD_ZIP_CHUNK_SIZE) {
        const chunk = dlUrls.slice(start, start + BOARD_ZIP_CHUNK_SIZE);
        const bufs = await fetchParallel(chunk, IS_MOBILE ? 2 : 5, (done, _) =>
          setStatus('fetch', saved + done, totalItems)
        );
        for (let i = 0; i < bufs.length; i++) {
          const url = chunk[i];
          let buf = toArrayBuffer(bufs[i]);
          if (!buf) { recordFailure({ pinId: ids.get(url), title: names.get(url), url, reason: 'fetch_failed', phase: 'image' }); continue; }
          const ext = detectFileType(new Uint8Array(buf));
          // Skip WebP→PNG conversion in ZIP mode to save memory; keep originals.
          const name = uniqueFileName(makeFileName(url, ext), usedNames);
          try {
            await writer.addEntry(name, buf);
            saved++;
            const pinId = ids.get(url);
            if (pinId) savedIds.push(pinId);
            bumpStat('statShowImagesDownloaded', 'statCountImagesDownloaded');
          } catch (e) { recordFailure({ pinId: ids.get(url), title: names.get(url), url, reason: 'zip_failed', phase: 'image' }); }
          setStatus('fetch', saved, totalItems);
          if (writer.totalUncompressed > BOARD_ZIP_MAX_BYTES) {
            alert(`[Pinterest Power Menu] Board exceeds the ${(BOARD_ZIP_MAX_BYTES / 1024 / 1024 / 1024).toFixed(1)} GB uncompressed size limit. Saving what was collected so far.`);
            markRemainingFailed(dlUrls, 'image', start + i + 1, 'size_limit');
            markRemainingFailed(dlVids, 'video', 0, 'size_limit');
            sizeLimitHit = true;
            break imageChunks;
          }
        }
        if (IS_MOBILE) await schedulerYield();
      }

      videoChunks:
      for (let start = 0; !sizeLimitHit && start < dlVids.length; start += BOARD_ZIP_CHUNK_SIZE) {
        const chunk = dlVids.slice(start, start + BOARD_ZIP_CHUNK_SIZE);
        for (let ci = 0; ci < chunk.length; ci++) {
          const vi = chunk[ci];
          const fallbackUrls = videoUrlQueueFor(vi);
          try {
            const { buffer: vbuf, contentType } = await fetchVideoBuffer(fallbackUrls, null);
            const arrBuf = toArrayBuffer(vbuf);
            if (!arrBuf) { recordFailure({ pinId: vi.pinId, title: vi.title, url: fallbackUrls[0], reason: 'video_failed', phase: 'video' }); continue; }
            const ext = determineVideoExt(contentType, fallbackUrls[0]);
            const name = uniqueFileName(makeVideoFileName(vi, ext), usedNames);
            await writer.addEntry(name, arrBuf);
            saved++;
            if (vi.pinId) savedIds.push(vi.pinId);
            bumpStat('statShowVideosDownloaded', 'statCountVideosDownloaded');
            setStatus('fetch', saved, totalItems);
            if (writer.totalUncompressed > BOARD_ZIP_MAX_BYTES) {
              alert(`[Pinterest Power Menu] Board exceeds the ${(BOARD_ZIP_MAX_BYTES / 1024 / 1024 / 1024).toFixed(1)} GB uncompressed size limit. Saving what was collected so far.`);
              markRemainingFailed(dlVids, 'video', start + ci + 1, 'size_limit');
              break videoChunks;
            }
          } catch (e) { recordFailure({ pinId: vi.pinId, title: vi.title, url: fallbackUrls[0], reason: 'video_failed', phase: 'video' }); }
          setStatus('fetch', saved, totalItems);
        }
        if (IS_MOBILE) await schedulerYield();
      }

      if (writer.entryCount) {
        try {
          const zipBlob = writer.finalize();
          const boardName = getBoardDisplayName() || 'board';
          const zipName = `${boardName}.zip`;
          const a = document.createElement('a');
          const url = URL.createObjectURL(zipBlob);
          a.href = url;
          a.download = zipName;
          triggerAnchorDownload(a, url, 10000);
        } catch (e) {
          // Zip finalization is all-or-nothing; every entry we added is lost.
          const lostCount = writer.entryCount;
          for (let i = 0; i < lostCount && savedIds.length; i++) {
            const lostId = savedIds.pop();
            const lostUrl = [...ids.entries()].find(([, v]) => v === lostId)?.[0] || '';
            const lostVid = dlVids.find(v => v.pinId === lostId);
            recordFailure({
              pinId: lostId || '',
              title: lostVid ? lostVid.title : (names.get(lostUrl) || ''),
              url: lostUrl || (lostVid ? `https://v1.pinimg.com/videos/mc/720p/${lostVid.hash}.mp4` : ''),
              reason: 'zip_failed',
              phase: lostVid ? 'video' : 'image',
            });
          }
          saved = Math.max(0, saved - lostCount);
        }
      }
    } else {
      // ── Download board image files ────────────────────────────────
      const bufs = await fetchParallel(dlUrls, IS_MOBILE ? 2 : 5, (done, _) =>
        setStatus('fetch', done, totalItems)
      );

      // Process images: detect extension and optionally convert WebP → PNG
      const imageItems = [];
      for (let i = 0; i < bufs.length; i++) {
        let buf = toArrayBuffer(bufs[i]);
        const url = dlUrls[i];
        if (!buf) { recordFailure({ pinId: ids.get(url), title: names.get(url), url, reason: 'fetch_failed', phase: 'image' }); continue; }
        let ext = detectFileType(new Uint8Array(buf));
        if (get('convertWebpToPng') && ext === '.webp') {
          try {
            const converted = toArrayBuffer(await convertImageBuffer(buf, '.webp', '.png'));
            if (converted && converted !== buf) {
              buf = converted;
              ext = '.png';
            }
          } catch (e) {
            recordFailure({ pinId: ids.get(url), title: names.get(url), url, reason: 'convert_failed', phase: 'image' });
            continue;
          }
        }
        imageItems.push({ url, buf, ext });
        if (IS_MOBILE && i % 4 === 3) await schedulerYield();
      }

      // ── Save images one by one ──────────────────────────────────
      for (const item of imageItems) {
        const fileName = makeFileName(item.url, item.ext);
        let ok = false;
        try {
          ok = await saveFileVerified(item.buf, fileName);
          await new Promise(r => setTimeout(r, 300));
          if (IS_MOBILE) await schedulerYield();
        } catch (e) { ok = false; }
        if (ok) {
          saved++;
          const pinId = ids.get(item.url);
          if (pinId) savedIds.push(pinId);
          bumpStat('statShowImagesDownloaded', 'statCountImagesDownloaded');
        } else {
          recordFailure({ pinId: ids.get(item.url), title: names.get(item.url), url: item.url, reason: 'save_failed', phase: 'image' });
        }
        setStatus('fetch', saved, totalItems);
      }

      // ── Save videos one by one (preserves mobile blob streaming) ─
      for (let i = 0; i < dlVids.length; i++) {
        const vi = dlVids[i];
        const fallbackUrls = videoUrlQueueFor(vi);
        const title = makeVideoFileName(vi);
        try {
          await downloadVideoFile(fallbackUrls, title, null);
          saved++;
          if (vi.pinId) savedIds.push(vi.pinId);
        } catch (e) { recordFailure({ pinId: vi.pinId, title: vi.title, url: fallbackUrls[0], reason: 'video_failed', phase: 'video' }); }
        setStatus('fetch', saved, totalItems);
        if (IS_MOBILE) await schedulerYield();
      }
    }

    if (tracking && savedIds.length) saveBoardHistory(boardKey, savedIds);
    updateBoardBackupMeta(boardKey, { saved, failed });
    setStatus('done', { saved, failed, skipped, failures });
  }

  // ─── Pin Metadata Export (JSON / CSV) for the current board ──────────
  // Uses the same collection infrastructure as the image / video downloader
  // (collectAllPins) so JSON rows are guaranteed to be coherent with what
  // the user can also download. Filters compose: newOnly is not respected
  // (export always describes the boards the user sees, not the deltas).
  async function exportBoardMetadata(setStatus, { format = 'json', sectionId = '', dateRange = 'all', customDays = 30, includeImages = null, includeVideos = null } = {}) {
    const boardKey = currentBoardKey();
    const boardName = getBoardDisplayName() || boardKey || 'board';

    setStatus('scroll', 0, 0);
    try {
      const { metaPins = [], sections = [] } = await collectAllPins(setStatus, { sectionId });
      // Apply the same section + date filter as the image downloader so
      // exports stay consistent with downloaded file sets.
      const filtered = (metaPins || []).filter(p =>
        matchSection(p.sectionId, sectionId) && matchDateRange(p.createdAt, dateRange, customDays));

      if (!filtered.length) {
        // Section + date filters can drop every pin on a board. Be honest
        // about why instead of implying the board was always empty.
        showPowerMenuToast('No pins matched the current date / section filter — export is empty.');
        // Otherwise the panel stays on "Collecting…" forever.
        setStatus('done', { saved: 0, failed: 0, skipped: (metaPins || []).length, failures: [] });
        return { count: 0 };
      }

      // Build the column set from settings + format defaults (always include
      // pinId and the human-facing Pin URL).
      const urlBase = location.origin;
      const wantImages = includeImages != null ? includeImages : !!get('pinMetadataIncludeImageUrls');
      const wantVideos = includeVideos != null ? includeVideos : !!get('pinMetadataIncludeVideoUrls');
      const columns = ['pinId', 'title', 'type', 'closeupUrl'];
      if (get('pinMetadataIncludeDescription')) columns.push('description');
      if (get('pinMetadataIncludeLink'))        columns.push('link');
      if (get('pinMetadataIncludePinner'))      columns.push('pinner');
      if (get('pinMetadataIncludeCreatedAt'))   columns.push('createdAt');
      if (get('pinMetadataIncludeSection'))     columns.push('section');
      if (wantImages) columns.push('imageUrl');
      if (wantVideos) columns.push('videoUrlsJoined');
      // Always-normalize the user-facing rows.
      const rows = filtered.map(p => ({
        pinId: p.pinId,
        title: p.title,
        type: p.type,
        closeupUrl: p.closeupUrl || (p.pinId ? `${urlBase}/pin/${p.pinId}/` : ''),
        description: p.description,
        link: p.link || '',
        pinner: p.pinner || '',
        createdAt: p.createdAt || '',
        section: get('pinMetadataIncludeSection') ? (p.section || '') : '',
        imageUrl: wantImages ? (p.imageUrl || '') : '',
        videoUrlsJoined: wantVideos ? (p.videoUrls || []).join(' ') : '',
      }));

      // Remember the choice so subsequent exports use the same format by default.
      // Persist BEFORE building the blob so a parse/format throw mid-build
      // still honours the user's explicit choice.
      set('pinMetadataExportFormat', format);

      // Time-stamped filename so multiple exports (different filters) coexist.
      const safeName = sanitizeFilename(boardName).slice(0, 80) || boardKey.replace(/\W+/g, '_') || 'board';
      const ts = timestampSuffix();
      const baseName = `${safeName}-${sectionId && sectionId !== 'all' ? `section-${sanitizeFilename(sections.find(s => s.id === sectionId)?.title || sectionId)}` : (dateRange !== 'all' ? `last-${dateRange}` : 'all')}-${ts}`;
      const filename = format === 'csv' ? `${baseName}.csv` : `${baseName}.json`;
      const label = sectionId && sectionId !== 'all'
        ? (sections.find(s => s.id === sectionId)?.title || sectionId)
        : (dateRange !== 'all' ? `last ${dateRange.replace(/days$/, ' days')}` : 'all sections');

      if (format === 'csv') {
        const csvText = buildMetadataCsv(rows, columns);
        downloadBlob(new Blob([csvText], { type: 'text/csv;charset=utf-8' }), filename);
      } else {
        const jsonText = buildMetadataJson(rows, {
          sectionLabel: label,
          boardKey,
          extraColumns: columns,
        });
        downloadBlob(new Blob([jsonText], { type: 'application/json;charset=utf-8' }), filename);
      }
      // Lightweight success indication (the download itself is the receipt).
      showPowerMenuToast(`Exported ${rows.length} pin${rows.length === 1 ? '' : 's'} to ${format.toUpperCase()}`);
      setStatus('done', { saved: filtered.length, failed: 0, skipped: 0, skippedSection: sectionId || 'all', exportFormat: format });
      return { count: rows.length, filename };
    } catch (e) {
      debugLog('warn', 'Pin metadata export failed:', e);
      showPowerMenuToast('Metadata export failed — check the console for details.');
      return { count: 0, error: e?.message || String(e) };
    }
  }

  // Lightweight section-list fetch used by the FAB's section selector.
  // Returns [] when the API isn't available; the dropdown still shows the
  // default "All sections" option in that case.
  async function fetchBoardSections() {
    try {
      const boardId = await resolveBoardId();
      if (!boardId) return [];
      return (await fetchAllBoardSections(boardId)).map(s => ({ ...s, title: s.title || s.id }));
    } catch (_) { return []; }
  }

  // Every section of a board. BoardSectionsResource returns 25 per page; a
  // single call dropped the rest from the dropdown and their pins from
  // "Download All" on boards with more than 25 sections.
  async function fetchAllBoardSections(boardId) {
    const sections = [];
    await pagePinterestResource('BoardSectionsResource', { board_id: boardId }, s => {
      if (s && s.id) sections.push({ id: String(s.id), title: String(s.title || s.slug || '').trim(), slug: String(s.slug || '') });
    });
    return sections;
  }

  // ─── Board downloader button (lives inside #pe-settings-wrap) ───
  function removeBoardDownloaderUI() {
    // Remove button, menu, and any legacy outer wrapper
    ['pe-bd-btn', 'pe-bd-menu', 'pe-bd-fab'].forEach(id => {
      const el = document.getElementById(id);
      if (el) { if (el._bdCleanup) el._bdCleanup(); el.remove(); }
    });
  }

  // Robust helper: only create the board downloader when it is enabled,
  // not already present, and we are actually on a board page.
  function ensureBoardDownloaderUI() {
    try {
      // debugLog, not console.log: the SPA watcher calls this on every DOM
      // mutation, so an unconditional log floods the console on the home feed.
      if (!get('boardDownloader')) {
        debugLog('log', 'Board downloader skipped: disabled in settings');
        return;
      }
      if (document.getElementById('pe-bd-fab')) return;
      if (!isBoardPage()) {
        debugLog('log', 'Board downloader skipped: not a board page');
        return;
      }
      debugLog('log', 'Creating board downloader');
      createBoardDownloaderUI();
    } catch (err) {
      // Never let the board downloader break the rest of the script.
      console.error('[Pinterest Power Menu] ensureBoardDownloaderUI failed:', err);
    }
  }

  // Fallback: if the board downloader is enabled and on a board page but still
  // hasn't appeared after a few seconds, try once more. This catches races
  // where Pinterest renders the board header late.
  function scheduleBoardDownloaderFallback() {
    if (!get('boardDownloader')) return;
    setTimeout(() => {
      if (document.getElementById('pe-bd-fab')) return;
      if (!isBoardPage()) return;
      try {
        console.warn('[Pinterest Power Menu] Board downloader missing after delay, retrying fallback...');
        createBoardDownloaderUI();
      } catch (err) {
        console.error('[Pinterest Power Menu] Board downloader fallback failed:', err);
      }
    }, 5000);
  }

  function createBoardDownloaderUI() {
    if (document.getElementById('pe-bd-fab')) return;
    if (!get('boardDownloader') || !isBoardPage()) return;
    removeBoardDownloaderUI();

    // Standalone fixed container — independent of #pe-settings-wrap to avoid
    // timing/race issues with the MutationObserver that calls this function.
    const fab = document.createElement('div');
    fab.id = 'pe-bd-fab';
    fab.setAttribute('data-pe-ui', 'true');

    // Inject the dark-mode menu styles in one shot so we don't fight against
    // Pinterest's CSS reset. Remove any older light-mode variant so the
    // latest rules always win on reload, then use a new style id for
    // idempotency.
    //
    // NEVER put a backtick inside the template literal below — not even in a
    // CSS comment. A stray backtick closes the literal early, the remainder
    // parses as JavaScript (valid enough that `node --check` passes), and the
    // whole function throws before the FAB is appended, silently removing the
    // board downloader from every board page.
    //
    // This block styles the popup MENU only. The circular #pe-bd-btn FAB is
    // owned by injectStyles(), which paints it Pinterest red and sizes it for
    // touch; this style element is appended to <head> afterwards, so any
    // #pe-bd-btn rule here would override that and turn the button charcoal.
    const OLD_BD_STYLE = document.getElementById('pe-bd-filters-styles');
    if (OLD_BD_STYLE) OLD_BD_STYLE.remove();
    if (!document.getElementById('pe-bd-menu-styles')) {
      const s = document.createElement('style');
      s.id = 'pe-bd-menu-styles';
      s.textContent = `
        #pe-bd-menu {
          background: #1e1e1e !important;
          border: 1px solid #333 !important;
          box-shadow: 0 6px 18px rgba(0, 0, 0, 0.55) !important;
          border-radius: 10px !important;
          color: #e6e6e6 !important;
          min-width: 240px !important;
          padding: 0 !important;
          overflow: hidden !important;
          font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
        }
        /* Dark-theme base rules for the flat .pe-bd-opt buttons. Without these
           the buttons inherit the LIGHT-theme global .pe-bd-opt hover color
           (#f5f5f5) and look out of place on the dark menu. The
           #pe-bd-menu .pe-bd-opt specificity beats the global plain
           .pe-bd-opt rules. */
        #pe-bd-menu .pe-bd-opt {
          display: flex;
          align-items: center;
          gap: 8px;
          width: 100%;
          padding: 9px 12px;
          background: transparent;
          color: #e6e6e6;
          border: none;
          border-top: 1px solid #262626;
          font: 600 13px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif;
          text-align: left;
          cursor: pointer;
          user-select: none;
        }
        #pe-bd-menu .pe-bd-opt svg { flex-shrink: 0; }
        #pe-bd-menu .pe-bd-opt:hover { background: #2a2a2a; color: #fff; }
        #pe-bd-menu .pe-bd-opt:active { background: #1f1f1f; }
        #pe-bd-menu .pe-bd-opt:disabled { color: #666; cursor: default; background: transparent; }
        #pe-bd-menu .pe-bd-opt:first-child { border-top: none; }
        #pe-bd-menu .pe-bd-opt + .pe-bd-opt { border-top: 1px solid #262626; }
        #pe-bd-menu .pe-bd-opt:focus-visible {
          outline: 2px solid #0074e8;
          outline-offset: -2px;
        }
        #pe-bd-btn[disabled] { opacity: 0.5; cursor: default; }
        #pe-bd-menu .pe-bd-filters {
          display: grid;
          grid-template-columns: auto 1fr;
          column-gap: 8px;
          row-gap: 6px;
          padding: 10px 12px 8px;
          align-items: center;
          border-bottom: 1px solid #2a2a2a;
        }
        #pe-bd-menu .pe-bd-filter-label {
          font: 600 11px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif;
          color: #aaa;
        }
        #pe-bd-menu .pe-bd-select {
          width: 100%;
          min-height: 28px;
          padding: 4px 8px;
          border: 1px solid #444;
          border-radius: 6px;
          background: #2a2a2a;
          color: #f5f5f5;
          font: 500 12px/1.2 system-ui, -apple-system, "Segoe UI", sans-serif;
          color-scheme: dark;
        }
        #pe-bd-menu .pe-bd-select:focus { outline: 2px solid #0074e8; outline-offset: -1px; }
        /* The Days-back row is toggled with the hidden attribute; make sure no
           author display rule can override the browser default. */
        #pe-bd-menu .pe-bd-filters > [hidden] { display: none !important; }
        #pe-bd-menu .pe-bd-sep {
          height: 1px;
          background: #2f2f2f;
          margin: 4px 0;
        }
        #pe-bd-menu details.pe-bd-group > summary {
          list-style: none;
          cursor: pointer;
          padding: 9px 12px;
          font: 600 13px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif;
          color: #e6e6e6;
          display: flex;
          align-items: center;
          gap: 8px;
          user-select: none;
          border-top: 1px solid #262626;
        }
        #pe-bd-menu details.pe-bd-group:first-of-type > summary { border-top: none; }
        /* Disclosure marker suppressed: an earlier rule set content = single-quote-u25B8-single-quote which several browsers literal-rendered (showing a visible bracket/triangle next to the buttons). Force empty content + drop rotation so nothing leaks. */
        #pe-bd-menu details.pe-bd-group > summary::after { content: '' !important; margin-left: auto; color: transparent; font-size: 0; transition: none; }
        #pe-bd-menu details.pe-bd-group[open] > summary { background: #262626; }
        #pe-bd-menu details.pe-bd-group[open] > summary::after { transform: rotate(90deg); color: #ccc; }
        #pe-bd-menu details.pe-bd-group > summary:hover { background: #2a2a2a; }
        /* Safety net: if anything still surfaces a <details>/<summary> disclosure widget inside the menu, force the marker off so no triangle / bracket text reappears in any browser. */
        #pe-bd-menu details > summary::-webkit-details-marker { display: none; }
        #pe-bd-menu details > summary::marker { display: none; content: ''; }
        #pe-bd-menu details > summary::after { content: '' !important; }
        /* Inline metadata-export column picker. Defaults to current
           settings; selecting a box writes the new value back to
           settings so the choice sticks across sessions. */
        #pe-bd-menu .pe-bd-cols {
          padding: 6px 12px 8px;
          display: grid;
          grid-template-columns: 1fr 1fr;
          column-gap: 6px;
          row-gap: 4px;
          align-items: center;
          font: 500 11px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif;
          color: #b8b8b8;
          border-top: 1px solid #262626;
          background: #1f1f1f;
        }
        #pe-bd-menu .pe-bd-cols-title {
          grid-column: 1 / -1;
          font: 600 11px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif;
          color: #888;
          letter-spacing: 0.02em;
          margin-bottom: 2px;
        }
        #pe-bd-menu .pe-bd-cols label {
          display: flex;
          align-items: center;
          gap: 6px;
          cursor: pointer;
          padding: 2px 0;
        }
        #pe-bd-menu .pe-bd-cols input[type="checkbox"] {
          accent-color: #e60023;
          width: 13px; height: 13px;
          flex-shrink: 0;
        }
        #pe-bd-menu .pe-bd-cols label:hover { color: #fff; }
        /* 7 toggleable columns: span label #7 across both columns so the bottom row isn't a lonely half-empty cell. */
        #pe-bd-menu .pe-bd-cols label:last-child { grid-column: 1 / -1; }

        /* :focus-visible keeps the keyboard ring without flashing it on
           mouse clicks; :focus:not(:focus-visible) tints the click-state
           background instead of stripping the outline. */
        #pe-bd-menu .pe-bd-subopt:focus:not(:focus-visible) {
          background: #303030;
        }
      `;
      (document.head || document.documentElement).appendChild(s);
    }

    const DL_ICON = `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 19v2h14v-2H5z"/></svg>`;
    const SPARK_ICON = `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 17l-6.2 4.3 2.4-7.4L2 9.4h7.6z"/></svg>`;

    // Popup menu (appears above the button)
    const menu = document.createElement('div');
    menu.id = 'pe-bd-menu';
    menu.style.display = 'none';
    menu.setAttribute('data-pe-ui', 'true');
    menu.innerHTML = `
      <div id="pe-bd-status" style="display:none"></div>
      <div class="pe-bd-filters">
        <label class="pe-bd-filter-label" for="pe-bd-date-range">Date range</label>
        <select id="pe-bd-date-range" class="pe-bd-select" title="Only include pins recent enough; pins without a known date are skipped">
          ${BOARD_DATE_RANGE_OPTIONS.map(o => `<option value="${o.value}"${o.value === (get('boardDateRange') || 'all') ? ' selected' : ''}>${o.label}</option>`).join('')}
        </select>
        <label class="pe-bd-filter-label" for="pe-bd-custom-days" id="pe-bd-custom-days-label" hidden>Days back</label>
        <input type="number" id="pe-bd-custom-days" class="pe-bd-select" min="1" max="3650" step="1"
               value="${escapeAttr(String(get('boardDateRangeDays') || 30))}"
               title="How many days back to include when Date range is set to Custom" hidden>
        <label class="pe-bd-filter-label" for="pe-bd-section">Section</label>
        <select id="pe-bd-section" class="pe-bd-select" title="Pick a board section, or All">
          <option value="all">All sections</option>
        </select>
      </div>
      <button class="pe-bd-opt" id="pe-bd-folder">${DL_ICON} Download All</button>
      <button class="pe-bd-opt" id="pe-bd-folder-zip">${DL_ICON} Download All as ZIP</button>
      <button class="pe-bd-opt" id="pe-bd-new" type="button">${SPARK_ICON} Download New</button>
      <button class="pe-bd-opt" id="pe-bd-new-zip" type="button">${SPARK_ICON} Download New as ZIP</button>
      <div class="pe-bd-sep"></div>
      <div class="pe-bd-cols">
        <div class="pe-bd-cols-title">Export columns (click to save defaults)</div>
        <label><input type="checkbox" data-col="description" ${get('pinMetadataIncludeDescription') ? 'checked' : ''}> Description</label>
        <label><input type="checkbox" data-col="link"        ${get('pinMetadataIncludeLink')        ? 'checked' : ''}> Link</label>
        <label><input type="checkbox" data-col="pinner"      ${get('pinMetadataIncludePinner')      ? 'checked' : ''}> Pinner</label>
        <label><input type="checkbox" data-col="createdAt"   ${get('pinMetadataIncludeCreatedAt')   ? 'checked' : ''}> Created date</label>
        <label><input type="checkbox" data-col="section"     ${get('pinMetadataIncludeSection')     ? 'checked' : ''}> Section</label>
        <label><input type="checkbox" data-col="imageUrls"   ${get('pinMetadataIncludeImageUrls')   ? 'checked' : ''}> Image URLs</label>
        <label><input type="checkbox" data-col="videoUrls"   ${get('pinMetadataIncludeVideoUrls')   ? 'checked' : ''}> Video URLs</label>
      </div>
      <button class="pe-bd-opt" id="pe-bd-export-json">${DL_ICON} Export Metadata (JSON)</button>
      <button class="pe-bd-opt" id="pe-bd-export-csv">${DL_ICON} Export Metadata (CSV)</button>
    `;

    // Circular board download button
    const btn = document.createElement('button');
    btn.id = 'pe-bd-btn';
    btn.title = 'Download Board';
    btn.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 19v2h14v-2H5z"/></svg>`;

    fab.appendChild(menu);
    fab.appendChild(btn);
    document.body.appendChild(fab);

    const statusEl = menu.querySelector('#pe-bd-status');
    const dirBtn   = menu.querySelector('#pe-bd-folder');
    const dirZipBtn = menu.querySelector('#pe-bd-folder-zip');
    const newBtn   = menu.querySelector('#pe-bd-new');
    const newZipBtn = menu.querySelector('#pe-bd-new-zip');
    const jsonBtn  = menu.querySelector('#pe-bd-export-json');
    const csvBtn   = menu.querySelector('#pe-bd-export-csv');
    const dateSel  = menu.querySelector('#pe-bd-date-range');
    const sectSel  = menu.querySelector('#pe-bd-section');
    const daysInput = menu.querySelector('#pe-bd-custom-days');
    const daysLabel = menu.querySelector('#pe-bd-custom-days-label');
    const allBtns = [dirBtn, dirZipBtn, newBtn, newZipBtn, jsonBtn, csvBtn];

    // Restore saved date range; always reset the section to "all" on a fresh
    // board visit so users don't accidentally download the wrong section when
    // they navigate between boards. The last-used section id is still stored
    // in boardSectionFilter / boardSectionLabel for future per-board memory.
    dateSel.value = get('boardDateRange') || 'all';
    sectSel.value = 'all';

    // The "Days back" input is only meaningful for the Custom range.
    function syncCustomDays() {
      const on = dateSel.value === 'custom';
      daysInput.hidden = !on;
      daysLabel.hidden = !on;
    }
    syncCustomDays();

    // Persist user selections so reconnects keep their filter.
    dateSel.addEventListener('change', () => {
      set('boardDateRange', dateSel.value);
      syncCustomDays();
    });
    // Clamp on the way into settings so a blank or silly value can't turn
    // "Custom" into a filter that silently matches nothing.
    daysInput.addEventListener('change', () => {
      const n = Math.min(3650, Math.max(1, parseInt(daysInput.value, 10) || 30));
      daysInput.value = String(n);
      set('boardDateRangeDays', n);
    });
    daysInput.addEventListener('click', e => e.stopPropagation());
    sectSel.addEventListener('change', () => {
      set('boardSectionFilter', sectSel.value);
      const opt = sectSel.options[sectSel.selectedIndex];
      set('boardSectionLabel', opt ? opt.textContent : '');
    });

    // Populate the section list asynchronously. Until that promise settles
    // the dropdown only has "All sections" so the user can still proceed.
    fetchBoardSections().then(sections => {
      if (!Array.isArray(sections) || !sections.length) return;
      const frag = document.createDocumentFragment();
      for (const s of sections) {
        const opt = document.createElement('option');
        opt.value = s.id;
        opt.textContent = s.title || s.id;
        frag.appendChild(opt);
      }
      // Replace dynamically so we don't double the option list on re-init.
      sectSel.querySelectorAll('[data-pe-section]').forEach(el => el.remove());
      sectSel.querySelectorAll('option:not([value="all"])').forEach(el => el.remove());
      Array.from(frag.childNodes).forEach(n => { n.dataset.peSection = '1'; sectSel.appendChild(n); });
      // On a section page (/user/board/section/) start with that section
      // selected; otherwise "Download All" there grabs the whole board.
      let urlSlug = location.pathname.split('/').filter(Boolean)[2] || '';
      try { urlSlug = decodeURIComponent(urlSlug); } catch (_) {}
      const current = urlSlug && sections.find(sec => sec.slug === urlSlug);
      if (current) {
        sectSel.value = current.id;
        sectSel.dispatchEvent(new Event('change'));
      }
    }).catch(() => {});

    // Show / hide the "Download New" buttons depending on tracking.
    function syncNewBtns() {
      const on = !!get('boardDownloadTrack');
      newBtn.hidden = !on;
      newZipBtn.hidden = !on;
    }
    syncNewBtns();

    // ── Backup notification / auto-start ────────────────────────────────
    // Check visible pins once after the board UI appears. If tracking is on and
    // there are new pins, either notify the user or start a backup automatically.
    const boardKey = currentBoardKey();
    const notifyEnabled = get('boardBackupNotify');
    const autoStartEnabled = get('boardBackupAutoStart');
    if (get('boardDownloadTrack') && (notifyEnabled || autoStartEnabled) && shouldNotifyForBoard(boardKey)) {
      setTimeout(async () => {
        if (!document.getElementById('pe-bd-fab')) return;
        const newPins = await findNewPinIds();
        if (!newPins.length || !document.getElementById('pe-bd-fab')) return;
        markBoardNotified(boardKey);
        const boardName = getBoardDisplayName();
        if (autoStartEnabled) {
          showPowerMenuToast(`Backing up ${newPins.length} new pin${newPins.length === 1 ? '' : 's'} on "${boardName}"…`);
          newZipBtn.click();
        } else if (notifyEnabled) {
          const toast = document.createElement('div');
          toast.id = 'pe-toast';
          toast.setAttribute('data-pe-ui', 'true');
          toast.style.cursor = 'pointer';
          toast.innerHTML = `<span>${newPins.length} new pin${newPins.length === 1 ? '' : 's'} on "<b>${escapeAttr(boardName)}</b>". Click to backup as ZIP.</span>`;
          document.getElementById('pe-toast')?.remove();
          document.body.appendChild(toast);
          toast.addEventListener('click', () => {
            toast.remove();
            newZipBtn.click();
          });
          setTimeout(() => toast.remove(), 6000);
        }
      }, 1500);
    }

    let menuOpen = false;
    function toggleMenu() {
      menuOpen = !menuOpen;
      menu.style.display = menuOpen ? 'block' : 'none';
    }
    btn.addEventListener('click', e => { e.stopPropagation(); toggleMenu(); });

    function onOutsideClick(e) {
      if (isPowerMenuEvent(e) && !fab.contains(e.target)) return;
      if (menuOpen && !fab.contains(e.target)) { menuOpen = false; menu.style.display = 'none'; }
    }
    document.addEventListener('click', onOutsideClick);

    // Re-sync "Download New" visibility when the tracking setting changes
    function onSettingChange(e) {
      if (e.detail && e.detail.key === 'boardDownloadTrack') syncNewBtns();
    }
    document.addEventListener('pe-setting-change', onSettingChange);

    // Store cleanup on fab so removeBoardDownloaderUI can detach the listeners
    fab._bdCleanup = () => {
      document.removeEventListener('click', onOutsideClick);
      document.removeEventListener('pe-setting-change', onSettingChange);
    };

    let doneTimer = null;

    function setStatus(phase, a, b) {
      if (phase === 'cancelled') {
        statusEl.style.display = 'none';
        allBtns.forEach(b => b.disabled = false);
        return;
      }
      statusEl.style.display = 'block';
      if (phase === 'scroll') {
        statusEl.innerHTML = '';
        statusEl.style.cssText = 'display:block;background:#262626;font-size:11px;text-align:center;padding:8px 10px;color:#bbb;border-bottom:1px solid #2a2a2a';
        statusEl.textContent = `Collecting… ${a} items found`;
      } else if (phase === 'fetch') {
        statusEl.style.cssText = 'display:block;background:#262626;font-size:11px;text-align:center;padding:8px 10px;color:#bbb;border-bottom:1px solid #2a2a2a';
        statusEl.textContent = `Saving ${a}/${b} (${b ? Math.round(a/b*100) : 0}%)`;
      } else if (phase === 'done') {
        const { saved, failed, skipped, failures = [] } = typeof a === 'object' ? a : { saved: a, failed: 0, skipped: 0, failures: [] };
        if (doneTimer) clearTimeout(doneTimer);

        // Build popup HTML — dark mode palette so the popup is readable on
        // the same dark menu surface.
        let statsHtml = `<span style="color:#4caf50">✓ ${saved} saved</span>`;
        if (failed > 0)  statsHtml += `&ensp;<span style="color:#ef5350">✗ ${failed} failed</span>`;
        if (skipped > 0) statsHtml += `&ensp;<span style="color:#bbb">⊘ ${skipped} skipped</span>`;

        const hasFailures = Array.isArray(failures) && failures.length > 0;
        const failureListId = 'pe-bd-failures';
        const copyBtnId = 'pe-bd-copy-failures';
        const toggleBtnId = 'pe-bd-toggle-failures';

        const failureRows = hasFailures
          ? failures.map(f => {
              const label = f.pinId ? `Pin - ${f.pinId}` : 'Unknown pin';
              const title = f.title ? ` — ${f.title}` : '';
              const reason = f.reason ? ` (${f.reason.replace(/_/g, ' ')})` : '';
              return `<div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px" title="${escapeAttr(f.url || '')}">${escapeAttr(label)}${escapeAttr(title)}${escapeAttr(reason)}</div>`;
            }).join('')
          : '';

        statusEl.style.cssText = 'display:block;background:#fff;border:1px solid #e0e0e0;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,.12);padding:10px 12px;position:relative;margin-bottom:6px;max-width:320px';
        statusEl.innerHTML = `
          <button id="pe-bd-close" title="Close" style="position:absolute;top:4px;right:6px;background:none;border:none;cursor:pointer;font-size:14px;color:#999;line-height:1;padding:0">✕</button>
          <div style="font-weight:600;font-size:12px;color:#333;margin-bottom:4px">Download Complete</div>
          <div style="font-size:11px;line-height:1.5">${statsHtml}</div>
          ${hasFailures ? `
            <button id="${toggleBtnId}" style="margin-top:8px;font-size:11px;background:none;border:none;color:#c62828;cursor:pointer;padding:0;text-decoration:underline">Show ${failed} failed pin${failed === 1 ? '' : 's'}</button>
            <button id="${copyBtnId}" style="margin-top:8px;margin-left:10px;font-size:11px;background:none;border:none;color:#555;cursor:pointer;padding:0;text-decoration:underline">Copy list</button>
            <div id="${failureListId}" style="display:none;margin-top:8px;max-height:160px;overflow-y:auto;font-size:11px;line-height:1.4;border-top:1px solid #eee;padding-top:6px">${failureRows}</div>
          ` : ''}
        `;

        statusEl.querySelector('#pe-bd-close').addEventListener('click', () => {
          if (doneTimer) { clearTimeout(doneTimer); doneTimer = null; }
          closePopup();
        });

        if (hasFailures) {
          const listEl = statusEl.querySelector(`#${failureListId}`);
          statusEl.querySelector(`#${toggleBtnId}`).addEventListener('click', () => {
            const isHidden = listEl.style.display === 'none';
            listEl.style.display = isHidden ? 'block' : 'none';
            statusEl.querySelector(`#${toggleBtnId}`).textContent = isHidden ? 'Hide failed pins' : `Show ${failed} failed pin${failed === 1 ? '' : 's'}`;
            if (isHidden && doneTimer) { clearTimeout(doneTimer); doneTimer = null; }
          });
          statusEl.querySelector(`#${copyBtnId}`).addEventListener('click', () => {
            const text = failures.map(f => {
              const label = f.pinId ? `Pin - ${f.pinId}` : 'Unknown pin';
              const title = f.title ? ` — ${f.title}` : '';
              const reason = f.reason ? ` (${f.reason.replace(/_/g, ' ')})` : '';
              return `${label}${title}${reason}${f.url ? ` ${f.url}` : ''}`;
            }).join('\n');
            copyTextToClipboard(text).then(ok => showPowerMenuToast(ok ? 'Failed list copied' : 'Could not copy'));
          });
        }

        function closePopup() {
          statusEl.style.display = 'none';
          allBtns.forEach(b => b.disabled = false);
          menuOpen = false;
          menu.style.display = 'none';
        }

        doneTimer = setTimeout(closePopup, hasFailures ? 12000 : 5000);
      }
    }

    // Single source of truth for the user's current filter so every button
    // passes the same values to the underlying download/export routine.
    function currentBoardFilter() {
      const dateRange = dateSel.value || 'all';
      // Read the live input, not just the stored setting: clicking a download
      // button blurs the field, but relying on that ordering is fragile.
      const customDays = Math.min(3650, Math.max(1,
        parseInt(daysInput.value, 10) || get('boardDateRangeDays') || 30));
      const sectionId = sectSel.value || 'all';
      return { dateRange, customDays, sectionId };
    }

    async function withDisabledButtons(fn) {
      allBtns.forEach(b => b.disabled = true);
      try { await fn(); } finally { allBtns.forEach(b => b.disabled = false); }
    }

    dirBtn.addEventListener('click', () => withDisabledButtons(async () => {
      await downloadBoardFolder(setStatus, { newOnly: false, zip: false, ...currentBoardFilter() });
    }));
    dirZipBtn.addEventListener('click', () => withDisabledButtons(async () => {
      await downloadBoardFolder(setStatus, { newOnly: false, zip: true, ...currentBoardFilter() });
    }));
    newBtn.addEventListener('click', () => withDisabledButtons(async () => {
      await downloadBoardFolder(setStatus, { newOnly: true, zip: false, ...currentBoardFilter() });
    }));
    newZipBtn.addEventListener('click', () => withDisabledButtons(async () => {
      await downloadBoardFolder(setStatus, { newOnly: true, zip: true, ...currentBoardFilter() });
    }));
    jsonBtn.addEventListener('click', () => withDisabledButtons(async () => {
      await exportBoardMetadata(setStatus, { format: 'json', ...currentBoardFilter() });
    }));
    csvBtn.addEventListener('click', () => withDisabledButtons(async () => {
      syncExportColumnPrefsFromUI();
      await exportBoardMetadata(setStatus, { format: 'csv', ...currentBoardFilter() });
    }));
    // Live-bind the in-menu column picker to settings so checking/unchecking
    // a box immediately becomes the new default for subsequent exports.
    const COLS_SETTING_KEYS = {
      description: 'pinMetadataIncludeDescription',
      link:        'pinMetadataIncludeLink',
      pinner:      'pinMetadataIncludePinner',
      createdAt:   'pinMetadataIncludeCreatedAt',
      section:     'pinMetadataIncludeSection',
      imageUrls:   'pinMetadataIncludeImageUrls',
      videoUrls:   'pinMetadataIncludeVideoUrls',
    };
    function syncExportColumnPrefsFromUI() {
      if (!menu) return;
      menu.querySelectorAll('.pe-bd-cols input[type="checkbox"][data-col]').forEach(cb => {
        const key = COLS_SETTING_KEYS[cb.dataset.col];
        if (key) set(key, cb.checked);
      });
    }
    menu.querySelectorAll('.pe-bd-cols input[type="checkbox"][data-col]').forEach(cb => {
      cb.addEventListener('change', () => {
        const key = COLS_SETTING_KEYS[cb.dataset.col];
        if (key) set(key, cb.checked);
      });
    });
    // Make dropdowns keep the menu open when clicked so the user can change
    // their mind without losing the popup.
    [dateSel, sectSel].forEach(sel => sel.addEventListener('click', e => e.stopPropagation()));
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: QUICK DOWNLOAD HELPERS
  //  Reuses Pinterest video URLs for the row Download button.
  // ═══════════════════════════════════════════════════════════════════

  // Find the best downloadable video URL from a <video> element.
  // Checks all <source> elements and attributes; prefers direct MP4 over HLS.
  function findPinterestVideoSrc(vid) {
    const candidates = [];
    // Collect all <source> src attrs first (more reliable than currentSrc when HLS.js is active)
    vid.querySelectorAll('source').forEach(s => {
      const u = s.getAttribute('src') || s.getAttribute('data-src') || '';
      if (u) candidates.push(u);
    });
    // Then currentSrc / src attributes
    candidates.push(vid.currentSrc || '', vid.getAttribute('src') || '', vid.getAttribute('data-src') || '');
    // Prefer direct v1.pinimg.com MP4 (non-m3u8)
    for (const u of candidates) {
      if (/v1\.pinimg\.com\/videos/.test(u) && !/\.m3u8/.test(u)) return u;
    }
    // Fall back to any v1.pinimg.com URL (incl. HLS, so we can still extract hash)
    for (const u of candidates) {
      if (/v1\.pinimg\.com\/videos/.test(u)) return u;
    }
    return null;
  }

  // Fetch a video file into memory, trying URLs in order.
  // Returns the ArrayBuffer on success; rejects if every URL fails.
  function fetchVideoBuffer(urls, onProgress) {
    return new Promise((resolve, reject) => {
      let idx = 0;
      function tryNext() {
        if (idx >= urls.length) { debugLog('warn', 'All video buffer download URLs failed'); reject(new Error('all URLs failed')); return; }
        const url = urls[idx++];
        let settled = false;
        let timer;
        function finish(fn) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          fn();
        }
        const req = GM_xmlhttpRequest({
          method: 'GET', url,
          responseType: 'arraybuffer',
          headers: {
            'Referer':    location.href,
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept':     'video/mp4,video/*;q=0.9,*/*;q=0.8',
          },
          onprogress: e => { if (e.lengthComputable && onProgress) onProgress(e.loaded, e.total); },
          onload: r => {
            if (r.status >= 200 && r.status < 300) {
              finish(() => resolve({ buffer: r.response, contentType: getResponseContentType(r) }));
            } else {
              debugLog('warn', 'Video download URL returned status', r.status, url);
              finish(tryNext);
            }
          },
          onerror:   () => { debugLog('warn', 'Video download URL network error', url); finish(tryNext); },
          ontimeout: () => { debugLog('warn', 'Video download URL timeout', url); finish(tryNext); },
        });
        timer = setTimeout(() => finish(() => { try { req.abort(); } catch(_){} tryNext(); }), 45000);
      }
      tryNext();
    });
  }

  // Download a video file with progress feedback.
  // Tries every URL in order; on any error (network, timeout, or non-2xx) moves to the next.
  // Mobile uses responseType:'blob' (streamed to disk) to avoid loading the whole file into RAM.

  // Extract the Content-Type header from a GM_xmlhttpRequest response object.
  function getResponseContentType(r) {
    try {
      const h = r?.responseHeaders;
      if (!h) return '';
      const m = h.match(/content-type:\s*([^\s;]+)/i);
      return m ? m[1].trim() : '';
    } catch (_) { return ''; }
  }

  // Map a video MIME type to a canonical file extension. Falls back to ''.
  function extFromContentType(ct) {
    const mime = String(ct || '').toLowerCase();
    if (mime.includes('video/webm')) return '.webm';
    if (mime.includes('video/mp4')) return '.mp4';
    if (mime.includes('video/ogg') || mime.includes('video/ogv')) return '.ogv';
    if (mime.includes('video/quicktime')) return '.mov';
    if (mime.includes('video/x-matroska')) return '.mkv';
    return '';
  }

  // Guess an extension from a video URL's path (ignoring query/hash).
  function extFromVideoUrl(url) {
    const m = String(url || '').match(/\.([a-z0-9]+)(?:[?#]|$)/i);
    if (!m) return '';
    const e = m[1].toLowerCase();
    const map = { mp4:1, webm:1, ogv:1, ogg:1, mov:1, mkv:1 };
    return e in map ? '.' + e : '';
  }

  // Pick the best extension from a response Content-Type and/or URL.
  function determineVideoExt(contentType, url) {
    return extFromContentType(contentType) || extFromVideoUrl(url) || '.mp4';
  }

  function downloadVideoFile(urls, filename, onProgress) {
    return new Promise((resolve, reject) => {
      let idx = 0;
      function tryNext() {
        if (idx >= urls.length) { debugLog('warn', 'All video save download URLs failed', filename); reject(new Error('all URLs failed')); return; }
        const url = urls[idx++];
        // settled + timer prevent double-calls when abort races with onerror/ontimeout
        let settled = false;
        let timer;
        function finish(fn) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          fn();
        }
        const req = GM_xmlhttpRequest({
          method: 'GET', url,
          // blob for mobile — wider support on iOS/Android userscript managers than arraybuffer
          responseType: IS_MOBILE ? 'blob' : 'arraybuffer',
          // Spoof desktop UA so Pinterest CDN doesn't reject the request based on mobile UA
          headers: {
            'Referer':    location.href,
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept':     'video/mp4,video/*;q=0.9,*/*;q=0.8',
          },
          onprogress: e => { if (e.lengthComputable && onProgress) onProgress(e.loaded, e.total); },
          onload: r => {
            if (r.status >= 200 && r.status < 300) {
              finish(() => {
                const contentType = getResponseContentType(r);
                const ext = determineVideoExt(contentType, url);
                const base = stripKnownExt(sanitizeFilename(filename || '')) || makeFallbackPinName();
                const blob = IS_MOBILE ? r.response : new Blob([r.response], { type: contentType || 'video/mp4' });
                saveFileVerified(blob, base + ext).then(ok => {
                  if (ok) {
                    bumpStat('statShowVideosDownloaded', 'statCountVideosDownloaded');
                    resolve();
                  } else {
                    debugLog('warn', 'saveFileVerified failed for video', base + ext);
                    reject(new Error('save failed'));
                  }
                });
              });
            } else {
              debugLog('warn', 'Video save download URL returned status', r.status, url);
              finish(tryNext);
            }
          },
          onerror:   () => { debugLog('warn', 'Video save download URL network error', url); finish(tryNext); },
          ontimeout: () => { debugLog('warn', 'Video save download URL timeout', url); finish(tryNext); },
        });
        // Manual 45s deadline — mobile connections sometimes hang indefinitely
        timer = setTimeout(() => finish(() => { try { req.abort(); } catch(_){} tryNext(); }), 45000);
      }
      tryNext();
    });
  }

  // When the XHR interceptor captures a video URL, lightly refresh the row button.
  // The button is already visible; this only helps late-rendered closeup rows.
  _onVideoUrlCapture = function () {
    if (!/\/pin\/\d/i.test(location.pathname)) return;
    if (IS_MOBILE) scheduleMobileCloseupActionButtonsRefresh();
    else if (supportsCloseupActionBarEnhancements() && !document.getElementById('pe-closeup-image-dl-slot'))
      setTimeout(createCloseupImageDownloadButton, 50);
  };

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: CUSTOM PINTEREST LOGO
  // ═══════════════════════════════════════════════════════════════════
  let _customLogoObs = null;
  let _customLogoRescan = null;

  // Accepts only http(s), data:image and blob: URLs; everything else -> ''.
  // Shared by the logo swap, per-button images and theme backgrounds.
  function normalizeImageUrl(value) {
    const url = String(value || '').trim();
    if (!url) return '';
    if (/^(https?:\/\/|data:image\/|blob:)/i.test(url)) return url;
    return '';
  }
  const normalizeCustomLogoUrl = normalizeImageUrl;

  // Accepts only http(s) URLs. Used for the LibreTranslate endpoint, where
  // data/blob URLs would not make sense.
  function normalizeHttpUrl(value) {
    const url = String(value || '').trim();
    if (!url) return '';
    if (/^https?:\/\//i.test(url)) return url;
    return '';
  }

  function getCustomPinterestLogoSize() {
    const size = Number(get('customPinterestLogoSize'));
    return Number.isFinite(size) ? Math.max(8, Math.round(size)) : 32;
  }

  function getCustomPinterestLogoSizeFromInput(input) {
    const size = Number(input?.value);
    return Number.isFinite(size) ? Math.max(8, Math.round(size)) : 32;
  }

  function removeCustomPinterestLogo(root = document) {
    root.querySelectorAll?.('.pe-custom-logo-img').forEach(img => img.remove());
    root.querySelectorAll?.('[data-test-id="pinterest-logo-home-button"] svg').forEach(svg => {
      svg.style.removeProperty('display');
    });
  }

  function applyCustomPinterestLogo(root = document) {
    const url = normalizeCustomLogoUrl(get('customPinterestLogoUrl'));
    if (!url) {
      removeCustomPinterestLogo(root);
      return;
    }

    // The logo link itself. Matching aria-label="Home" also hit a wrapper div
    // Pinterest added around it, which put a second logo under the first (and
    // only worked with an English UI).
    const buttons = root.querySelectorAll?.('[data-test-id="pinterest-logo-home-button"] a[href="/"]') || [];
    const size = getCustomPinterestLogoSize();
    const circle = !!get('customPinterestLogoCircle');
    buttons.forEach(home => {
      const frame = home.querySelector('.VHreRh') || home.firstElementChild || home;
      frame.style.setProperty('--pe-custom-logo-size', size + 'px');
      frame.querySelectorAll('svg').forEach(svg => {
        svg.style.setProperty('display', 'none', 'important');
      });
      let img = frame.querySelector(':scope > .pe-custom-logo-img');
      if (!img) {
        img = document.createElement('img');
        img.className = 'pe-custom-logo-img';
        img.alt = 'Home';
        frame.appendChild(img);
      }
      if (img.src !== url) img.src = url;
      img.style.setProperty('--pe-custom-logo-size', size + 'px');
      img.classList.toggle('pe-custom-logo-circle', circle);
    });
  }

  function stopCustomPinterestLogo() {
    if (_customLogoObs) { _customLogoObs.disconnect(); _customLogoObs = null; unregisterObserver('customLogo'); }
    _customLogoRescan?.cancel?.();
    _customLogoRescan = null;
    removeCustomPinterestLogo(document);
  }

  function initCustomPinterestLogo() {
    if (IS_MOBILE) {
      stopCustomPinterestLogo();
      return;
    }
    const url = normalizeCustomLogoUrl(get('customPinterestLogoUrl'));
    if (!url) {
      stopCustomPinterestLogo();
      return;
    }
    applyCustomPinterestLogo(document);
    if (hasObserver('customLogo')) return;
    _customLogoRescan = debounce(() => applyCustomPinterestLogo(document), 100, 300);
    _customLogoObs = new MutationObserver(records => {
      if (hasOnlyPowerMenuMutations(records)) return;
      _customLogoRescan();
    });
    _customLogoObs.observe(document.documentElement, { childList: true, subtree: true });
    registerObserver('customLogo', _customLogoObs, { target: document.documentElement });
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: CUSTOM NAV-BUTTON IMAGES
  // ═══════════════════════════════════════════════════════════════════
  // Generalizes the logo swap to every nav button: hides the button's <svg>
  // and overlays a user-chosen <img>. Each button has its own url/size/circle,
  // stored under the customNavImages config object. Works on desktop + mobile.
  //
  // selector  = element whose icon frame holds the <svg> (desktop & mobile)
  // frameSel  = the inner box to size the image to (varies desktop vs mobile)
  const NAV_BUTTONS = [
    { id: 'home',     label: 'Home',        desktop: '[data-test-id="home-tab"]',                          mobile: '[data-test-id="nav-bar-home"]' },
    { id: 'explore',  label: 'Explore',     desktop: '[data-test-id="today-tab"]',                         mobile: null },
    { id: 'search',   label: 'Search',      desktop: null,                                                 mobile: '[data-test-id="nav-bar-magnifying-glass"]' },
    { id: 'boards',   label: 'Your boards', desktop: '[data-test-id="boards-tab"]',                        mobile: null },
    { id: 'create',   label: 'Create',      desktop: '[data-test-id="create-tab"]',                        mobile: null },
    { id: 'updates',  label: 'Updates',     desktop: '[data-test-id="bell-icon"] button', mobile: null }, // label reads "Updates: 1 notification" when unread
    { id: 'messages', label: 'Messages',    desktop: '[data-test-id="notifications-button"]',              mobile: '[data-test-id="nav-bar-speech-ellipsis"]' },
    { id: 'settings', label: 'Settings',    desktop: '[data-test-id="vertical-nav-settings-button"]',      mobile: null },
  ];

  // Buttons that exist on the current platform, in display order.
  const VISIBLE_NAV_BUTTONS = NAV_BUTTONS.filter(b => (IS_MOBILE ? b.mobile : b.desktop));

  let _customNavObs = null;
  let _customNavRescan = null;

  function navButtonSelector(btn) {
    return IS_MOBILE ? btn.mobile : btn.desktop;
  }

  // Returns { url, size, circle } for a button id, merged over sane defaults.
  function getNavImageCfg(id) {
    const all = get('customNavImages') || {};
    const raw = all[id] || {};
    const size = Number(raw.size);
    return {
      url: normalizeImageUrl(raw.url),
      size: Number.isFinite(size) ? Math.max(8, Math.round(size)) : 32,
      circle: raw.circle !== false,
    };
  }

  // Persists a single field for one button without disturbing the others.
  function setNavImageField(id, field, value) {
    const all = { ...(get('customNavImages') || {}) };
    all[id] = { ...(all[id] || {}), [field]: value };
    set('customNavImages', all);
  }

  function anyNavImageSet() {
    return VISIBLE_NAV_BUTTONS.some(b => getNavImageCfg(b.id).url);
  }

  function removeCustomNavImages(root = document) {
    root.querySelectorAll?.('.pe-custom-nav-img').forEach(img => img.remove());
    // Restore any <svg> we hid inside a nav button frame.
    NAV_BUTTONS.forEach(btn => {
      const sel = navButtonSelector(btn);
      if (!sel) return;
      root.querySelectorAll?.(sel).forEach(el => {
        el.querySelectorAll('svg').forEach(svg => {
          if (svg.dataset.peNavHidden) {
            svg.style.removeProperty('display');
            delete svg.dataset.peNavHidden;
          }
        });
      });
    });
  }

  function applyCustomNavImages(root = document) {
    VISIBLE_NAV_BUTTONS.forEach(btn => {
      const sel = navButtonSelector(btn);
      const { url, size, circle } = getNavImageCfg(btn.id);
      const els = sel ? (root.querySelectorAll?.(sel) || []) : [];
      els.forEach(el => {
        // Icon frame: desktop uses .VHreRh, mobile uses .gSktR2; fall back.
        const frame = el.querySelector('.VHreRh, .gSktR2') || el.querySelector('svg')?.parentElement || el;
        const existing = frame.querySelector(':scope > .pe-custom-nav-img');
        if (!url) {
          if (existing) existing.remove();
          frame.querySelectorAll('svg').forEach(svg => {
            if (svg.dataset.peNavHidden) {
              svg.style.removeProperty('display');
              delete svg.dataset.peNavHidden;
            }
          });
          return;
        }
        frame.style.setProperty('--pe-custom-nav-size', size + 'px');
        frame.querySelectorAll('svg').forEach(svg => {
          svg.style.setProperty('display', 'none', 'important');
          svg.dataset.peNavHidden = '1';
        });
        let img = existing;
        if (!img) {
          img = document.createElement('img');
          img.className = 'pe-custom-nav-img';
          img.alt = btn.label;
          frame.appendChild(img);
        }
        if (img.src !== url) img.src = url;
        img.style.setProperty('--pe-custom-nav-size', size + 'px');
        img.classList.toggle('pe-custom-nav-circle', circle);
      });
    });
  }

  function stopCustomNavImages() {
    if (_customNavObs) { _customNavObs.disconnect(); _customNavObs = null; unregisterObserver('customNav'); }
    _customNavRescan?.cancel?.();
    _customNavRescan = null;
    removeCustomNavImages(document);
  }

  function initCustomNavImages() {
    if (!anyNavImageSet()) {
      stopCustomNavImages();
      return;
    }
    applyCustomNavImages(document);
    if (hasObserver('customNav')) return;
    _customNavRescan = debounce(() => applyCustomNavImages(document), 100, 300);
    _customNavObs = new MutationObserver(records => {
      if (hasOnlyPowerMenuMutations(records)) return;
      _customNavRescan();
    });
    _customNavObs.observe(document.documentElement, { childList: true, subtree: true });
    registerObserver('customNav', _customNavObs, { target: document.documentElement });
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: CUSTOM THEME / BACKGROUND
  // ═══════════════════════════════════════════════════════════════════
  // Injects a dedicated <style id="pe-theme"> that paints the page background
  // (solid color, gradient or image) behind Pinterest's content. Presets just
  // pre-fill the background fields; "Custom" lets the user set their own.

  const THEME_PRESETS = [
    { id: 'default', label: 'Pinterest default', value: '' },
    { id: 'dark', label: 'Dark', value: '#121212' },
    { id: 'midnight', label: 'Midnight', value: '#0f2027' },
    { id: 'forest', label: 'Forest', value: '#1a2f1a' },
    { id: 'rose', label: 'Rose', value: '#d64c7f' },
    { id: 'custom', label: 'Custom color…' },
  ];

  function getAllThemePresets() {
    return THEME_PRESETS;
  }

  function getThemeBgCss() {
    if (!get('themeEnabled')) return '';
    const c = String(get('themeColor') || '').trim();
    return /^#([0-9a-f]{3}){1,2}$/i.test(c) ? `background-color:${c};` : '';
  }

  // Return a CSS `background` value suitable for the small theme preview swatch.
  function getThemePreviewBackground() {
    const id = get('themePreset');
    const preset = THEME_PRESETS.find(p => p.id === id);
    if (preset && preset.value) return preset.value;
    return String(get('themeColor') || '').trim();
  }

  // Active only when the user has explicitly enabled the theme and supplied a color.
  function themeIsActive() {
    return !!getThemeBgCss();
  }

  // Migration from legacy gradient theme to solid-color model.
  function migrateThemeSettings() {
    const savedRaw = storageRead(SETTINGS_KEY);
    const saved = savedRaw ? (() => { try { return JSON.parse(savedRaw); } catch (_) { return {}; } })() : {};
    const validPresets = new Set(THEME_PRESETS.map(p => p.id));
    const oldPreset = saved.themePreset;

    // Convert a saved gradient into a solid color by grabbing its first color token.
    if (Object.prototype.hasOwnProperty.call(saved, 'themeBgGradient')) {
      const extracted = firstColorToken(saved.themeBgGradient);
      if (extracted) set('themeColor', extracted);
    }

    // Existing installs without the new master switch: keep the theme enabled only
    // if they had a non-default preset or a saved custom gradient. Fresh installs
    // default to off.
    if (saved.themeEnabled === undefined) {
      const hadActiveTheme = (oldPreset && oldPreset !== 'default') ||
        String(saved.themeBgGradient || '').trim();
      if (!hadActiveTheme || (oldPreset && !validPresets.has(oldPreset))) {
        set('themePreset', 'default');
        set('themeEnabled', false);
      } else {
        set('themeEnabled', true);
      }
    }
    if (oldPreset && !validPresets.has(oldPreset)) {
      set('themePreset', 'default');
      set('themeEnabled', false);
    }

    // Drop obsolete keys from storage.
    ['themeBgType', 'themeBgColor', 'themeBgImageUrl', 'themeBgImageFit', 'savedThemes', 'themeBgGradient'].forEach(key => {
      if (Object.prototype.hasOwnProperty.call(saved, key)) {
        try { delete _cfg[key]; } catch (_) {}
      }
    });
    saveCfg();
  }

  function normalizeMediaBrightness(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return 100;
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(100, Math.max(20, Math.round(n / 5) * 5)) : 100;
  }

  function buildMediaBrightnessCss(value) {
    const brightness = normalizeMediaBrightness(value);
    if (brightness >= 100) return '';
    return `
      :is(img, video):not(:where([data-pe-ui] *, .pe-custom-logo-img, .pe-custom-nav-img)) {
        filter: brightness(${brightness / 100}) !important;
      }
    `;
  }

  function applyMediaBrightness() {
    const css = buildMediaBrightnessCss(get('mediaBrightness'));
    let el = document.getElementById('pe-media-brightness-style');
    if (!css) {
      if (el) el.textContent = '';
      return;
    }
    if (!el) {
      el = document.createElement('style');
      el.id = 'pe-media-brightness-style';
      (document.head || document.documentElement).appendChild(el);
    }
    if (el.textContent !== css) el.textContent = css;
  }

  function ensureThemeStyleEl() {
    let el = document.getElementById('pe-theme');
    if (!el) {
      el = document.createElement('style');
      el.id = 'pe-theme';
      (document.head || document.documentElement).appendChild(el);
    }
    return el;
  }

  function stopCustomTheme() {
    const el = document.getElementById('pe-theme');
    if (el) el.textContent = '';
  }

  // Pick the first CSS colour token out of a gradient/string, or '' if none.
  function firstColorToken(str) {
    const m = String(str || '').match(/#[0-9a-f]{3,8}\b|\brgba?\([^)]+\)|\bhsla?\([^)]+\)/i);
    return m ? m[0] : '';
  }

  // Relative luminance (0..1) of a 3/6-digit hex colour, or null.
  function hexLuminance(hex) {
    let h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    if (!/^[0-9a-f]{6}$/i.test(h)) return null;
    const n = parseInt(h, 16);
    return (0.2126 * (n >> 16 & 255) + 0.7152 * (n >> 8 & 255) + 0.0722 * (n & 255)) / 255;
  }

  // Theme = Pinterest's own design tokens. Every surface, text and icon colour
  // on the site resolves through the --base-color-grayscale-* ramp on :root
  // (that is how its dark mode works), so replacing that ramp with one running
  // from the theme colour to a contrasting end colour themes the whole app in
  // one <style>: no DOM walking, no MutationObserver, no forced layout. The
  // old approach tagged "surface" elements on every DOM change and forced a
  // text colour onto every element, which was slow and still left gaps.
  // Mix percentages per ramp step (0 = theme colour, 100 = contrast colour).
  const THEME_RAMP_STEPS = { 0: 0, 25: 3, 50: 6, 100: 13, 150: 24, 200: 42, 250: 52, 300: 62, 350: 74, 400: 84, 450: 90, 475: 94, 500: 100 };

  function buildThemeCss(color) {
    const lum = hexLuminance(color);
    const dark = lum === null || lum < 0.5;
    const end = dark ? '#ffffff' : '#000000';
    const ramp = Object.entries(THEME_RAMP_STEPS).map(([step, pct]) => {
      const v = pct === 0 ? color : pct === 100 ? end : `color-mix(in srgb, ${end} ${pct}%, ${color})`;
      return `--base-color-grayscale-${step}: ${v}; --base-color-grayscale-translucent-${step}: ${v};`;
    }).join('\n        ');
    // Menus, popovers and modals use the "elevated" tokens, which map to the
    // page color. On a dark page that made them indistinguishable from what
    // they cover (shadows do not show on dark), so lift them a few steps the
    // way Pinterest's own dark mode does. The "wash" overlays are hard-coded
    // light translucent colors; derive them from the theme instead.
    const lift = pct => `color-mix(in srgb, ${end} ${pct}%, ${color})`;
    const elevated = dark ? `
        --sema-color-background-elevated-opaque-default: ${lift(9)};
        --sema-color-background-elevated-opaque-subtle: ${lift(12)};
        --sema-color-background-elevated-opaque-secondary: ${lift(16)};
        --sema-color-background-elevated-opaque-tertiary: ${lift(24)};` : '';
    const wash = [50, 60, 70, 80, 90, 95].map(a =>
      `--sema-color-background-elevated-wash-${a}-default: color-mix(in srgb, ${color} ${a}%, transparent);`
    ).join(' ');
    // "light" text/icons sit on top of images and video and must stay white.
    // :root:root outranks Gestalt's :root, since this style is now inserted
    // at document-start, before Pinterest's stylesheets.
    return `
      :root:root {
        ${ramp}
        ${elevated}
        ${wash}
        --sema-color-background-elevated-scrim-opaque: linear-gradient(180deg, color-mix(in srgb, ${color} 80%, transparent) 40%, color-mix(in srgb, ${color} 80%, transparent) 100%);
        --sema-color-text-light: #fff;
        --sema-color-icon-light: #fff;
        color-scheme: ${dark ? 'dark' : 'light'};
      }
      html, body { background-color: ${color} !important; }
      /* Truncated-text fade (mobile description) is an inline white gradient. */
      div[style*="linear-gradient(270deg, rgb(255, 255, 255)"] {
        background: linear-gradient(270deg, ${color} calc(100% - 75px), transparent 100%) !important;
      }
    `;
  }

  function applyCustomTheme() {
    if (!themeIsActive()) {
      stopCustomTheme();
      return;
    }
    const css = buildThemeCss(String(get('themeColor')).trim());
    const el = ensureThemeStyleEl();
    if (el.textContent !== css) el.textContent = css;
  }

  // Apply at document-start, not DOMContentLoaded: Pinterest streams ~1 MB of
  // HTML and paints its white loading splash long before that event, which
  // flashed white on every load with a dark theme.
  try { migrateThemeSettings(); applyCustomTheme(); applyMediaBrightness(); } catch (_) {}

  // ═══════════════════════════════════════════════════════════════════
  //  SETTINGS PANEL UI  –  circle gear FAB, popup above it
  // ═══════════════════════════════════════════════════════════════════
  const FEATURES = [
    { key: 'originalQualityCloseup', label: 'Original Quality (Closeup)', desc: 'Full-res for the opened pin only', reload: false },
    { key: 'originalQualityGrid',    label: 'Original Quality (Grid)',    desc: 'Full-res images everywhere, including related pins on closeup pages (may lag)', reload: false },
    { key: 'downloadFixer',          label: 'Download Fixer',             desc: 'Better filenames & formats',                              reload: true  },
    { key: 'gifHover',        label: 'GIF Hover Play',         desc: 'Play GIFs on hover',                                      reload: false },
    { key: 'gifAutoPlay',     label: 'Auto-Play Visible GIFs', desc: 'Play GIFs while on screen',                                 reload: false },
    { key: 'stopGridVideoAutoplay',  label: 'Stop Grid Video Autoplay',  desc: 'Grid videos stay still until you open them (saves data & CPU)', reload: true  },
    { key: 'infiniteLoopVideo',      label: 'Loop Closeup Videos',               desc: 'Loop closeup videos (no "Watch again")',                  reload: false },
    { key: 'boardDownloader', label: 'Board Downloader',       desc: 'Download all board images (huge boards send many requests)', reload: true  },
    { key: 'declutter',       label: 'Declutter',              desc: 'Hide ads, shopping & sponsored pins',                     reload: false },
    { key: 'removeVideos',    label: 'Remove Videos',          desc: 'Hide all video pins',                                     reload: false },
    { key: 'contextMenu',     label: 'Image Context Menu',     desc: 'Right-click pins to save/copy/open',                      reload: false },
    { key: 'reverseImageSearchButton', label: 'Reverse Image Search Button', desc: 'Reverse-search button on closeup',                    reload: false },
  ];

  const DECLUTTER_FEATURES = [
    { key: 'declutterShopTheLook', label: 'Hide Shop The Look Modules', desc: 'Collapse shopping carousels', reload: false },
    { key: 'declutterSearchAdvisory', label: 'Hide Search Support Advisory', desc: 'Collapse support advisory cards', reload: false },
    { key: 'hideShopPosts', label: 'Hide Shop Posts', desc: 'Hide pins from shop sites', reload: false },
    { key: 'hideProactiveOutreach', label: 'Hide "See More Like This" Popup', desc: 'Hide the "See More Like This" flyout', reload: false },
  ];

  const TRANSLATE_FEATURES = [
    { key: 'autoTranslateTitles', label: 'Translate Pin Titles', desc: 'Auto-translate pin titles', reload: false },
    { key: 'autoTranslateDescriptions', label: 'Translate Pin Descriptions', desc: 'Auto-translate pin descriptions', reload: false },
    { key: 'autoTranslateComments', label: 'Translate Comments', desc: 'Auto-translate comments', reload: false },
  ];

  const TRANSLATE_LANG_OPTIONS = [
    { value: 'browser', label: 'Browser default' },
    { value: 'en', label: 'English' },
    { value: 'es', label: 'Spanish' },
    { value: 'fr', label: 'French' },
    { value: 'de', label: 'German' },
    { value: 'it', label: 'Italian' },
    { value: 'pt', label: 'Portuguese' },
    { value: 'ja', label: 'Japanese' },
    { value: 'ko', label: 'Korean' },
    { value: 'zh', label: 'Chinese' },
  ];

  const TITLE_TRANSLATION_DISPLAY_OPTIONS = [
    { value: 'translated', label: 'Translated only', mode: 'translated-only' },
    { value: 'both', label: 'Original + translated', mode: 'original + translated' },
  ];

  const COMMENT_TRANSLATION_MODE_OPTIONS = [
    { value: 'visible', label: 'Visible comments only (balanced)' },
    { value: 'conservative', label: 'Conservative / fewer at once' },
    { value: 'aggressive', label: 'Aggressive / more & faster' },
  ];

  const HIDE_NAV_ACTION_FEATURES = [
    { key: 'hideVisitSite',  label: 'Hide Visit Site',          desc: 'Remove "Visit site" buttons',            reload: false },
    { key: 'hideUpdates',    label: 'Hide Updates Bell',        desc: 'Hide the Updates bell',                reload: false },
    { key: 'hideMessages',   label: 'Hide Messages Button',     desc: 'Hide the Messages button',             reload: false },
    { key: 'hideShare',      label: 'Hide Share Button',        desc: 'Hide the Share/Send button',           reload: false },
    { key: 'hideReactButton', label: 'Hide React Button',        desc: 'Hide heart/reaction button',           reload: false },
    { key: 'hideReactionCount', label: 'Hide Reaction Count',    desc: 'Hide only the reaction count',         reload: false },
    { key: 'hideUploadImageButton', label: 'Hide Upload Image Button', desc: 'Hide Lens upload button',       reload: false },
    { key: 'hideSearchImageButton', label: 'Hide Search Image Button', desc: 'Hide visual search button',       reload: false },
    { key: 'hideSearchSuggestions', label: 'Hide Search Suggestions', desc: 'Hide related-search chips',      reload: false },
    { key: 'hideViewLargerButton', label: 'Hide View Larger Button', desc: 'Hide media viewer button',      reload: false },
    { key: 'hideMoreOptionsButton', label: 'Hide More Options Button', desc: 'Hide closeup More button',    reload: false },
    { key: 'hideReverseImageSearchButton', label: 'Hide Reverse Image Search Button', desc: 'Hide reverse-search button', reload: false },
  ];
  const HIDE_COMMENT_FEATURES = [
    { key: 'hideCommentButton', label: 'Hide Comment Button',   desc: 'Hide the Comments button',       reload: false },
    { key: 'hideComments',   label: 'Hide Comment Section',     desc: 'Hide comments and input',        reload: false },
    { key: 'hideCommentEmojiButton', label: 'Hide Comment Emoji Button', desc: 'Hide emoji picker',       reload: false },
    { key: 'hideCommentStickerButton', label: 'Hide Comment Sticker Button', desc: 'Hide sticker picker', reload: false },
    { key: 'hideCommentPhotoButton', label: 'Hide Comment Photo Button', desc: 'Hide photo picker',       reload: false },
  ];
  const VISIBLE_HIDE_NAV_ACTION_FEATURES = IS_MOBILE
    ? HIDE_NAV_ACTION_FEATURES.filter(f => f.key !== 'hideUploadImageButton')
    : HIDE_NAV_ACTION_FEATURES;
  const VISIBLE_HIDE_COMMENT_FEATURES = HIDE_COMMENT_FEATURES;

  // All-time statistics rows. Each is opt-in: the toggle both enables counting
  // and reveals the running total.
  const STAT_ITEMS = [
    { show: 'statShowAdsBlocked',         count: 'statCountAdsBlocked',         label: 'Ads Blocked',         desc: 'Sponsored / promoted pins removed' },
    { show: 'statShowAiBlocked',          count: 'statCountAiBlocked',          label: 'AI Content Blocked',  desc: 'Likely AI-generated pins hidden' },
    { show: 'statShowImagesDownloaded',   count: 'statCountImagesDownloaded',   label: 'Images Downloaded',   desc: 'Image files saved by the script' },
    { show: 'statShowVideosDownloaded',   count: 'statCountVideosDownloaded',   label: 'Videos Downloaded',   desc: 'Video files saved by the script' },
    { show: 'statShowCommentsTranslated', count: 'statCountCommentsTranslated', label: 'Comments Translated', desc: 'Comments auto-translated' },
  ];

  function escapeAttr(value) {
    return String(value || '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[ch]);
  }

  function renderOptions(options, currentValue) {
    return options.map(opt =>
      `<option value="${opt.value}" data-mode="${opt.mode || ''}" ${currentValue === opt.value ? 'selected' : ''}>${opt.label}</option>`
    ).join('');
  }

  // <select> built from {id,label} option objects (theme presets, bg type, fit).
  function renderIdSelect(key, options, current) {
    return `<select class="pe-setting-select pe-theme-select" data-key="${key}">` +
      options.map(o => `<option value="${escapeAttr(o.id)}" ${current === o.id ? 'selected' : ''}>${escapeAttr(o.label)}</option>`).join('') +
      `</select>`;
  }

  // One url/size/circle block per platform-visible nav button.
  function renderNavImageBlocks() {
    return VISIBLE_NAV_BUTTONS.map(b => {
      const cfg = getNavImageCfg(b.id);
      return `
        <div class="pe-navimg-block" data-nav-id="${b.id}">
          <div class="pe-row pe-sub-row pe-input-row">
            <div class="pe-info">
              <span class="pe-name">${b.label} Image</span>
              <span class="pe-desc">Image link (clear to restore)</span>
            </div>
            <input class="pe-setting-input pe-navimg-url" data-nav-id="${b.id}" type="url" placeholder="Image URL" value="${escapeAttr(cfg.url)}">
          </div>
          <div class="pe-row pe-sub-row pe-input-row">
            <div class="pe-info">
              <span class="pe-name">${b.label} Size</span>
              <span class="pe-desc">Icon size in pixels</span>
            </div>
            <input class="pe-setting-input pe-setting-number pe-navimg-size" data-nav-id="${b.id}" type="number" min="8" step="1" value="${escapeAttr(cfg.size)}">
          </div>
          <div class="pe-row pe-sub-row">
            <div class="pe-info">
              <span class="pe-name">${b.label} Circle Crop</span>
              <span class="pe-desc">Crop to circle</span>
            </div>
            <label class="pe-switch">
              <input type="checkbox" class="pe-navimg-circle" data-nav-id="${b.id}" ${cfg.circle ? 'checked' : ''}>
              <span class="pe-knob"></span>
            </label>
          </div>
        </div>`;
    }).join('');
  }

  function renderThemeSection() {
    return `
      <div class="pe-row pe-sub-row pe-select-row">
        <div class="pe-info">
          <span class="pe-name">Preset</span>              <span class="pe-desc">Choose a preset or reset to default</span>
        </div>
        ${renderIdSelect('themePreset', getAllThemePresets(), get('themePreset'))}
        <span id="pe-theme-preview" class="pe-theme-preview" aria-hidden="true"></span>
      </div>
      <div class="pe-row pe-sub-row pe-input-row pe-theme-row-color">
        <div class="pe-info">
          <span class="pe-name">Color</span>
          <span class="pe-desc">Custom hex color</span>
        </div>
        <div class="pe-theme-color-inputs">
          <input id="pe-theme-color-text" class="pe-setting-input" type="text" placeholder="#0f2027" value="${escapeAttr(get('themeColor'))}">
          <input id="pe-theme-color-picker" type="color" value="${escapeAttr(get('themeColor'))}" aria-label="Pick custom theme color">
          <button type="button" id="pe-theme-color-apply" class="pe-theme-color-apply" title="Apply custom color">Apply</button>
        </div>
      </div>
      <div class="pe-row pe-sub-row pe-input-row pe-media-brightness-row">
        <div class="pe-info">
          <span class="pe-name">Media Brightness</span>
          <span class="pe-desc">Dim images, GIFs and videos (100% = off)</span>
        </div>
        <input id="pe-media-brightness" class="pe-media-brightness" type="range" min="20" max="100" step="5" value="${normalizeMediaBrightness(get('mediaBrightness'))}" aria-label="Media brightness">
        <output id="pe-media-brightness-value" for="pe-media-brightness">${normalizeMediaBrightness(get('mediaBrightness'))}%</output>
      </div>`;
  }

  function createSettingsPanel() {
    if (document.getElementById('pe-settings-wrap')) return;
    migrateThemeSettings();
    const wrap = document.createElement('div');
    wrap.id = 'pe-settings-wrap';
    wrap.setAttribute('data-pe-ui', 'true');
    // Logo and per-button nav image rows are desktop-only; the background theme
    // section works on both desktop and mobile.
    const logoRowsHtml = IS_MOBILE ? '' : `
            <div class="pe-row pe-sub-row pe-input-row">
              <div class="pe-info">
                <span class="pe-name">Pinterest Logo URL</span>
                <span class="pe-desc">Image link (clear to restore)</span>
              </div>
              <input id="pe-custom-logo-input" class="pe-setting-input" type="url" placeholder="Image URL" value="${escapeAttr(get('customPinterestLogoUrl'))}">
            </div>
            <div class="pe-row pe-sub-row pe-input-row">
              <div class="pe-info">
                <span class="pe-name">Logo Size</span>
                <span class="pe-desc">Logo size in pixels</span>
              </div>
              <input id="pe-custom-logo-size" class="pe-setting-input pe-setting-number" type="number" min="8" step="1" value="${escapeAttr(getCustomPinterestLogoSize())}">
            </div>
            <div class="pe-row pe-sub-row">
              <div class="pe-info">
                <span class="pe-name">Circle Logo Crop</span>
                <span class="pe-desc">Crop to a circle</span>
              </div>
              <label class="pe-switch">
                <input id="pe-custom-logo-circle" type="checkbox" data-key="customPinterestLogoCircle" data-reload="false" ${get('customPinterestLogoCircle') ? 'checked' : ''}>
                <span class="pe-knob"></span>
              </label>
            </div>`;
    const buttonImagesSubsection = IS_MOBILE ? '' : `
            <div class="pe-row pe-sub-row pe-subhead-row">
              <div class="pe-info">
                <span class="pe-name">Button Images</span>
                <span class="pe-desc">Replace nav buttons with images</span>
              </div>
              <button type="button" id="pe-navimg-chevron" class="pe-inline-chevron" aria-label="Show button image options" aria-expanded="false">
                <svg class="pe-chevron" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                  <path d="M7 10l5 5 5-5z"/>
                </svg>
              </button>
            </div>
            <div id="pe-navimg-suboptions" style="display:none">
              ${renderNavImageBlocks()}
            </div>`;
    const customizeBody = `
      ${logoRowsHtml}
      ${buttonImagesSubsection}
      <div class="pe-row pe-sub-row pe-subhead-row">
        <div class="pe-info">
          <span class="pe-name">Background Theme <span class="pe-beta-badge">Beta</span></span>
          <span class="pe-desc">Background color</span>
        </div>
        <button type="button" id="pe-theme-chevron" class="pe-inline-chevron" aria-label="Show theme options" aria-expanded="false">
          <svg class="pe-chevron" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
            <path d="M7 10l5 5 5-5z"/>
          </svg>
        </button>
      </div>
      <div id="pe-theme-suboptions" style="display:none">
        ${renderThemeSection()}
      </div>
    `;

    // Helpers for the new grouped settings layout. Each row keeps the same
    // data-key / data-reload / IDs as before so all existing wiring and saved
    // settings continue to work.
    const featureByKey = key => FEATURES.find(f => f.key === key);
    const featureRow = f => `
      <div class="pe-row pe-sub-row">
        <div class="pe-info">
          <span class="pe-name">${f.label}</span>
          <span class="pe-desc">${f.desc}</span>
        </div>
        <label class="pe-switch">
          <input type="checkbox" data-key="${f.key}" data-reload="${f.reload}" ${get(f.key) ? 'checked' : ''}>
          <span class="pe-knob"></span>
        </label>
      </div>`;

    // Custom row for the Closeup original-quality toggle. When Grid is enabled,
    // Closeup is redundant, so the toggle is disabled and a "Covered by Grid"
    // note is shown. The saved value is left untouched (it resumes working if
    // Grid is turned off).
    function originalQualityCloseupRow() {
      const gridOn = get('originalQualityGrid');
      const ownChecked = get('originalQualityCloseup');
      const checked = gridOn || ownChecked;
      const note = gridOn ? ' <span class="pe-oq-note">(Covered by Grid)</span>' : '';
      return `
      <div class="pe-row pe-sub-row${gridOn ? ' pe-oq-disabled' : ''}" data-oq-row="closeup">
        <div class="pe-info">
          <span class="pe-name">${featureByKey('originalQualityCloseup').label}</span>
          <span class="pe-desc">${featureByKey('originalQualityCloseup').desc}${note}</span>
        </div>
        <label class="pe-switch">
          <input type="checkbox" data-key="originalQualityCloseup" data-reload="false" ${checked ? 'checked' : ''} ${gridOn ? 'disabled' : ''}>
          <span class="pe-knob"></span>
        </label>
      </div>`;
    }

    // Sync the Closeup original-quality row when Grid changes. When Grid is on,
    // the Closeup toggle is disabled and visually forced on (covered by Grid).
    // When Grid is off, it resumes reflecting the saved Closeup value.
    function syncOriginalQualityCloseupRow(wrap) {
      const gridOn = get('originalQualityGrid');
      const row = wrap.querySelector('[data-oq-row="closeup"]');
      if (!row) return;
      const cb = row.querySelector('input[type="checkbox"]');
      row.classList.toggle('pe-oq-disabled', gridOn);
      if (cb) {
        cb.disabled = gridOn;
        cb.checked = gridOn ? true : get('originalQualityCloseup');
      }
      const desc = row.querySelector('.pe-desc');
      if (!desc) return;
      if (gridOn) {
        if (!row.querySelector('.pe-oq-note')) {
          desc.innerHTML += ' <span class="pe-oq-note">(Covered by Grid)</span>';
        }
      } else {
        const note = row.querySelector('.pe-oq-note');
        if (note) note.remove();
      }
    }

    function buildGroup(id, title, desc, bodyHtml) {
      return `
        <div class="pe-group">
          <div class="pe-group-header" id="pe-group-${id}-hdr">
            <div class="pe-info">
              <span class="pe-name">${title}</span>
              <span class="pe-desc">${desc}</span>
            </div>
            <svg class="pe-chevron" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
              <path d="M7 10l5 5 5-5z"/>
            </svg>
          </div>
          <div class="pe-group-body" id="pe-group-${id}-body" style="display:none">
            ${bodyHtml}
          </div>
        </div>`;
    }

    const essentialsBody = [
      originalQualityCloseupRow(),
      featureRow(featureByKey('originalQualityGrid')),
      featureRow(featureByKey('downloadFixer')),
    ].join('');
    const mediaBody = ['gifHover','gifAutoPlay','stopGridVideoAutoplay','infiniteLoopVideo','removeVideos'].map(k => featureRow(featureByKey(k))).join('');
    const toolsBody = (IS_MOBILE ? ['reverseImageSearchButton'] : ['contextMenu','reverseImageSearchButton'])
      .map(k => featureRow(featureByKey(k))).join('');

    const hideUiBody = `
            <div class="pe-row pe-sub-row pe-subhead-row">
              <div class="pe-info">
                <span class="pe-name">Navigation &amp; Actions</span>
                <span class="pe-desc">Nav &amp; action-bar buttons</span>
              </div>
              <button type="button" id="pe-hide-nav-actions-chevron" class="pe-inline-chevron" aria-label="Show navigation and action options" aria-expanded="false">
                <svg class="pe-chevron" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                  <path d="M7 10l5 5 5-5z"/>
                </svg>
              </button>
            </div>
            <div id="pe-hide-nav-actions-suboptions" style="display:none">
              ${VISIBLE_HIDE_NAV_ACTION_FEATURES.map(f => `
                <div class="pe-row pe-sub-row">
                  <div class="pe-info">
                    <span class="pe-name">${f.label}</span>
                    <span class="pe-desc">${f.desc}</span>
                  </div>
                  <label class="pe-switch">
                    <input type="checkbox" data-key="${f.key}" data-reload="${f.reload}" ${get(f.key) ? 'checked' : ''}>
                    <span class="pe-knob"></span>
                  </label>
                </div>`).join('')}
            </div>
            <div class="pe-row pe-sub-row pe-subhead-row">
              <div class="pe-info">
                <span class="pe-name">Comments &amp; More</span>
                <span class="pe-desc">Comments and composer controls</span>
              </div>
              <button type="button" id="pe-hide-comments-chevron" class="pe-inline-chevron" aria-label="Show comment options" aria-expanded="false">
                <svg class="pe-chevron" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                  <path d="M7 10l5 5 5-5z"/>
                </svg>
              </button>
            </div>
            <div id="pe-hide-comments-suboptions" style="display:none">
              ${VISIBLE_HIDE_COMMENT_FEATURES.map(f => `
                <div class="pe-row pe-sub-row">
                  <div class="pe-info">
                    <span class="pe-name">${f.label}</span>
                    <span class="pe-desc">${f.desc}</span>
                  </div>
                  <label class="pe-switch">
                    <input type="checkbox" data-key="${f.key}" data-reload="${f.reload}" ${get(f.key) ? 'checked' : ''}>
                    <span class="pe-knob"></span>
                  </label>
                </div>`).join('')}
            </div>
    `;

    const downloadsBody = `
      <div class="pe-row pe-sub-row pe-select-row">
        <div class="pe-info">
          <span class="pe-name">Download Filename</span>
          <span class="pe-desc">How saved pins are named</span>
        </div>
        <select class="pe-setting-select" data-key="filenameStrategy">
          ${renderOptions(FILENAME_STRATEGY_OPTIONS, get('filenameStrategy'))}
        </select>
      </div>
      <div class="pe-row pe-sub-row">
        <div class="pe-info">
          <span class="pe-name">Track Downloaded Pins</span>
          <span class="pe-desc">Track saved pins for "Download New"</span>
        </div>
        <label class="pe-switch">
          <input type="checkbox" data-key="boardDownloadTrack" data-reload="false" ${get('boardDownloadTrack') ? 'checked' : ''}>
          <span class="pe-knob"></span>
        </label>
      </div>
      <div class="pe-row pe-sub-row pe-subhead-row">
        <div class="pe-info">
          <span class="pe-name">Board Options</span>
          <span class="pe-desc">Downloader, backup and tracking</span>
        </div>
        <button type="button" id="pe-board-backup-chevron" class="pe-inline-chevron" aria-label="Show board options" aria-expanded="false">
          <svg class="pe-chevron" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
            <path d="M7 10l5 5 5-5z"/>
          </svg>
        </button>
      </div>
      <div id="pe-board-backup-suboptions" style="display:none">
        ${featureRow(featureByKey('boardDownloader'))}
        <div class="pe-row pe-sub-row pe-select-row">
          <div class="pe-info">
            <span class="pe-name">Board Filename</span>
            <span class="pe-desc">Board batch naming</span>
          </div>
          <select class="pe-setting-select" data-key="boardFilenameStrategy">
            ${renderOptions(FILENAME_STRATEGY_OPTIONS, get('boardFilenameStrategy'))}
          </select>
        </div>
        <div class="pe-row pe-sub-row">
          <div class="pe-info">
            <span class="pe-name">Notify When Board Has New Pins</span>
            <span class="pe-desc">Toast when a board has new pins</span>
          </div>
          <label class="pe-switch">
            <input type="checkbox" data-key="boardBackupNotify" data-reload="false" ${get('boardBackupNotify') ? 'checked' : ''}>
            <span class="pe-knob"></span>
          </label>
        </div>
        <div class="pe-row pe-sub-row">
          <div class="pe-info">
            <span class="pe-name">Auto-Start Board Backup <span class="pe-beta-badge">Beta</span></span>
            <span class="pe-desc">Auto-download new pins as ZIP</span>
          </div>
          <label class="pe-switch">
            <input type="checkbox" data-key="boardBackupAutoStart" data-reload="false" ${get('boardBackupAutoStart') ? 'checked' : ''}>
            <span class="pe-knob"></span>
          </label>
        </div>
        <div class="pe-row pe-sub-row pe-select-row">
          <div class="pe-info">
            <span class="pe-name">Backup Notification Cooldown</span>
            <span class="pe-desc">Alert cooldown per board</span>
          </div>
          <select class="pe-setting-select" data-key="boardBackupCooldown">
            ${renderOptions(BOARD_BACKUP_COOLDOWN_OPTIONS, get('boardBackupCooldown'))}
          </select>
        </div>
      </div>
      <div class="pe-row pe-sub-row">
        <div class="pe-info">
          <span class="pe-name">Convert WebP to PNG</span>
          <span class="pe-desc">Convert WebP downloads to PNG</span>
        </div>
        <label class="pe-switch">
          <input type="checkbox" data-key="convertWebpToPng" data-reload="false" ${get('convertWebpToPng') ? 'checked' : ''}>
          <span class="pe-knob"></span>
        </label>
      </div>
      <div class="pe-row pe-sub-row">
        <div class="pe-info">
          <span class="pe-name">Grey Out Downloaded Pins</span>
          <span class="pe-desc">Dim saved pins (requires tracking)</span>
        </div>
        <label class="pe-switch">
          <input type="checkbox" data-key="greyOutDownloadedPins" data-reload="false" ${get('greyOutDownloadedPins') ? 'checked' : ''}>
          <span class="pe-knob"></span>
        </label>
      </div>
      <div class="pe-row pe-sub-row">
        <div class="pe-info">
          <span class="pe-name">Hide Downloaded Pins</span>
          <span class="pe-desc">Hide pins already saved (requires tracking)</span>
        </div>
        <label class="pe-switch">
          <input type="checkbox" data-key="hideDownloadedPins" data-reload="false" ${get('hideDownloadedPins') ? 'checked' : ''}>
          <span class="pe-knob"></span>
        </label>
      </div>
`;

    const declutterBody = `
      ${featureRow(featureByKey('declutter'))}
      <div class="pe-row pe-sub-row pe-subhead-row">
        <div class="pe-info">
          <span class="pe-name">Declutter Options</span>
          <span class="pe-desc">Extra declutter cleanup</span>
        </div>
        <button type="button" id="pe-declutter-chevron" class="pe-inline-chevron" aria-label="Show declutter options" aria-expanded="false">
          <svg class="pe-chevron" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
            <path d="M7 10l5 5 5-5z"/>
          </svg>
        </button>
      </div>
      <div id="pe-declutter-suboptions" style="display:none">
        ${DECLUTTER_FEATURES.map(f => `
          <div class="pe-row pe-sub-row">
            <div class="pe-info">
              <span class="pe-name">${f.label}</span>
              <span class="pe-desc">${f.desc}</span>
            </div>
            <label class="pe-switch">
              <input type="checkbox" data-key="${f.key}" data-reload="${f.reload}" ${get(f.key) ? 'checked' : ''}>
              <span class="pe-knob"></span>
            </label>
          </div>`).join('')}
      </div>
    `;
    const aiLevel = AI_OPTIONS.find(option => option.value === get('aiContentAggressiveness')) || AI_OPTIONS[0];
    const contentFilteringBody = `
      <div class="pe-row pe-sub-row">
        <div class="pe-info">
          <span class="pe-name">Hide AI Content</span>
          <span class="pe-desc">Hide likely AI-generated pins</span>
        </div>
        <button type="button" id="pe-ai-chevron" class="pe-inline-chevron" aria-label="Show AI content options" aria-expanded="false">
          <svg class="pe-chevron" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
            <path d="M7 10l5 5 5-5z"/>
          </svg>
        </button>
        <label class="pe-switch">
          <input type="checkbox" data-key="hideAiContent" data-reload="false" ${get('hideAiContent') ? 'checked' : ''}>
          <span class="pe-knob"></span>
        </label>
      </div>
      <div id="pe-ai-suboptions" style="display:none">
        <div class="pe-row pe-sub-row pe-select-row">
          <div class="pe-info">
            <span class="pe-name">Aggressiveness</span>
            <span class="pe-desc">Higher = more catches, more false positives</span>
          </div>
          <div class="pe-ai-level">
            <span class="pe-ai-level-value" aria-hidden="true">${escapeAttr(aiLevel.label.split(' (')[0])}</span>
            <select class="pe-setting-select" data-key="aiContentAggressiveness" aria-label="AI content aggressiveness">
              ${renderOptions(AI_OPTIONS, aiLevel.value)}
            </select>
          </div>
        </div>
        <div class="pe-row pe-sub-row pe-input-row pe-ai-keywords-row">
          <div class="pe-info">
            <label class="pe-name" for="pe-ai-keywords-input">Custom AI Keywords</label>
            <span class="pe-desc">Extra AI terms (comma-separated)</span>
          </div>
          <input id="pe-ai-keywords-input" class="pe-setting-input" type="text" placeholder="Keywords" value="${escapeAttr(get('aiContentKeywords'))}">
        </div>
      </div>
      <div class="pe-row pe-sub-row">
        <div class="pe-info">
          <span class="pe-name">Less AI in Search</span>
          <span class="pe-desc">Turn on Pinterest's own "Less AI" search filter</span>
        </div>
        <label class="pe-switch">
          <input type="checkbox" data-key="searchLessAi" data-reload="false" ${get('searchLessAi') ? 'checked' : ''}>
          <span class="pe-knob"></span>
        </label>
      </div>
      <div class="pe-row pe-sub-row">
        <div class="pe-info">
          <span class="pe-name">Hide AI Insights</span>
          <span class="pe-desc">Hide the AI-written blurb on pin pages</span>
        </div>
        <label class="pe-switch">
          <input type="checkbox" data-key="hideAiInsights" data-reload="false" ${get('hideAiInsights') ? 'checked' : ''}>
          <span class="pe-knob"></span>
        </label>
      </div>
      <div class="pe-row pe-sub-row">
        <div class="pe-info">
          <span class="pe-name">Hide by Keywords</span>
          <span class="pe-desc">Hide pins matching your words</span>
        </div>
        <label class="pe-switch">
          <input type="checkbox" data-key="titleBlockEnabled" data-reload="false" ${get('titleBlockEnabled') ? 'checked' : ''}>
          <span class="pe-knob"></span>
        </label>
      </div>
      <div id="pe-titleblock-suboptions" style="display:${get('titleBlockEnabled') ? 'block' : 'none'}">
        <div class="pe-row pe-sub-row pe-input-row">
          <div class="pe-info">
            <span class="pe-name">Blocked Words</span>
            <span class="pe-desc">Words to match in titles</span>
          </div>
          <input id="pe-titleblock-keywords-input" class="pe-setting-input" type="text" placeholder="e.g. politics, spoiler" value="${escapeAttr(get('titleBlockKeywords'))}">
        </div>
      </div>
      <div class="pe-row pe-sub-row">
        <div class="pe-info">
          <span class="pe-name">Hide Comments by Keywords</span>
          <span class="pe-desc">Hide comments matching phrases</span>
        </div>
        <label class="pe-switch">
          <input type="checkbox" data-key="commentBlockEnabled" data-reload="false" ${get('commentBlockEnabled') ? 'checked' : ''}>
          <span class="pe-knob"></span>
        </label>
      </div>
      <div id="pe-commentblock-suboptions" style="display:${get('commentBlockEnabled') ? 'block' : 'none'}">
        <div class="pe-row pe-sub-row pe-input-row">
          <div class="pe-info">
            <span class="pe-name">Blocked Phrases</span>
            <span class="pe-desc">Phrases to match in comments</span>
          </div>
          <input id="pe-commentblock-keywords-input" class="pe-setting-input" type="text" placeholder="e.g. spam, scam link, follow me" value="${escapeAttr(get('commentBlockKeywords'))}">
        </div>
      </div>
      <div class="pe-row pe-sub-row">
        <div class="pe-info">
          <span class="pe-name">Hide Already-Seen Pins</span>
          <span class="pe-desc">Hide already-viewed pins</span>
        </div>
        <label class="pe-switch">
          <input type="checkbox" data-key="hideSeenPins" data-reload="false" ${get('hideSeenPins') ? 'checked' : ''}>
          <span class="pe-knob"></span>
        </label>
      </div>
      <div class="pe-row pe-sub-row">
        <div class="pe-info">
          <span class="pe-name">Hide Pins by ID</span>
          <span class="pe-desc">Add "Hide / Don't show again" actions</span>
        </div>
        <label class="pe-switch">
          <input type="checkbox" data-key="hideByPinIdEnabled" data-reload="false" ${get('hideByPinIdEnabled') ? 'checked' : ''}>
          <span class="pe-knob"></span>
        </label>
      </div>
      <div id="pe-hidepinid-suboptions" style="display:${get('hideByPinIdEnabled') ? 'block' : 'none'}">
        <div class="pe-row pe-sub-row">
          <div class="pe-info">
            <span class="pe-name">Hidden Pin IDs</span>
            <span class="pe-desc">Edit hidden-pin list</span>
          </div>
          <button type="button" id="pe-hidepinid-clear" class="pe-stats-reset-btn">Clear</button>
        </div>
        <div class="pe-row pe-sub-row">
          <textarea id="pe-hidepinid-textarea" class="pe-setting-input pe-hidepinid-textarea" rows="4" placeholder="comma-separated pin IDs">${escapeAttr([...getHiddenPinIds()].join(', '))}</textarea>
        </div>
      </div>`;
        wrap.innerHTML = `
      <div id="pe-settings-panel" style="display:none">
        <div id="pe-settings-title">Pinterest Power Menu <span id="pe-settings-by">By <a id="pe-settings-author" href="https://angelmakes.software/" target="_blank" rel="noopener">Angel</a></span></div>
        ${buildGroup('essentials', 'Essentials', 'Core power features', essentialsBody)}
        ${buildGroup('declutter', 'Declutter', 'Remove sponsored and shopping clutter', declutterBody)}
        ${buildGroup('hide-ui', 'Hide UI Elements', 'Hide buttons &amp; interface elements', hideUiBody)}
        ${buildGroup('downloads', 'Downloads', 'Filename and download options', downloadsBody)}
        ${buildGroup('media-appearance', 'Media &amp; Appearance', 'GIF/video and visual customization', mediaBody + customizeBody)}
        ${buildGroup('content-filtering', 'Content Filtering', 'AI and keyword filters', contentFilteringBody)}
        ${buildGroup('tools', 'Tools', 'Extra utilities', toolsBody)}
        <div class="pe-group">
          <div class="pe-group-header" id="pe-group-translate-hdr">
            <div class="pe-info">
              <span class="pe-name">Translate</span>
              <span class="pe-desc">Auto-translate options</span>
            </div>
            <svg class="pe-chevron" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
              <path d="M7 10l5 5 5-5z"/>
            </svg>
          </div>
          <div class="pe-group-body" id="pe-group-translate-body" style="display:none">
            ${TRANSLATE_FEATURES.map(f => `
              <div class="pe-row pe-sub-row">
                <div class="pe-info">
                  <span class="pe-name">${f.label}</span>
                  <span class="pe-desc">${f.desc}</span>
                </div>
                <label class="pe-switch">
                  <input type="checkbox" data-key="${f.key}" data-reload="${f.reload}" ${get(f.key) ? 'checked' : ''}>
                  <span class="pe-knob"></span>
                </label>
              </div>`).join('')}
            <div class="pe-row pe-sub-row pe-select-row">
              <div class="pe-info">
                <span class="pe-name">Target Language</span>
                <span class="pe-desc">Default: browser language</span>
              </div>
              <select class="pe-setting-select" data-key="autoTranslateTarget">
                ${renderOptions(TRANSLATE_LANG_OPTIONS, get('autoTranslateTarget'))}
              </select>
            </div>
            <div class="pe-row pe-sub-row pe-select-row">
              <div class="pe-info">
                <span class="pe-name">Title Display</span>
                <span class="pe-desc">Show translated, or original + translated</span>
              </div>
              <select class="pe-setting-select" data-key="titleTranslationDisplay">
                ${renderOptions(TITLE_TRANSLATION_DISPLAY_OPTIONS, get('titleTranslationDisplay'))}
              </select>
            </div>
            <div class="pe-row pe-sub-row pe-select-row">
              <div class="pe-info">
                <span class="pe-name">Comment Translation Mode</span>
                <span class="pe-desc">How aggressively to queue comments</span>
              </div>
              <select class="pe-setting-select" data-key="autoTranslateCommentMode">
                ${renderOptions(COMMENT_TRANSLATION_MODE_OPTIONS, get('autoTranslateCommentMode'))}
              </select>
            </div>
          </div>
        </div>
        <div class="pe-group">
          <div class="pe-group-header" id="pe-group-stats-hdr">
            <div class="pe-info">
              <span class="pe-name">Statistics</span>
              <span class="pe-desc">Optional lifetime counters</span>
            </div>
            <svg class="pe-chevron" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
              <path d="M7 10l5 5 5-5z"/>
            </svg>
          </div>
          <div class="pe-group-body" id="pe-group-stats-body" style="display:none">
            ${STAT_ITEMS.map(s => `
              <div class="pe-row pe-sub-row">
                <div class="pe-info">
                  <span class="pe-name">${s.label}</span>
                  <span class="pe-desc">${s.desc}</span>
                </div>
                <span class="pe-stat-value" id="pe-stat-val-${s.count}" title="${(Number(get(s.count)) || 0).toLocaleString()}" style="display:${get(s.show) ? 'inline-block' : 'none'}">${formatStatCount(get(s.count))}</span>
                <label class="pe-switch">
                  <input type="checkbox" data-key="${s.show}" data-reload="false" ${get(s.show) ? 'checked' : ''}>
                  <span class="pe-knob"></span>
                </label>
              </div>`).join('')}
            <div class="pe-row pe-sub-row">
              <div class="pe-info">
                <span class="pe-name">Reset Statistics</span>
                <span class="pe-desc">Reset all counters</span>
              </div>
              <button type="button" id="pe-stats-reset" class="pe-stats-reset-btn">Reset</button>
            </div>
          </div>
        </div>
        <div class="pe-group">
          <div class="pe-group-header" id="pe-group-backup-hdr">
            <div class="pe-info">
              <span class="pe-name">Other</span>
              <span class="pe-desc">Backup, restore &amp; debug options</span>
            </div>
            <svg class="pe-chevron" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
              <path d="M7 10l5 5 5-5z"/>
            </svg>
          </div>
          <div class="pe-group-body" id="pe-group-backup-body" style="display:none">
            <div class="pe-row pe-sub-row">
              <div class="pe-info">
                <span class="pe-name">Export Backup</span>
                <span class="pe-desc">Download JSON backup</span>
              </div>
              <button type="button" id="pe-export-btn" class="pe-stats-reset-btn">Export</button>
            </div>
            <div class="pe-row pe-sub-row">
              <div class="pe-info">
                <span class="pe-name">Import Backup</span>
                <span class="pe-desc">Restore from JSON backup</span>
              </div>
              <button type="button" id="pe-import-btn" class="pe-stats-reset-btn">Import</button>
              <input type="file" id="pe-import-file" accept="application/json" style="display:none">
            </div>
            <div class="pe-row pe-sub-row">
              <div class="pe-info">
                <span class="pe-name">Copy to Clipboard</span>
                <span class="pe-desc">Copy backup JSON to clipboard</span>
              </div>
              <button type="button" id="pe-copy-backup-btn" class="pe-stats-reset-btn">Copy</button>
            </div>
            <div class="pe-row pe-sub-row">
              <div class="pe-info">
                <span class="pe-name">Debug Logging</span>
                <span class="pe-desc">Log diagnostics to console</span>
              </div>
              <label class="pe-switch">
                <input type="checkbox" data-key="debugLogging" data-reload="false" ${get('debugLogging') ? 'checked' : ''}>
                <span class="pe-knob"></span>
              </label>
            </div>
            <div id="pe-backup-status" class="pe-row pe-sub-row" style="display:none">
              <span class="pe-desc" id="pe-backup-status-text"></span>
            </div>
          </div>
        </div>
        <div id="pe-notice" style="display:none">
          <span>↺ Reload to apply</span>
          <button id="pe-reload-btn">Reload now</button>
        </div>
      </div>
      <button id="pe-settings-btn" title="Pinterest Power Menu Settings">
        <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor">
          <path d="M12 15.5A3.5 3.5 0 0 1 8.5 12 3.5 3.5 0 0 1 12 8.5a3.5 3.5 0 0 1 3.5 3.5 3.5 3.5 0 0 1-3.5 3.5m7.43-2.92c.04-.36.07-.72.07-1.08s-.03-.73-.07-1.08l2.32-1.82c.21-.16.27-.45.13-.69l-2.2-3.81a.51.51 0 0 0-.63-.22l-2.74 1.1c-.57-.44-1.18-.81-1.85-1.09l-.42-2.91A.51.51 0 0 0 13.5 1h-3c-.27 0-.5.19-.54.46l-.41 2.91c-.67.28-1.28.64-1.85 1.09L4.97 4.37a.51.51 0 0 0-.63.22L2.14 8.4c-.14.24-.08.53.13.69l2.32 1.82C4.55 11.27 4.5 11.63 4.5 12s.04.73.09 1.08l-2.32 1.82c-.21.16-.27.45-.13.69l2.2 3.81c.13.24.42.32.63.22l2.74-1.1c.57.44 1.18.8 1.85 1.09l.41 2.91c.04.27.27.46.54.46h3c.27 0 .5-.19.54-.46l.41-2.91c.67-.28 1.28-.65 1.85-1.09l2.74 1.1a.5.5 0 0 0 .63-.22l2.2-3.81c.14-.24.08-.53-.13-.69z"/>
        </svg>
      </button>
    `;
    document.body.appendChild(wrap);

    const panel  = wrap.querySelector('#pe-settings-panel');
    const btn    = wrap.querySelector('#pe-settings-btn');
    let panelOpen = false;

    function stopSettingsPanelEventBubble(e) {
      e.stopPropagation();
    }

    // Accordion-style "only one open at a time" tracking. Top-level groups and
    // inline row sub-panels use separate scopes, so opening a sub-panel inside
    // one group doesn't collapse an unrelated top-level group.
    const groupScope = { current: null };
    const rowScope = { current: null };
    function closeExclusive(scope) {
      if (!scope.current) return;
      const { body, toggleEl, openClass, ariaEl } = scope.current;
      body.style.display = 'none';
      if (toggleEl) toggleEl.classList.remove(openClass);
      if (ariaEl) ariaEl.setAttribute('aria-expanded', 'false');
      scope.current = null;
    }
    function exclusiveToggle(scope, entry) {
      const wasOpen = scope.current && scope.current.body === entry.body;
      closeExclusive(scope);
      if (wasOpen) return;
      entry.body.style.display = 'block';
      if (entry.toggleEl) entry.toggleEl.classList.add(entry.openClass);
      if (entry.ariaEl) entry.ariaEl.setAttribute('aria-expanded', 'true');
      scope.current = entry;
    }

    // Collapse every manually-expanded group/sub-panel so the menu is clean on
    // reopen. (Feature-tied panels like #pe-titleblock-suboptions follow their
    // own toggle and are left alone.)
    function resetPanelCollapsibles() {
      wrap.querySelectorAll('.pe-group-body').forEach(b => { b.style.display = 'none'; });
      wrap.querySelectorAll('.pe-group-header.pe-group-open').forEach(h => h.classList.remove('pe-group-open'));
      const keepOpenIfEnabled = {
        '#pe-titleblock-suboptions': 'titleBlockEnabled',
        '#pe-commentblock-suboptions': 'commentBlockEnabled',
        '#pe-hidepinid-suboptions': 'hideByPinIdEnabled',
      };
      wrap.querySelectorAll('[id$="-suboptions"]').forEach(el => {
        const keepKey = keepOpenIfEnabled['#' + el.id];
        el.style.display = (keepKey && get(keepKey)) ? 'block' : 'none';
      });
      wrap.querySelectorAll('.pe-inline-chevron-open').forEach(c => {
        c.classList.remove('pe-inline-chevron-open');
        c.setAttribute('aria-expanded', 'false');
      });
      groupScope.current = null;
      rowScope.current = null;
    }

    function closePanel() {
      panelOpen = false;
      panel.style.display = 'none';
      btn.classList.remove('pe-settings-open');
      resetPanelCollapsibles();
    }

    function togglePanel() {
      if (panelOpen) { closePanel(); return; }
      panelOpen = true;
      panel.style.display = 'block';
      btn.classList.add('pe-settings-open');
    }

    // Whole-row click toggles an inline-chevron sub-panel (like the parent groups),
    // while still letting the row's own controls (switch, inputs) work normally.
    function wireRowExpander(chevSel, bodySel) {
      const chev = wrap.querySelector(chevSel);
      const body = wrap.querySelector(bodySel);
      if (!chev || !body) return;
      const row = chev.closest('.pe-row') || chev.parentElement;
      if (!row) return;
      row.classList.add('pe-row-clickable');
      row.addEventListener('click', e => {
        if (e.target.closest('.pe-switch, input, select, a')) return;
        e.stopPropagation();
        exclusiveToggle(rowScope, { body, toggleEl: chev, openClass: 'pe-inline-chevron-open', ariaEl: chev });
      });
    }

    panel.addEventListener('wheel', stopSettingsPanelEventBubble, { passive: true });
    panel.addEventListener('touchmove', stopSettingsPanelEventBubble, { passive: true });
    wrap.addEventListener('click', stopSettingsPanelEventBubble);
    wrap.addEventListener('pointerdown', stopSettingsPanelEventBubble);
    wrap.addEventListener('touchstart', stopSettingsPanelEventBubble, { passive: true });
    btn.addEventListener('click', e => { e.stopPropagation(); togglePanel(); });
    document.addEventListener('click', e => {
      if (panelOpen && !wrap.contains(e.target)) closePanel();
    });

    // Collapsible settings groups
    function wireGroup(hdrSel, bodySel) {
      const hdr = wrap.querySelector(hdrSel);
      const body = wrap.querySelector(bodySel);
      if (!hdr || !body) return;
      hdr.addEventListener('click', () => {
        exclusiveToggle(groupScope, { body, toggleEl: hdr, openClass: 'pe-group-open' });
      });
    }

    [
      ['#pe-group-essentials-hdr', '#pe-group-essentials-body'],
      ['#pe-group-declutter-hdr', '#pe-group-declutter-body'],
      ['#pe-group-hide-ui-hdr', '#pe-group-hide-ui-body'],
      ['#pe-group-downloads-hdr', '#pe-group-downloads-body'],
      ['#pe-group-media-appearance-hdr', '#pe-group-media-appearance-body'],
      ['#pe-group-content-filtering-hdr', '#pe-group-content-filtering-body'],
      ['#pe-group-tools-hdr', '#pe-group-tools-body'],
      ['#pe-group-translate-hdr', '#pe-group-translate-body'],
      ['#pe-group-stats-hdr', '#pe-group-stats-body'],
      ['#pe-group-backup-hdr', '#pe-group-backup-body'],
    ].forEach(([h, b]) => wireGroup(h, b));

    // Inline-chevron sub-panels: the whole row toggles them (Hide AI Content,
    // Button Images, Background Theme), matching the parent group behaviour.
    wireRowExpander('#pe-ai-chevron', '#pe-ai-suboptions');
    wireRowExpander('#pe-declutter-chevron', '#pe-declutter-suboptions');

    const statsReset = wrap.querySelector('#pe-stats-reset');
    if (statsReset) {
      let resetArmed = false;
      let resetTimer = null;
      const disarm = () => {
        resetArmed = false;
        clearTimeout(resetTimer);
        statsReset.textContent = 'Reset';
        statsReset.classList.remove('pe-confirm');
      };
      statsReset.addEventListener('click', e => {
        e.stopPropagation();
        if (!resetArmed) {
          // First click arms a confirmation; reverts after a few seconds.
          resetArmed = true;
          statsReset.textContent = 'Confirm?';
          statsReset.classList.add('pe-confirm');
          clearTimeout(resetTimer);
          resetTimer = setTimeout(disarm, 4000);
          return;
        }
        STAT_ITEMS.forEach(s => { set(s.count, 0); updateStatDisplay(s.count); });
        disarm();
      });
    }

    // Backup & restore handlers
    const exportBtn = wrap.querySelector('#pe-export-btn');
    const importBtn = wrap.querySelector('#pe-import-btn');
    const importFile = wrap.querySelector('#pe-import-file');
    const copyBackupBtn = wrap.querySelector('#pe-copy-backup-btn');
    const backupStatus = wrap.querySelector('#pe-backup-status');
    const backupStatusText = wrap.querySelector('#pe-backup-status-text');

    function showBackupStatus(msg, isError = false) {
      if (!backupStatus || !backupStatusText) return;
      backupStatusText.textContent = msg;
      backupStatusText.style.color = isError ? '#e60023' : '';
      backupStatus.style.display = 'flex';
      setTimeout(() => { backupStatus.style.display = 'none'; }, 5000);
    }

    if (exportBtn) {
      exportBtn.addEventListener('click', e => {
        e.stopPropagation();
        const data = exportPowerMenuData();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `pinterest-power-menu-backup-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        showBackupStatus('Backup downloaded');
      });
    }

    if (importBtn && importFile) {
      let mergeImport = false;
      importBtn.addEventListener('click', e => {
        e.stopPropagation();
        mergeImport = !!e.shiftKey;
        importFile.click();
      });
      importFile.addEventListener('change', e => {
        const file = e.target.files?.[0];
        if (!file) return;
        const merge = mergeImport;
        mergeImport = false;
        const reader = new FileReader();
        reader.onload = () => {
          const result = importPowerMenuData(String(reader.result), { merge });
          if (result.success) {
            const wasOpen = panel.style.display !== 'none';
            wrap.remove();
            ensureSettingsPanel();
            const newWrap = document.getElementById('pe-settings-wrap');
            const newPanel = document.getElementById('pe-settings-panel');
            if (wasOpen && newPanel && newWrap) {
              newPanel.style.display = 'block';
              newWrap.querySelector('#pe-settings-btn')?.classList.add('pe-settings-open');
            }
            const newStatus = newWrap?.querySelector('#pe-backup-status-text');
            const newStatusRow = newWrap?.querySelector('#pe-backup-status');
            if (newStatus && newStatusRow) {
              newStatus.textContent = 'Backup restored' + (merge ? ' (merged)' : '');
              newStatus.style.color = '';
              newStatusRow.style.display = 'flex';
              setTimeout(() => { newStatusRow.style.display = 'none'; }, 5000);
            }
            applyVisitSiteToggle();
            applyNavToggles();
            applyDeclutterToggle();
            applyCustomTheme();
            applyMediaBrightness();
            applyOriginalQualityToggle();
            refreshContentFilter();
            refreshTranslationFeatures();
            refreshCommentBlocker();
            stopDownloadedPinDetection();
            if (downloadedPinDetectionActive() && isBoardPage()) initDownloadedPinDetection();
            document.dispatchEvent(new CustomEvent('pe-setting-change', {
              detail: { key: 'boardDownloadTrack', value: get('boardDownloadTrack') },
            }));
          } else {
            showBackupStatus(result.error || 'Import failed', true);
          }
        };
        reader.onerror = () => showBackupStatus('Failed to read file', true);
        reader.readAsText(file);
        importFile.value = '';
      });
    }

    if (copyBackupBtn) {
      copyBackupBtn.addEventListener('click', e => {
        e.stopPropagation();
        const data = exportPowerMenuData();
        const json = JSON.stringify(data);
        navigator.clipboard.writeText(json).then(() => {
          showBackupStatus('Backup copied to clipboard');
        }).catch(() => {
          showBackupStatus('Failed to copy', true);
        });
      });
    }

    // Toggle switches
    wrap.querySelectorAll('input[type="checkbox"]').forEach(cb => {
      cb.addEventListener('change', () => {
        const key = cb.dataset.key;
        // Per-button "circle crop" checkboxes carry no data-key (they live in
        // the nested customNavImages object) and are wired separately below.
        if (!key) return;
        // Save the new value before any feature lifecycle work below reads it.
        // Otherwise toggle-dependent modules would make decisions using the
        // previous setting value (especially downloaded-pin detection).
        set(key, cb.checked);
        // Board backup features depend on tracking. Auto-enable tracking when
        // the user turns on notifications or auto-start.
        if ((key === 'boardBackupNotify' || key === 'boardBackupAutoStart') && cb.checked && !get('boardDownloadTrack')) {
          set('boardDownloadTrack', true);
          const trackCb = wrap.querySelector('input[type="checkbox"][data-key="boardDownloadTrack"]');
          if (trackCb) trackCb.checked = true;
          document.dispatchEvent(new CustomEvent('pe-setting-change', { detail: { key: 'boardDownloadTrack', value: true } }));
        }
        // Grey-out / hide-downloaded both rely on board history. Auto-enable
        // tracking so the user does not have to flip three toggles.
        if ((key === 'greyOutDownloadedPins' || key === 'hideDownloadedPins') && cb.checked && !get('boardDownloadTrack')) {
          set('boardDownloadTrack', true);
          const trackCb = wrap.querySelector('input[type="checkbox"][data-key="boardDownloadTrack"]');
          if (trackCb) trackCb.checked = true;
          document.dispatchEvent(new CustomEvent('pe-setting-change', { detail: { key: 'boardDownloadTrack', value: true } }));
        }
        if (key === 'boardDownloadTrack' || key === 'greyOutDownloadedPins' || key === 'hideDownloadedPins') {
          stopDownloadedPinDetection();
          if (downloadedPinDetectionActive() && isBoardPage()) initDownloadedPinDetection();
        }
        document.dispatchEvent(new CustomEvent('pe-setting-change', { detail: { key, value: cb.checked } }));
        if (key === 'originalQualityGrid' || key === 'originalQualityCloseup') {
          if (key === 'originalQualityGrid') syncOriginalQualityCloseupRow(wrap);
          applyOriginalQualityToggle();
        }
        if (key === 'hideVisitSite') applyVisitSiteToggle();
        if (key === 'gifHover') { pauseActiveGif(); document.querySelectorAll('video').forEach(pauseVidOnAdd); }
        if (key === 'gifAutoPlay') { if (cb.checked) initGifAutoPlay(); else stopGifAutoPlay(); }
        if (key === 'infiniteLoopVideo') {
          applyInfiniteLoopVideoToggle();
          if (cb.checked) initInfiniteLoopVideo(); else stopInfiniteLoopVideo();
        }
        if (key === 'declutter') {
          applyDeclutterToggle();
          if (cb.checked) {
            hideShopTheLookModules(document);
            initDeclutter();
            if (get('hideShopPosts')) initHideShopPosts();
          } else {
            stopDeclutter();
            stopHideShopPosts({ restore: true });
          }
        }
        if (key === 'declutterShopTheLook') {
          applyDeclutterToggle();
          if (get('declutter')) {
            stopDeclutter();
            initDeclutter();
          }
        }
        if (key === 'declutterSearchAdvisory') applyDeclutterToggle();
        if (key === 'removeVideos') {
          if (cb.checked) initRemoveVideos();
          else stopRemoveVideos();
        }
        if (key === 'titleBlockEnabled') {
          const body = wrap.querySelector('#pe-titleblock-suboptions');
          if (body) body.style.display = cb.checked ? 'block' : 'none';
          refreshContentFilter();
        }
        // AI sub-options visibility is controlled by the #pe-ai-chevron, not the toggle.
        if (key === 'hideAiContent') refreshContentFilter();
        if (key === 'hideByPinIdEnabled') {
          const body = wrap.querySelector('#pe-hidepinid-suboptions');
          if (body) body.style.display = cb.checked ? 'block' : 'none';
          refreshContentFilter();
        }
        if (key === 'hideSeenPins') {
          loadOpenedPinIds();
          if (cb.checked) persistOpenedPinIdsNow();
          refreshContentFilter();
        }
        if (key.startsWith('statShow')) {
          const item = STAT_ITEMS.find(s => s.show === key);
          if (item) {
            const valEl = wrap.querySelector('#pe-stat-val-' + item.count);
            if (valEl) {
              valEl.style.display = cb.checked ? 'inline-block' : 'none';
              if (cb.checked) updateStatDisplay(item.count);
            }
          }
        }
        if (key === 'contextMenu') { if (cb.checked) initImageContextMenu(); else stopImageContextMenu(); }
        if (key === 'hideUpdates' || key === 'hideMessages' || key === 'hideShare' || key === 'hideReactButton' || key === 'hideUploadImageButton' || key === 'hideSearchImageButton' || key === 'hideViewLargerButton' || key === 'hideMoreOptionsButton' || key === 'hideReverseImageSearchButton' || key === 'hideCommentButton') {
          applyNavToggles();
          scheduleMobileCloseupActionButtonsRefresh();
        }
        if (key === 'searchLessAi') initSearchLessAi();
        if (key === 'hideReactionCount' || key === 'hideSearchSuggestions' || key === 'hideCommentEmojiButton' || key === 'hideCommentStickerButton' || key === 'hideCommentPhotoButton' || key === 'hideProactiveOutreach' || key === 'hideAiInsights') {
          applyNavToggles();
          scheduleMobileCloseupActionButtonsRefresh();
        }
        if (key === 'hideMessages') {
          if (cb.checked) initMessagesRemover();
          else stopMessagesRemover();
        }
        if (key === 'hideVisitSite') {
          if (cb.checked) initVisitSiteHider();
          else stopVisitSiteHider();
        }
        if (key === 'hideShopPosts') { if (cb.checked && get('declutter')) initHideShopPosts(); else stopHideShopPosts({ restore: true }); }
        if (key === 'hideComments') {
          applyNavToggles();
          if (cb.checked) initHideComments();
          else stopHideComments();
        }
        if (key === 'commentBlockEnabled') {
          const body = wrap.querySelector('#pe-commentblock-suboptions');
          if (body) body.style.display = cb.checked ? 'block' : 'none';
          refreshCommentBlocker();
        }
        if (TRANSLATE_FEATURES.some(f => f.key === key)) refreshTranslationFeatures();
        if (key === 'reverseImageSearchButton') { if (cb.checked) initReverseImageSearchButton(); else { removeReverseImageSearchButton(); scheduleMobileCloseupActionButtonsRefresh(); } }
        if (key === 'hideReverseImageSearchButton') { if (cb.checked) removeReverseImageSearchButton(); else if (get('reverseImageSearchButton')) initReverseImageSearchButton(); scheduleMobileCloseupActionButtonsRefresh(); }
        if (key === 'customPinterestLogoCircle') initCustomPinterestLogo();
        if (cb.dataset.reload === 'true')
          wrap.querySelector('#pe-notice').style.display = 'flex';
      });
    });

    wrap.querySelectorAll('.pe-setting-select').forEach(sel => {
      sel.addEventListener('change', () => {
        const k = sel.dataset.key;
        set(k, sel.value);
        if (k === 'aiContentAggressiveness') {
          sel.parentElement.querySelector('.pe-ai-level-value').textContent = sel.selectedOptions[0].text.split(' (')[0];
          refreshContentFilter();
        } else if (sel.classList.contains('pe-theme-select')) handleThemeSelectChange(k, wrap);
        else if (k === 'autoTranslateTarget' || k === 'titleTranslationDisplay' || k === 'autoTranslateCommentMode') refreshTranslationFeatures();
      });
    });


    // Custom-days input (used by the board downloader when boardDateRange === 'custom').
    // Sync the color inputs + preview to the current config.
    function syncThemeInputs() {
      const colorText = wrap.querySelector('#pe-theme-color-text');
      const colorPicker = wrap.querySelector('#pe-theme-color-picker');
      const color = get('themeColor') || '';
      if (colorText) colorText.value = color;
      if (colorPicker) colorPicker.value = color;
      const preview = wrap.querySelector('#pe-theme-preview');
      if (preview) preview.style.background = getThemePreviewBackground();
    }

    function handleThemeSelectChange(key) {
      if (key === 'themePreset') {
        const id = get('themePreset');
        const preset = THEME_PRESETS.find(p => p.id === id);
        const enabled = id !== 'default';
        set('themeEnabled', enabled);
        if (preset && preset.value) {
          set('themeColor', preset.value);
        }
        syncThemeInputs();
        applyCustomTheme();
      }
    }

    // Color inputs (text + native picker stay in sync). Applying a custom color
    // automatically switches the preset to "Custom color…" and enables the theme
    // so the change is always visible.
    const colorText = wrap.querySelector('#pe-theme-color-text');
    const colorPicker = wrap.querySelector('#pe-theme-color-picker');
    const colorApply = wrap.querySelector('#pe-theme-color-apply');

    function applyThemeColor(val) {
      val = String(val || '').trim();
      if (!/^#([0-9a-f]{3}){1,2}$/i.test(val)) return;
      set('themeColor', val);
      set('themePreset', 'custom');
      set('themeEnabled', true);
      if (colorText) colorText.value = val;
      if (colorPicker) colorPicker.value = val;
      const presetSelect = wrap.querySelector('.pe-theme-select[data-key="themePreset"]');
      if (presetSelect) presetSelect.value = 'custom';
      syncThemeInputs();
      applyCustomTheme();
    }

    if (colorText) {
      const save = debounce(() => { applyThemeColor(colorText.value); }, 300);
      colorText.addEventListener('input', save);
      colorText.addEventListener('change', () => { applyThemeColor(colorText.value); });
    }
    if (colorPicker) {
      colorPicker.addEventListener('input', () => { applyThemeColor(colorPicker.value); });
    }
    if (colorApply) {
      colorApply.addEventListener('click', e => {
        e.stopPropagation();
        applyThemeColor(colorText ? colorText.value : '');
      });
    }

    const mediaBrightness = wrap.querySelector('#pe-media-brightness');
    const mediaBrightnessValue = wrap.querySelector('#pe-media-brightness-value');
    if (mediaBrightness) {
      mediaBrightness.addEventListener('input', () => {
        const value = normalizeMediaBrightness(mediaBrightness.value);
        set('mediaBrightness', value);
        if (mediaBrightnessValue) mediaBrightnessValue.value = value + '%';
        applyMediaBrightness();
      });
    }

    // Per-button image inputs (url + size) and circle-crop checkboxes.
    wrap.querySelectorAll('.pe-navimg-url').forEach(el => {
      const id = el.dataset.navId;
      const save = debounce(() => { setNavImageField(id, 'url', el.value.trim()); initCustomNavImages(); }, 300);
      el.addEventListener('input', save);
      el.addEventListener('change', () => { setNavImageField(id, 'url', el.value.trim()); initCustomNavImages(); });
    });
    wrap.querySelectorAll('.pe-navimg-size').forEach(el => {
      const id = el.dataset.navId;
      const readSize = () => { const n = Number(el.value); return Number.isFinite(n) ? Math.max(8, Math.round(n)) : 32; };
      const save = debounce(() => { setNavImageField(id, 'size', readSize()); initCustomNavImages(); }, 150);
      el.addEventListener('input', save);
      el.addEventListener('change', () => { setNavImageField(id, 'size', readSize()); initCustomNavImages(); });
    });
    wrap.querySelectorAll('.pe-navimg-circle').forEach(el => {
      const id = el.dataset.navId;
      el.addEventListener('change', () => { setNavImageField(id, 'circle', el.checked); initCustomNavImages(); });
    });

    // Inline chevrons for the Button Images + Background Theme subsections —
    // whole-row click, same as the AI row.
    wireRowExpander('#pe-navimg-chevron', '#pe-navimg-suboptions');
    wireRowExpander('#pe-theme-chevron', '#pe-theme-suboptions');
    wireRowExpander('#pe-hide-nav-actions-chevron', '#pe-hide-nav-actions-suboptions');
    wireRowExpander('#pe-hide-comments-chevron', '#pe-hide-comments-suboptions');
    wireRowExpander('#pe-board-backup-chevron', '#pe-board-backup-suboptions');

    const aiKeywordsInput = wrap.querySelector('#pe-ai-keywords-input');
    if (aiKeywordsInput) {
      const saveAiKeywords = debounce(() => {
        set('aiContentKeywords', aiKeywordsInput.value);
        refreshContentFilter();
      }, 350);
      aiKeywordsInput.addEventListener('input', saveAiKeywords);
      aiKeywordsInput.addEventListener('change', () => {
        set('aiContentKeywords', aiKeywordsInput.value);
        refreshContentFilter();
      });
    }

    const titleBlockInput = wrap.querySelector('#pe-titleblock-keywords-input');
    if (titleBlockInput) {
      const saveTitleBlock = debounce(() => {
        set('titleBlockKeywords', titleBlockInput.value);
        refreshContentFilter();
      }, 350);
      titleBlockInput.addEventListener('input', saveTitleBlock);
      titleBlockInput.addEventListener('change', () => {
        set('titleBlockKeywords', titleBlockInput.value);
        refreshContentFilter();
      });
    }

    const commentBlockInput = wrap.querySelector('#pe-commentblock-keywords-input');
    if (commentBlockInput) {
      const saveCommentBlock = debounce(() => {
        set('commentBlockKeywords', commentBlockInput.value);
        refreshCommentBlocker();
      }, 350);
      commentBlockInput.addEventListener('input', saveCommentBlock);
      commentBlockInput.addEventListener('change', () => {
        set('commentBlockKeywords', commentBlockInput.value);
        refreshCommentBlocker();
      });
    }

    const hiddenPinTextarea = wrap.querySelector('#pe-hidepinid-textarea');
    const hiddenPinClearBtn = wrap.querySelector('#pe-hidepinid-clear');
    if (hiddenPinTextarea) {
      const parseIds = val => [...val.matchAll(/\d+/g)].map(m => m[0]).filter(Boolean);
      const saveHiddenPinIdsFromText = debounce(() => {
        const ids = parseIds(hiddenPinTextarea.value);
        saveHiddenPinIds(new Set(ids));
        refreshContentFilter();
      }, 350);
      hiddenPinTextarea.addEventListener('input', saveHiddenPinIdsFromText);
      hiddenPinTextarea.addEventListener('change', () => {
        const ids = parseIds(hiddenPinTextarea.value);
        saveHiddenPinIds(new Set(ids));
        hiddenPinTextarea.value = ids.join(', ');
        refreshContentFilter();
      });
      if (hiddenPinClearBtn) {
        let clearArmed = false;
        let clearTimer = null;
        const disarmClear = () => {
          clearArmed = false;
          clearTimeout(clearTimer);
          hiddenPinClearBtn.textContent = 'Clear';
          hiddenPinClearBtn.classList.remove('pe-confirm');
        };
        hiddenPinClearBtn.addEventListener('click', e => {
          e.stopPropagation();
          if (!clearArmed) {
            clearArmed = true;
            hiddenPinClearBtn.textContent = 'Confirm?';
            hiddenPinClearBtn.classList.add('pe-confirm');
            clearTimeout(clearTimer);
            clearTimer = setTimeout(disarmClear, 4000);
            return;
          }
          clearHiddenPinIds();
          hiddenPinTextarea.value = '';
          refreshContentFilter();
          disarmClear();
        });
      }
    }

    const logoInput = wrap.querySelector('#pe-custom-logo-input');
    if (logoInput) {
      const saveLogoUrl = debounce(() => {
        set('customPinterestLogoUrl', logoInput.value.trim());
        initCustomPinterestLogo();
      }, 350);
      logoInput.addEventListener('input', saveLogoUrl);
      logoInput.addEventListener('change', () => {
        set('customPinterestLogoUrl', logoInput.value.trim());
        initCustomPinterestLogo();
      });
    }

    const logoSizeInput = wrap.querySelector('#pe-custom-logo-size');
    if (logoSizeInput) {
      const saveLogoSize = debounce(() => {
        set('customPinterestLogoSize', getCustomPinterestLogoSizeFromInput(logoSizeInput));
        initCustomPinterestLogo();
      }, 150);
      logoSizeInput.addEventListener('input', saveLogoSize);
      logoSizeInput.addEventListener('change', () => {
        set('customPinterestLogoSize', getCustomPinterestLogoSizeFromInput(logoSizeInput));
        initCustomPinterestLogo();
      });
    }

    wrap.querySelector('#pe-reload-btn').addEventListener('click', () => location.reload());
    applyDarkMode();
  }

  function isPinterestDarkTheme() {
    const html = document.documentElement;
    if (!html) return false;
    const scheme = html.getAttribute('data-color-scheme') || html.getAttribute('data-theme') || '';
    if (/dark/i.test(scheme)) return true;
    if (html.classList && (html.classList.contains('darkMode') || html.classList.contains('dark-mode') || html.classList.contains('dark'))) return true;
    try { return window.matchMedia('(prefers-color-scheme: dark)').matches; } catch (_) { return false; }
  }

  function applyDarkMode() {
    const wrap = document.getElementById('pe-settings-wrap');
    if (!wrap) return;
    wrap.classList.add('pe-dark');
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: IMAGE RIGHT-CLICK CONTEXT MENU
  // ═══════════════════════════════════════════════════════════════════
  // Intercepts right-clicks on (or near) any pinimg.com image and shows
  // a custom menu with options to copy/save the original-quality version.
  // Replaces the native browser menu only when a Pinterest image is
  // under the cursor; other right-clicks fall through normally.

  let _imageContextMenuStop = null;

  function initImageContextMenu() {
    // The custom context menu is mouse-only. On mobile the long-press handler
    // would compete with native browser actions (text selection, system menus),
    // so we skip the entire module on touch devices.
    if (IS_MOBILE) return;
    if (_imageContextMenuStop || !get('contextMenu')) return;

    let _ctxMenu = null;
    let _cleanupCtxMenu = null;

    function removeCtxMenu() {
      if (_cleanupCtxMenu) _cleanupCtxMenu();
      if (_ctxMenu) { _ctxMenu.remove(); _ctxMenu = null; }
    }

    function getMediaInfo(target) {
      let card = target.closest ? target.closest('[data-test-id="pin"], [data-grid-item="true"], [data-test-id="pin-closeup-image"], .PinCard') : null;
      let wrap = target.closest ? target.closest('[data-test-id="pinWrapper"], [data-test-id="pin-closeup-image"]') : null;
      const pinScope = card || wrap;
      let title = extractPinTitleFromScope(pinScope) ||
        (card ? getGridPinTitleFromLink(card) : '') ||
        (isInsideCloseupRoot(target) ? extractPinTitleFromScope(document, CLOSEUP_PIN_TITLE_SELECTORS) : '');
      // The closeup is itself a masonry grid item now, with no /pin/ link of
      // its own, so fall back to the URL when the click is in the closeup.
      const pinId = pinScope
        ? (getPinIdFromCard(pinScope) || (isInsideCloseupRoot(target) ? currentPinIdFromLocation() : null))
        : currentPinIdFromLocation();

      // Video. The player now streams HLS through a blob: URL, which cannot be
      // opened, copied or saved, so only hand on a src that is a real file and
      // let showCtxMenuAt resolve the MP4 from it and the pin's API data.
      const videoScope = wrap || card || target.closest?.(CLOSEUP_ROOT_SELECTORS);
      const vid = target.tagName === 'VIDEO' ? target : videoScope?.querySelector('video');
      if (vid) {
        const src = vid.currentSrc || vid.src || vid.querySelector('source')?.src || '';
        const seed = /^blob:|\.m3u8/i.test(src) ? '' : src;
        if (!/i\.pinimg\.com/.test(seed)) {
          return { url: seed ? getHighestQualityVideoUrl(seed) : '', seed, type: 'video', title, pinId };
        }
      }

      // Try finding nearest image
      let img = target;
      for (let i = 0; i < 15 && img && img !== document.body; i++) {
        if (img.tagName === 'IMG' && img.src && /pinimg\.com/i.test(img.src)) {
          break;
        }
        img = img.parentElement;
      }
      
      if (!img || img.tagName !== 'IMG' || !/pinimg\.com/i.test(img.src)) {
        if (wrap) {
           img = wrap.querySelector('img[src*="pinimg.com"]');
        } else if (card) {
           img = card.querySelector('img[src*="pinimg.com"]');
        } else {
           img = null;
        }
      }

      if (!img) return null;

      // Now determine if it's a GIF or Image
      // 1. Is it actively playing a GIF? (hover/auto-play swaps src)
      if (/\.gif(\?|$)/i.test(img.src)) {
        return { url: img.src, type: 'gif', title, pinId };
      }
      
      // 2. Does it have a GIF in its original srcset?
      const origSrcset = img.__peAutoOrigSrcset || img.getAttribute('srcset') || '';
      for (const part of origSrcset.split(',')) {
        const url = part.trim().split(/\s+/)[0];
        if (url && /\.gif(\?|$)/i.test(url)) return { url: url, type: 'gif', title, pinId };
      }

      // Otherwise, it's a standard image. Return original quality URL.
      return { url: getBestUrl(img), displayedUrl: getLoadedPinimgImageUrl(img), type: 'image', title, pinId };
    }

    // Return the best original-quality URL for an img element.
    // Uses the same candidate queue as the downloader so the guessed URL
    // already accounts for Pinterest storing originals under a different
    // extension than the thumbnail (e.g. .jpg thumb -> .png original).
    function getBestUrl(img) {
      const base = img.__peAutoOrigSrc || img.src;
      const m = base.match(OQ_RE);
      return m ? pinimgOriginalCandidates(m[1], m[2])[0] : base;
    }

    // Walk the same fallback queue the downloader uses and return the first
    // URL that actually returns a valid HTTP response. This fixes context-menu
    // Copy URL / Open in New Tab when the synchronous /originals/ guess is 403.
    async function resolvePinimgUrl(seedUrl) {
      if (!PINIMG_IMAGE_URL_RE.test(seedUrl)) return '';
      for (const u of pinimgFallbackQueue(seedUrl)) {
        try {
          await fetchBinary(u);
          return u;
        } catch (_) {}
      }
      return '';
    }

    // 1-byte ranged GET: proves a video URL exists without pulling megabytes.
    function probeMediaUrl(url) {
      return new Promise(resolve => {
        GM_xmlhttpRequest({
          method: 'GET', url, timeout: 8000,
          headers: { 'Range': 'bytes=0-0', 'Referer': location.href },
          onload:    r => resolve(r.status >= 200 && r.status < 300),
          onerror:   () => resolve(false),
          ontimeout: () => resolve(false),
        });
      });
    }

    // Candidates from the player src (when it is a real file) plus the pin's
    // API data; the API is what finds HLS-only and idea-pin videos, whose
    // poster hash does not match the video hash.
    async function resolveVideoMediaUrl(media) {
      const candidates = media.seed ? buildPinterestVideoDownloadUrls(media.seed) : [];
      if (media.pinId) {
        try {
          const api = await fetchApiVideoDownload(media.pinId);
          candidates.push(...(api?.urls || []));
        } catch (_) {}
      }
      const unique = [...new Set(candidates.filter(Boolean))];
      for (const u of unique) {
        if (await probeMediaUrl(u)) return { url: u, candidates: unique };
      }
      return { url: '', candidates: unique };
    }

    async function copyMediaToClipboard(origUrl, type, resolvedUrl) {
      const fallbackToText = async () => {
        if (!await copyTextToClipboard(resolvedUrl)) showPowerMenuToast('Could not copy this media.');
      };

      if (type === 'video' || type === 'gif') {
        // We cannot reliably put video or animated gif binaries into the OS clipboard
        // without causing bugs like Discord pasting "message.txt".
        // Instead, copy the direct URL so it auto-embeds natively.
        return fallbackToText();
      }

      // Use the downloader's fallback queue so we fetch the real file even when
      // the /originals/ guess is wrong; fall back to the resolved URL text if the
      // binary cannot be placed on the clipboard.
      const buf = await fetchBestImageBuffer(origUrl) ||
        (resolvedUrl && resolvedUrl !== origUrl && await fetchBinary(resolvedUrl).catch(() => null));
      if (!buf) return fallbackToText();
      const arr  = new Uint8Array(buf);
      const ext  = detectFileType(arr);
      const mime = ext === '.png' ? 'image/png'
                 : ext === '.gif' ? 'image/gif'
                 : ext === '.webp' ? 'image/webp'
                 : 'image/jpeg';

      if (mime === 'image/gif' || mime === 'image/webp') {
        return fallbackToText();
      }

      let blob = new Blob([buf], { type: mime });

      if (mime !== 'image/png') {
        blob = await new Promise(res => {
          const bUrl = URL.createObjectURL(blob);
          const tmp  = new Image();
          tmp.crossOrigin = 'anonymous';
          tmp.onload = () => {
            const cv = document.createElement('canvas');
            cv.width  = tmp.naturalWidth;
            cv.height = tmp.naturalHeight;
            cv.getContext('2d').drawImage(tmp, 0, 0);
            cv.toBlob(b => { URL.revokeObjectURL(bUrl); res(b); }, 'image/png');
          };
          tmp.onerror = () => { URL.revokeObjectURL(bUrl); res(null); };
          tmp.src = bUrl;
        });
      }

      if (blob) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        } catch (_) {
          await fallbackToText();
        }
      } else {
        await fallbackToText();
      }
    }

    // Extracted so right-click can reuse the same menu logic.
    function showCtxMenuAt(x, y, media, isTouch) {
      removeCtxMenu();
      const { url: origUrl, type } = media;
      const fallbackUrl = type === 'image' ? media.displayedUrl : origUrl;
      // Same naming as the download buttons (title + Pin-<id> per setting).
      const title = buildPinFilename(media.title || '', media.pinId || '', get('filenameStrategy'));
      const menuX = Math.min(x, window.innerWidth  - 236);
      const menuY = Math.min(y, window.innerHeight - 200);

      const menu = document.createElement('div');
      menu.id = 'pe-ctx-menu';
      menu.style.cssText = `left:${menuX}px;top:${menuY}px`;

      // Pre-resolve the real reachable URL for still images and videos. GIFs
      // use their direct URL.
      let resolvedUrl = null;
      let resolvePromise = null;
      let videoCandidates = null;
      if (type === 'image') {
        if (origUrl === fallbackUrl) resolvedUrl = fallbackUrl;
        else resolvePromise = resolvePinimgUrl(origUrl).then(u => { resolvedUrl = u; return u; });
      } else if (type === 'video') {
        resolvePromise = resolveVideoMediaUrl(media).then(r => {
          videoCandidates = r.candidates;
          resolvedUrl = r.url;
          return r.url;
        });
      }
      // Video resolution needs an API call plus probes; images only probes.
      const resolveWaitMs = type === 'video' ? 6000 : 800;

      // Helper: returns the best URL we have right now.
      function currentUrl() { return resolvedUrl || fallbackUrl; }

      function waitForMediaUrl() {
        return resolvePromise && !resolvedUrl
          ? Promise.race([resolvePromise.then(currentUrl), wait(resolveWaitMs).then(currentUrl)])
          : Promise.resolve(currentUrl());
      }

      // Open a tab synchronously (popup blockers only allow that inside the
      // click), then point it at the resolved URL. 'noopener' would make
      // window.open return null, so the opener is cut by hand instead.
      function openResolvedInNewTab() {
        if (resolvedUrl || !resolvePromise) {
          if (currentUrl()) window.open(currentUrl(), '_blank', 'noopener');
          else showPowerMenuToast('Could not find a working media URL.');
          return;
        }
        const tab = window.open('about:blank', '_blank');
        if (!tab) { if (currentUrl()) window.open(currentUrl(), '_blank', 'noopener'); return; }
        try { tab.opener = null; } catch (_) {}
        const destination = type === 'image' && fallbackUrl ? waitForMediaUrl() : resolvePromise;
        destination.then(u => {
          try {
            if (u) tab.location.href = u;
            else {
              tab.close();
              showPowerMenuToast('Could not find a working media URL.');
            }
          } catch (_) { if (u) window.open(u, '_blank', 'noopener'); }
        });
      }

      function addItem(svgD, label, action) {
        const item = document.createElement('button');
        item.className = 'pe-ctx-item';
        item.innerHTML =
          `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">${svgD}</svg>` +
          `<span>${escapeAttr(label)}</span>`;
        item.addEventListener('click', e => { e.stopPropagation(); action(); removeCtxMenu(); });
        menu.appendChild(item);
      }

      // ── Copy media ──────────────────────────────────────────────────
      addItem(
        '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
        'Copy Original Media',
        async () => {
          try {
            const url = type === 'video'
              ? await waitForMediaUrl()
              : currentUrl();
            await copyMediaToClipboard(origUrl, type, url);
          } catch (_) { showPowerMenuToast('Could not copy this media.'); }
        }
      );

      // ── Copy URL ────────────────────────────────────────────────────
      addItem(
        '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
        'Copy Media URL',
        async () => {
          const url = await waitForMediaUrl();
          if (!url) showPowerMenuToast('Could not find a working media URL.');
          else if (!await copyTextToClipboard(url)) showPowerMenuToast('Could not copy the media URL.');
        }
      );

      // ── Open in new tab ─────────────────────────────────────────────
      addItem(
        '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
        'Open Media in New Tab',
        openResolvedInNewTab
      );

      // ── Save / download ─────────────────────────────────────────────
      addItem(
        '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
        'Save Original Media',
        async () => {
          if (type === 'video') {
            await resolvePromise;
            const urls = resolvedUrl ? [resolvedUrl, ...(videoCandidates || [])] : (videoCandidates || []);
            if (!urls.length) { showPowerMenuToast('Could not find this video’s file'); return; }
            downloadVideoFile([...new Set(urls)], title)
              .catch(err => { debugLog('warn', 'video save failed:', err); showPowerMenuToast('Video download failed'); });
            return;
          }
          const url = resolvePromise ? await Promise.race([resolvePromise, new Promise(r => setTimeout(() => r(currentUrl()), 600))]) : currentUrl();
          downloadSingle(url || origUrl, title).catch(err => debugLog('warn', 'downloadSingle failed:', err));
        }
      );

      // ── Hide / unhide pin ───────────────────────────────────────────
      if (media.pinId) {
        const hidden = isPinIdHidden(media.pinId);
        addItem(
          '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/><line x1="4.22" y1="4.22" x2="19.78" y2="19.78"/>',
          hidden ? 'Unhide this pin' : 'Hide this pin',
          () => {
            if (hidden) unhidePinId(media.pinId);
            else hidePinId(media.pinId);
            if (!get('hideByPinIdEnabled')) set('hideByPinIdEnabled', true);
            refreshContentFilter();
          }
        );
      }

      _ctxMenu = menu;
      document.body.appendChild(menu);

      const onClose = ev => {
        if (menu.contains(ev.target)) return;
        removeCtxMenu();
      };

      const onEsc = ev => {
        if (ev.key === 'Escape') removeCtxMenu();
      };

      _cleanupCtxMenu = () => {
        document.removeEventListener('click',       onClose);
        document.removeEventListener('contextmenu', onClose);
        document.removeEventListener('keydown',     onEsc);
        _cleanupCtxMenu = null;
      };

      // On touch, use a longer delay so the finger-lift tap doesn't
      // immediately close the menu before the user can read it.
      setTimeout(() => {
        if (_ctxMenu !== menu) return;
        document.addEventListener('click',       onClose);
        document.addEventListener('contextmenu', onClose);
        document.addEventListener('keydown',     onEsc);
      }, isTouch ? 300 : 0);
    }

    const onContextMenu = e => {
      if (isPowerMenuEvent(e)) return;
      if (!get('contextMenu')) { removeCtxMenu(); return; }
      const media = getMediaInfo(e.target);
      if (!media) { removeCtxMenu(); return; }
      e.preventDefault();
      showCtxMenuAt(e.clientX, e.clientY, media, false);
    };

    document.addEventListener('contextmenu', onContextMenu, true);

    _imageContextMenuStop = () => {
      removeCtxMenu();
      document.removeEventListener('contextmenu', onContextMenu, true);
      _imageContextMenuStop = null;
    };
  }

  function stopImageContextMenu() {
    if (_imageContextMenuStop) _imageContextMenuStop();
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: MOBILE LAZY-LOAD FIX
  // ═══════════════════════════════════════════════════════════════════
  // Pinterest on mobile aggressively defers image loading via loading="lazy"
  // and data-src attributes. On large feeds or slow devices many images that
  // are already visible on screen never actually load.
  // Uses IntersectionObserver with a generous 600 px rootMargin so images
  // are fetched well before reaching the viewport edge.
  // Also force-copies data-src → src for GIF images that are already
  // visible but whose lazy-loader hasn't fired yet.
  function initMobileLazyFix() {
    if (!IS_MOBILE) return;

    const io = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const el = entry.target;

        if (el.tagName === 'IMG') {
          // Lift native lazy-loading so the browser fetches immediately
          if (el.getAttribute('loading') === 'lazy') el.setAttribute('loading', 'eager');
          // Copy data-src → src if Pinterest's own lazy-loader hasn't fired yet
          const ds = el.getAttribute('data-src');
          if (ds && (!el.src || el.src === location.href)) el.src = ds;
          io.unobserve(el);
          return;
        }

        if (el.tagName === 'VIDEO') {
          // Mobile GIFs are often <video> with lazy data-src values.
          hydrateVideoSource(el);
          el.preload = 'auto';
          el.playsInline = true;
          if (el.readyState === 0) {
            try { el.load(); } catch (_) {}
          }
          // Mark as GIF-video when applicable so GIF modules can manage it.
          if (isGifVideo(el, findGifContainer(el))) el.__peGifVid = true;
          io.unobserve(el);
        }
      });
    }, { rootMargin: '600px 0px', threshold: 0 });

    function observeMedia(root) {
      if (!root || !root.querySelectorAll) return;
      root.querySelectorAll('img[loading="lazy"], img[data-src*="pinimg.com"], video').forEach(el => {
        // Only observe videos that look like Pinterest GIF media.
        if (el.tagName === 'VIDEO') {
          const hasLazySource = !!el.querySelector('source[data-src]');
          const src = getVideoSrc(el);
          if (!hasLazySource && !/pinimg\.com/i.test(src)) return;
        }
        if (el.__peLazyObs) return;
        el.__peLazyObs = true;
        io.observe(el);
      });
    }

    observeMedia(document);

    const mobileLazyObs = new MutationObserver(records => {
      records.forEach(r => r.addedNodes.forEach(n => {
        if (!n || n.nodeType !== 1) return;
        if (n.tagName === 'IMG') {
          if (!n.__peLazyObs) { n.__peLazyObs = true; io.observe(n); }
        } else if (n.tagName === 'VIDEO') {
          const hasLazySource = !!n.querySelector('source[data-src]');
          const src = getVideoSrc(n);
          if ((hasLazySource || /pinimg\.com/i.test(src)) && !n.__peLazyObs) {
            n.__peLazyObs = true;
            io.observe(n);
          }
        } else {
          observeMedia(n);
        }
      }));
    });
    mobileLazyObs.observe(document.documentElement, { childList: true, subtree: true });
    registerObserver('mobileLazyFix', mobileLazyObs, { target: document.documentElement, persistent: true });
  }

  // ═══════════════════════════════════════════════════════════════════
  //  STYLES
  // ═══════════════════════════════════════════════════════════════════
  function injectStyles() {
    const s = document.createElement('style');
    s.id = 'pe-styles';
    s.textContent = `
      /* ──────── Theme variables (settings panel + FAB) ──────── */
      #pe-settings-wrap {
        --pe-bg:            #fff;
        --pe-surface:       #fafafa;
        --pe-text:          #111;
        --pe-text-muted:    #767676;
        --pe-border:        #f2f2f2;
        --pe-row-hover:     #f5f5f5;
        --pe-accent:        #e60023;
        --pe-accent-hover:  #b5001b;
        --pe-knob-off:      #d1d1d1;
        --pe-input-bg:      #fff;
        --pe-input-border:  #ddd;
        --pe-notice-bg:     #fff9e6;
        --pe-notice-border: #ffe180;
        --pe-notice-text:   #7a5800;
        --pe-title-text:    #fff;
        color: var(--pe-text);
      }
      #pe-settings-wrap.pe-dark {
        --pe-bg:            #1e1e1e;
        --pe-surface:       #2a2a2a;
        --pe-text:          #e8e8e8;
        --pe-text-muted:    #9a9a9a;
        --pe-border:        rgba(255,255,255,.08);
        --pe-row-hover:     #333;
        --pe-accent:        #e60023;
        --pe-accent-hover:  #ff3355;
        --pe-knob-off:      #555;
        --pe-input-bg:      #2a2a2a;
        --pe-input-border:  #444;
        --pe-notice-bg:     #332b00;
        --pe-notice-border: #665500;
        --pe-notice-text:   #ffd54f;
      }

      /* ──────── Fix browser flash of black on <video> elements ──────── */
      video { background: transparent !important; }

      /* ──────── Hide Pinterest "Watch again" overlay when looping ──────── */
      body.pe-loop-video [data-test-id="story-pin-closeup-replay"],
      body.pe-loop-video [data-test-id="closeup-replay-button"],
      body.pe-loop-video [aria-label="Watch again"],
      body.pe-loop-video [aria-label="Replay"] {
        display: none !important;
      }
      /* Mobile end-screen: the desktop selectors above only kill the button.
         Mobile renders a full-cover overlay (a still <img>, a black backdrop,
         and a Share + Watch-again row) that the JS ended-event fallback drops
         by replaying — but collapse the whole overlay so it never flashes.
         Identified by the unique pairing of a Watch-again AND a Share control,
         scoped under the known closeup containers so it can't escape upward.
         pointer-events:none keeps any momentary frame non-interactive. */
      body.pe-loop-video :is(
        [data-test-id="visual-content-container"],
        [data-test-id="story-pin-video-block"],
        [data-test-id="closeup-body-image-container"],
        [data-test-id="pin-closeup-image"],
        [data-video-signature]
      ) div:has(> * [aria-label="Watch again"]):has(> * [aria-label="Share"]) {
        display: none !important;
        pointer-events: none !important;
      }

      /* ──────── Always hide "Open app" search autocomplete suggestions ──────── */
      [data-test-type="app_upsell_autocomplete"] { display: none !important; }

      /* ──────── Hide Visit Site ──────── */
      body.pe-hide-visit [data-test-id="visit-button"],
      body.pe-hide-visit .domain-link-button,
      body.pe-hide-visit [aria-label="Visit site"],
      body.pe-hide-visit a[rel="nofollow"][href*="://"] {
        display: none !important;
      }

      /* ──────── Hide Updates bell ──────── */
      body.pe-hide-updates [role="listitem"]:has([data-test-id="bell-icon"]),
      body.pe-hide-updates [data-test-id="bell-icon"] {
        display: none !important;
      }

      /* ──────── Hide Messages nav button ──────── */
      body.pe-hide-messages [role="listitem"]:has(div[aria-label="Messages"]),
      body.pe-hide-messages [role="listitem"]:has([data-test-id="nav-bar-speech-ellipsis"]),
      body.pe-hide-messages div[aria-label="Messages"],
      body.pe-hide-messages [data-test-id="notifications-button"],
      body.pe-hide-messages [data-test-id="nav-bar-speech-ellipsis"],
      body.pe-hide-messages a[href="/notifications/"] {
        display: none !important;
      }

      /* ──────── Hide Share / Send button ──────── */
      body.pe-hide-share [data-test-id="mobile-modal-heading"]:has(.WuRgKB),
      body.pe-hide-share .H2DtUH:has(a[aria-label^="Share via"]),
      body.pe-hide-share .H2DtUH:has([data-test-id="copy-link-share-icon"]),
      body.pe-hide-share .H2DtUH:has([data-test-id="copy-link-share-icon-auth"]),
      body.pe-hide-share .H2DtUH:has([data-test-id="message-share-button"]),
      body.pe-hide-share .H2DtUH:has([data-test-id="fbmessenger-share-icon"]),
      body.pe-hide-share .H2DtUH:has([data-test-id="whatsapp-share-icon"]),
      body.pe-hide-share .H2DtUH:has([data-test-id="facebook-share-icon"]),
      body.pe-hide-share .H2DtUH:has([data-test-id="twitter-share-icon"]),
      body.pe-hide-share .BVzdUh.Nt6yCq.i1hWBD:has(> hr.V619SU.FlxG2v),
      body.pe-hide-share [data-test-id="closeup-action-items"] .oRZ5_s:has([data-test-id="closeup-share-button"]),
      body.pe-hide-share [data-test-id="closeup-action-items"] .oRZ5_s:has(button[aria-label*="Share" i]),
      body.pe-hide-share [data-test-id="closeup-pin-action-items"] > :has([data-test-id="share-button-group"]),
      body.pe-hide-share [data-test-id="closeup-pin-action-items"] > :has([data-test-id="share-button-no-animation"]),
      body.pe-hide-share [role="listitem"]:has([data-test-id="sendPinButton"]),
      body.pe-hide-share [data-test-id="closeup-share-button"],
      body.pe-hide-share div[aria-label="Share"],
      body.pe-hide-share button[aria-label="Send"],
      body.pe-hide-share [data-test-id="sendPinButton"],
      body.pe-hide-share [aria-label="Send"][role="button"],
      body.pe-hide-share [data-test-id="share-button-no-animation"],
      body.pe-hide-share [style*="ANIMATE_SHARE_container"] {
        display: none !important;
      }

      /* ──────── Hide closeup React heart ──────── */
      body.pe-hide-react [data-test-id="closeup-action-items"] .oRZ5_s:has([data-test-id="react-button"]),
      body.pe-hide-react [data-test-id="closeup-action-items"] [role="listitem"]:has(button[data-test-id="react-button"]),
      body.pe-hide-react [data-test-id="closeup-action-items"] [role="listitem"]:has(button[aria-label="React"][aria-pressed]),
      body.pe-hide-react [data-test-id="closeup-pin-action-items"] > :has([data-test-id="react-button"]),
      body.pe-hide-react [data-test-id="closeup-pin-action-items"] > :has([data-test-id="reaction-count"]),
      body.pe-hide-react [data-test-id="closeup-action-items"] [data-test-id="reactions-count"] {
        display: none !important;
      }

      body.pe-hide-reaction-count [data-test-id="closeup-action-items"] [data-test-id="reactions-count"],
      body.pe-hide-reaction-count [data-test-id="closeup-pin-action-items"] [data-test-id="reactions-count"] {
        display: none !important;
      }

      body.pe-hide-search-suggestions [data-root-margin="search-one-bar"] .oRZ5_s:has([data-test-id="one-bar-module-3"]),
      body.pe-hide-search-suggestions [data-test-id="scrollable-one-bar-root"] .oRZ5_s:has([data-test-id="one-bar-module-3"]),
      /* The hashed class above is gone. Hide any wrapper in the bar holding
         related-search chips (module-3) and no other module, so the "Less AI"
         pill and filters stay. */
      body.pe-hide-search-suggestions [data-test-id="one-bar-track"] div:has([data-test-id="one-bar-module-3"]):not(:has([data-test-id^="one-bar-module"]:not([data-test-id="one-bar-module-3"]))) {
        display: none !important;
      }

      body.pe-hide-search-suggestions div[role="listitem"]:has([data-test-id="search-suggestion"]),
      body.pe-hide-search-suggestions div[data-grid-item="true"]:has([data-test-id="search-suggestion"]) {
        height: 0 !important;
        width: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        border: none !important;
        overflow: hidden !important;
        opacity: 0 !important;
        min-height: 0 !important;
        min-width: 0 !important;
        pointer-events: none !important;
      }

      /* ──────── Hide Lens upload image button ──────── */
      body.pe-hide-upload-image [aria-label="Upload image"] {
        display: none !important;
      }

      /* ──────── Hide closeup overlay/action buttons ──────── */
      body.pe-hide-search-image [data-test-id="visual-search-icon"],
      body.pe-hide-search-image [data-test-id="closeup-image-overlay-layer-flashlight-button"],
      body.pe-hide-search-image [data-test-id="flashlight"],
      body.pe-hide-search-image [aria-label="Search image"][role="button"],
      body.pe-hide-search-image [data-test-id="shop-button"] {
        display: none !important;
      }
      body.pe-hide-view-larger [data-test-id="closeup-image-overlay-layer-media-viewer-button-overlay"],
      body.pe-hide-view-larger [aria-label="View larger"][role="button"],
      body.pe-hide-view-larger [data-test-id="media-viewer-button"] {
        display: none !important;
      }
      body.pe-hide-more-options [data-test-id="closeup-action-items"] .oRZ5_s:has([data-test-id="closeup-more-options"]),
      body.pe-hide-more-options [data-test-id="closeup-action-items"] .oRZ5_s:has(button[aria-label="More actions"]),
      body.pe-hide-more-options [data-test-id="closeup-pin-action-items"] > :has([data-test-id="context-menu-button"]),
      body.pe-hide-more-options [data-test-id="closeup-pin-action-items"] > :has([data-test-id="ellipsis-button"]),
      body.pe-hide-more-options [data-test-id="closeup-pin-action-items"] > :has([data-test-id="more-actions-button"]),
      body.pe-hide-more-options [data-test-id="closeup-more-options"] {
        display: none !important;
      }
      body.pe-hide-reverse-image-search #pe-reverse-image-search-slot {
        display: none !important;
      }

      /* ──────── Hide Comments ──────── */
      body.pe-hide-comments #canonical-card,
      body.pe-hide-comments [data-test-id="comment-editor-container"],
      body.pe-hide-comments [data-test-id="editor-with-mentions"],
      body.pe-hide-comments #dweb-comment-editor-container,
      body.pe-hide-comments #mweb-comment-editor-container,
      body.pe-hide-comments [data-test-id="comments-disabled-label"],
      body.pe-hide-comments [data-testid="closeup-metadata-details-flex"]:has([data-test-id="comments-disabled-label"]),
      body.pe-hide-comments [data-test-id="closeup-metadata-details-divider"] {
        display: none !important;
      }

      body.pe-hide-comment-emoji [data-test-id="inline-comment-composer-container"] [data-test-id="emoji-selector"],
      body.pe-hide-comment-sticker [data-test-id="inline-comment-composer-container"] button[aria-label="Select a sticker"],
      body.pe-hide-comment-photo [data-test-id="inline-comment-composer-container"] button[aria-label="Select a photo"] {
        display: none !important;
      }

      /* ──────── Hide "See More Like This" Proactive Outreach Flyout ──────── */
      body.pe-hide-ai-insights [data-test-id="closeup-ai-insight"],
      body.pe-hide-proactive-outreach [data-test-id="proactive-outreach-flyout"] {
        display: none !important;
      }

      /* ──────── Hide Comment Button ──────── */
      body.pe-hide-comment-button [data-test-id="closeup-action-items"] .oRZ5_s:has(button[aria-label="Comments"]),
      body.pe-hide-comment-button [data-test-id="closeup-action-items"] [role="listitem"]:has(button[aria-label="Comments"]),
      body.pe-hide-comment-button [data-test-id="closeup-pin-action-items"] > :has([data-test-id="comment-button"]),
      body.pe-hide-comment-button [data-test-id="closeup-pin-action-items"] [data-test-id="comment-button"],
      body.pe-hide-comment-button button[aria-label="Comments"],
      body.pe-hide-comment-button button[aria-label="comments"] {
        display: none !important;
      }

      @media (hover: hover) and (pointer: fine) {
        /* ──────── Remove dark hover overlay on desktop pin cards ──────── */
        /* The overlay is an empty div that siblings [data-test-id="pinrep-image"] */
        [data-test-id="pinrep-image"] ~ div:not([data-test-id]) {
          background: transparent !important;
          background-color: transparent !important;
          background-image: none !important;
          opacity: 0 !important;
          display: none !important;
        }
        /* contentLayer gradient (the hover tint behind buttons) */
        [data-test-id="contentLayer"],
        [data-test-id="contentLayer"]::before,
        [data-test-id="contentLayer"]::after {
          background: transparent !important;
          background-color: transparent !important;
          background-image: none !important;
          box-shadow: none !important;
        }
        /* Any divs inside the image wrapper that could be overlays */
        [data-test-id^="pincard-gif"] > div > [data-test-id="pinrep-image"] ~ * {
          background: transparent !important;
          opacity: 0 !important;
          pointer-events: none !important;
        }
        .pe-pin-card-download-host {
          position: relative !important;
        }
        .pe-pin-card-download-wrap {
          position: absolute;
          bottom: 8px;
          left: 8px;
          z-index: 40;
          opacity: 0;
          pointer-events: none;
          transition: opacity .14s ease;
        }
        .pe-pin-card-download-host:hover .pe-pin-card-download-wrap,
        .pe-pin-card-download-host:focus-within .pe-pin-card-download-wrap,
        [data-pe-pin-card-download-card="true"]:hover .pe-pin-card-download-wrap,
        [data-pe-pin-card-download-card="true"]:focus-within .pe-pin-card-download-wrap {
          opacity: 1;
          pointer-events: auto;
        }
        .pe-pin-card-download-host:hover .pe-pin-card-download-btn,
        .pe-pin-card-download-host:focus-within .pe-pin-card-download-btn {
          opacity: 1;
        }
        .pe-pin-card-download-btn {
          width: 36px;
          height: 36px;
          border-radius: 50%;
          border: none;
          background: #fff;
          color: #111;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          box-shadow: 0 2px 8px rgba(0,0,0,.22);
          opacity: .98;
          padding: 0;
          touch-action: manipulation;
        }
        .pe-pin-card-download-btn:hover {
          background: #f1f1f1;
        }
        .pe-pin-card-download-btn:active {
          transform: scale(.94);
        }
        .pe-pin-card-download-btn:disabled {
          opacity: .65;
          cursor: wait;
          transform: none !important;
        }
        .pe-pin-card-download-btn.pe-missing {
          color: #e60023;
        }
        .pe-pin-card-download-btn svg {
          width: 24px;
          height: 24px;
        }
        /* Remove the desktop hover gradient on pin image wrappers. */
        [data-test-id^="pincard"] > div > div:last-child:not([data-test-id]),
        .PinCard__imageWrapper > div > div:last-child:empty {
          display: none !important;
        }
      }

      /* ──────── Settings circle FAB ──────── */
      #pe-settings-wrap {
        position: fixed !important;
        bottom: 6px !important;
        right: 6px !important;
        z-index: 2147483647 !important;
        contain: layout style paint;
        display: flex !important;
        visibility: visible !important;
        opacity: 1 !important;
        flex-direction: column;
        align-items: flex-end;
        gap: 10px;
        /* Invisible wrapper — the FAB and panel render their own visible edges.
           Keep this transparent so no square "backdrop" shows behind the gear. */
        background: transparent !important;
        border: none !important;
        box-shadow: none !important;
        padding: 0 !important;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
        user-select: none;
      }
      #pe-settings-btn {
        width: 40px !important; height: 40px !important;
        min-width: 40px !important; min-height: 40px !important;
        border-radius: 50% !important;
        background: #621014 !important; color: #fff !important; border: none !important;
        cursor: pointer;
        display: flex !important; align-items: center; justify-content: center;
        visibility: visible !important;
        opacity: 1 !important;
        box-shadow: none;
        transition: background .18s, transform .25s;
        flex-shrink: 0;
        box-sizing: border-box;
        overflow: visible;
        position: relative;
        z-index: 2147483647 !important;
      }
      #pe-settings-btn svg {
        display: block !important;
        width: 17px !important;
        height: 17px !important;
        min-width: 17px !important;
        min-height: 17px !important;
        flex-shrink: 0;
        flex-grow: 0;
        fill: currentColor !important;
        pointer-events: none;
      }
      #pe-settings-btn:hover { background: #7a1a1e !important; }
      #pe-settings-btn.pe-settings-open { transform: rotate(45deg); }
      #pe-settings-btn.pe-settings-open:hover { transform: rotate(45deg); }

      #pe-settings-panel {
        background: var(--pe-bg);
        color: var(--pe-text);
        border-radius: 12px;
        box-shadow: 0 4px 28px rgba(0,0,0,.16), 0 1px 4px rgba(0,0,0,.08);
        border: 1px solid var(--pe-border);
        width: 260px;
        min-width: 260px;
        max-width: 260px;
        max-height: min(70dvh, 520px);
        contain: layout style paint;
        overflow-y: auto;
        overflow-x: hidden;
        overscroll-behavior: contain;
        -webkit-overflow-scrolling: touch;
        touch-action: pan-y;
        animation: pe-bd-pop .15s ease-out;
      }
      #pe-settings-title {
        padding: 8px 12px 7px;
        background: #621014;
        color: #fff;
        font-weight: 700;
        font-size: 13px;
        letter-spacing: .02em;
        display: flex;
        align-items: baseline;
        gap: 6px;
      }
      #pe-settings-by {
        font-weight: 700;
        font-size: 11px;
        opacity: .85;
        margin-left: auto;
      }
      #pe-settings-author {
        color: #fff;
        text-decoration: underline;
        text-underline-offset: 2px;
      }
      #pe-settings-author:hover { opacity: .75; }

      .pe-row {
        display: flex; align-items: center; justify-content: space-between;
        padding: 7px 12px; gap: 10px;
        transition: background .12s;
        border-top: 1px solid var(--pe-border);
        box-sizing: border-box;
      }
      .pe-row:hover { background: var(--pe-row-hover); }

      /* Original Quality dependency: dim the Closeup row and show a note when
         Grid covers it. Disabled toggles keep the "on" visual but can't be
         interacted with, making it clear Closeup is already provided by Grid. */
      .pe-row.pe-oq-disabled { opacity: .65; }
      .pe-row.pe-oq-disabled .pe-knob { cursor: not-allowed; }
      .pe-oq-note { color: var(--pe-accent); font-weight: 700; }

      .pe-info { flex: 1; min-width: 0; }
      .pe-name {
        display: block; font-weight: 600; color: var(--pe-text);
        font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .pe-desc {
        display: block; font-size: 10px; color: var(--pe-text-muted); margin-top: 1px;
        white-space: normal; overflow: hidden; text-overflow: ellipsis;
        word-wrap: break-word; overflow-wrap: anywhere;
      }

      /* Toggle switch */
      .pe-switch { position: relative; display: inline-block; width: 36px; height: 20px; flex-shrink: 0; }
      .pe-switch input { opacity: 0; width: 0; height: 0; position: absolute; }
      .pe-knob {
        position: absolute; inset: 0; background: var(--pe-knob-off);
        border-radius: 20px; cursor: pointer;
        transition: background .2s;
      }
      .pe-knob::before {
        content: ''; position: absolute;
        width: 14px; height: 14px; left: 3px; bottom: 3px;
        background: #fff; border-radius: 50%;
        transition: transform .2s;
        box-shadow: 0 1px 3px rgba(0,0,0,.22);
      }
      .pe-switch input:checked ~ .pe-knob { background: #621014; }
      .pe-switch input:checked ~ .pe-knob::before { transform: translateX(16px); }
      .pe-switch input:focus-visible ~ .pe-knob { outline: 2px solid var(--pe-accent); outline-offset: 2px; }

      /* ──────── Collapsible settings group ──────── */
      .pe-group { border-top: 1px solid var(--pe-border); }
      /* Nested groups sit inside another group body; avoid double borders. */
      .pe-group .pe-group { border-top: none; }
      .pe-group .pe-group-body { border-top: none; }
      .pe-group-body { contain: layout style paint; }
      .pe-group-header {
        display: flex; align-items: center; justify-content: space-between;
        padding: 7px 12px; gap: 10px; cursor: pointer; transition: background .12s;
      }
      .pe-group-header:hover { background: var(--pe-row-hover); }
      .pe-chevron { transition: transform .2s; flex-shrink: 0; color: var(--pe-text-muted); }
      .pe-group-open .pe-chevron { transform: rotate(180deg); }
      /* Inline chevron next to a toggle (e.g. Hide AI Content options) */
      .pe-inline-chevron {
        display: inline-flex; align-items: center; justify-content: center;
        background: none; border: none; padding: 4px; margin: 0;
        cursor: pointer; color: var(--pe-text-muted); flex-shrink: 0;
        border-radius: 6px; transition: background .12s;
      }
      .pe-inline-chevron:hover { background: var(--pe-row-hover); }
      .pe-inline-chevron .pe-chevron { display: block; }
      .pe-inline-chevron-open .pe-chevron { transform: rotate(180deg); }
      /* Rows whose whole surface toggles an inline sub-panel. */
      .pe-row-clickable { cursor: pointer; }
      /* Statistics counters */
      .pe-stat-value {
        font-weight: 700; font-size: 12px; color: var(--pe-text);
        font-variant-numeric: tabular-nums; flex-shrink: 0;
        min-width: 28px; text-align: right;
      }
      .pe-stats-reset-btn {
        flex-shrink: 0; cursor: pointer;
        background: var(--pe-surface); color: var(--pe-text);
        border: 1px solid var(--pe-border); border-radius: 6px;
        padding: 3px 10px; font-size: 11px; font-weight: 600;
        transition: background .12s;
      }
      .pe-stats-reset-btn.pe-confirm {
        background: var(--pe-accent); color: #fff; border-color: var(--pe-accent);
      }
      .pe-stats-reset-btn:hover { background: var(--pe-row-hover); }
      .pe-stats-reset-btn.pe-confirm:hover { background: var(--pe-accent-hover); }
      /* Color picker swatch + inline button rows (theme color / save theme). */
      .pe-color-field { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
      .pe-color-swatch {
        width: 28px; height: 24px; padding: 0; flex-shrink: 0; cursor: pointer;
        border: 1px solid var(--pe-border); border-radius: 6px; background: none;
      }
      /* Group bodies flow inside the single #pe-settings-panel scroller (no nested
         scroll containers — those broke scroll-chaining when expanded). */
      .pe-group-body { border-top: 1px solid var(--pe-border); }
      .pe-sub-row { padding-left: 12px !important; background: var(--pe-surface); }
      .pe-sub-row:hover { background: var(--pe-row-hover) !important; }
      /* Hide UI Elements sub-menus nest cleanly under their chevron rows. */
      #pe-hide-nav-actions-suboptions > .pe-row,
      #pe-hide-comments-suboptions > .pe-row {
        border-top: none;
      }
      .pe-select-row { align-items: center; }
      .pe-input-row { align-items: center; }
      .pe-setting-select {
        max-width: 110px;
        min-width: 94px;
        border: 1px solid var(--pe-input-border);
        border-radius: 7px;
        background: var(--pe-input-bg);
        color: var(--pe-text);
        font-size: 11px;
        font-weight: 600;
        padding: 4px 6px;
        outline: none;
      }
      .pe-setting-select:focus-visible {
        border-color: var(--pe-accent);
        box-shadow: 0 0 0 2px rgba(230,0,35,.16);
      }
      .pe-ai-level { position: relative; flex-shrink: 0; }
      .pe-ai-level .pe-setting-select { width: 110px; appearance: none; color: transparent; cursor: pointer; }
      .pe-ai-level option { color: var(--pe-text); background: var(--pe-input-bg); }
      .pe-ai-level-value, .pe-ai-level::after {
        position: absolute; top: 50%; transform: translateY(-50%);
        color: var(--pe-text); pointer-events: none;
      }
      .pe-ai-level-value { left: 7px; font-size: 11px; font-weight: 600; }
      .pe-ai-level::after { content: ''; right: 8px; border: 4px solid transparent; border-top-color: currentColor; transform: translateY(-15%); }
      .pe-ai-keywords-row .pe-name { white-space: normal; }
      .pe-theme-preview {
        width: 22px; height: 22px;
        border-radius: 5px;
        border: 1px solid rgba(128,128,128,.35);
        background: transparent;
        flex-shrink: 0;
        margin-left: 2px;
      }
      .pe-theme-row-color {
        flex-direction: row !important;
        flex-wrap: nowrap;
        align-items: center;
      }
      .pe-theme-row-color .pe-info { flex: 1 1 auto; min-width: 0; }
      .pe-theme-row-color .pe-theme-color-inputs {
        display: flex;
        flex-direction: row;
        flex-wrap: nowrap;
        align-items: center;
        gap: 8px;
        flex: 0 0 auto;
      }
      .pe-theme-row-color .pe-theme-color-inputs > * { flex: 0 0 auto; }
      .pe-theme-row-color .pe-setting-input { width: 86px; min-width: 0; }
      .pe-theme-row-color input[type="color"] {
        width: 32px;
        height: 28px;
        padding: 0;
        border: none;
        border-radius: 5px;
        background: none;
        cursor: pointer;
      }
      .pe-theme-color-apply {
        font-size: 11px;
        font-weight: 600;
        padding: 4px 8px;
        border-radius: 6px;
        border: 1px solid var(--pe-border);
        background: var(--pe-surface);
        color: var(--pe-text);
        cursor: pointer;
      }
      .pe-theme-color-apply:hover { background: var(--pe-row-hover); }
      .pe-media-brightness-row {
        flex-direction: row !important;
        flex-wrap: nowrap;
        align-items: center;
        gap: 8px;
      }
      .pe-media-brightness-row .pe-info { flex: 1 1 auto; min-width: 0; }
      .pe-media-brightness {
        width: 120px;
        min-width: 60px;
        margin: 0;
        accent-color: var(--pe-accent);
        cursor: pointer;
        flex: 0 1 120px;
      }
      #pe-media-brightness-value {
        width: 38px;
        flex: 0 0 38px;
        color: var(--pe-text-muted);
        font-size: 11px;
        text-align: right;
      }
      .pe-setting-input {
        width: 128px;
        border: 1px solid var(--pe-input-border);
        border-radius: 7px;
        background: var(--pe-input-bg);
        color: var(--pe-text);
        font-size: 11px;
        padding: 4px 6px;
        outline: none;
      }
      .pe-setting-input:focus-visible {
        border-color: var(--pe-accent);
        box-shadow: 0 0 0 2px rgba(230,0,35,.16);
      }
      .pe-setting-number {
        width: 64px;
      }
      .pe-hidepinid-textarea {
        width: 100%;
        resize: vertical;
        min-height: 64px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        line-height: 1.35;
      }

      /* Reload notice */
      #pe-notice {
        display: flex; align-items: center; justify-content: space-between;
        background: var(--pe-notice-bg); border-top: 1px solid var(--pe-notice-border);
        padding: 7px 14px; gap: 8px;
        font-size: 12px; color: var(--pe-notice-text);
      }
      #pe-reload-btn {
        background: var(--pe-accent); color: #fff; border: none;
        border-radius: 6px; font-size: 11px; font-weight: 700;
        padding: 3px 10px; cursor: pointer; white-space: nowrap;
        transition: background .15s;
      }
      #pe-reload-btn:hover { background: var(--pe-accent-hover); }

      /* ──────── Board Downloader FAB (standalone, above #pe-settings-wrap) ──────── */
      #pe-bd-fab {
        position: fixed !important;
        bottom: 56px !important;
        right: 6px !important;
        z-index: 2147483647 !important;
        display: flex !important;
        visibility: visible !important;
        opacity: 1 !important;
        flex-direction: column;
        align-items: flex-end;
        gap: 10px;
        /* Same transparent-wrap treatment as #pe-settings-wrap so the circular
           red #pe-bd-btn pops on its own with a clean drop-shadow. */
        background: transparent !important;
        border: none !important;
        box-shadow: none !important;
        padding: 0 !important;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
        user-select: none;
      }
      #pe-bd-btn {
        width: 40px !important; height: 40px !important;
        border-radius: 50% !important;
        background: #e60023 !important; color: #fff !important; border: none !important;
        cursor: pointer;
        display: flex !important; align-items: center; justify-content: center;
        visibility: visible !important;
        opacity: 1 !important;
        box-shadow: 0 4px 18px rgba(230,0,35,.45);
        transition: background .18s, box-shadow .18s, transform .12s;
        flex-shrink: 0;
        touch-action: manipulation;
      }
      #pe-bd-btn:hover {
        background: #b5001b !important;
        box-shadow: 0 6px 24px rgba(230,0,35,.55);
        transform: scale(1.08);
      }
      #pe-bd-btn:active { transform: scale(.92); }

      /* ──────── Closeup image action-bar download ──────── */
      #pe-closeup-image-dl-slot,
      #pe-reverse-image-search-slot {
        display: flex;
        align-items: center;
        justify-content: center;
        pointer-events: auto;
      }
      #pe-closeup-image-dl-btn,
      #pe-reverse-image-search-btn {
        width: 48px;
        height: 48px;
        border-radius: 50%;
        border: none;
        background: transparent;
        color: var(--sema-color-icon-default, #111);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        touch-action: manipulation;
      }
      #pe-closeup-image-dl-btn:hover { background: var(--sema-color-background-secondary, rgba(0,0,0,.06)); }
      #pe-closeup-image-dl-btn:active { transform: scale(.94); }
      #pe-closeup-image-dl-btn:disabled { opacity: .55; cursor: wait; transform: none !important; }
      #pe-closeup-image-dl-btn.pe-missing { color: #e60023; }
      #pe-closeup-image-dl-btn svg {
        width: 26px;
        height: 26px;
      }
      #pe-reverse-image-search-btn svg {
        width: 26px;
        height: 26px;
      }
      #pe-reverse-image-search-btn:hover { background: rgba(0,0,0,.06); }
      #pe-reverse-image-search-btn:active { transform: scale(.94); }
      #pe-reverse-image-search-btn:disabled { opacity: .55; cursor: wait; transform: none !important; }
      [data-test-id="closeup-pin-action-items"] #pe-closeup-image-dl-slot,
      [data-test-id="closeup-pin-action-items"] #pe-reverse-image-search-slot {
        min-width: 40px;
        flex: 0 0 auto;
      }
      [data-test-id="closeup-pin-action-items"] #pe-closeup-image-dl-btn,
      [data-test-id="closeup-pin-action-items"] #pe-reverse-image-search-btn {
        width: 40px;
        height: 40px;
      }
      [data-test-id="closeup-pin-action-items"] #pe-closeup-image-dl-btn svg {
        width: 26px;
        height: 26px;
      }
      [data-test-id="closeup-pin-action-items"] #pe-reverse-image-search-btn svg {
        width: 26px;
        height: 26px;
      }

      /* Generic action-bar classes — used so injected buttons do not depend on
         Pinterest's obfuscated class names like .oRZ5_s, .ADXRXN, .euRXRl. */
      .pe-closeup-action-slot {
        display: flex;
        align-items: center;
        justify-content: center;
        pointer-events: auto;
        flex: 0 0 auto;
      }
      .pe-closeup-action-button {
        width: 48px;
        height: 48px;
        border-radius: 50%;
        border: none;
        background: transparent;
        /* Pinterest's root color is not a theme token; its own icons use this. */
        color: var(--sema-color-icon-default, #111);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        touch-action: manipulation;
      }
      .pe-closeup-action-button:hover { background: var(--sema-color-background-secondary, rgba(0,0,0,.06)); }
      .pe-closeup-action-button:active { transform: scale(.94); }
      .pe-closeup-action-button:disabled { opacity: .55; cursor: wait; transform: none !important; }
      .pe-closeup-action-button svg { width: 26px; height: 26px; }
      [data-test-id="closeup-pin-action-items"] .pe-closeup-action-slot {
        min-width: 40px;
      }
      [data-test-id="closeup-pin-action-items"] .pe-closeup-action-button {
        width: 40px;
        height: 40px;
      }

      #pe-reverse-image-search-menu {
        position: fixed;
        z-index: 2147483647;
        min-width: 176px;
        padding: 6px;
        border: 1px solid rgba(127,127,127,.18);
        border-radius: 10px;
        background: var(--sema-color-background-elevated-opaque-default, #fff);
        box-shadow: 0 6px 24px rgba(0,0,0,.16);
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      }
      #pe-reverse-image-search-menu button {
        width: 100%;
        border: none;
        border-radius: 7px;
        background: transparent;
        color: var(--sema-color-text-default, #111);
        cursor: pointer;
        display: block;
        font-size: 12px;
        font-weight: 600;
        padding: 7px 8px;
        text-align: left;
      }
      #pe-reverse-image-search-menu button:hover { background: #f3f3f3; }
      .pe-native-menu-item {
        display: flex;
        align-items: center;
        width: 100%;
        margin: 0;
        padding: 8px 16px;
        border: none;
        background: transparent;
        color: var(--sema-color-text-default, inherit);
        font: inherit;
        font-size: 14px;
        line-height: 20px;
        text-align: left;
        cursor: pointer;
        box-sizing: border-box;
      }
      .pe-native-menu-item:hover,
      .pe-native-menu-item:focus {
        background: rgba(0,0,0,.06);
        outline: none;
      }
      .pe-native-menu-item-inner {
        display: inline-flex;
        align-items: center;
        gap: 12px;
        width: 100%;
        pointer-events: none;
      }
      .pe-native-menu-item-inner svg {
        flex-shrink: 0;
        width: 16px;
        height: 16px;
      }
      #pe-toast {
        position: fixed;
        z-index: 2147483647;
        left: 50%;
        bottom: 28px;
        transform: translateX(-50%);
        max-width: min(360px, calc(100vw - 32px));
        padding: 10px 14px;
        border-radius: 999px;
        background: rgba(17,17,17,.92);
        color: #fff;
        font-size: 12px;
        font-weight: 600;
        line-height: 1.25;
        box-shadow: 0 8px 28px rgba(0,0,0,.22);
        pointer-events: none;
        text-align: center;
      }
      #pe-update-notes-layer {
        position: fixed;
        z-index: 2147483647;
        inset: 0;
        display: flex;
        align-items: flex-end;
        justify-content: flex-end;
        padding: 18px;
        pointer-events: auto;
        background: transparent;
        box-sizing: border-box;
      }
      @keyframes pe-update-notes-in {
        from { opacity: 0; transform: translateY(8px); }
        to   { opacity: 1; transform: translateY(0); }
      }
      #pe-update-notes-card {
        --pe-un-bg:        #fff;
        --pe-un-text:      #111;
        --pe-un-muted:     #767676;
        --pe-un-border:    rgba(0,0,0,.08);
        --pe-un-divider:   rgba(0,0,0,.06);
        --pe-un-btn-bg:    transparent;
        --pe-un-btn-hover: #f5f5f5;
        --pe-un-shadow:    0 12px 36px rgba(0,0,0,.12);
        position: relative;
        width: 100%;
        max-width: min(360px, calc(100vw - 32px));
        /* Long notes scroll inside the card on short screens and phones. */
        max-height: 100%;
        overflow-y: auto;
        overscroll-behavior: contain;
        box-sizing: border-box;
        padding: 16px 16px 14px;
        border: 1px solid var(--pe-un-border);
        border-radius: 16px;
        background: var(--pe-un-bg);
        color: var(--pe-un-text);
        box-shadow: var(--pe-un-shadow);
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
        font-size: 13px;
        line-height: 1.45;
        animation: pe-update-notes-in 180ms ease-out;
      }
      #pe-update-notes-card.pe-dark {
        --pe-un-bg:        #1e1e1e;
        --pe-un-text:      #e8e8e8;
        --pe-un-muted:     #9a9a9a;
        --pe-un-border:    rgba(255,255,255,.10);
        --pe-un-divider:   rgba(255,255,255,.08);
        --pe-un-btn-bg:    transparent;
        --pe-un-btn-hover: rgba(255,255,255,.06);
        --pe-un-shadow:    0 12px 36px rgba(0,0,0,.45);
      }
      #pe-update-notes-close {
        position: absolute;
        top: 8px;
        right: 8px;
        width: 28px;
        height: 28px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border: none;
        border-radius: 999px;
        background: var(--pe-un-btn-bg);
        color: var(--pe-un-muted);
        cursor: pointer;
        padding: 0;
        line-height: 0;
        transition: background-color 120ms ease, color 120ms ease;
      }
      #pe-update-notes-close svg { display: block; }
      #pe-update-notes-close:hover { background: var(--pe-un-btn-hover); color: var(--pe-un-text); }
      #pe-update-notes-eyebrow {
        margin-right: 32px;
        color: #e60023;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-transform: uppercase;
      }
      #pe-update-notes-title {
        margin: 4px 32px 10px 0;
        padding-bottom: 10px;
        border-bottom: 1px solid var(--pe-un-divider);
        font-size: 16px;
        font-weight: 700;
        color: var(--pe-un-text);
      }
      #pe-update-notes-list {
        margin: 0 0 14px;
        padding-left: 18px;
        color: var(--pe-un-text);
      }
      #pe-update-notes-list li { margin: 6px 0; line-height: 1.45; }
      #pe-update-notes-footer {
        margin: 0 0 14px;
        font-size: 12px;
        line-height: 1.45;
        color: var(--pe-un-muted);
      }
      #pe-update-notes-footer a { color: inherit; text-decoration: underline; }
      #pe-update-notes-never {
        width: 100%;
        min-height: 34px;
        border: 1px solid var(--pe-un-border);
        border-radius: 999px;
        background: transparent;
        color: var(--pe-un-muted);
        cursor: pointer;
        font-size: 12px;
        font-weight: 600;
        transition: background-color 120ms ease, color 120ms ease;
      }
      #pe-update-notes-never:hover { background: var(--pe-un-btn-hover); color: var(--pe-un-text); }
      @media (max-width: 600px) {
        #pe-update-notes-layer {
          align-items: flex-end;
          justify-content: center;
          padding: 12px;
        }
        #pe-update-notes-card {
          max-width: calc(100vw - 24px);
          padding: 14px 14px 12px;
          border-radius: 14px;
          font-size: 12px;
        }
        #pe-update-notes-title { font-size: 15px; }
      }

      #pe-milestone-layer {
        position: fixed;
        z-index: 2147483647;
        inset: 0;
        display: flex;
        align-items: flex-end;
        justify-content: flex-end;
        padding: 18px;
        pointer-events: auto;
        background: transparent;
        box-sizing: border-box;
      }
      #pe-milestone-card {
        --pe-un-bg:        #fff;
        --pe-un-text:      #111;
        --pe-un-muted:     #767676;
        --pe-un-border:    rgba(0,0,0,.08);
        --pe-un-shadow:    0 12px 36px rgba(0,0,0,.12);
        position: relative;
        width: 100%;
        max-width: min(320px, calc(100vw - 32px));
        padding: 16px 16px 14px;
        border: 1px solid var(--pe-un-border);
        border-radius: 16px;
        background: var(--pe-un-bg);
        color: var(--pe-un-text);
        box-shadow: var(--pe-un-shadow);
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
        font-size: 13px;
        line-height: 1.45;
        animation: pe-update-notes-in 180ms ease-out;
      }
      #pe-milestone-card.pe-dark {
        --pe-un-bg:        #1e1e1e;
        --pe-un-text:      #e8e8e8;
        --pe-un-muted:     #9a9a9a;
        --pe-un-border:    rgba(255,255,255,.10);
        --pe-un-shadow:    0 12px 36px rgba(0,0,0,.45);
      }
      #pe-milestone-close {
        position: absolute;
        top: 8px;
        right: 8px;
        width: 28px;
        height: 28px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border: none;
        border-radius: 999px;
        background: transparent;
        color: var(--pe-un-muted);
        cursor: pointer;
        padding: 0;
        line-height: 0;
        transition: background-color 120ms ease, color 120ms ease;
      }
      #pe-milestone-close svg { display: block; }
      #pe-milestone-close:hover { background: rgba(0,0,0,.06); color: var(--pe-un-text); }
      #pe-milestone-card.pe-dark #pe-milestone-close:hover { background: rgba(255,255,255,.06); }
      #pe-milestone-eyebrow {
        margin-right: 32px;
        color: #e60023;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-transform: uppercase;
      }
      #pe-milestone-title {
        margin: 4px 32px 0 0;
        font-size: 16px;
        font-weight: 700;
        color: var(--pe-un-text);
      }
      @media (max-width: 600px) {
        #pe-milestone-layer {
          align-items: flex-end;
          justify-content: center;
          padding: 12px;
        }
        #pe-milestone-card {
          max-width: calc(100vw - 24px);
          padding: 14px 14px 12px;
          border-radius: 14px;
          font-size: 12px;
        }
        #pe-milestone-title { font-size: 15px; }
      }

      .pe-custom-logo-img {
        width: var(--pe-custom-logo-size, 32px);
        height: var(--pe-custom-logo-size, 32px);
        object-fit: contain;
        display: block;
        pointer-events: none;
      }
      .pe-custom-logo-img.pe-custom-logo-circle {
        border-radius: 50%;
        object-fit: cover;
      }

      .pe-custom-nav-img {
        width: var(--pe-custom-nav-size, 32px);
        height: var(--pe-custom-nav-size, 32px);
        object-fit: contain;
        display: block;
        pointer-events: none;
      }
      .pe-custom-nav-img.pe-custom-nav-circle {
        border-radius: 50%;
        object-fit: cover;
      }

      /* Subsection heading rows inside the Customize group */
      .pe-subhead-row .pe-name { font-weight: 600; }
      .pe-beta-badge {
        display: inline-block;
        margin-left: 4px;
        padding: 1px 5px;
        border-radius: 4px;
        background: var(--pe-accent);
        color: #fff;
        font-size: 9px;
        font-weight: 700;
        letter-spacing: 0.03em;
        text-transform: uppercase;
        vertical-align: middle;
      }

      .pe-translated-text {
        overflow-wrap: anywhere;
      }
      .pe-title-original-line {
        display: block;
        margin-top: 4px;
        font-size: .55em;
        font-weight: 500;
        line-height: 1.25;
        color: #767676;
      }
      .pe-manual-translate-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 22px;
        height: 22px;
        margin: 0 0 0 6px;
        border: 1px solid rgba(0,0,0,.1);
        border-radius: 999px;
        background: #fff;
        color: #555;
        box-shadow: 0 1px 3px rgba(0,0,0,.08);
        cursor: pointer;
        vertical-align: middle;
        touch-action: manipulation;
      }
      .pe-manual-translate-btn:hover { color: #e60023; background: #fff5f7; }
      .pe-manual-translate-btn:disabled { opacity: .58; cursor: wait; }
      .pe-manual-translate-mount {
        display: inline-flex;
        align-items: center;
        vertical-align: middle;
      }

      #pe-bd-menu {
        background: #fff;
        border-radius: 12px;
        box-shadow: 0 4px 24px rgba(0,0,0,.15), 0 1px 4px rgba(0,0,0,.07);
        border: 1px solid rgba(0,0,0,.07);
        overflow: hidden;
        min-width: 192px;
        animation: pe-bd-pop .15s ease-out;
      }
      @keyframes pe-bd-pop {
        from { opacity:0; transform: scale(.9) translateY(6px); }
        to   { opacity:1; transform: scale(1) translateY(0); }
      }
      #pe-bd-status {
        padding: 7px 14px;
        font-size: 11px;
        color: #555;
        background: #f8f8f8;
        border-bottom: 1px solid #eee;
        white-space: nowrap;
      }
      .pe-bd-opt {
        display: flex; align-items: center; gap: 10px;
        padding: 11px 16px;
        font-size: 13px; font-weight: 600; color: #111;
        background: none; border: none; width: 100%;
        cursor: pointer; text-align: left;
        transition: background .12s;
      }
      .pe-bd-opt:hover { background: #f5f5f5; }
      .pe-bd-opt:disabled { color: #aaa; cursor: not-allowed; background: none; }
      .pe-bd-opt + .pe-bd-opt { border-top: 1px solid #f0f0f0; }
      /* The display:flex above is an author rule, so it beats the browser's
         built-in [hidden] { display: none } and makes el.hidden = true a no-op.
         Restore it explicitly, otherwise "Download New" stays clickable while
         Track Downloaded Pins is off and quietly downloads the whole board. */
      .pe-bd-opt[hidden] { display: none !important; }

      /* ──────── Image right-click context menu ──────── */
      #pe-ctx-menu {
        position: fixed;
        background: #fff;
        border-radius: 10px;
        box-shadow: 0 4px 28px rgba(0,0,0,.18), 0 1px 6px rgba(0,0,0,.1);
        border: 1px solid rgba(0,0,0,.09);
        z-index: 2147483647;
        min-width: 220px;
        overflow: hidden;
        padding: 4px 0;
        animation: pe-bd-pop .12s ease-out;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        user-select: none;
      }
      .pe-ctx-item {
        display: flex; align-items: center; gap: 10px;
        padding: 8px 14px;
        font-size: 13px; font-weight: 500; color: #111;
        background: none; border: none; width: 100%;
        cursor: pointer; text-align: left;
        transition: background .1s;
      }
      .pe-ctx-item:hover { background: #f5f5f5; }
      .pe-ctx-item + .pe-ctx-item { border-top: 1px solid #f0f0f0; }
      .pe-ctx-item svg { flex-shrink: 0; color: #555; }

      /* ──────── Mobile / Touch support ──────── */
      /* Remove 300ms tap delay on all interactive elements */
      #pe-settings-btn, #pe-bd-btn, #pe-reload-btn,
      .pe-ctx-item, .pe-row, .pe-bd-opt, .pe-group-header, .pe-switch {
        touch-action: manipulation;
      }

      /* Board downloader menu: same treatment */
      #pe-bd-menu {
        max-height: calc(100dvh - 130px);
        overflow-y: auto;
        overscroll-behavior: contain;
        -webkit-overflow-scrolling: touch;
        max-width: calc(100vw - 12px);
      }

      /* ──────── Touch / mobile overrides ──────── */
      @media (pointer: coarse) {
        /* Slightly smaller FABs on touch so they don't obscure pins */
        #pe-settings-btn { width: 32px !important; height: 32px !important; }
        #pe-bd-btn        { width: 32px !important; height: 32px !important; }
        /* Adjust board fab bottom: 32px (mobile settings btn) + 6px + 10px gap = 48px */
        #pe-bd-fab        { bottom: 48px !important; }

        /* ── Compact settings panel on mobile ── */
        /* Cap height to ~62% of screen and use a narrower width */
        #pe-settings-panel {
          max-height: min(62dvh, 420px);
          min-width: 220px;
          max-width: calc(100vw - 14px);
          border-radius: 12px;
        }
        #pe-group-hide-body { max-height: min(34dvh, 260px); }
        /* Smaller title bar */
        #pe-settings-title {
          font-size: 13px;
          padding: 8px 12px 7px;
        }
        #pe-settings-by { font-size: 10px; }

        /* Compact rows — still large enough to tap, but not 48px tall */
        .pe-row {
          padding: 6px 12px;
          min-height: 38px;
          gap: 10px;
        }
        .pe-group-header {
          padding: 6px 12px;
          min-height: 38px;
          gap: 10px;
        }
        .pe-sub-row {
          min-height: 36px;
          padding-left: 12px !important;
        }

        /* Smaller text inside the settings panel */
        .pe-name  { font-size: 12px; }
        .pe-desc  { font-size: 10px; }

        /* Slightly smaller toggle switch */
        .pe-switch { width: 30px; height: 17px; }
        .pe-knob::before { width: 11px; height: 11px; left: 3px; bottom: 3px; }
        .pe-switch input:checked ~ .pe-knob::before { transform: translateX(13px); }

        /* Compact reload notice */
        #pe-notice { padding: 5px 12px; font-size: 11px; }
        #pe-reload-btn { font-size: 10px; padding: 3px 8px; }

        /* Context menu + board downloader keep generous tap targets */
        .pe-ctx-item { padding: 13px 16px; min-height: 48px; }
        .pe-bd-opt   { min-height: 48px; padding: 13px 16px; }
      }

      /* Prevent panels exceeding viewport width on very narrow screens */
      /* Backup compact panel for narrow screens where pointer:coarse may not fire */
      @media (max-width: 600px) {
        #pe-settings-panel {
          max-height: min(62dvh, 420px);
          min-width: 220px;
          max-width: calc(100vw - 14px);
        }
        #pe-group-hide-body { max-height: min(34dvh, 260px); }
      }

      @media (max-width: 320px) {
        #pe-settings-panel { min-width: unset; width: calc(100vw - 12px); }
        #pe-ctx-menu       { min-width: unset; width: calc(100vw - 24px); }
      }

      /* ──────── Mobile performance: reduce GPU over-composition ──────── */
      @media (pointer: coarse) {
        /* Pinterest promotes every pin card to its own GPU compositing layer
           via will-change, which exhausts GPU memory and causes scroll jank.
           Resetting it lets the browser decide when a layer is actually needed. */
        [data-test-id="pinWrapper"] {
          will-change: auto !important;
        }
        /* Async image decoding keeps the main thread free while the user scrolls */
        [data-test-id="pinWrapper"] img {
          decoding: async;
        }
      }
    `;
    (document.head || document.documentElement).appendChild(s);
  }

  // ═══════════════════════════════════════════════════════════════════
  //  MODULE: DOWNLOADED-PIN DETECTION  (grey out / already-saved)
  // ═══════════════════════════════════════════════════════════════════
  // Surface the answer to: "where are the pins I already downloaded from
  // this board?" We read getBoardHistory() (the same storage the board
  // downloader uses when boardDownloadTrack is on) and reflect that state
  // visually on the board grid. Two opt-in modes:
  //
  //   greyOutDownloadedPins – outline the card and add a small "Downloaded"
  //                           badge (paint-only; no filter/opacity on the card).
  //   hideDownloadedPins    – fully collapse the card via the same grid-
  //                           friendly collapseEl() trick the declutter uses.
  //
  // Both modes silently no-op when boardDownloadTrack is OFF (no history to
  // look up). Both modes also leave the closeup-pin alone: if the user
  // opened /pin/<id>, that exact pin must stay visible — the content filter
  // already protects it for the same reason.

  let _downloadedPinListUnsub = null;
  const _downloadedPinListObservers = new Map();
  let _downloadedPinListCounter = 0;
  let _downloadedPinIds = new Set();
  let _downloadedPinIdsKey = '';

  function downloadedPinDetectionActive() {
    return !!get('boardDownloadTrack') &&
      (!!get('greyOutDownloadedPins') || !!get('hideDownloadedPins'));
  }

  function getDownloadedPinIdsForCurrentBoard() {
    const key = currentBoardKey();
    if (_downloadedPinIdsKey === key) return _downloadedPinIds;
    try {
      const hist = getBoardHistory();
      const arr = hist[key];
      _downloadedPinIds = new Set(Array.isArray(arr) ? arr.filter(Boolean).map(String) : []);
    } catch (_) {
      _downloadedPinIds = new Set();
    }
    _downloadedPinIdsKey = key;
    return _downloadedPinIds;
  }

  function restoreDownloadedPinTreatment(pin) {
    if (!pin) return;
    const snapshots = _collapseStylesByOwner.get('downloadedPins');
    const snapshot = snapshots?.get(pin);
    if (snapshot) {
      restoreCollapseStyle(pin, snapshot);
      snapshots.delete(pin);
      if (!snapshots.size) _collapseStylesByOwner.delete('downloadedPins');
    }
    const grid = pin.closest?.('div[role="list"]');
    const gridSnapshots = _collapseGridStylesByOwner.get('downloadedPins');
    if (grid && gridSnapshots?.has(grid)) {
      // Do not restore grid-auto-flow while any other feature still owns a
      // collapse in this grid. Declutter/shop/content filters may share the
      // same card grid and must keep dense packing enabled.
      const hasOtherActiveCollapse = [..._collapseStylesByOwner.entries()].some(([owner, snapshots]) =>
        [...snapshots.keys()].some(el => owner !== 'downloadedPins' && el?.isConnected && el.closest?.('div[role="list"]') === grid)
      );
      const hasOtherGridOwner = [..._collapseGridStylesByOwner.entries()].some(([owner, snapshots]) =>
        owner !== 'downloadedPins' && snapshots.has(grid)
      );
      if (hasOtherActiveCollapse || hasOtherGridOwner) {
        grid.style.setProperty('grid-auto-flow', 'dense', 'important');
        grid.dataset.peDense = '1';
      } else {
        const gridSnapshot = gridSnapshots.get(grid);
        if (gridSnapshot.value) grid.style.setProperty('grid-auto-flow', gridSnapshot.value, gridSnapshot.priority);
        else grid.style.removeProperty('grid-auto-flow');
        if (gridSnapshot.denseMarker) grid.dataset.peDense = '1';
        else delete grid.dataset.peDense;
        gridSnapshots.delete(grid);
      }
      if (!gridSnapshots.size) _collapseGridStylesByOwner.delete('downloadedPins');
    }
    reapplyActiveCollapseOwners(pin);
    pin.classList.remove('pe-downloaded-pin');
    delete pin.__peDownloadedDone;
    delete pin.__peDownloadedId;
  }

  function applyDownloadedPinTreatment(pin, pinId) {
    if (!pin || !pinId) return;
    const normalizedId = String(pinId);
    if (pin.__peDownloadedDone) {
      if (pin.__peDownloadedId === normalizedId) return;
      // Pinterest virtualizes the feed and reuses list-item nodes. Restore the
      // previous pin's treatment before applying the new pin's state.
      restoreDownloadedPinTreatment(pin);
    }
    // Never treat the closeup pin the user is currently viewing — they came
    // here on purpose. Mirrors closeup-view protection in contentFilter.
    if (/\/pin\/\d+/.test(location.pathname) && pin.closest?.(
      '[data-test-id="pin-closeup-image"], [data-test-id="closeup-body-image-container"],' +
      ' [data-test-id="visual-content-container"], [data-test-id="story-pin-closeup"],' +
      ' [data-test-id="closeup-image"], [data-test-id="pin-closeup"], #canonical-card'
    )) {
      return;
    }
    if (get('hideDownloadedPins')) {
      // Reuse collapseEl so the grid reflows cleanly. Don't double-collapse
      // if another filter already took the card out.
      if (pin.__peDecluttered || pin.__peShopHidden || pin.__peFilterHidden) {
        pin.__peDownloadedDone = true; return;
      }
      pin.__peDownloadedDone = true;
      pin.__peDownloadedId = normalizedId;
      collapseForOwner(pin, 'downloadedPins');
      return;
    }
    if (get('greyOutDownloadedPins')) {
      pin.classList.add('pe-downloaded-pin');
      pin.__peDownloadedDone = true;
      pin.__peDownloadedId = normalizedId;
    }
  }

  function reconcileDownloadedPin(pin, ids) {
    if (!pin) return 0;
    const id = getPinIdFromCard(pin);
    if (!id) {
      // During virtualization Pinterest can briefly remove the old link before
      // assigning the next pin. Restore first so a collapsed/marked card never
      // remains stuck while that transient state exists.
      if (pin.__peDownloadedDone) restoreDownloadedPinTreatment(pin);
      return 0;
    }
    if (ids.has(id)) {
      applyDownloadedPinTreatment(pin, id);
      return 1;
    }
    if (pin.__peDownloadedDone) {
      // Reconcile recycled cards whose href now points at a non-downloaded pin.
      restoreDownloadedPinTreatment(pin);
    }
    return 0;
  }

  function scanDownloadedPinsInScope(scope, ids) {
    if (!scope || !scope.querySelectorAll) return 0;
    const pins = scope.matches?.('div[role="listitem"]') ? [scope] :
      scope.querySelectorAll('div[role="listitem"]');
    let touched = 0;
    for (const pin of pins) touched += reconcileDownloadedPin(pin, ids);
    return touched;
  }

  function attachDownloadedPinListObserver(listEl) {
    for (const [oldList, oldObs] of _downloadedPinListObservers) {
      if (!oldList.isConnected) {
        try { oldObs.disconnect(); } catch (_) {}
        if (oldList.__peDownloadedObsName) unregisterObserver(oldList.__peDownloadedObsName);
        _downloadedPinListObservers.delete(oldList);
        if (oldList) delete oldList.__peDownloadedObsName;
      }
    }
    if (!listEl || _downloadedPinListObservers.has(listEl)) return;
    const ids = getDownloadedPinIdsForCurrentBoard();
    scanDownloadedPinsInScope(listEl, ids);
    const obs = new MutationObserver(records => {
      if (hasOnlyPowerMenuMutations(records)) return;
      const liveIds = getDownloadedPinIdsForCurrentBoard();
      records.forEach(r => {
        if (r.type === 'attributes') {
          const target = r.target;
          if (target?.tagName !== 'A') return;
          const pin = target.closest?.('div[role="listitem"]');
          if (pin) reconcileDownloadedPin(pin, liveIds);
          return;
        }
        (r.addedNodes || []).forEach(n => {
          if (n && n.nodeType === 1) scanDownloadedPinsInScope(n, liveIds);
        });
      });
    });
    obs.observe(listEl, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['href'],
    });
    const listName = 'downloadedPin-list-' + (++_downloadedPinListCounter);
    listEl.__peDownloadedObsName = listName;
    registerObserver(listName, obs, { target: listEl });
    _downloadedPinListObservers.set(listEl, obs);
  }

  function initDownloadedPinDetection() {
    if (!isBoardPage() || !downloadedPinDetectionActive()) return;
    scanDownloadedPinsInScope(document, getDownloadedPinIdsForCurrentBoard());
    if (_downloadedPinListUnsub) return;
    document.querySelectorAll('div[role="list"]').forEach(attachDownloadedPinListObserver);
    _downloadedPinListUnsub = onPinListsFound(lists => {
      lists.forEach(attachDownloadedPinListObserver);
    }, { name: 'downloadedPinDetection' });
    registerObserver('downloadedPinDetection', { disconnect: () => {} }, { target: document.documentElement });
  }

  function stopDownloadedPinDetection() {
    if (_downloadedPinListUnsub) { _downloadedPinListUnsub(); _downloadedPinListUnsub = null; }
    _downloadedPinListObservers.forEach((obs, listEl) => {
      try { obs.disconnect(); } catch (_) {}
      if (listEl && listEl.__peDownloadedObsName) unregisterObserver(listEl.__peDownloadedObsName);
      if (listEl) delete listEl.__peDownloadedObsName;
    });
    _downloadedPinListObservers.clear();
    unregisterObserver('downloadedPinDetection');
    // Restore any pins we treated. The DOM nodes may have been recycled by
    // Pinterest's virtual list, so clean up classes, badges, and collapse styles.
    restoreCollapseOwner('downloadedPins');
    document.querySelectorAll('div[role="listitem"]').forEach(el => {
      delete el.__peDownloadedDone;
      el.classList.remove('pe-downloaded-pin');
      delete el.__peDownloadedId;
    });
  }

  // ═══════════════════════════════════════════════════════════════════
  //  INIT – run on DOMContentLoaded (UI) while OQ/modal observers
  //         are already running from document-start.
  // ═══════════════════════════════════════════════════════════════════
  function safeInit(name, fn) {
    try {
      fn();
    } catch (err) {
      // Always warn, never debugLog: this fires once per feature at startup,
      // and routing it through the off-by-default debug flag is how a hard
      // ReferenceError in the board downloader shipped unnoticed in 2.0.0.
      try { console.warn('[Pinterest Power Menu] Feature startup failed:', name, err); } catch (_) {}
    }
  }

  function ensureSettingsPanel() {
    if (!document.body) return;
    if (!document.getElementById('pe-styles')) injectStyles();
    createSettingsPanel();
  }

  function onReady() {
    console.log('[Pinterest Power Menu] v' + SCRIPT_VERSION + ' loaded');
    safeInit('settingsPanel', ensureSettingsPanel);
    safeInit('updateNotesPopup', createUpdateNotesPopup);

    // Upgrade any images already in DOM
    safeInit('originalQuality', applyOriginalQualityToggle);
    safeInit('seenPins', loadOpenedPinIds);

    // GIF hover – pause any videos already in DOM, start delegation
    safeInit('gifHover', () => {
      document.querySelectorAll('video').forEach(pauseVidOnAdd);
      initGifHover();
    });

    // Apply hide-visit-site + nav-hide CSS classes
    safeInit('uiToggles', () => {
      applyVisitSiteToggle();
      applyNavToggles();
      initVisitSiteHider();
      initMessagesRemover();
      initShareOverride();
    });

    // Declutter
    safeInit('declutter', initDeclutter);

    // Remove videos
    safeInit('removeVideos', initRemoveVideos);

    // GIF auto-play
    safeInit('gifAutoPlay', () => { if (get('gifAutoPlay')) initGifAutoPlay(); });


    // Track user's mute state so "Watch again" doesn't strip audio
    safeInit('videoMuteState', trackCloseupVideoMuteState);

    // Optional: loop closeup videos instead of showing "Watch again"
    safeInit('infiniteLoopVideo', () => { if (get('infiniteLoopVideo')) initInfiniteLoopVideo(); });
    applyInfiniteLoopVideoToggle();

    // Image right-click context menu
    safeInit('contextMenu', initImageContextMenu);

    // Download fixer event listener
    safeInit('downloadFixer', initDownloadFixer);

    // Board downloader button
    safeInit('boardDownloader', ensureBoardDownloaderUI);
    scheduleBoardDownloaderFallback();

    // Closeup action-bar buttons use separate desktop and mobile row resolvers.
    safeInit('closeupDownload', initCloseupImageDownloadButton);
    safeInit('reverseImageSearchButton', initReverseImageSearchButton);
    safeInit('pinCardQuickDownload', initDesktopPinCardQuickDownloadButton);
    safeInit('nativeMenuHideItem', initNativeMenuHideItem);

    // Custom nav logo
    if (!IS_MOBILE) safeInit('customPinterestLogo', initCustomPinterestLogo);

    // Per-button custom images (desktop only) and custom background theme
    if (!IS_MOBILE) safeInit('customNavImages', initCustomNavImages);
    safeInit('customTheme', () => { migrateThemeSettings(); applyCustomTheme(); applyMediaBrightness(); });

    // Hide shop posts
    safeInit('hideShopPosts', initHideShopPosts);

    // Content filter (AI pins + title keyword blocklist)
    safeInit('contentFilter', initContentFilter);
    safeInit('searchLessAi', initSearchLessAi);

    // Already-downloaded pin detection (grey-out or hide)
    safeInit('downloadedPinDetection', () => { if (downloadedPinDetectionActive()) initDownloadedPinDetection(); });

    // Hide comments
    safeInit('hideComments', initHideComments);

    // Comment keyword blocker
    safeInit('commentBlocker', refreshCommentBlocker);

    // Visible text translation
    safeInit('autoTranslate', initAutoTranslate);
    safeInit('manualTranslateButtons', initManualTranslateButtons);

    // Scroll preservation (restores position on browser back)
    safeInit('scrollPreservation', initScrollPreservation);

    // Mobile: pre-load lazy images and fix GIF loading
    safeInit('mobileLazyFix', initMobileLazyFix);

    setTimeout(() => safeInit('settingsPanelRetry', ensureSettingsPanel), 1000);

    // Ensure pending statistics are persisted before the page unloads.
    safeInit('statsFlushListeners', () => {
      window.addEventListener('pagehide', flushPendingStats);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushPendingStats();
      });
    });

    // Development aid: warn if brittle selectors no longer match Pinterest markup.
    // Skipped on mobile to avoid a slow querySelectorAll pass on every load.
    safeInit('selectorHealthCheck', () => {
      if (IS_MOBILE) return;
      setTimeout(checkSelectorHealth, 5000);
    });
  }

  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', onReady);
  else
    onReady();

  // ═══════════════════════════════════════════════════════════════════
  //  SPA NAVIGATION WATCHER
  //  Pinterest never does a real page reload when you navigate.
  //  Intercept history.pushState / replaceState and popstate so we
  //  can show/hide the board FAB whenever the URL changes.
  // ═══════════════════════════════════════════════════════════════════
  (function () {
    let _lastPath = location.pathname;
    let _navigationGeneration = 0;
    const _navigationTimers = new Set();

    function cancelNavigationTimers() {
      _navigationTimers.forEach(timer => clearTimeout(timer));
      _navigationTimers.clear();
    }

    function scheduleNavigationTask(fn, delay, generation) {
      let timer = null;
      timer = setTimeout(() => {
        _navigationTimers.delete(timer);
        if (generation !== _navigationGeneration) return;
        fn();
      }, delay);
      _navigationTimers.add(timer);
    }

    function reinitPageModules() {
      // CSS classes on body/html
      applyVisitSiteToggle();
      applyNavToggles();
      initMessagesRemover();
      initVisitSiteHider();

      // Observer-driven modules
      initDeclutter();
      initRemoveVideos();
      if (get('gifAutoPlay')) initGifAutoPlay();
      if (get('infiniteLoopVideo')) initInfiniteLoopVideo();
      applyInfiniteLoopVideoToggle();
      initHideShopPosts();
      initContentFilter();
      if (downloadedPinDetectionActive()) initDownloadedPinDetection();
      else stopDownloadedPinDetection();
      initHideComments();
      refreshCommentBlocker();
      initAutoTranslate();
      initManualTranslateButtons();
      initDesktopPinCardQuickDownloadButton();
      initNativeMenuHideItem();
      if (!IS_MOBILE) initCustomPinterestLogo();
      if (!IS_MOBILE) initCustomNavImages();
      applyCustomTheme();
      applyMediaBrightness();

      // UI elements that are recreated per page
      removeBoardDownloaderUI();
      ensureBoardDownloaderUI();
      removeCloseupImageDownloadButton();
      removeReverseImageSearchButton();
      if (IS_MOBILE) {
        scheduleMobileCloseupActionButtonsRefresh();
      } else if (supportsCloseupActionBarEnhancements()) {
        createCloseupImageDownloadButton();
        if (get('reverseImageSearchButton')) createReverseImageSearchButton();
      }

      if (hasAnyAutoTranslateEnabled()) scanAutoTranslateCandidates(document);
      if (get('showManualTranslateButtons')) scanManualTranslateCandidates(document);

      // Already-downloaded pin detection runs only on board pages, but the
      // board itself changes as the user navigates, so re-evaluate here.
      if (downloadedPinDetectionActive() && isBoardPage()) initDownloadedPinDetection();
      else stopDownloadedPinDetection();
    }

    function onNavigate() {
      const newPath = location.pathname;
      if (newPath === _lastPath) return;
      _lastPath = newPath;
      if (get('stopGridVideoAutoplay')) syncGridVideoAutoplayKey();
      cancelNavigationTimers();
      const navigationGeneration = ++_navigationGeneration;

      // Clear stale intercepted video URLs from the previous pin so they
      // can't be picked up by the row Download button on the new pin page
      _interceptedVideoUrls.length = 0;
      _interceptedVideoUrlsByHash.clear();

      // Disconnect per-route observers before React tears down the old page.
      // Persistent observers (original quality, shared bus, SPA watcher) stay alive.
      disconnectAllOnNavigation();

      // Give Pinterest's React a moment to render the new page.
      scheduleNavigationTask(() => {
        protectCurrentCloseupPinId();
        reinitPageModules();
      }, 600, navigationGeneration);

      // Further attempts with increasing delays — mobile video src can arrive late.
      [1800, 3500].forEach(ms => scheduleNavigationTask(() => {
        ensureBoardDownloaderUI();
        if (IS_MOBILE) {
          scheduleMobileCloseupActionButtonsRefresh();
        } else {
          if (supportsCloseupActionBarEnhancements() && !document.getElementById('pe-closeup-image-dl-slot'))
            createCloseupImageDownloadButton();
          if (supportsCloseupActionBarEnhancements() && !document.getElementById('pe-reverse-image-search-slot') && get('reverseImageSearchButton'))
            createReverseImageSearchButton();
        }
        if (hasAnyAutoTranslateEnabled()) scanAutoTranslateCandidates(document);
        if (get('showManualTranslateButtons')) scanManualTranslateCandidates(document);
      }, ms, navigationGeneration));
    }

    // Wrap history methods
    const _push    = history.pushState.bind(history);
    const _replace = history.replaceState.bind(history);
    history.pushState    = function (...a) { _push(...a);    onNavigate(); };
    history.replaceState = function (...a) { _replace(...a); onNavigate(); };
    window.addEventListener('popstate', onNavigate);

    // Also watch for the board header / video element appearing in the DOM (handles cases
    // where the URL change fires before React has rendered the new page content)
    const spaWatchTick = debounce(() => {
      ensureBoardDownloaderUI();
      if (IS_MOBILE) {
        if (getMobileCloseupActionItems()) scheduleMobileCloseupActionButtonsRefresh();
      } else {
        if (supportsCloseupActionBarEnhancements() && !document.getElementById('pe-closeup-image-dl-slot'))
          createCloseupImageDownloadButton();
        if (supportsCloseupActionBarEnhancements() && !document.getElementById('pe-reverse-image-search-slot') && get('reverseImageSearchButton'))
          createReverseImageSearchButton();
      }
      if (hasAnyAutoTranslateEnabled() && _autoTranslateRescan) _autoTranslateRescan();
      if (get('showManualTranslateButtons') && _manualTranslateRescan) _manualTranslateRescan();
    }, 150);
    const _spaWatcher = new MutationObserver(records => {
      if (hasOnlyPowerMenuMutations(records)) return;
      spaWatchTick();
    });
    _spaWatcher.observe(document.documentElement, { childList: true, subtree: true });
    registerObserver('spaWatcher', _spaWatcher, { target: document.documentElement, persistent: true });
  })();

});
