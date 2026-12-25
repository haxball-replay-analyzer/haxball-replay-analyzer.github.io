/* eslint-disable no-useless-concat */
/* eslint-disable no-extend-native */
/* eslint-disable no-self-compare */
/* eslint-disable no-cond-assign */
/* eslint-disable no-use-before-define */
/* eslint-disable no-mixed-operators */
/* eslint-disable default-case */
/* eslint-disable no-loop-func */
/* eslint-disable new-parens */
/* eslint-disable no-sequences */
/* eslint-disable no-array-constructor */
/* eslint-disable no-redeclare */
/* eslint-disable eqeqeq */
/* eslint-disable no-unused-vars */
/* eslint-disable no-undef */
/* eslint-disable no-unused-expressions */

import './vendor/pako-jszip.min.js'; // tylko JSZip (window.JSZip) dla UI; pako niżej z npm
import pako from 'pako';
import { analyzeInWorker, cancelAnalysis } from './analysis/client.js';
import {
  TimingTower, buildTrackLine, createGapHold, createRaceHistory, createReplayScan, findRoomPlayer, isRaceResult,
  matchPlayerNick, projectCar, referenceLap, towerRows, towerSession, uniqueNicks
} from './player/TimingTower.js';
import { restoreSnapshot } from '@hbra/replay-core';
import { drawPreview, frameIndexAt, framePreviewSupported } from './player/framePreview.js';
import { runShortcut, shortcutAction } from './player/shortcuts.js';
import { openTrimDialog } from './recorder/TrimDialog.js';
import { trackFeature } from './urlParams.js';
import {
  clearLiveRatingData,
  drawPlayerLiveRating,
  getLiveRatingData,
  lookupPlayerLiveState,
  parseLiveRatingPayload,
  setLiveRatingData
} from './ratings/liveOverlay.js';
// klasy klienta HaxBall wydzielone do rdzenia (nazwy po minifikacji)
import {
  Ab, Bb, C, Cb, D, F, Ga, H, Ia, J, Jb, K, Kb, La, Ma, Na, Oa, Pa, Qa, S, U, Ua, V, Y,
  addRoomListener, da, ea, ec, fa, h, ia, ka, kc, la, m, ma, na, oa, p, pa, q, qa, r, ra,
  removeRoomListener, sa, ta, vb, w, y
} from '@hbra/replay-core/haxball';

// Wywołania zwrotne do aplikacji (Redux, serwer, komunikaty). Ustawia je Home.js przez
// configureReplayer(); dawniej game2.js importował puste funkcje z Home.js i Modal.js,
// które tamte nadpisywały (import cykliczny, TD-005).
var replayerHooks = {
  onClearStats: function () { },
  onStats: function (matches, race) { }, // race: wynik kolektora wyścigu (podsumowanie idzie w setStats)
  onRaceStats: function (race) { },
  onPlayerList: function (playerList) { },
  onPlayerPos: function (playerPos) { },
  onProgress: function (fraction) { }, // postęp analizy 0..1 (ekran „Analyzing...”)
  onShowStats: function (element, info) { }, // info.played: czy od otwarcia odtwarzacza ktoś kliknął „play” (B-43)
  onPlayerOpened: function () { }, // odtwarzacz z nową powtórką jest na ekranie (B-43)
  onFirstPlay: function () { }, // pierwsze „play” w tej powtórce (B-66)
  onReplayError: function (reason) { }, // powtórka się nie otworzyła: 'bad_version', 'too_long', 'download_failed', 'analysis_failed'
  onUpload: function (bytes, name, lastModified) { },
  onMessage: function (message, color, seconds) { },
  onLeave: function () { },
  // B-03, B-04 (umowa U1): raz po wczytaniu powtórki, gdy odtwarzacz jest gotowy;
  // info = { totalTicks, players: [nick…], matches: [{ startTick, endTick }] }
  onReplayReady: function (info) { }
};

export function configureReplayer(hooks) {
  Object.assign(replayerHooks, hooks);
}

// Data wprowadzenia nowego UI w kliencie HaxBall ("UI Update", 2023-04-24).
// Powtórki sprzed tej daty otwierają się domyślnie w stylu klasycznym, nowsze (i bez daty) w nowoczesnym.
var REPLAY_MODERN_UI_CUTOFF = Date.UTC(2023, 3, 24);
var currentReplayMeta = null;
var currentReplayAutoStyle = 'modern';
var currentReplayTimestamp = null;
var currentReplayVersion = null;
var activeChatDragCleanup = null;
var playedSinceOpen = false; // czy od otwarcia odtwarzacza ktoś puścił powtórkę (pomiar B-43)
var liveRatingDevOverride = null; // null | { enabled: boolean, mode: 'audit' | 'live' }
var liveRatingFetchSeq = 0;
var liveRatingHudEl = null;

function activeLiveRatingEnabled() {
  if (null != liveRatingDevOverride) return !!liveRatingDevOverride.enabled;
  return null != n.A && null != n.A.showLiveRating ? !!n.A.showLiveRating.L() : !1;
}

function activeLiveRatingMode() {
  if (null != liveRatingDevOverride) return liveRatingDevOverride.mode;
  return null != n.A && null != n.A.liveRatingMode && 'audit' === n.A.liveRatingMode.L() ? 'audit' : 'live';
}

function syncLiveRatingHud() {
  var data = getLiveRatingData();
  if (!data) {
    if (liveRatingHudEl) liveRatingHudEl.style.display = 'none';
    return;
  }
  if (!liveRatingHudEl) {
    var box = window.document.createElement('div');
    box.id = 'live-rating-hud';
    box.style.cssText = 'position:fixed;top:10px;right:12px;z-index:20;display:flex;align-items:center;gap:6px;padding:4px 8px;border-radius:6px;background:rgba(15,23,42,0.82);border:1px solid rgba(255,255,255,0.2);color:#f8fafc;font:600 11px sans-serif;user-select:none;';
    var toggleBtn = window.document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.dataset.role = 'toggle';
    toggleBtn.style.cssText = 'cursor:pointer;padding:2px 6px;border-radius:4px;border:1px solid rgba(255,255,255,0.25);background:#1e293b;color:#f8fafc;font:700 11px sans-serif;';
    toggleBtn.onclick = function () {
      var curEn = activeLiveRatingEnabled();
      var curMode = activeLiveRatingMode();
      liveRatingDevOverride = { enabled: !curEn, mode: curMode };
      syncLiveRatingHud();
    };
    var modeBtn = window.document.createElement('button');
    modeBtn.type = 'button';
    modeBtn.dataset.role = 'mode';
    modeBtn.style.cssText = 'cursor:pointer;padding:2px 6px;border-radius:4px;border:1px solid rgba(255,255,255,0.25);background:#1e293b;color:#cbd5e1;font:600 11px sans-serif;';
    modeBtn.onclick = function () {
      var curEn = activeLiveRatingEnabled();
      var curMode = activeLiveRatingMode();
      liveRatingDevOverride = { enabled: curEn, mode: 'audit' === curMode ? 'live' : 'audit' };
      syncLiveRatingHud();
    };
    box.appendChild(toggleBtn);
    box.appendChild(modeBtn);
    window.document.body.appendChild(box);
    liveRatingHudEl = box;
  }
  var on = activeLiveRatingEnabled();
  var mode = activeLiveRatingMode();
  var tBtn = liveRatingHudEl.querySelector('[data-role="toggle"]');
  var mBtn = liveRatingHudEl.querySelector('[data-role="mode"]');
  tBtn.textContent = on ? 'Live Rating: ON' : 'Live Rating: OFF';
  tBtn.style.color = on ? '#4ade80' : '#94a3b8';
  mBtn.textContent = 'audit' === mode ? 'Mode: Audit' : 'Mode: Live';
  liveRatingHudEl.style.display = 'flex';
}

function resetLiveRatingState() {
  ++liveRatingFetchSeq;
  liveRatingDevOverride = null;
  clearLiveRatingData();
  syncLiveRatingHud();
}

function tryAutoLoadDevLiveRating(meta) {
  if (!import.meta.env || !import.meta.env.DEV) return;
  var name = meta && 'string' === typeof meta.name ? meta.name.trim() : '';
  if (!name || !name.toLowerCase().endsWith('.hbr2')) return;
  var seq = ++liveRatingFetchSeq;
  window.fetch('/__audit_live_rating__?name=' + encodeURIComponent(name))
    .then(function (res) { return res.ok ? res.json() : null; })
    .then(function (json) {
      if (seq !== liveRatingFetchSeq || !json) return;
      var parsed = parseLiveRatingPayload(json);
      if (!parsed) return;
      setLiveRatingData(parsed);
      liveRatingDevOverride = { enabled: !0, mode: 'audit' };
      syncLiveRatingHud();
    })
    .catch(function () { /* no sidecar available */ });
}

function clampChatHeight(a) {
  return a != a ? 160 : 66 > a ? 66 : 400 < a ? 400 : a;
}

function buildValidatedUtcDate(y, m, d) {
  if (1 > m || 12 < m || 1 > d || 31 < d) return null;
  var ts = Date.UTC(y, m - 1, d);
  var check = new Date(ts);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return ts;
}

function parseReplayDateFromName(name) {
  if ('string' !== typeof name || '' === name) return null;
  // YYYY-MM-DD / YYYY.MM.DD / YYYY_MM_DD (także jednocyfrowy miesiąc/dzień)
  var ymd = /(?:^|[^\d])((?:19|20)\d{2})[-._](\d{1,2})[-._](\d{1,2})(?:[^\d]|$)/.exec(name);
  if (ymd) {
    var tsYmd = buildValidatedUtcDate(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
    if (null != tsYmd) return tsYmd;
  }
  // DD.MM.YYYY / DD-MM-YYYY / DD_MM_YYYY
  var dmy = /(?:^|[^\d])(\d{1,2})[-._](\d{1,2})[-._]((?:19|20)\d{2})(?:[^\d]|$)/.exec(name);
  if (dmy) {
    var tsDmy = buildValidatedUtcDate(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]));
    if (null != tsDmy) return tsDmy;
  }
  return null;
}

function formatUtcDateShort(ts) {
  if (null == ts || !isFinite(ts)) return null;
  var d = new Date(ts);
  var y = d.getUTCFullYear();
  var m = d.getUTCMonth() + 1;
  var day = d.getUTCDate();
  return y + '-' + (10 > m ? '0' + m : '' + m) + '-' + (10 > day ? '0' + day : '' + day);
}

function autoUiStyleOptionLabel() {
  var styleName = 'classic' === currentReplayAutoStyle ? 'Classic' : 'Modern';
  var dateStr = formatUtcDateShort(currentReplayTimestamp);
  var suffix = dateStr ? dateStr : (null != currentReplayVersion && 3 > currentReplayVersion ? 'v' + currentReplayVersion : 'no date');
  return 'Auto (' + styleName + ' · ' + suffix + ')';
}

function extractFilenameFromContentDisposition(header) {
  if ('string' !== typeof header || '' === header) return null;
  var star = /filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\r\n]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"(.*)"$/, '$1'));
    } catch (e) {
      return star[1].trim();
    }
  }
  var plain = /filename\s*=\s*"?([^";\r\n]+)"?/i.exec(header);
  return plain ? plain[1].trim() : null;
}

function parseReplayTimestamp(value) {
  if (null == value || '' === value) return null;
  if ('number' === typeof value) return isFinite(value) && 0 < value ? value : null;
  if (value instanceof Date) {
    var t = value.getTime();
    return isFinite(t) && 0 < t ? t : null;
  }
  if ('string' === typeof value) {
    var trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      var num = Number(trimmed);
      return isFinite(num) && 0 < num ? num : null;
    }
    var parsed = Date.parse(trimmed);
    return isFinite(parsed) && 0 < parsed ? parsed : null;
  }
  return null;
}

function resolveReplayTimestamp(meta) {
  if (null == meta) return null;
  var fromName = parseReplayDateFromName(meta.name);
  if (null != fromName) return fromName;
  var cdName = extractFilenameFromContentDisposition(meta.httpContentDisposition);
  var fromCd = parseReplayDateFromName(cdName);
  if (null != fromCd) return fromCd;
  var fromServerMod = parseReplayTimestamp(meta.serverLastModified);
  if (null != fromServerMod) return fromServerMod;
  var fromServerSent = parseReplayTimestamp(meta.serverSentDate);
  if (null != fromServerSent) return fromServerSent;
  var fromHttpMod = parseReplayTimestamp(meta.httpLastModified);
  if (null != fromHttpMod) return fromHttpMod;
  return parseReplayTimestamp(meta.lastModified);
}

function setCurrentReplayMeta(meta) {
  currentReplayMeta = meta || null;
  currentReplayVersion = null;
  var ts = resolveReplayTimestamp(currentReplayMeta);
  currentReplayTimestamp = ts;
  currentReplayAutoStyle = (null != ts && ts < REPLAY_MODERN_UI_CUTOFF) ? 'classic' : 'modern';
  tryAutoLoadDevLiveRating(currentReplayMeta);
}

function isModernUiActive() {
  var pref = null != n.A && null != n.A.uiStyle ? n.A.uiStyle.L() : 'auto';
  if ('modern' === pref) return !0;
  if ('classic' === pref) return !1;
  return 'modern' === currentReplayAutoStyle;
}

function registerChatDragCleanup(fn) {
  activeChatDragCleanup = fn;
}

function cleanupActiveChatDrag() {
  if (null != activeChatDragCleanup) {
    var fn = activeChatDragCleanup;
    activeChatDragCleanup = null;
    fn();
  }
}

var loadSeq = 0; // plik czytany w chwili zamknięcia powtórki nie idzie już do analizy

function newReplay() {
  cameraPoint = null;
  followNick = null;
  stopReplayScan();
  closeClipDialog();
  resetLiveRatingState();
  replayerHooks.onClearStats();
}

function bringReplayer() {
  document.querySelectorAll('.top-section, .bottom-section, .replay-controls-view').forEach(function (el) { el.style.left = '0px' });
  document.querySelectorAll('.game-view > .buttons').forEach(function (el) {
    el.style.pointerEvents = 'auto';
    el.style.opacity = 1;
  });
}

function leaveReplayer() {
  var open = activeReplayer;
  loadSeq++;
  gameResources.pending = null;
  // posprzątaj aktywne przeciąganie czatu (gdy wyjście następuje w trakcie drag) i zresetuj metadane stylu
  cleanupActiveChatDrag();
  resetLiveRatingState();
  currentReplayMeta = null;
  currentReplayTimestamp = null;
  currentReplayAutoStyle = 'modern';
  removePopups();
  // bez paska do startu następnej analizy (inaczej ekran wjeżdża z „100%” poprzedniej, TD-041)
  replayerHooks.onProgress(null);
  replayerHooks.onLeave();
  cancelAnalysis();
  lastAnalysis = null;
  players = [];
  // id gracza z poprzedniej powtórki to w nowej zwykle inny człowiek albo nikt (TD-036)
  activeReplayer = null;
  playerToFollow = 0;
  followNick = null;
  stopReplayScan();
  removeTimingTower();
  closeClipDialog();
  currentReplayBytes = null;
  cameraPoint = null;
  followView.room = null;
  followView.toWorld = null;
  playSounds = false;
  document.querySelectorAll('.simple-dialog-view').forEach(function (el) { el.style.left = '150%' });
  // odtwarzacz znika od razu; stronę główną pokazuje Home.js (onLeave)
  if (null != open) A.i(open.je.de);
}

// Home.js: zamknięcie powtórki bez przycisku „Leave” („Wstecz” w przeglądarce, wczytanie następnej).
export function closeReplay() {
  leaveReplayer();
}

// Home.js: strona z menu zakrywa odtwarzacz, więc powtórka nie gra pod spodem.
export function pauseReplay() {
  if (null != activeReplayer && !isRecorderBusy() && activeReplayer.je.isPlaying()) activeReplayer.je.togglePlayback();
}

// Okno ustawień wyrasta z przycisku i tam się chowa. Style mają zawsze stan końcowy, ruch robi element.animate().
var SETTINGS_MS = 300;
var settingsAnimations = [];

function settingsButtonBox() {
  var button = document.getElementById('settings_button');
  var rect = button ? button.getBoundingClientRect() : { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 40, height: 30 };
  return { left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px' };
}

function cancelSettingsAnimations() {
  settingsAnimations.forEach(function (a) { a.cancel() });
  settingsAnimations = [];
}

function animateSettings(view, popups, from, to, onDone) {
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var timing = { duration: reduce ? 0 : SETTINGS_MS, easing: 'ease-in-out' };
  cancelSettingsAnimations();
  Object.assign(view.style, to.view);
  popups.style.opacity = to.opacity;
  settingsAnimations = [
    view.animate([from.view, to.view], timing),
    popups.animate([{ opacity: from.opacity }, { opacity: to.opacity }], timing)
  ];
  if (onDone) settingsAnimations[0].onfinish = onDone;
}

function bringSettings() {
  var view = document.querySelector('.settings-view'), popups = document.getElementById('popups');
  popups.onclick = function (e) {
    if (e.target === popups) leaveSettings();
  };

  var targetW = Math.min(Math.max(Math.round(window.innerWidth * 0.32), 380), Math.min(460, window.innerWidth - 32));
  var targetH = Math.min(Math.max(Math.round(window.innerHeight * 0.65), 380), Math.min(520, window.innerHeight - 60));
  var target = {
    left: Math.round((window.innerWidth - targetW) / 2) + 'px',
    top: Math.round((window.innerHeight - targetH) / 2) + 'px',
    width: targetW + 'px',
    height: targetH + 'px',
    opacity: 1
  };

  Object.assign(view.style, { position: 'fixed', maxHeight: 'calc(100vh - 60px)', visibility: 'visible' });
  animateSettings(view, popups,
    { view: Object.assign(settingsButtonBox(), { opacity: 0.3 }), opacity: 0 },
    { view: target, opacity: 1 });
}

function leaveSettings() {
  var view = document.querySelector('.settings-view'), popups = document.getElementById('popups');
  // od bieżącego miejsca, także gdy okno jeszcze się otwiera
  var now = window.getComputedStyle(view);
  animateSettings(view, popups,
    { view: { left: now.left, top: now.top, width: now.width, height: now.height }, opacity: window.getComputedStyle(popups).opacity },
    { view: settingsButtonBox(), opacity: 0 },
    removePopups);
}

function removePopups() {
  cancelSettingsAnimations();
  document.querySelectorAll('.settings-view').forEach(function (el) { el.style.visibility = 'hidden' });
  var popups = document.getElementById('popups');
  if (popups) popups.style.display = 'none';
  ja.kq = null;
}

!function (e, n, t) {
  function r(e, n) {
    return typeof e === n
  }
  function o() {
    var e,
      n,
      t,
      o,
      i,
      a,
      s;
    for (var l in C) if (C.hasOwnProperty(l)) {
      if (e = [
      ], n = C[l], n.name && (e.push(n.name.toLowerCase()), n.options && n.options.aliases && n.options.aliases.length)) for (t = 0; t < n.options.aliases.length; t++) e.push(n.options.aliases[t].toLowerCase());
      for (o = r(n.fn, 'function') ? n.fn() : n.fn, i = 0; i < e.length; i++) a = e[i],
        s = a.split('.'),
        1 === s.length ? Modernizr[s[0]] = o : (!Modernizr[s[0]] || Modernizr[s[0]] instanceof Boolean || (Modernizr[s[0]] = new Boolean(Modernizr[s[0]])), Modernizr[s[0]][s[1]] = o),
        h.push((o ? '' : 'no-') + s.join('-'))
    }
  }
  function i(e) {
    var n = _.className,
      t = Modernizr._config.classPrefix || '';
    if (P && (n = n.baseVal), Modernizr._config.enableJSClass) {
      var r = new RegExp('(^|\\s)' + t + 'no-js(\\s|$)');
      n = n.replace(r, '$1' + t + 'js$2')
    }
    Modernizr._config.enableClasses && (n += ' ' + t + e.join(' ' + t), P ? _.className.baseVal = n : _.className = n)
  }
  function a() {
    return 'function' != typeof n.createElement ? n.createElement(arguments[0]) : P ? n.createElementNS.call(n, 'http://www.w3.org/2000/svg', arguments[0]) : n.createElement.apply(n, arguments)
  }
  function s(e) {
    return e.replace(/([a-z])-([a-z])/g, function (e, n, t) {
      return n + t.toUpperCase()
    }).replace(/^-/, '')
  }
  function l(e, n) {
    return !!~('' + e).indexOf(n)
  }
  function f(e, n) {
    return function () {
      return e.apply(n, arguments)
    }
  }
  function u(e, n, t) {
    var o;
    for (var i in e) if (e[i] in n) return t === !1 ? e[i] : (o = n[e[i]], r(o, 'function') ? f(o, t || n) : o);
    return !1
  }
  function c(e) {
    return e.replace(/([A-Z])/g, function (e, n) {
      return '-' + n.toLowerCase()
    }).replace(/^ms-/, '-ms-')
  }
  function d(n, t, r) {
    var o;
    if ('getComputedStyle' in e) {
      o = getComputedStyle.call(e, n, t);
      var i = e.console;
      if (null !== o) r && (o = o.getPropertyValue(r));
      else if (i) {
        var a = i.error ? 'error' : 'log';
        i[a].call(i, 'getComputedStyle returning null, its possible modernizr test results are inaccurate')
      }
    } else o = !t && n.currentStyle && n.currentStyle[r];
    return o
  }
  function p() {
    var e = n.body;
    return e || (e = a(P ? 'svg' : 'body'), e.fake = !0),
      e
  }
  function m(e, t, r, o) {
    var i,
      s,
      l,
      f,
      u = 'modernizr',
      c = a('div'),
      d = p();
    if (parseInt(r, 10)) for (; r--;) l = a('div'),
      l.id = o ? o[r] : u + (r + 1),
      c.appendChild(l);
    return i = a('style'),
      i.type = 'text/css',
      i.id = 's' + u,
      (d.fake ? d : c).appendChild(i),
      d.appendChild(c),
      i.styleSheet ? i.styleSheet.cssText = e : i.appendChild(n.createTextNode(e)),
      c.id = u,
      d.fake && (d.style.background = '', d.style.overflow = 'hidden', f = _.style.overflow, _.style.overflow = 'hidden', _.appendChild(d)),
      s = t(c, e),
      d.fake ? (d.parentNode.removeChild(d), _.style.overflow = f, _.offsetHeight) : c.parentNode.removeChild(c),
      !!s
  }
  function v(n, r) {
    var o = n.length;
    if ('CSS' in e && 'supports' in e.CSS) {
      for (; o--;) if (e.CSS.supports(c(n[o]), r)) return !0;
      return !1
    }
    if ('CSSSupportsRule' in e) {
      for (var i = [
      ]; o--;) i.push('(' + c(n[o]) + ':' + r + ')');
      return i = i.join(' or '),
        m('@supports (' + i + ') { #modernizr { position: absolute; } }', function (e) {
          return 'absolute' == d(e, null, 'position')
        })
    }
    return t
  }
  function g(e, n, o, i) {
    function f() {
      c && (delete N.style, delete N.modElem)
    }
    if (i = r(i, 'undefined') ? !1 : i, !r(o, 'undefined')) {
      var u = v(e, o);
      if (!r(u, 'undefined')) return u
    }
    for (var c, d, p, m, g, y = [
      'modernizr',
      'tspan',
      'samp'
    ]; !N.style && y.length;) c = !0,
      N.modElem = a(y.shift()),
      N.style = N.modElem.style;
    for (p = e.length, d = 0; p > d; d++) if (m = e[d], g = N.style[m], l(m, '-') && (m = s(m)), N.style[m] !== t) {
      if (i || r(o, 'undefined')) return f(),
        'pfx' == n ? m : !0;
      try {
        N.style[m] = o
      } catch (h) {
      }
      if (N.style[m] != g) return f(),
        'pfx' == n ? m : !0
    }
    return f(),
      !1
  }
  function y(e, n, t, o, i) {
    var a = e.charAt(0).toUpperCase() + e.slice(1),
      s = (e + ' ' + k.join(a + ' ') + a).split(' ');
    return r(n, 'string') || r(n, 'undefined') ? g(s, n, o, i) : (s = (e + ' ' + b.join(a + ' ') + a).split(' '), u(s, n, t))
  }
  var h = [
  ],
    C = [
    ],
    S = {
      _version: '3.5.0',
      _config: {
        classPrefix: 'md-',
        enableClasses: !0,
        enableJSClass: !0,
        usePrefixes: !0
      },
      _q: [
      ],
      on: function (e, n) {
        var t = this;
        setTimeout(function () {
          n(t[e])
        }, 0)
      },
      addTest: function (e, n, t) {
        C.push({
          name: e,
          fn: n,
          options: t
        })
      },
      addAsyncTest: function (e) {
        C.push({
          name: null,
          fn: e
        })
      }
    },
    Modernizr = function () {
    };
  Modernizr.prototype = S,
    Modernizr = new Modernizr,
    Modernizr.addTest('dataview', 'undefined' != typeof DataView && 'getFloat64' in DataView.prototype);
  var w = !1;
  try {
    w = 'WebSocket' in e && 2 === e.WebSocket.CLOSING
  } catch (x) {
  }
  Modernizr.addTest('websockets', w),
    Modernizr.addTest('es6collections', !!(e.Map && e.Set && e.WeakMap && e.WeakSet)),
    Modernizr.addTest('promises', function () {
      return 'Promise' in e && 'resolve' in e.Promise && 'reject' in e.Promise && 'all' in e.Promise && 'race' in e.Promise && function () {
        var n;
        return new e.Promise(function (e) {
          n = e
        }),
          'function' == typeof n
      }()
    }),
    Modernizr.addTest('localstorage', function () {
      var e = 'modernizr';
      try {
        return localStorage.setItem(e, e),
          localStorage.removeItem(e),
          !0
      } catch (n) {
        return !1
      }
    });
  var _ = n.documentElement,
    P = 'svg' === _.nodeName.toLowerCase();
  Modernizr.addTest('canvas', function () {
    var e = a('canvas');
    return !(!e.getContext || !e.getContext('2d'))
  });
  var T = 'Moz O ms Webkit',
    b = S._config.usePrefixes ? T.toLowerCase().split(' ') : [
    ];
  S._domPrefixes = b;
  var k = S._config.usePrefixes ? T.split(' ') : [
  ];
  S._cssomPrefixes = k;
  var z = function (n) {
    var r,
      o = prefixes.length,
      i = e.CSSRule;
    if ('undefined' == typeof i) return t;
    if (!n) return !1;
    if (n = n.replace(/^@/, ''), r = n.replace(/-/g, '_').toUpperCase() + '_RULE', r in i) return '@' + n;
    for (var a = 0; o > a; a++) {
      var s = prefixes[a],
        l = s.toUpperCase() + '_' + r;
      if (l in i) return '@-' + s.toLowerCase() + '-' + n
    }
    return !1
  };
  S.atRule = z;
  var E = {
    elem: a('modernizr')
  };
  Modernizr._q.push(function () {
    delete E.elem
  });
  var N = {
    style: E.elem.style
  };
  Modernizr._q.unshift(function () {
    delete N.style
  }),
    S.testAllProps = y;
  var j = S.prefixed = function (e, n, t) {
    return 0 === e.indexOf('@') ? z(e) : (- 1 != e.indexOf('-') && (e = s(e)), n ? y(e, n, t) : y(e, 'pfx'))
  };
  Modernizr.addTest('peerconnection', !!j('RTCPeerConnection', e)),
    Modernizr.addTest('datachannel', function () {
      if (!Modernizr.peerconnection) return !1;
      for (var n = 0, t = b.length; t > n; n++) {
        var r = e[b[n] + 'RTCPeerConnection'];
        if (r) {
          var o = new r(null);
          return 'createDataChannel' in o
        }
      }
      return !1
    }),
    o(),
    i(h),
    delete S.addTest,
    delete S.addAsyncTest;
  for (var L = 0; L < Modernizr._q.length; L++) Modernizr._q[L]();
  e.Modernizr = Modernizr
}(window, document);

var players = [], playSounds = false;
var lastAnalysis = null; // wynik analyzeReplay() wczytanej powtórki
var activeReplayer = null; // aktywna instancja Vb otwartego odtwarzacza
var playerToFollow = 0, mainCanvas;
// nick ustawiony przez followPlayer (B-03): gdy gracz o śledzonym id wyszedł, kamera szuka tego nicku
// w bieżącym pokoju (ponowne wejście = nowe id); wybór z listy albo kliknięciem go kasuje
var followNick = null;
// kamera przypięta do punktu boiska (Shift+klik, PR #16): {x, y} albo null
var cameraPoint = null;
// wpis przypiętego punktu na liście „Player To Follow” (ta sama nazwa przy budowaniu listy i przy zmianie)
var CAMERA_POINT_LABEL = '[STATIC POINT]';
// ostatnie położenie myszy nad boiskiem ({clientX, clientY}; null = poza canvasem): kursor
// zmienia się też po wciśnięciu albo puszczeniu Shift bez ruchu myszy
var canvasMouse = null, shiftCursorListeners = false;
// ostatnia narysowana klatka, dla wyboru gracza kliknięciem na boisku (TD-038):
// odwrotność przekształcenia canvasu (piksele → współrzędne boiska) i pokój z tej klatki
var followView = { toWorld: null, room: null };

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]
  });
}

function playersToFollowList() {
  // jeden wpis na id: lista wejść `players` ma powtórzenia (TD-037); kolejność według nicku
  var byId = new Map();
  for (var i = 0; i < players.length; i++) {
    if (players[i].V != 0) byId.set(players[i].V, String(players[i].w));
  }
  var list = Array.from(byId, function (p) { return { id: p[0], name: p[1] } });
  list.sort(function (x, y) {
    return x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }) || x.id - y.id
  });
  list.unshift({ id: 0, name: 'ball' });
  // nick z powtórki to tekst gracza: bez escapowania wchodziłby do HTML ustawień
  var html = list.map(function (p) {
    return '<option value=' + p.id + (null == cameraPoint && playerToFollow == p.id ? ' selected' : '') + '>[' + p.id + '] ' + escapeHtml(p.name) + '</option>'
  }).join('');
  if (null != cameraPoint) html += '<option value="fixed" selected>' + CAMERA_POINT_LABEL + '</option>';
  return html;
}

// lista „Player To Follow” w ustawieniach zgodna z wyborem: gracz, piłka albo przypięty punkt
function updateFollowSelect() {
  var select = document.getElementById('selectPlayerToFollow');
  if (null == select) return;
  var fixed = select.querySelector('option[value="fixed"]');
  if (null != cameraPoint) {
    if (null == fixed) {
      fixed = document.createElement('option');
      fixed.value = 'fixed';
      fixed.textContent = CAMERA_POINT_LABEL;
      select.appendChild(fixed);
    }
    select.value = 'fixed';
  } else {
    if (null != fixed) fixed.remove();
    select.value = '' + playerToFollow;
  }
}

// punkt boiska pod kursorem w ostatniej klatce: {x, y} albo null
function pointUnderCursor(e) {
  var toWorld = followView.toWorld;
  if (null == mainCanvas || null == toWorld) return null;
  var rect = mainCanvas.getBoundingClientRect();
  if (0 == rect.width || 0 == rect.height) return null;
  return toWorld.transformPoint({
    x: (e.clientX - rect.left) * mainCanvas.width / rect.width,
    y: (e.clientY - rect.top) * mainCanvas.height / rect.height
  });
}

// id gracza pod kursorem w ostatniej klatce: 0 = piłka, null = nic
function discUnderCursor(e) {
  var room = followView.room, p = pointUnderCursor(e);
  if (null == room || null == p || null == room.K) return null;
  function hit(d) {
    if (null == d) return false;
    var dx = d.a.x - p.x, dy = d.a.y - p.y;
    return dx * dx + dy * dy <= d.Z * d.Z
  }
  for (var i = 0; i < room.I.length; i++) {
    if (null != room.I[i].H && hit(room.I[i].H)) return room.I[i].V
  }
  return hit(room.K.ta.F[0]) ? 0 : null
}

// playedSinceOpen (B-43) i jedno zdarzenie na powtórkę (B-66)
function markPlayed() {
  if (playedSinceOpen) return;
  playedSinceOpen = true;
  replayerHooks.onFirstPlay();
}

function setPlayerToFollow(id) {
  playerToFollow = id;
  followNick = null;
  cameraPoint = null;
  // ustawienia otwarte: lista pokazuje nowy wybór (zamknięte budują listę od nowa)
  updateFollowSelect();
}

// przypina kamerę do punktu boiska; kończy śledzenie gracza i piłki
function setCameraPoint(pt) {
  playerToFollow = 0;
  followNick = null;
  cameraPoint = pt ? { x: pt.x, y: pt.y } : null;
  updateFollowSelect();
}

// kursor nad boiskiem: krzyżyk z Shift (przypięcie punktu), rączka nad dyskiem do śledzenia
function updateCanvasCursor(shift) {
  if (null == mainCanvas || null == canvasMouse) return;
  if (shift) {
    mainCanvas.style.cursor = 'crosshair';
    return;
  }
  var id = discUnderCursor(canvasMouse);
  // przy przypiętym punkcie playerToFollow = 0, a kliknięcie piłki też odpina kamerę
  mainCanvas.style.cursor = null != id && (id != playerToFollow || null != cameraPoint) ? 'pointer' : '';
}

function getCanvas(a) {
  mainCanvas = a;
  mainCanvas.onmousemove = function (e) {
    canvasMouse = { clientX: e.clientX, clientY: e.clientY };
    updateCanvasCursor(e.shiftKey);
  }
  mainCanvas.onmouseleave = function () {
    canvasMouse = null;
  }
  mainCanvas.onclick = function (e) {
    canvasMouse = { clientX: e.clientX, clientY: e.clientY };
    if (e.shiftKey) {
      var pt = pointUnderCursor(e);
      if (null != pt) setCameraPoint(pt);
    } else {
      var id = discUnderCursor(e);
      if (null != id) setPlayerToFollow(id);
      if (id) trackFeature('follow_player');
    }
    updateCanvasCursor(e.shiftKey);
  }
  // getCanvas działa przy każdym nowym widoku gry: nasłuch klawisza Shift tylko raz;
  // w fazie przechwytywania, żeby obsługa klawiszy gry go nie zatrzymała
  if (!shiftCursorListeners) {
    shiftCursorListeners = true;
    var onShift = function (e) {
      if ('Shift' == e.key) updateCanvasCursor('keydown' == e.type);
    };
    window.addEventListener('keydown', onShift, true);
    window.addEventListener('keyup', onShift, true);
  }
}

export function watchGoal(par) {
  if (!activeReplayer) return;
  // znacznik gola z pliku (ułamek powtórki), 5 s przed golem; nie z pikseli paska: na telefonie 1 px to kilka sekund
  var rep = activeReplayer.ya, mark = rep.Vk[Number(par)];
  if (null != mark) seekReplayNow(activeReplayer, mark.mj * rep.mf - 300);
}

function resolveDriverId(driverKey, room) {
  if (typeof driverKey === 'number' && driverKey > 0) return driverKey;
  if (driverKey == null || driverKey === '') return 0;
  var key = String(driverKey);
  var dupMatch = key.match(/^(.+) \((\d+)\)$/);
  var base = dupMatch ? dupMatch[1] : null;
  var nth = dupMatch ? Number(dupMatch[2]) : 0;

  if (room && Array.isArray(room.I)) {
    var activeExact = null;
    var anyExact = null;
    var baseMatches = [];
    for (var i = 0; i < room.I.length; i++) {
      var p = room.I[i];
      if (!p || p.V === 0) continue;
      if (p.w === key) {
        if (!anyExact) anyExact = p;
        if (null != p.H && !activeExact) activeExact = p;
      }
      if (base && p.w === base) baseMatches.push(p);
    }
    if (activeExact) return activeExact.V;
    if (anyExact) return anyExact.V;
    if (base && nth >= 2 && baseMatches.length >= nth) return baseMatches[nth - 1].V;
  }

  var uniquePlayers = [];
  var seenIds = new Set();
  for (var j = 0; j < players.length; j++) {
    var pl = players[j];
    if (!pl || pl.V === 0 || seenIds.has(pl.V)) continue;
    seenIds.add(pl.V);
    uniquePlayers.push(pl);
  }
  for (var k = 0; k < uniquePlayers.length; k++) {
    if (uniquePlayers[k].w === key) return uniquePlayers[k].V;
  }
  if (base && nth >= 2) {
    var count = 0;
    for (var m = 0; m < uniquePlayers.length; m++) {
      if (uniquePlayers[m].w === base) {
        count++;
        if (count === nth) return uniquePlayers[m].V;
      }
    }
  }
  return 0;
}

// Przenosi odtwarzacz na wybrany tick (np. start okrążenia z Race Stats) i opcjonalnie ustawia Player To Follow.
export function seekToTick(tick, options) {
  options = options || {};
  if (!activeReplayer || !activeReplayer.ya || !activeReplayer.je) return false;
  var rep = activeReplayer.ya;
  var ctrl = activeReplayer.je;
  var leadTicks = options.leadMs > 0 ? Math.round(options.leadMs / rep.mh) : 0;
  var targetTick = Math.max(0, Math.min(Math.round(Number(tick) || 0) - leadTicks, rep.mf));

  seekReplayNow(activeReplayer, targetTick);
  // po skoku: id kierowcy w pokoju z docelowego ticku (ponowne wejście = nowe id)
  if (options.followDriver != null) {
    var driverId = resolveDriverId(options.followDriver, rep.T);
    if (0 !== driverId) setPlayerToFollow(driverId);
  }
  if (options.play !== false && typeof ctrl.startPlayback === 'function') {
    ctrl.startPlayback();
  }
  return true;
}

// Skok od razu, w obie strony (pasek czasu, gole, okrążenia, skróty, nagrywanie): od ostatniej migawki
// stanu przed celem (TD-077, zapisane przy analizie co 10 s), dalej tick po ticku jak Jb.C. Bez migawek:
// wstecz od początku powtórki, naprzód od bieżącego ticku. `Jb.er` z klienta HaxBall (10 s powtórki na
// klatkę ekranu) nie jest używane. Słuchacze pokoju (czat, dźwięki) są w czasie skoku odpięci; ha.C
// przypina ich w następnej klatce (Up).
function seekReplayNow(b, tick) {
  if (!b || !b.ya || !b.je) return false;
  var rep = b.ya, ctrl = b.je;
  var target = Math.max(0, Math.min(Math.round(Number(tick) || 0), rep.mf));
  if (target === rep.Y) return true;
  if (!ctrl.Wf) {
    ctrl.Wf = !0;
    ctrl.Vp();
    ctrl.el();
  }
  try {
    restoreSnapshot(rep, lastAnalysis ? lastAnalysis.snapshots : null, target) || target < rep.Y && rep.ui();
  } catch (e) {
    console.error(e); // pokój mógł zostać wczytany w połowie: od początku
    if (lastAnalysis) lastAnalysis.snapshots = null;
    rep.ui();
  }
  while (rep.Y < target) {
    for (; null != rep.gg && rep.hg == rep.Y;) {
      var ev = rep.gg;
      ev.apply(rep.T);
      null != rep.fc && rep.fc(ev);
      rep.Dl();
    }
    rep.Y++;
    rep.T.C(1);
  }
  // Qb = tick · mh daje dokładnie Y = tick (sprawdzone do 600 000 ticków), bez części ułamkowej
  rep.Qb = target * rep.mh;
  rep.sk = 0;
  rep.Wh = performance.now(); // czas skoku nie wlicza się do odtwarzania
  return true;
}

// trwa nagrywanie (B-54): skróty nie ruszają odtwarzacza. Przy otwartym oknie „Clip” bez nagrania
// skróty działają (B-34: przewijanie do „Set start here” / „Set end here”); pola okna są wyłączone
// ze skrótów przez isTypingTarget.
function isRecorderBusy() {
  return null != captureActive || (null != clipDialog && clipDialog.busy);
}

// B-54, B-05, B-06: nagrywanie wycinka (src/recorder/). Odtwarzacz rysuje dowolny tick bez zegara:
// skok tick po ticku (seekReplayNow) i renderer ze stałym krokiem czasu (rendererFixedDt).
var captureActive = null; // Vb w trakcie nagrywania (zwykła pętla klatek wtedy nie rysuje)
var rendererFixedDt = null; // krok czasu renderera w sekundach albo null (zegar)
var clipDialog = null;
var currentReplayBytes = null; // plik otwartej powtórki (wycięcie .hbr2, B-34)

function closeClipDialog() {
  null != clipDialog && clipDialog.close();
  clipDialog = null;
}

function recorderPlayer(b) {
  var returnTick = 0;
  var meta = currentReplayMeta;
  return {
    canvas: b.j.Fb.Eb.sa,
    totalTicks: b.ya.mf,
    players: uniqueNicks(players.filter(function (p) { return p.V != 0 })),
    matches: function () {
      var raw = replayInfo && Array.isArray(replayInfo.matches) ? replayInfo.matches : [];
      var stats = lastAnalysis && Array.isArray(lastAnalysis.matches) ? lastAnalysis.matches : null;
      var sameLen = stats && stats.length === raw.length;
      return raw.map(function (m, i) {
        var a = sameLen ? stats[i] : null;
        var r0 = a && Array.isArray(a.scoreAtStart) ? (a.scoreAtStart[0] || 0) : 0;
        var b0 = a && Array.isArray(a.scoreAtStart) ? (a.scoreAtStart[1] || 0) : 0;
        return {
          startTick: m.startTick,
          endTick: m.endTick,
          scoreRed: a ? r0 + (a.scoreRed || 0) : null,
          scoreBlue: a ? b0 + (a.scoreBlue || 0) : null
        };
      });
    },
    replayName: meta && meta.name ? String(meta.name).replace(/\.hbr2?$/i, '') : 'replay',
    replayBytes: function () { return currentReplayBytes },
    currentTick: function () { return playerShortcutTarget(b).currentTick() },
    pause: function () { b.je.pausePlayback() },
    beginCapture: function () {
      b.je.pausePlayback();
      returnTick = playerShortcutTarget(b).currentTick();
      captureActive = b;
    },
    endCapture: function () {
      // powrót tam, gdzie było przed nagraniem (słuchacze pokoju wracają w następnej klatce, ha.C)
      try {
        seekReplayNow(b, returnTick);
      } finally {
        captureActive = null;
      }
    },
    renderTick: function (tick, dt) {
      seekReplayNow(b, tick);
      // widok gry albo pokoju jak po skoku (Up): słuchacze pokoju (start meczu) są w nagraniu odpięte
      b.j.me(null == b.ya.T.K);
      rendererFixedDt = dt;
      try {
        b.j.C(b.ya);
      } finally {
        rendererFixedDt = null;
      }
    },
    overlayInfo: function () {
      var k = b.ya.T.K;
      return null != k ? { red: k.Pb, blue: k.Kb, seconds: k.Hc } : null;
    },
    // kamera na czas nagrania: { type: 'ball' } | { type: 'player', nick } | null (bez zmiany)
    setCamera: function (cam) {
      var saved = { id: playerToFollow, point: cameraPoint, nick: followNick };
      if (null != cam && 'ball' === cam.type) setPlayerToFollow(0);
      else if (null != cam && 'player' === cam.type) followPlayer(cam.nick);
      return function () {
        playerToFollow = saved.id;
        cameraPoint = saved.point;
        followNick = saved.nick;
        updateFollowSelect();
      };
    }
  };
}

function openClipDialog() {
  var b = activeReplayer;
  if (null == b || null != clipDialog || null != captureActive) return;
  trackFeature('clip_dialog');
  clipDialog = openTrimDialog(recorderPlayer(b), {
    onClose: function () { clipDialog = null }
  });
}

function playerShortcutTarget(b) {
  return {
    isPlaying: function () { return b.je.isPlaying() },
    togglePlay: function () { b.je.togglePlayback() },
    currentTick: function () { return b.ya.Y },
    seekTick: function (t) { seekReplayNow(b, t) }
  };
}

// B-60: id śledzonego gracza razem z innymi wejściami o tym samym nicku (ponowne wejście = nowe id)
function followedIds() {
  if (0 == playerToFollow) return [];
  var nick = followNick;
  for (var i = 0; null == nick && i < players.length; i++) if (players[i].V == playerToFollow) nick = players[i].w;
  return [Number(playerToFollow)].concat(players.filter(function (p) { return null != nick && p.w === nick }).map(function (p) { return p.V }));
}

// B-60: obrazek boiska nad paskiem czasu z klatek zapisanych przy analizie (src/player/framePreview.js).
// show(tick, x, barWidth): x = kursor względem paska; rysuje najwyżej raz na klatkę ekranu.
function createTimebarPreview(canvas) {
  var pending = null, drawn = null;
  function draw() {
    var p = pending;
    pending = null;
    if (null == p || !canvas.isConnected) return;
    var frames = lastAnalysis ? lastAnalysis.frames : null;
    if (null == frames) return;
    var index = frameIndexAt(frames, p.tick), w = canvas.clientWidth, h = canvas.clientHeight,
      dpr = Math.min(window.devicePixelRatio || 1, 2), textures = getFieldTextures();
    if (0 == w || 0 == h) return;
    var key = [index, w, h, dpr, playerToFollow, followNick, cameraPoint && cameraPoint.x, cameraPoint && cameraPoint.y].join();
    if (key === drawn) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    try {
      drawPreview(canvas, frames, index, {
        width: w, height: h, dpr: dpr, textures: textures, labels: true,
        racing: isRaceResult(lastAnalysis.race), followIds: followedIds(), point: cameraPoint
      });
      drawn = key;
    } catch (e) {
      console.error(e);
      canvas.hidden = true;
    }
  }
  return {
    show: function (tick, x, barWidth) {
      if (null == lastAnalysis || null == lastAnalysis.frames || !framePreviewSupported()) {
        canvas.hidden = true;
        return;
      }
      canvas.hidden = false;
      // środek nad kursorem, ale cały obrazek nad paskiem
      var half = canvas.offsetWidth / 2;
      canvas.style.left = Math.max(0, Math.min(x - half, barWidth - 2 * half)) + 'px';
      if (null == pending) window.requestAnimationFrame(draw);
      pending = { tick: tick };
    }
  };
}

// B-03 (umowa U1): kamera „Player To Follow” na graczu o podanym nicku (bez rozróżniania wielkości
// liter, najpierw dokładny nick, potem początek nicku). true, gdy gracz jest w powtórce.
export function followPlayer(nick) {
  var entries = [];
  var seen = new Set();
  for (var i = 0; i < players.length; i++) {
    if (players[i].V != 0 && !seen.has(players[i].V)) {
      seen.add(players[i].V);
      entries.push({ id: players[i].V, name: String(players[i].w) });
    }
  }
  var idx = matchPlayerNick(entries.map(function (p) { return p.name }), nick);
  if (0 > idx) return false;
  var name = entries[idx].name;
  var rep = activeReplayer && activeReplayer.ya ? activeReplayer.ya : null;
  var id = resolveDriverId(name, rep ? rep.T : null) || entries[idx].id;
  setPlayerToFollow(id);
  followNick = name;
  return true;
}

// informacje o wczytanej powtórce (te same co w onReplayReady); null przed końcem przebiegu
export function getReplayInfo() {
  return replayInfo;
}

var replayInfo = null;
var replayScanTimer = null;
var replayScanSeq = 0;

function stopReplayScan() {
  replayScanSeq++;
  if (null != replayScanTimer) window.clearTimeout(replayScanTimer);
  replayScanTimer = null;
  replayInfo = null;
}

// przebieg powtórki po kawałku, bez rysowania (mecze: początek i koniec gry w tickach powtórki;
// ślady okrążeń dla tabeli wyścigu), potem onReplayReady
function startReplayScan(bytes) {
  stopReplayScan();
  var seq = replayScanSeq;
  var scan;
  var playerNames = uniqueNicks(players.filter(function (p) { return p.V != 0 }));
  function finish(matches, totalTicks) {
    replayInfo = { totalTicks: totalTicks, players: playerNames, matches: matches };
    try {
      replayerHooks.onReplayReady(replayInfo);
    } catch (e) {
      console.error(e);
    }
  }
  try {
    scan = createReplayScan(bytes, { traces: raceTraceRequests(), paths: racePathRequests() });
  } catch (e) {
    console.error(e);
    finish([], activeReplayer && activeReplayer.ya ? activeReplayer.ya.mf : 0);
    return;
  }
  function slice() {
    replayScanTimer = null;
    if (seq !== replayScanSeq) return;
    var done;
    try {
      done = scan.step(8);
    } catch (e) {
      console.error(e);
      finish([], scan.result.totalTicks);
      return;
    }
    if (done) {
      var r = scan.result;
      var histories = onReplayScanned(r);
      finish(r.matches, r.totalTicks);
      if (histories.length) replayScanTimer = window.setTimeout(function () { historySlice(histories) }, 0);
    } else replayScanTimer = window.setTimeout(slice, 0);
  }
  // B-63: postęp kierowców w czasie, sesja po sesji, też po kawałku
  function historySlice(histories) {
    replayScanTimer = null;
    if (seq !== replayScanSeq) return;
    var h = histories[0];
    try {
      if (h.builder.step(8)) {
        tower.histories[h.index] = h.builder.result;
        tower.lastUpdate = 0;
        histories.shift();
      }
    } catch (e) {
      console.error(e); // bez historii strata zostaje z mety
      histories.shift();
    }
    if (histories.length) replayScanTimer = window.setTimeout(function () { historySlice(histories) }, 0);
  }
  replayScanTimer = window.setTimeout(slice, 0);
}

// odcinki pozycji do zebrania w przebiegu (B-42: ślad najlepszego okrążenia sesji do linii toru)
function raceTraceRequests() {
  var race = lastAnalysis ? lastAnalysis.race : null;
  if (!isRaceResult(race)) return [];
  var out = [];
  for (var i = 0; i < race.sessions.length; i++) {
    var ref = referenceLap(race.sessions[i]);
    ref && out.push({ id: i, driverKey: ref.driverKey, fromTick: ref.startTick, toTick: ref.endTick });
  }
  return out;
}

// pozycje wszystkich kierowców w wyścigach (B-63: strata do lidera na bieżąco)
function racePathRequests() {
  var race = lastAnalysis ? lastAnalysis.race : null;
  if (!isRaceResult(race)) return [];
  var out = [];
  for (var i = 0; i < race.sessions.length; i++) {
    var s = race.sessions[i];
    if ('race' !== s.type) continue;
    out.push({ id: i, driverKeys: s.standings.map(function (d) { return d.driverKey }), fromTick: s.startTick, toTick: s.endTick });
  }
  return out;
}

// zwraca przebiegi historii do policzenia: [{ index sesji, builder }]
function onReplayScanned(result) {
  var histories = [];
  var race = lastAnalysis ? lastAnalysis.race : null;
  if (!isRaceResult(race) || null == tower.view) return histories;
  var finish = race.track ? race.track.finishLine : null;
  for (var i = 0; i < race.sessions.length; i++) {
    var tr = result.traces[i];
    tower.lines[i] = tr ? buildTrackLine(tr.points, finish) : null;
    if (null != tower.lines[i] && result.paths[i]) histories.push({ index: i, builder: createRaceHistory(race.sessions[i], result.paths[i], tower.lines[i], result.pauses) });
  }
  tower.lastUpdate = 0;
  return histories;
}

// B-42: tabela kolejności wyścigu (src/player/TimingTower.js); tylko gdy analiza wykryła wyścig
var TOWER_GAP_MS = 1000; // co ile zmieniają się liczby straty (B-63)
var tower = emptyTower();

function emptyTower() {
  return { view: null, lines: [], histories: [], hints: new Map(), holdGaps: createGapHold(TOWER_GAP_MS), lastTick: -1, lastUpdate: 0 };
}

function removeTimingTower() {
  null != tower.view && tower.view.g.remove();
  tower = emptyTower();
}

function createTimingTower(b) {
  removeTimingTower();
  var race = lastAnalysis ? lastAnalysis.race : null;
  if (!isRaceResult(race)) return;
  tower.view = new TimingTower({
    onSelect: function (driverKey) {
      followDriverKey(driverKey);
      tower.lastUpdate = 0;
    }
  });
  // w górnej części widoku: wjeżdża i zjeżdża razem z boiskiem
  (b.j.g.querySelector('.top-section') || b.j.g).appendChild(tower.view.g);
}

// klik w wiersz tabeli: Player To Follow na tym kierowcy (klucz z rdzenia: nick albo „nick (2)”)
function followDriverKey(driverKey) {
  trackFeature('follow_player');
  var rep = activeReplayer && activeReplayer.ya ? activeReplayer.ya : null;
  var pl = rep ? findRoomPlayer(rep.T.I, driverKey) : null;
  if (null != pl) {
    setPlayerToFollow(pl.V);
    followNick = pl.w;
    return;
  }
  var id = resolveDriverId(driverKey, rep ? rep.T : null);
  if (0 !== id) setPlayerToFollow(id);
  else followPlayer(driverKey.replace(/ \(\d+\)$/, ''));
}

// odświeżenie tabeli po narysowaniu klatki: najwyżej 10 razy na sekundę (liczby straty co TOWER_GAP_MS)
function updateTimingTower(b) {
  if (null == tower.view) return;
  var rep = b.ya;
  var now = window.performance.now();
  if (now - tower.lastUpdate < (rep.Y === tower.lastTick ? 1000 : 100)) return;
  // skok, pauza odtwarzacza albo gotowa historia (lastUpdate = 0): strata od razu dla tej chwili
  var jumped = Math.abs(rep.Y - tower.lastTick) > 120, fresh = jumped || rep.Y === tower.lastTick || 0 === tower.lastUpdate;
  tower.lastUpdate = now;
  if (jumped) tower.hints.clear();
  tower.lastTick = rep.Y;
  var race = lastAnalysis ? lastAnalysis.race : null;
  var session = towerSession(race, rep.Y);
  if (null == session) {
    tower.view.update(null, []);
    return;
  }
  var sessionIndex = race.sessions.indexOf(session);
  var line = tower.lines[sessionIndex] || null;
  var room = rep.T;
  var live = null;
  if (null != line) live = {
    length: line.length,
    history: tower.histories[sessionIndex] || null,
    progress: function (key) {
      var pl = findRoomPlayer(room.I, key);
      if (null == pl || null == pl.H || pl.H.a.x != pl.H.a.x) return null;
      var h = tower.hints.has(key) ? tower.hints.get(key) : null;
      var s = projectCar(line, pl.H.a.x, pl.H.a.y, pl.H.D.x, pl.H.D.y, h);
      tower.hints.set(key, s);
      return s;
    }
  };
  var rows = towerRows(session, rep.Y, live);
  // w kwalifikacjach w tej kolumnie jest najlepszy czas: zmienia się rzadko i należy do kierowcy
  if ('race' === session.type) rows = tower.holdGaps(rows, now, fresh);
  var followedKey = null;
  if (null == cameraPoint && 0 != playerToFollow) {
    for (var i = 0; i < rows.length; i++) {
      var p = findRoomPlayer(room.I, rows[i].driverKey);
      if (null != p && p.V == playerToFollow) followedKey = rows[i].driverKey;
    }
  }
  tower.view.update(session, rows, followedKey);
}

function hc() {
}
function Wa(a) {
  this.g = v.Ga(Wa.N);
  v.Ea(this.g).get('features').textContent = a.join(', ')
}
function Xa() {
  this.nl = new Qb;
  this.g = v.Ga(Xa.N);
  var a = v.Ea(this.g);
  this.rg = a.get('ping');
  this.wp = a.get('max-ping');
  this.wo = a.get('fps');
  v.xe(a.get('graph'), this.nl.g)
}
function P(a, b, c) {
  var d = this;
  this.g = v.Ga(P.N);
  var e = v.Ea(this.g);
  e.get('ok');
  e.get('cancel');
  this.Vd = e.get('content');
  for (var f = e.get('title'), e = e.get('buttons'), g = 0, k = 0; k < c.length;) {
    var l = c[k++],
      t = window.document.createElement('button');
    t.textContent = l;
    t.onclick = function (a) {
      return function () {
        y.i(d.Va, a[0])
      }
    }([g++]);
    e.appendChild(t)
  }
  this.Vd.textContent = b;
  f.textContent = a
}
function aa(a) {
  function b(a) {
    var b = window.document.createElement('div');
    b.className = 'inputrow';
    var c = window.document.createElement('div');
    c.textContent = a;
    b.appendChild(c);
    for (var c = p.Eo(a), d = 0; d < c.length;) {
      var e = [
        c[d]
      ];
      ++d;
      var f = [
        window.document.createElement('div')
      ],
        g = e[0];
      J.startsWith(e[0], 'Key') && (g = D.substr(e[0], 3, null));
      f[0].textContent = g;
      b.appendChild(f[0]);
      g = window.document.createElement('i');
      g.className = 'icon-cancel';
      g.onclick = function (a, b) {
        return function () {
          p.Jq(b[0]);
          n.A.tg.Xa(p);
          a[0].remove()
        }
      }(f, e);
      f[0].appendChild(g)
    }
    c = window.document.createElement('i');
    c.className = 'icon-plus';
    b.appendChild(c);
    c.onclick = function () {
      q.classList.toggle('show', !0);
      q.focus();
      q.onkeydown = function (b) {
        q.classList.toggle('show', !1);
        b.stopPropagation();
        b = b.code;
        null == p.L(b) && (p.Pa(b, a), n.A.tg.Xa(p), r())
      }
    };
    return b
  }
  function c(a, b, c) {
    a = l.get(a);
    if (null == c) a.hidden = !0;
    else {
      a.innerHTML = b + ': <div class=\'flagico\'></div> <span></span>';
      b = a.querySelector('.flagico');
      a = a.querySelector('span');
      try {
        b.classList.add('f-' + c.ub)
      } catch (vc) {
      }
      a.textContent = c.ub.toUpperCase()
    }
  }
  function d(a, b, c, d) {
    var e = l.get(a);
    e.selectedIndex = d(b.L());
    e.onchange = function () {
      var a = c(e.selectedIndex);
      b.Xa(a)
    }
  }
  function e(a, b, c) {
    function d(a) {
      e.classList.toggle('icon-ok', a);
      e.classList.toggle('icon-cancel', !a)
    }
    a = l.get(a);
    a.classList.add('toggle');
    var e = window.document.createElement('i');
    e.classList.add('icon-ok');
    a.insertBefore(e, a.firstChild);
    a.onclick = function () {
      var a = !b.L();
      b.Xa(a);
      d(a);
      null != c && c(a)
    };
    d(b.L())
  }
  function f(a) {
    var b = {
      Jm: l.get(a + 'btn'),
      bh: l.get(a + 'sec')
    };
    t.push(b);
    b.Jm.onclick = function () {
      g(b)
    }
  }
  function g(a) {
    for (var b = 0, c = 0; c < t.length;) {
      var d = t[c];
      ++c;
      var e = d == a;
      e && (aa.$l = b);
      d.bh.classList.toggle('selected', e);
      d.Jm.classList.toggle('selected', e);
      ++b
    }
  }
  null == a && (a = !1);
  var k = this;
  aa.N = '<div class=\'dialog settings-view\'><h1>Settings</h1><button data-hook=\'close\'>Close</button><div class=\'tabs\'><button data-hook=\'soundbtn\'>Sound</button><button id=\'video_button\' data-hook=\'videobtn\'>Video</button><button data-hook=\'inputbtn\'>Input</button><button data-hook=\'miscbtn\'>Misc</button></div><div data-hook=\'presskey\' tabindex=\'-1\'><div>Press a key</div></div><div class=\'tabcontents\'><div class=\'section\' data-hook=\'miscsec\'><div class=\'loc\' data-hook=\'loc\'></div><div class=\'loc\' data-hook=\'loc-ovr\'></div><button data-hook=\'loc-ovr-btn\'></button></div><div class=\'section\' data-hook=\'soundsec\'><div data-hook="tsound-main">Sounds enabled</div><div data-hook="tsound-chat">Chat sound enabled</div><div data-hook="tsound-highlight">Nick highlight sound enabled</div><div data-hook="tsound-crowd">Crowd sound enabled</div></div><div class=\'section\' data-hook=\'inputsec\'></div><div class=\'section\' data-hook=\'videosec\'><div>Viewport Mode:<select data-hook=\'viewmode\'><option>Dynamic</option><option>Restricted 840x410</option><option>Full 1x Zoom</option><option>Full 1.25x Zoom</option><option>Full 1.5x Zoom</option><option>Full 1.75x Zoom</option><option>Full 2x Zoom</option><option>Full 2.25x Zoom</option><option>Full 2.5x Zoom</option></select></div><div>Player UI Style:<select data-hook=\'uistyle\'><option>' + autoUiStyleOptionLabel() + '</option><option>Modern</option><option>Classic</option></select></div><div>FPS Limit:<select data-hook=\'fps\'><option>None (Recommended)</option><option>30</option></select></div><div>Resolution Scaling:<select data-hook=\'resscale\'><option>100%</option><option>75%</option><option>50%</option><option>25%</option></select></div><div>Player To Follow:<select id="selectPlayerToFollow" data-hook="follow">' + playersToFollowList() + '</select></div><div data-hook="tvideo-teamcol">Custom team colors enabled</div><div data-hook="tvideo-showindicators">Show chat indicators</div><div data-hook="tvideo-showavatars">Show player avatars</div><div data-hook="tvideo-liverating">Show live ratings (opt-in)</div><div>Live rating mode:<select data-hook=\'liveratingmode\'><option>Live (growing time)</option><option>Audit (fixed match scale)</option></select></div><div class="option-row"><label style="cursor:pointer;text-decoration:underline;font-size:12px;">Load live rating JSON<input type="file" accept=".json" data-hook="liveratingfile" style="display:none"></label></div><div class="option-row"><div class="option-label">Chat opacity</div><div class="option-value" data-hook="chatopacity-value">0.8</div><input class="slider" type="range" min="0.5" max="1" step="0.01" data-hook="chatopacity-range"></div><div>Chat background width:<select data-hook=\'chatbgmode\'><option>Full</option><option>Compact</option></select></div></div></div></div>';
  this.g = v.Ga(aa.N);
  var l = v.Ea(this.g);
  // wybór gracza podpięty przy budowie widoku: ustawienia otwierają się od razu na ostatniej
  // zakładce, więc obsługa w kliknięciu „Video” nie działała po ponownym otwarciu (TD-035)
  var follow = l.get('follow');
  follow.onchange = function () {
    if ('fixed' === follow.value) return; // pinned point already active
    setPlayerToFollow(Number(follow.value) || 0);
    if (Number(follow.value)) trackFeature('follow_player')
  };
  this.nd = l.get('close');
  var t = [
  ];
  f('sound');
  f('video');
  f('misc');
  f('input');
  g(t[aa.$l]);
  e('tsound-main', n.A.pm, function (a) {
    n.Na.im(a ? 1 : 0)
  });
  e('tsound-chat', n.A.Hi);
  e('tsound-highlight', n.A.om);
  e('tsound-crowd', n.A.nm);
  d('viewmode', n.A.Tb, function (a) {
    return a - 1
  }, function (a) {
    return a + 1
  });
  var uiStyles = ['auto', 'modern', 'classic'];
  d('uistyle', n.A.uiStyle, function (a) {
    return uiStyles[a] || 'auto';
  }, function (a) {
    var idx = uiStyles.indexOf(a);
    return 0 <= idx ? idx : 0;
  });
  d('fps', n.A.Fh, function (a) {
    return a
  }, function (a) {
    return a
  });
  var h = [
    1,
    0.75,
    0.5,
    0.25
  ];
  d('resscale', n.A.Sl, function (a) {
    return h[a]
  }, function (a) {
    for (var b = 0, c = h.length - 1; b < c && !(h[b] <= a);) ++b;
    return b
  });
  e('tvideo-teamcol', n.A.xm);
  e('tvideo-showindicators', n.A.Ak);
  e('tvideo-showavatars', n.A.lm);
  e('tvideo-liverating', n.A.showLiveRating, function (a) {
    if (null != liveRatingDevOverride) {
      liveRatingDevOverride = { enabled: !!a, mode: liveRatingDevOverride.mode };
    }
    syncLiveRatingHud();
  });
  var liveRatingModes = ['live', 'audit'];
  d('liveratingmode', n.A.liveRatingMode, function (a) {
    return liveRatingModes[a] || 'live';
  }, function (a) {
    var idx = liveRatingModes.indexOf(a);
    if (null != liveRatingDevOverride) {
      liveRatingDevOverride = { enabled: liveRatingDevOverride.enabled, mode: liveRatingModes[0 <= idx ? idx : 0] };
    }
    syncLiveRatingHud();
    return 0 <= idx ? idx : 0;
  });
  var liveRatingFileInput = l.get('liveratingfile');
  if (liveRatingFileInput) {
    liveRatingFileInput.onchange = function (ev) {
      var f = ev.target && ev.target.files ? ev.target.files[0] : null;
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        var parsed = parseLiveRatingPayload(String(reader.result || ''));
        if (parsed) {
          setLiveRatingData(parsed);
          liveRatingDevOverride = { enabled: !0, mode: activeLiveRatingMode() };
          syncLiveRatingHud();
        } else {
          replayerHooks.onMessage('Invalid live rating JSON file.', 'darkred', 5);
        }
      };
      reader.readAsText(f);
      ev.target.value = '';
    };
  }
  var chatOpacityVal = l.get('chatopacity-value'),
    chatOpacityRange = l.get('chatopacity-range');
  function syncChatOpacity() {
    var op = n.A.chatOpacity.L();
    if (op != op || 0.5 > op) op = 0.5;
    if (1 < op) op = 1;
    chatOpacityVal.textContent = '' + Math.round(100 * op) / 100;
    chatOpacityRange.value = '' + op;
  }
  syncChatOpacity();
  chatOpacityRange.oninput = function () {
    n.A.chatOpacity.Xa(parseFloat(chatOpacityRange.value));
    syncChatOpacity();
  };
  d('chatbgmode', n.A.chatBgMode, function (a) {
    return 0 == a ? 'full' : 'compact';
  }, function (a) {
    return 'full' == a ? 0 : 1;
  });
  var m = null,
    m = function () {
      var b = n.A.Ne.L();
      c('loc', 'Detected location', n.A.Me.L());
      c('loc-ovr', 'Location override', b);
      var d = l.get('loc-ovr-btn');
      d.disabled = !a;
      null == b ? (d.textContent = 'Override location', d.onclick = function () {
        A.i(k.Ep)
      }) : (d.textContent = 'Remove override', d.onclick = function () {
        n.A.Ne.Xa(null);
        m()
      })
    };
  m();
  var p = n.A.tg.L(),
    q = l.get('presskey'),
    r,
    u = l.get('inputsec');
  r = function () {
    v.Cf(u);
    var a = b('Up');
    u.appendChild(a);
    a = b('Down');
    u.appendChild(a);
    a = b('Left');
    u.appendChild(a);
    a = b('Right');
    u.appendChild(a);
    a = b('Kick');
    u.appendChild(a)
  };
  r();
  this.nd.onclick = function () {
    leaveSettings();
    // A.i(k.qb)
  }
}
function Ya(a) {
  this.fk = !1;
  this.qm = new za(p.Ia);
  this.Lj = new za(p.xa);
  this.Hl = new za(p.fa);
  var b = this;
  this.g = v.Ga(Ya.N);
  var c = v.Ea(this.g);
  this.jc = c.get('room-name');
  this.tm = c.get('start-btn');
  this.vm = c.get('stop-btn');
  this.gi = c.get('pause-btn');
  this.xn = c.get('auto-btn');
  this.Nk = c.get('lock-btn');
  this.Rl = c.get('reset-all-btn');
  this.Fl = c.get('rec-btn');
  var d = c.get('link-btn'),
    e = c.get('leave-btn'),
    f = c.get('rand-btn');
  this.wf = c.get('time-limit-sel');
  this.qf = c.get('score-limit-sel');
  this.rm = c.get('stadium-name');
  this.sm = c.get('stadium-pick');
  this.sm.onclick = function () {
    A.i(b.Xp)
  };
  this.Th(c.get('red-list'), this.Hl, p.fa, a);
  this.Th(c.get('blue-list'), this.Lj, p.xa, a);
  this.Th(c.get('spec-list'), this.qm, p.Ia, a);
  this.Uk(this.wf, this.Tk(15));
  this.Uk(this.qf, this.Tk(15));
  this.wf.onchange = function () {
    y.i(b.aq, b.wf.selectedIndex)
  };
  this.qf.onchange = function () {
    y.i(b.Tp, b.qf.selectedIndex)
  };
  this.tm.onclick = function () {
    A.i(b.Yp)
  };
  this.vm.onclick = function () {
    A.i(b.Zp)
  };
  this.gi.onclick = function () {
    A.i(b.Mp)
  };
  this.xn.onclick = function () {
    A.i(b.Dp)
  };
  this.Nk.onclick = function () {
    y.i(b.$p, !b.Xh)
  };
  this.Rl.onclick = function () {
    null != b.ee && (b.ee(p.xa), b.ee(p.fa))
  };
  this.Fl.onclick = function () {
    A.i(b.Qp)
  };
  d.onclick = function () {
    A.i(b.Wp)
  };
  e.onclick = function () {
    A.i(b.de)
  };
  f.onclick = function () {
    A.i(b.Pp)
  };
  this.Bj(!1);
  this.Cj(!1)
}
function Za() {
  var a = this;
  this.g = v.Ga(Za.N);
  var b = v.Ea(this.g);
  this.Cb = b.get('input');
  this.af = b.get('ok');
  b.get('cancel').onclick = function () {
    null != a.Va && a.Va(null)
  };
  this.Cb.maxLength = 30;
  this.Cb.oninput = function () {
    a.C()
  };
  this.Cb.onkeydown = function (b) {
    13 == b.keyCode && a.Dc() && null != a.Va && a.Va(a.Cb.value)
  };
  this.af.onclick = function () {
    a.Dc() && null != a.Va && a.Va(a.Cb.value)
  };
  this.C()
}
function $a(a) {
  this.Xk = a.get('notice');
  this.$n = a.get('notice-contents');
  this.nd = a.get('notice-close');
  this.Il()
}
export function handleFile(e) {
  var c = this;
  var a = e.target.files;
  newReplay();
  if (!(1 > a.length)) {
    var a = a.item(0),
      b = new FileReader;
    setCurrentReplayMeta({ name: a.name, lastModified: a.lastModified });
    var seq = ++loadSeq;
    b.onload = function () {
      if (seq !== loadSeq) return;
      if (b.result.byteLength < 3000000) replayerHooks.onUpload(b.result, a.name.slice(0, -5), a.lastModified);
      else replayerHooks.onMessage('This file is too big to be sent to server. But don\'t worry, you can still watch it offline.', 'darkgoldenrod', 7)
      if (b.result.byteLength > 50_000) {
        ///////////////////////////////////////
        // var replayParts = [], newBuffer, replayData = [];
        // var x = new Uint8Array(b.result);
        // x = Array.from(x)
        // do {
        //   replayParts.push(x.splice(0, 50_000))
        // } while (x.length > 50_000)
        // replayParts.push(x);
        // for (let part of replayParts) {
        //   const buffer = new ArrayBuffer(part.length);
        //   const uint8View = new Uint8Array(buffer);
        //   for (let i = 0; i < part.length; i++) {
        //     uint8View[i] = part[i];
        //   }
        //   newBuffer = uint8View.buffer;
        // }
        // for (let part of replayParts) {
        //   var x = new Uint8Array(part);
        //   x = Array.from(part)
        //   replayData = replayData.concat(x)
        // }
        // const buffer = new ArrayBuffer(replayData.length);
        // const uint8View = new Uint8Array(buffer);
        // for (let i = 0; i < replayData.length; i++) {
        //   uint8View[i] = replayData[i];
        // }
        // newBuffer = uint8View.buffer;
        /////////////////////////////////////
      }
      y.i(parseReplay, b.result)
    };
    b.readAsArrayBuffer(a)
  }
};
export function replayFromSite(r, meta) {
  newReplay();
  setCurrentReplayMeta(meta || null);
  y.i(parseReplay, r)
}
function parseReplay(a) {
  u.po(a)
}
function Aa(a) {
  function b(a) {
    function b() {
      e.className = f.Ta ? 'icon-ok' : 'icon-cancel'
    }
    a = d.get(a);
    var e = a.querySelector('i'),
      f = {
        Ta: !0
      };
    b();
    a.onclick = function () {
      f.Ta = !f.Ta;
      b();
      c.bn(c.dj)
    };
    return f
  }
  this.dj = [
  ];
  var c = this;
  this.gs = a;
  Aa.tj = '<div style="display: none" class=\'roomlist-view\'><div class=\'notice\' data-hook=\'notice\' hidden><div data-hook=\'notice-contents\'>Testing the notice.</div><div data-hook=\'notice-close\'><i class=\'icon-cancel\'></i></div></div><div class=\'dialog\'><h1>Haxball Replay Analyzer v1.17</h1><p>Contact: <br>Discord: Falafel#3895, you can find me at discord.io/haxracing<br>turbofalafel@gmail.com</p><br><br><div class=\'splitter\'><div style=\'display: none\' class=\'list\'><table class=\'header\'><colgroup><col><col><col><col></colgroup><thead><tr><td>Name</td><td>Players</td><td>Pass</td><td>Distance</td></tr></thead></table><div class=\'separator\'></div><div class=\'content\' data-hook=\'listscroll\'><table><colgroup><col><col><col><col></colgroup><tbody data-hook=\'list\'></tbody></table></div><div class=\'filters\'><span class=\'bool\' data-hook=\'fil-pass\'>Show locked <i></i></span><span class=\'bool\' data-hook=\'fil-full\'>Show full <i></i></span></div></div><div class=\'buttons\'><button style=\'display: none\' data-hook=\'refresh\'><i class=\'icon-cw\'></i><div>Refresh</div></button><button style=\'display: none\' data-hook=\'join\'><i class=\'icon-login\'></i><div>Join Room</div></button><button style=\'display: none\' data-hook=\'create\'><i class=\'icon-plus\'></i><div>Create Room</div></button><div style=\'display: none\' class=\'spacer\'></div><div class=\'file-btn\'><label for=\'replayfile\'>►<div>Load replay</div></label><input id=\'replayfile\' type=\'file\' accept=\'.hbr2\' data-hook=\'replayfile\'/></div><button style=\'display: none\' data-hook=\'settings\'><i class=\'icon-cog\'></i><div>Settings</div></button><button style=\'display: none\' data-hook=\'changenick\'><i class=\'icon-cw\'></i><div>Change Nick</div></button><br><br></div></div></div></div>';
  this.Ja = v.Ga(Aa.tj);
  var d = v.Ea(this.Ja),
    e = new $a(d);
  this.pj = d.get('refresh');
  this.Tm = d.get('join');
  a = d.get('create');
  this.cs = d.get('count');
  a.onclick = function () {
    A.i(c.ws)
  };
  d.get('changenick').onclick = function () {
    A.i(c.vs)
  };
  d.get('settings').onclick = function () {
    A.i(c.ys);
  };
  var f = d.get('replayfile');

  this.fs = b('fil-full');
  this.zs = b('fil-pass');
  this.ns = d.get('listscroll');
  this.Bs = Ba.cg(this.ns);
  this.gj = d.get('list');
  this.pj.onclick = function () {
    e.Il();
    c.Om()
  };
  this.Tm.onclick = function () {
    null != c.Od && y.i(c.Ym, c.Od.Fs)
  };
  this.Om();
}

function ab(a) {
  this.Ja = v.Ga(ab.tj, 'tbody');
  var b = v.Ea(this.Ja),
    c = b.get('name'),
    d = b.get('rs'),
    e = b.get('distance'),
    f = b.get('pass'),
    b = b.get('flag');
  this.Fs = a;
  var g = a.vd;
  c.textContent = g.w;
  d.textContent = '' + g.I + '/' + g.Xe;
  f.textContent = g.Ib ? 'Yes' : 'No';
  e.textContent = '' + (a.Le | 0) + 'km';
  try {
    b.classList.add('f-' + g.ub.toLowerCase())
  } catch (k) {
  }
  9 > a.vd.Id && this.Ja.classList.add('old')
}
function bb() {
  this.gk = null;
  var a = this;
  this.g = v.Ga(bb.N);
  var b = v.Ea(this.g);
  this.Zf = b.get('link');
  var c = b.get('copy'),
    b = b.get('close');
  this.Zf.onfocus = function () {
    a.Zf.select()
  };
  c.onclick = function () {
    a.Zf.select();
    return window.document.execCommand('Copy')
  };
  b.onclick = function () {
    A.i(a.qb)
  }
}
function ha(a) {
  function b() {
    var b = g[f];
    a.pl = e ? b : 0;
    d.get('spd').textContent = b + 'x'
  }
  this.Wf = !1;
  var c = this;
  this.g = v.Ga(ha.N);
  var d = v.Ea(this.g);
  this.ti = a;
  d.get('reset').onclick = function () {
    a.ui();
    c.el()
  };
  var e = !1, // pauza (dawniej start w 10000x do analizy, potem kliknięcia)
    f = 2, // 1x
    g = [
      0.1,
      0.5,
      1,
      2,
      3,
      5,
      20,
      50,
      10000
    ];
  b();
  // ikony z fontello (src/styles/icons.scss): znak ⏵ (U+23F5) w Open Sans z Google Fonts jest pusty
  var k = d.get('playicon');
  function setPlayIcon() {
    k.classList.toggle('icon-play', !e);
    k.classList.toggle('icon-pause', e)
  }
  setPlayIcon();
  this.startPlayback = function () {
    if (!e) {
      e = !0;
      markPlayed();
      setPlayIcon();
      b();
    }
  };
  d.get('play').onclick = function () {
    e = !e;
    e && markPlayed();
    setPlayIcon();
    b()
  };
  // skróty (B-36) i nagrywanie (B-54)
  this.togglePlayback = function () {
    d.get('play').onclick()
  };
  this.isPlaying = function () {
    return e
  };
  this.pausePlayback = function () {
    e && d.get('play').onclick()
  };
  d.get('spdup').onclick = function () {
    f += 1;
    var a = g.length - 1;
    f > a && (f = a);
    b()
  };
  d.get('spddn').onclick = function () {
    --f;
    0 > f && (f = 0);
    playSounds = true;
    b()
  };
  this.Er = d.get('time');
  var l = d.get('timebar');
  l.id = "pasek";
  this.Aq = d.get('progbar');
  // checkpoint czas nagrania: ha.Wk(a.mf * a.mh)
  for (var t = d.get('timetooltip'), h = 0, m = a.Vk; h < m.length;) {
    var n = m[h];
    ++h;
    var p = window.document.createElement('div');
    p.className = 'marker';
    p.classList.add('k' + n.kind);
    p.id = "recGoal" + h;
    p.style.left = 100 * n.mj + '%';
    l.appendChild(p);
  };
  l.onclick = function (b) {
    seekReplayNow({ ya: a, je: c }, (b.pageX - l.offsetLeft) / l.clientWidth * a.mf)
  };
  var preview = createTimebarPreview(d.get('framepreview'));
  l.onmousemove = function (b) {
    b = (b.pageX - l.offsetLeft) / l.clientWidth;
    preview.show(a.mf * b, b * l.clientWidth, l.clientWidth);
    t.textContent = ha.Wk(a.mf * a.mh * b);
    return t.style.left = 'calc(' + 100 * b + '% - 30px)'
  };
  // B-54, B-05, B-06: okno nagrywania wycinka
  d.get('clip').onclick = function () {
    this.blur();
    openClipDialog()
  };
  this.fp = d.get('leave');
  this.fp.onclick = function () {
    leaveReplayer();
  }
}
function Q(a) {
  var b = this,
    c = new P('Only humans', '', [
    ]);
  this.g = c.g;
  c.Vd.style.minHeight = '78px';
  Ja.gp().then(function (d) {
    null == Q.xg && (Q.xg = window.document.createElement('div'), c.Vd.appendChild(Q.xg), Q.Dq = d.render(Q.xg, {
      sitekey: a,
      callback: function (a) {
        y.i(Q.Gl, a)
      },
      theme: 'dark'
    }));
    d.reset(Q.Dq);
    Q.Gl = function (a) {
      window.setTimeout(function () {
        y.i(b.Va, a)
      }, 1000);
      Q.Gl = null
    };
    c.Vd.appendChild(Q.xg)
  })
}
function za(a) {
  this.xd = new Map;
  var b = this;
  this.g = v.Ga(za.N);
  this.g.className += ' ' + a.io;
  var c = v.Ea(this.g);
  this.ab = c.get('list');
  this.Vh = c.get('join-btn');
  this.vi = c.get('reset-btn');
  a == p.Ia && this.vi.remove();
  this.Vh.textContent = '' + a.w;
  this.g.ondragover = this.g.Qs = function (a) {
    - 1 != a.dataTransfer.types.indexOf('player') && a.preventDefault()
  };
  this.g.ondrop = function (c) {
    c.preventDefault();
    c = c.dataTransfer.getData('player');
    null != c && (c = K.parseInt(c), null != c && ia.i(b.mg, c, a))
  };
  this.Vh.onclick = function () {
    y.i(b.Kp, a)
  };
  this.vi.onclick = function () {
    y.i(b.ee, a)
  }
}
function cb(a) {
  var b = this;
  this.w = a.w;
  this.yb = a.yb;
  this.$ = a.V;
  this.g = v.Ga(cb.N);
  var c = v.Ea(this.g);
  this.Ze = c.get('name');
  this.rg = c.get('ping');
  try {
    c.get('flag').classList.add('f-' + a.Kd)
  } catch (d) {
  }
  this.Ze.textContent = this.w;
  this.rg.textContent = '' + this.yb;
  this.g.ondragstart = function (a) {
    a.dataTransfer.setData('player', K.ye(b.$))
  };
  this.g.oncontextmenu = function (a) {
    a.preventDefault();
    y.i(b.ff, b.$)
  };
  this.em(a.cb)
}
function db(a, b) {
  var c = this;
  this.g = v.Ga(db.N);
  var d = v.Ea(this.g);
  this.Ze = d.get('name');
  this.Hf = d.get('admin');
  this.Qe = d.get('kick');
  this.nd = d.get('close');
  this.Hf.onclick = function () {
    ia.i(c.Cp, c.Nb, !c.ql)
  };
  this.Qe.onclick = function () {
    y.i(c.ei, c.Nb)
  };
  this.nd.onclick = function () {
    A.i(c.qb)
  };
  this.Nb = a.V;
  this.Ej(a.w);
  this.Dj(a.cb);
  this.Hf.disabled = !b || 0 == this.Nb;
  this.Qe.disabled = !b || 0 == this.Nb
}
function Qb() {
  this.Ah = 0;
  this.vp = 400;
  this.yk = 64;
  this.Vi = 32;
  this.sa = window.document.createElement('canvas');
  this.Qf = window.document.createElement('canvas');
  this.g = window.document.createElement('div');
  this.Qf.width = this.sa.width = this.Vi;
  this.Qf.height = this.sa.height = this.yk;
  this.Eh = this.Qf.getContext('2d', null);
  this.c = this.sa.getContext('2d', null);
  this.c.fillStyle = 'green';
  for (var a = [
  ], b = 0, c = this.Vi; b < c;) ++b,
    a.push(0);
  this.fq = a;
  this.g.appendChild(this.Qf);
  this.g.className = 'graph'
}
function eb() {
  this.jb = null;
  var a = this;
  this.g = v.Ga(eb.N);
  var b = v.Ea(this.g);
  b.get('cancel').onclick = function () {
    A.i(a.ci)
  };
  this.hi = b.get('pick');
  this.bk = b.get('delete');
  this.rk = b.get('export');
  var c = b.get('list'),
    d = b.get('file');
  this.Lg();
  this.hi.onclick = function () {
    null !=
      a.jb && a.jb.Pd().then(function (b) {
        y.i(a.og, b)
      })
  };
  this.bk.onclick = function () {
    if (null != a.jb) {
      var b = a.jb.Lm;
      null != b && (a.jb.Ja.remove(), a.jb = null, b(), a.Lg())
    }
  };
  this.rk.onclick = function () {
    null != a.jb && a.jb.Pd().then(function (a) {
      Ca.br(a.se(), a.w + '.hbs')
    })
  };
  this.ki(c);
  this.vg = Ba.cg(c);
  window.setTimeout(function () {
    a.vg.update()
  }, 0);
  d.onchange = function () {
    var b = d.files;
    if (!(1 > b.length)) {
      var b = b.item(0),
        c = new FileReader;
      c.onload = function () {
        try {
          var b = new h;
          b.Lk(c.result);
          y.i(a.og, b)
        } catch (k) {
          b = k instanceof q ? k.Ta :
            k,
            b instanceof SyntaxError ? y.i(a.fi, 'SyntaxError in line: ' + K.ye(b.lineNumber)) : b instanceof Bb ? y.i(a.fi, b.xp) : y.i(a.fi, 'Error loading stadium file.')
        }
      };
      c.readAsText(b)
    }
  }
}
function fb() {
  var a = this;
  this.g = v.Ga(fb.N);
  var b = v.Ea(this.g);
  b.get('cancel').onclick = function () {
    y.i(a.qb, !1)
  };
  b.get('leave').onclick = function () {
    y.i(a.qb, !0)
  }
}
function gb(a) {
  var b = this;
  this.g = v.Ga(gb.N);
  var c = v.Ea(this.g);
  this.Ze = c.get('title');
  this.oi = c.get('reason');
  //this.yn = c.get('ban-btn');
  this.An = c.get('ban-text');
  this.Qe = c.get('kick');
  this.nd = c.get('close');
  this.yn.onclick = function () {
    b.Aj(!b.Jj)
  };
  this.nd.onclick = function () {
    A.i(b.qb)
  };
  this.Qe.onclick = function () {
    Cb.i(b.ei, b.Nb, b.oi.value, b.Jj)
  };
  this.oi.onkeydown = function (a) {
    return a.stopPropagation()
  };
  this.oi.maxLength = 100;
  this.Nb = a.V;
  this.Ze.textContent = 'Kick ' + a.w;
  this.Aj(!1)
}
function gxd(a) {
  var b = this;
  this.g = v.Ga(gxd.N);
  var c = v.Ea(this.g);
  this.Ze = c.get('title');
  //this.oi = c.get('reason');
  this.yn = c.get('ban-btn');
  this.An = c.get('ban-text');
  this.Qe = c.get('kick');
  this.nd = c.get('close');
  /*this.yn.onclick = function () {
    b.Aj(!b.Jj)
  };*/
  this.nd.onclick = function () {
    A.i(b.qb)
  };
  this.Qe.onclick = function () {
    Cb.i(b.ei, b.Nb, b.oi.value, b.Jj)
  };
  /*this.oi.onkeydown = function (a) {
    return a.stopPropagation()
  };*/
  //this.oi.maxLength = 100;
  this.Nb = a.V;
  this.Ze.textContent = 'Match stats:';
  this.Ze.id = "tytul";
  this.Aj(!1)
}
function exd(a, b, c) {
  var d = this;
  this.g = v.Ga(exd.N);
  var e = v.Ea(this.g);
  e.get('ok');
  e.get('cancel');
  this.Vd = e.get('content');
  for (var f = e.get('title'), e = e.get('buttons'), g = 0, k = 0; k < c.length;) {
    var l = c[k++],
      t = window.document.createElement('button');
    t.textContent = l;
    t.onclick = function (a) {
      return function () {
        y.i(d.Va, a[0])
      }
    }([g++]);
    e.appendChild(t)
  }
  this.Vd.textContent = b;
  f.textContent = a
}
function ja(a) {
  this.ul = this.tl = null;
  this.Fb = new hb;
  this.Gd = !1;
  this.pe = new Xa;
  this.Qa = new Da;
  var b = this;
  this.Wa = new Ya(a);
  this.Fb.Nb = a;
  this.g = v.Ga(ja.N);
  a = v.Ea(this.g);
  this.Jh = a.get('gameplay-section');
  this.hf = a.get('popups');
  this.hf.style.display = 'none';
  v.xe(a.get('chatbox'), this.Qa.g);
  v.xe(a.get('stats'), this.pe.g);
  this.bi = a.get('menu');
  this.bi.onclick = function () {
    b.me(!b.Gd);
    b.bi.blur()
  };
  this.chatToggleBtn = a.get('togglechat');
  this.chatToggleBtn.onclick = function () {
    b.toggleChat();
    b.chatToggleBtn.blur();
  };
  this.Qa.onHiddenChange = function (hidden) {
    b.syncChatHiddenUi(hidden);
  };
  this.syncChatHiddenUi(this.Qa.bf);
  a.get('settings').onclick = function () {
    var a = new aa;
    a.qb = function () {
      b.bb(null)
    };
    b.bb(a.g);
    bringSettings();
  };
  a.get('staty').onclick = function (el) {

    if (lastAnalysis && lastAnalysis.matches.length > 0) replayerHooks.onShowStats(el.currentTarget || el.target, { played: playedSinceOpen });
    else replayerHooks.onMessage('Error: this replay doesn\'t contain any started match.', 'darkred', 4)

  };
  this.Jh.appendChild(this.Fb.g);
  this.Wa.de = function () {
    var a = new fb;
    a.qb = function (a) {
      b.bb(null);
      a && A.i(b.de)
    };
    b.bb(a.g)
  };
  this.Wa.Xp = function () {
    var a = new eb;
    a.ci = function () {
      b.bb(null)
    };
    a.og = function (a) {
      y.i(b.og, a);
      b.bb(null)
    };
    a.fi = function (a) {
      a = new P('Error loading stadium', a, [
        'Ok'
      ]);
      a.Va = function () {
        b.bb(null)
      };
      b.bb(a.g)
    };
    b.bb(a.g)
  }
}
function Rb() {
  this.Da = 0;
  this.hk = this.ik = !1;
  this.Ke = 0;
  this.g = window.document.createElement('div');
  this.g.className = 'game-timer-view';
  this.g.appendChild(this.bq = this.Wd('OVERTIME!', 'overtime'));
  this.g.appendChild(this.zp = this.Wd('0', 'digit'));
  this.g.appendChild(this.yp = this.Wd('0', 'digit'));
  this.g.appendChild(this.Wd(':', null));
  this.g.appendChild(this.dr = this.Wd('0', 'digit'));
  this.g.appendChild(this.cr = this.Wd('0', 'digit'));
  this.g.appendChild(this.Wd('.', null));
  this.g.appendChild(this.dziesiate = this.Wd('0', 'digit'));
  this.g.appendChild(this.setne = this.Wd('0', 'digit'));
  this.g.appendChild(this.tysieczne = this.Wd('0', 'digit'))
}
function hb() {
  this.Nb = - 1;
  this.Eb = new N;
  this.xc = new Rb;
  this.g = v.Ga(hb.N);
  var a = v.Ea(this.g);
  this.Pb = new Db(a.get('red-score'), 0);
  this.Kb = new Db(a.get('blue-score'), 0);
  v.xe(a.get('timer'), this.xc.g);
  v.xe(a.get('canvas'), this.Eb.sa)
}
function Ka(a, b) {
  var c = this;
  this.g = v.Ga(Ka.N);
  var d = v.Ea(this.g);
  this.Bp = d.get('ok');
  this.Bp.onclick = function () {
    A.i(c.Va)
  };
  this.Nl = d.get('replay');
  var e = null != b;
  this.Nl.hidden = !e;
  e && (this.Nl.onclick = function () {
    ba.Yl(b)
  });
  d.get('reason').textContent = a
}
function ib(a) {
  var b = this;
  this.g = v.Ga(ib.N);
  var c = v.Ea(this.g);
  this.vh = c.get('cancel');
  this.Wj = c.get('create');
  this.$e = c.get('name');
  this.kl = c.get('pass');
  this.ai = c.get('max-pl');
  this.Em = c.get('unlisted');
  this.$e.maxLength = 40;
  this.$e.value = a;
  this.$e.oninput = function () {
    b.C()
  };
  this.kl.maxLength = 30;
  this.Em.onclick = function () {
    b.Fj(!b.Fm)
  };
  this.vh.onclick = function () {
    A.i(b.ci)
  };
  this.Wj.onclick = function () {
    if (b.Dc()) {
      var a = b.kl.value;
      '' == a && (a = null);
      y.i(b.Jp, {
        name: b.$e.value,
        password: a,
        qs: b.ai.selectedIndex + 2,
        Ks: b.Fm
      })
    }
  };
  for (a = 2; 21 > a;) c = window.document.createElement('option'),
    c.textContent = '' + a++,
    this.ai.appendChild(c);
  this.ai.selectedIndex = 10;
  this.Fj(!1);
  this.C()
}
function jb() {
  this.g = v.Ga(jb.N);
  var a = v.Ea(this.g);
  this.dc = a.get('log');
  this.vh = a.get('cancel')
}
function kb(a) {
  a = "DefaultName";
  function b() {
    c.Dc() && null != c.cl && c.cl(c.Cb.value);
  }
  var c = this;
}
function lb(a, b) {
  this.Hj = [
  ];
  this.Iq = /[#@][^\s@#]*$/;
  this.Mb = a;
  this.Rp = b;
  a.hidden = !0
}
function Da() {
  function a() {
    null != b.fl && '' != b.gb.value && b.fl(b.gb.value);
    b.gb.value = '';
    b.gb.blur()
  }
  var b = this;
  this.bf = null != n.A && null != n.A.chatHidden ? !!n.A.chatHidden.L() : !1;
  this.classicMode = !1;
  this.dragCleanup = null;
  this.scrollTimer = null;
  this.onHiddenChange = null;
  this.g = v.Ga(Da.N);
  var c = v.Ea(this.g);
  this.dc = c.get('log');
  this.ji = c.get('log-contents') || this.dc;
  this.vg = Ba.cg(this.dc);
  this.gb = c.get('input');
  this.gb.maxLength = 140;
  var sendBtn = c.get('send');
  null != sendBtn && (sendBtn.onclick = a);
  var dragEl = c.get('drag');
  null != dragEl && (dragEl.onmousedown = function (ev) {
    if (b.classicMode || b.bf) return;
    ev.preventDefault();
    cleanupActiveChatDrag();
    var startHeight = b.qk(),
      startY = ev.clientY;
    b.g.classList.add('dragging');
    window.document.body.classList.add('chat-dragging');
    function onMove(moveEv) {
      moveEv.preventDefault();
      var nextHeight = clampChatHeight(Math.round(startHeight + (startY - moveEv.clientY)));
      n.A.chatHeight.Xa(nextHeight);
      b.gb.blur();
      if (b.bf) b.setHidden(!1);
      else b.Af();
    }
    function cleanup() {
      b.g.classList.remove('dragging');
      window.document.body.classList.remove('chat-dragging');
      window.document.removeEventListener('mousemove', onMove, !1);
      window.document.removeEventListener('mouseup', onUp, !1);
      window.removeEventListener('blur', cleanup, !1);
      if (b.dragCleanup === cleanup) b.dragCleanup = null;
      if (activeChatDragCleanup === cleanup) activeChatDragCleanup = null;
    }
    function onUp(upEv) {
      if (null != upEv) onMove(upEv);
      cleanup();
    }
    b.dragCleanup = cleanup;
    registerChatDragCleanup(cleanup);
    window.document.addEventListener('mousemove', onMove, !1);
    window.document.addEventListener('mouseup', onUp, !1);
    window.addEventListener('blur', cleanup, !1);
  });
  this.Bc = new lb(c.get('autocompletebox'), function (a, c) {
    b.gb.value = a;
    b.gb.setSelectionRange(c, c)
  });
  this.gb.onkeydown = function (c) {
    switch (c.keyCode) {
      case 9:
        b.Bc.Mb.hidden || (b.Bc.qo(), c.preventDefault());
        break;
      case 13:
        a();
        break;
      case 27:
        b.Bc.Mb.hidden ? (b.gb.value = '', b.gb.blur()) : b.Bc.Qh();
        break;
      case 38:
        b.Bc.Qj(- 1);
        break;
      case 40:
        b.Bc.Qj(1)
    }
    c.stopPropagation()
  };
  this.gb.onfocus = function () {
    null != b.ig && b.ig(!0)
  };
  this.gb.onblur = function () {
    null != b.ig && b.ig(!1);
    b.Bc.Qh()
  };
  this.gb.oninput = function () {
    b.Bc.Hn(b.gb.value, b.gb.selectionStart)
  };
  this.Af()
}
function mb() {
  this.rf = null;
  var a = this;
  this.g = v.Ga(mb.N);
  var b = v.Ea(this.g);
  b.get('cancel').onclick = function () {
    A.i(a.qb)
  };
  this.wh = b.get('change');
  this.wh.disabled = !0;
  this.wh.onclick = function () {
    null != a.rf && a.Zl(a.rf.index)
  };
  b = b.get('list');
  this.ki(b);
  var c = Ba.cg(b);
  window.setTimeout(function () {
    c.update()
  }, 0)
}
function Ea() {
  this.Xf = !1;
  this.w = '';
  this.uh = 0;
  this.Jf = '';
  this.kb = new ka;
  var a = window.document.createElement('canvas');
  a.width = 64;
  a.height = 64;
  this.rb = a.getContext('2d', null);
  this.Ij = this.rb.createPattern(this.rb.canvas, 'no-repeat');
  this.fo()
}
function Sb() {
  this.xc = 0;
  this.ab = [
  ];
  this.Ar = new R(['Time is',
    'Up!'], 16777215);
  this.Gq = new R(['Red is',
    'Victorious!'], 15035990);
  this.Fq = new R(['Red',
    "Scores!"], 15035990);
  this.Cn = new R(['Blue is',
    'Victorious!'], 625603);
  this.Bn = new R(['Blue',
    'Scores!'], 625603);
  this.eq = new R(['Game',
    'Paused'], 16777215)
}
function R(a, b) {
  for (var c = [
  ], d = 0; d < a.length;) c.push(this.sp(a[d++], b));
  this.We = c
}
function N() {
  this.$c = window.performance.now();
  this.Jg = new Map;
  this.dd = new Map;
  this.zg = 1;
  this.xf = 35;
  this.Ch = 0;
  this.jf = 0;
  this.kf = 1.5;
  this.Ya = new H(0, 0);
  this.viewCenter = this.Ya;
  this.Dk = !1;
  this.td = new Sb;
  this.sa = window.document.createElement('canvas');
  this.sa.mozOpaque = !0;
  this.c = this.sa.getContext('2d', {
    alpha: !1
  });
  getCanvas(this.sa);
  this.Lo = this.c.createPattern(n.Ko, null);
  this.Wn = this.c.createPattern(n.Vn, null);
  this.Un = this.c.createPattern(n.Tn, null)
}
function Tb(a, b) {
  this.gh = null;
  this.Js = 0.025;
  this.ve = this.dh = this.Ef = 0;
  this.Tg = b.createGain();
  this.Tg.gain.value = 0;
  var c = b.createBufferSource();
  c.buffer = a;
  c.connect(this.Tg);
  c.loop = !0;
  c.start()
}
function Ub(a) {
  function b(b) {
    return new Promise(function (d, f) {
      var e = a.file(b).asArrayBuffer();
      return c.c.decodeAudioData(e, d, f)
    })
  }
  var c = this;
  this.c = new AudioContext;
  this.ag = this.c.createGain();
  this.im(n.A.pm.L() ? 1 : 0);
  this.ag.connect(this.c.destination);
  this.ro = Promise.all([b('sounds/chat.ogg').then(function (a) {
    //onsole.log(playSounds);
    //if (playSounds==false) return false;
    return c.Rj = a
  }),
  b('sounds/highlight.wav').then(function (a) {
    return c.zk = a
  }),
  b('sounds/kick.ogg').then(function (a) {
    return c.bp = a
  }),
  b('sounds/goal.ogg').then(function (a) {
    return c.Io = a
  }),
  b('sounds/join.ogg').then(function (a) {
    return c.$o = a
  }),
  b('sounds/leave.ogg').then(function (a) {
    return c.ep = a
  }),
  b('sounds/crowd.ogg').then(function (a) {
    c.ho = a;
    c.Xj = new Tb(c.ho, c.c);
    c.Xj.connect(c.ag)
  })])
}
function Z() {
}
function va() {
}
function Fb() {
}
function Vb(a) {
  this.$c = window.performance.now();
  this.sd = this.De = 0;
  var b = this;
  this.ya = a;
  this.j = new ja(a.uc);
  var c = new Gb(this.j);
  c.ri(a.T);
  window.document.addEventListener('keydown', G(this, this.Bd));
  window.document.addEventListener('keyup', G(this, this.Cd));
  window.requestAnimationFrame(G(this, this.bf));
  this.Gh = window.setInterval(function () {
    b.j.pe.hm(b.sd);
    b.sd = 0
  }, 1000);
  this.uf(n.A.Tb.L());
  this.j.g.classList.add('replayer');
  this.je = new ha(a);
  this.je.Vp = function () {
    c.Lr(a.T)
  };
  this.je.Up = function () {
    b.j.me(null == a.T.K);
    c.ri(a.T)
  };
  this.je.el = function () {
    b.j.Fb.Eb.Xq()
  };
  this.j.g.appendChild(this.je.g)
}
function x() {
}
function u() {
}
function Wb() {
}
function n() {
}
function W() {
  this.Yc = new Map
}
function wa(a, b, c, d) {
  this.w = a;
  this.Ur = d;
  this.Yh = b;
  d = null;
  null != b && (d = b.getItem(a));
  this.Hm = c(d)
}
function Xb() {
}
function Yb() {
  function a(a) {
    return new wa(a, e, function (a) {
      if (null == a) return null;
      try {
        return T.Hh(a)
      } catch (k) {
        return null
      }
    }, function (a) {
      if (null == a) return null;
      try {
        return a.se()
      } catch (k) {
        return null
      }
    })
  }
  function b(a) {
    return new wa(a, e, function (a) {
      return null != a ? '0' != a : !0
    }, function (a) {
      return a ? '1' : '0'
    })
  }
  function c(a, b) {
    return new wa(a, e, function (a) {
      var c = b;
      try {
        null != a && (c = K.parseInt(a))
      } catch (t) {
      }
      return c
    }, function (a) {
      return '' + a
    })
  }
  function d(a, b, c) {
    return new wa(a, e, function (a) {
      return null == a ? b : U.Qc(a, c)
    }, function (a) {
      return a
    })
  }
  function f(a, b) {
    return new wa(a, e, function (a) {
      var c = b;
      try {
        if (null != a) {
          var parsed = parseFloat(a);
          if (parsed == parsed) c = parsed;
        }
      } catch (t) {
      }
      return c
    }, function (a) {
      return '' + a
    })
  }
  function g(a, b) {
    return new wa(a, e, function (a) {
      return null != a ? '1' == a : b
    }, function (a) {
      return a ? '1' : '0'
    })
  }
  var e = Xb.Pm();
  this.fe = d('player_name', '', 25);
  this.Tb = c('view_mode', - 1);
  this.Fh = c('fps_limit', 0);
  this.sh = d('avatar', null, 2);
  d('rctoken', null, 1024);
  this.xm = b('team_colors');
  this.Ak = b('show_indicators');
  this.pm = b('sound_main');
  this.Hi = b('sound_chat');
  this.om = b('sound_highlight');
  this.nm = b('sound_crowd');
  this.Gj = d('player_auth_key', null, 1024);
  this.rd = c('extrapolation', 0);
  this.Sl = f('resolution_scale', 1);
  this.lm = b('show_avatars');
  this.showLiveRating = g('show_live_rating', !1);
  this.liveRatingMode = d('live_rating_mode', 'live', 16);
  this.chatHeight = c('chat_height', 160);
  this.chatOpacity = f('chat_opacity', 0.8);
  this.chatBgMode = d('chat_bg_mode', 'compact', 50);
  this.chatHidden = g('chat_hidden', !1);
  this.uiStyle = d('player_ui_style', 'auto', 20);
  this.Me = a('geo');
  this.Ne = a('geo_override');
  this.tg = function () {
    return new wa('player_keys', e, function (a) {
      if (null == a) return W.$j();
      try {
        return W.Hh(a)
      } catch (g) {
        return W.$j()
      }
    }, function (a) {
      try {
        return a.se()
      } catch (g) {
        return null
      }
    })
  }()
}
function T() {
  this.ub = '';
  this.Ec = this.Gc = 0
}
function Ra() {
  this.$d = this.Yf = 0;
  window.document.addEventListener('focusout', G(this, this.al))
}
function Gb(a, b) {
  this.Rh = null;
  this.j = a;
  null != b && (this.Rh = '@' + J.replace(b, ' ', '_'))
}
function ba(a) {
  this.Nf = null;
  this.Ik = this.zh = !1;
  this.$c = window.performance.now();
  this.Ed = null;
  this.De = 0;
  this.Jn = new tb(3, 1000);
  this.ob = new Ra;
  this.Bg = 'Waiting for link';
  this.xi = this.am = !1;
  this.sd = 0;
  var b = this;
  this.Of = new ub(a, function (a) {
    b.j.Qa.Gb(a)
  });
  this.ya = a;
  a.T.ko = function (c) {
    b.am != c && (b.am = c, c = ta.la(c), a.ra(c))
  };
  this.j = new ja(a.uc);
  this.Ih = new Gb(this.j, a.T.na(a.uc).w);
  this.Ih.ri(a.T);
  this.j.Qa.fl = G(this, this.Gp);
  this.j.Qa.ig = G(this, this.Fp);
  window.document.addEventListener('keydown', G(this, this.Bd));
  window.document.addEventListener('keyup', G(this, this.Cd));
  window.onbeforeunload = function () {
    return 'Are you sure you want to leave the room?'
  };
  this.ob.ng = function (b) {
    a.ra(b)
  };
  this.j.Wa.aq = function (b) {
    b = da.la(1, b);
    a.ra(b)
  };
  this.j.Wa.Tp = function (b) {
    b = da.la(0, b);
    a.ra(b)
  };
  this.j.og = function (b) {
    b = qa.la(b);
    a.ra(b)
  };
  this.j.Wa.Yp = function () {
    a.ra(new Ma)
  };
  this.j.Wa.Zp = function () {
    a.ra(new La)
  };
  this.j.Wa.Mp = function () {
    b.Bm()
  };
  this.j.Wa.mg = function (b, c) {
    var d = S.la(b, c);
    a.ra(d)
  };
  this.j.Wa.ee = G(this, this.Wq);
  this.j.Wa.Dp = function () {
    a.ra(new Qa)
  };
  this.j.Wa.Pp = function () {
    ba.Bq(a)
  };
  this.j.Wa.$p = function (b) {
    b = pa.la(b);
    a.ra(b)
  };
  this.j.Wa.ff = function (c) {
    var d = a.T.na(c);
    if (null != d) {
      var e = new db(d, b.xi);
      e.qb = function () {
        b.j.bb(null)
      };
      e.Cp = function (b, c) {
        var d = sa.la(b, c);
        a.ra(d)
      };
      e.ei = function () {
        b.vr(d)
      };
      b.j.bb(e.g, function () {
        e.C(a.T, b.xi)
      })
    }
  };
  this.j.Wa.Wp = function () {
    var a = new bb;
    a.qb = function () {
      b.j.bb(null)
    };
    b.j.bb(a.g, function () {
      a.nr(b.Bg)
    })
  };
  this.j.Wa.Qp = function () {
    if (null == b.Ed) b.zr();
    else {
      var a = b.Ed.stop();
      b.Ed = null;
      ba.Yl(a)
    }
    b.j.Wa.rr(null != b.Ed)
  };
  window.requestAnimationFrame(G(this, this.bf));
  this.Gh = window.setInterval(function () {
    b.j.pe.hm(b.sd);
    b.sd = 0
  }, 1000);
  this.Qr = window.setInterval(function () {
    a.C()
  }, 50);
  this.uf();
  var c = n.A.rd.L(),
    c = - 200 > c ? - 200 : 200 < c ? 200 : c;
  if (0 != c) {
    var d = n.A.rd.L();
    a.gm(d);
    this.j.Qa.Gb('Extrapolation set to ' + c + ' msec');
  }
}
function Ha() {
}
function ub(a, b) {
  this.ya = a;
  this.ba = b
}
function Hb() {
}
function tb(a, b) {
  this.Nj = a;
  this.Si = b;
  this.oc = a;
  this.Ve = window.performance.now()
}
function A() {
}
function M() {
}
function Ib(a) {
  this.Yb = a.slice()
}
function Zb() {
}
function $b(a) {
  this.xj = new Map;
  this.Ho = new tb(100, 16);
  this.yg = !1;
  this.yb = 0;
  this.pa = a;
  a = w.ha(8);
  a.s(Math.random());
  this.He = a.Sb()
}
function Lb(a) {
  this.Kj = new Map;
  this.Ib = null;
  this.fg = 32;
  this.Ie = new Map;
  this.ac = [
  ];
  this.wi = 4;
  this.Mn = 600;
  var b = this;
  V.call(this, a.state);
  this.tp = a.ij;
  this.Sr = a.version;
  this.up = 1;
  this.Jk = this.uc = 0;
  this.Li = window.performance.now();
  this.Ic = new Sa(this.tp, a.iceServers, Zb.Km, a.gn);
  this.Ic.Vj = G(this, this.Oo);
  this.Ic.bl = function (a) {
    b.Lp(a)
  };
  this.Ic.kg = function (a) {
    y.i(b.kg, a)
  };
  this.Ic.ef = function (a, d) {
    null != b.ef && b.ef(a, d)
  }
}
function xa(a, b) {
  this.Di = [
  ];
  this.pi = [
  ];
  this.ug = new Ia;
  this.Ap = 1;
  this.pd = this.zm = 0;
  this.Qi = new Mb(50);
  this.sg = new Mb(50);
  this.nn = 1000;
  this.ek = '';
  var c = this;
  V.call(this, b.state);
  this.Uh = b.Ms;
  this.Je = b.ds;
  var d = null,
    d = function (e) {
      c.tf(0);
      var f = w.ha();
      f.Ub(b.version);
      f.Db(b.password);
      c.pc = new wb(b.ij, b.iceServers, a, Zb.Km, f, b.gn);
      c.pc.rh = e;
      c.pc.zd = function (a) {
        c.pc = null;
        c.pa = a;
        a.lg = function (a) {
          a = new F(new DataView(a));
          c.uq(a)
        };
        a.cf = function () {
          3 != c.pd && y.i(c.df, xb.ih('Connection closed'));
          c.ia()
        };
        a = window.setTimeout(function () {
          y.i(c.df, xb.ih('Game state timeout'));
          c.ia()
        }, 10000);
        c.re = a;
        c.tf(2)
      };
      c.pc.gl = function () {
        c.tf(1)
      };
      var g = !1;
      c.pc.Zk = function () {
        return g = !0
      };
      c.pc.bd = function (a) {
        if (!e && 1 == c.pd && g) A.i(c.Sp),
          d(!0);
        else {
          var b = wb.Do(a);
          switch (a.nb) {
            case 0:
              a = xb.jh;
              break;
            case 1:
              a = xb.lh(a.code);
              break;
            case 2:
              a = xb.hh;
              break;
            default:
              a = xb.ih(b)
          }
          y.i(c.df, a);
          c.ia(b)
        }
      }
    };
  d(null != b.cn && b.cn)
}
function ac(a, b) {
  this.Xm = 0;
  this.version = 1;
  this.ah = 0;
  this.Nd = w.ha(1000);
  this.Df = w.ha(16384);
  var c = this;
  this.version = b;
  var d = this.ah = a.Y;
  this.hj = a;
  a.T.ga(this.Df);
  a.fc = function (b) {
    var e = a.Y;
    c.Df.lb(e - d);
    d = e;
    c.Df.Ub(b.P);
    m.lj(b, c.Df)
  };
  this.Nd.Ub(0);
  var e = this.ah;
  a.T.km(function (b) {
    var d = a.Y;
    c.Nd.lb(d - e);
    c.Nd.l(b);
    c.Xm++;
    e = d
  })
}
function bc() {
}
function Mb(a) {
  this.rs = a;
  this.$a = [
  ]
}
function lc() {
}
function zb() {
}
function v() {
}
function Db(a, b) {
  this.Ja = a;
  this.value = b;
  a.textContent = '' + b
}
function Ca() {
}
function mc() {
}
function Ba() {
}
function Ja() {
}
function I() {
}
function Nb(a) {
  this.gd = null;
  this.Eq = 10000;
  this.wd = !0;
  var b = this;
  a.Tj();
  this.Ra = a.Ra;
  this.Vc = a.Vc;
  this.oe = a.oe;
  this.gd = a.gd;
  this.ym = window.performance.now();
  var c = null,
    c = function () {
      var a = b.Eq - b.Br();
      0 >= a ? b.ia() : (window.clearTimeout(b.Am), a = window.setTimeout(c, a + 1000), b.Am = a)
    };
  c();
  this.Ra.oniceconnectionstatechange = function () {
    var a = b.Ra.iceConnectionState;
    'closed' != a && 'failed' != a || b.ia()
  };
  a = 0;
  for (var d = this.Vc; a < d.length;) {
    var e = d[a];
    ++a;
    e.onmessage = function (a) {
      b.wd && (b.ym = window.performance.now(), null != b.lg && b.lg(a.data))
    };
    e.onclose = function () {
      b.ia()
    }
  }
}
function nc() {
}
function Sa(a, b, c, d) {
  this.th = new Set;
  this.If = new Set;
  this.Ag = this.nf = this.dm = !1;
  this.Mc = null;
  this.$ = '';
  this.$q = 50000;
  this.Zq = 10000;
  this.od = new Map;
  this.xr = a;
  this.Vf = b;
  this.In = c;
  this.Dg = d;
  null == this.Dg && (this.Dg = '');
  this.Ji()
}
function Va(a, b, c) {
  this.gd = this.re = null;
  this.oe = [
  ];
  this.ak = 0;
  this.hl = !1;
  this.Uf = [
  ];
  this.Vc = [
  ];
  var d = this;
  this.Ra = new RTCPeerConnection({
    iceServers: b
  }, Va.Yn);
  this.Sh = new Promise(function (a) {
    d.Vo = a
  });
  this.Ra.onicecandidate = function (a) {
    null == a.candidate ? d.Vo(d.Uf) : (a = a.candidate, null != a.candidate && '' != a.candidate && (null != d.jg && d.jg(a), d.Uf.push(a)))
  };
  for (b = 0; b < c.length;) this.co(c[b++]);
  this.$ = a
}
function wb(a, b, c, d, e, f) {
  this.rh = this.yh = !1;
  var g = this;
  this.pa = new Va(0, b, d);
  this.pa.bd = function () {
    g.Oe(Ob.jh)
  };
  this.pa.zd = function () {
    null != g.zd && g.zd(new Nb(g.pa));
    g.pa = null;
    g.Uj()
  };
  this.pa.di = function (b) {
    g.jr = b;
    g.X = new WebSocket(a + 'client?id=' + c + (null == f ? '' : '&token=' + f));
    g.X.binaryType = 'arraybuffer';
    g.X.onclose = function (a) {
      g.yh || g.Oe(Ob.lh(a.code))
    };
    g.X.onerror = function () {
      g.yh || g.Oe(Ob.Error)
    };
    g.X.onmessage = G(g, g.Ph);
    g.X.onopen = function () {
      null != g.gl && g.gl();
      g.pa.Mi();
      g.Bi(g.jr, g.pa.Uf, e);
      g.pa.jg = G(g, g.yi);
      g.pa.Sh.then(function () {
        g.Nc(0, null)
      })
    }
  };
  this.pa.eo()
}
function fc(a, b) {
  this.r = new RegExp(a, b.split('u').join(''))
}
function ga() {
  return r.Be(this, '')
}
function G(a, b) {
  if (null == b) return null;
  null == b.oh && (b.oh = rc++);
  var c;
  null == a.ej ? a.ej = {
  }
    : c = a.ej[b.oh];
  null == c && (c = b.bind(a), a.ej[b.oh] = c);
  return c
}
var X;
fc.b = !0;
fc.prototype = {
  match: function (a) {
    this.r.global && (this.r.lastIndex = 0);
    this.r.nc = this.r.exec(a);
    this.r.bh = a;
    return null != this.r.nc
  },
  Wm: function (a) {
    if (null != this.r.nc && 0 <= a && a < this.r.nc.length) return this.r.nc[a];
    throw new q('EReg::matched');
  },
  ps: function () {
    if (null == this.r.nc) throw new q('No string matched');
    return {
      mj: this.r.nc.index,
      ms: this.r.nc[0].length
    }
  },
  os: function (a, b, c) {
    null == c && (c = - 1);
    if (this.r.global) {
      this.r.lastIndex = b;
      this.r.nc = this.r.exec(0 >
        c ? a : D.substr(a, 0, b + c));
      if (b = null != this.r.nc) this.r.bh = a;
      return b
    }
    if (c = this.match(0 > c ? D.substr(a, b, null) : D.substr(a, b, c))) this.r.bh = a,
      this.r.nc.index += b;
    return c
  },
  f: fc
};
Math.b = !0;
var Ob = Ab['bas.basnet.FailReason'] = {
  Gf: !0,
  nh: [
    'PeerFailed',
    'Rejected',
    'Cancelled',
    'Error'
  ],
  jh: {
    nb: 0,
    eb: 'bas.basnet.FailReason',
    toString: ga
  },
  lh: (X = function (a) {
    return {
      nb: 1,
      code: a,
      eb: 'bas.basnet.FailReason',
      toString: ga
    }
  }, X.Ae = [
    'code'
  ], X),
  hh: {
    nb: 2,
    eb: 'bas.basnet.FailReason',
    toString: ga
  },
  Error: {
    nb: 3,
    eb: 'bas.basnet.FailReason',
    toString: ga
  }
};
wb.b = !0;
wb.Do = function (a) {
  switch (a.nb) {
    case 0:
      return 'Failed';
    case 1:
      return pc.description(a.code);
    case 2:
      return '';
    case 3:
      return 'Master connection error'
  }
};
wb.prototype = {
  Gn: function () {
    this.Oe(Ob.hh)
  },
  Uj: function () {
    null != this.X && (this.X.onclose = null, this.X.onmessage = null, this.X.onerror = null, this.X.onopen = null, this.X.close(), this.X = null);
    null != this.pa && (this.pa.ia(), this.pa = null)
  },
  Oe: function (a) {
    null != this.bd && this.bd(a);
    this.Uj()
  },
  Ph: function (a) {
    a = new F(new DataView(a.data));
    var b = a.B();
    0 < a.o.byteLength - a.a && (a = new F(new DataView(pako.inflateRaw(a.sb()).buffer), !1));
    switch (b) {
      case 1:
        for (var b = a.ic(), c = a.wg(), d = [
        ], e = 0; e < c.length;) d.push(new RTCIceCandidate(c[e++]));
        this.Oh(b, d, a);
        break;
      case 4:
        this.Nh(new RTCIceCandidate(a.wg()))
    }
  },
  Oh: function (a, b) {
    var c = this;
    this.pa.Mi(this.rh ? 10000 : 4000);
    this.yh = !0;
    null != this.Zk && this.Zk();
    this.pa.Ra.setRemoteDescription(new RTCSessionDescription({
      sdp: a,
      type: 'answer'
    }), function () {
      for (var a = 0; a < b.length;) c.pa.Ra.addIceCandidate(b[a++])
    }, function () {
      c.Oe(Ob.Error)
    })
  },
  Nh: function (a) {
    this.pa.Ra.addIceCandidate(a)
  },
  Nc: function (a, b) {
    if (null != this.X) {
      var c = w.ha(32, !1);
      c.l(a);
      null != b && c.Vb(pako.deflateRaw(b.Sb()));
      this.X.send(c.Hd())
    }
  },
  Bi: function (a, b, c) {
    var d = w.ha(32, !1);
    d.l(this.rh ? 1 : 0);
    d.mc(a.sdp);
    d.Ng(b);
    null != c && d.Vb(c.Sb());
    this.Nc(1, d)
  },
  yi: function (a) {
    var b = w.ha(32, !1);
    b.Ng(a);
    this.Nc(4, b)
  },
  f: wb
};
Va.b = !0;
Va.prototype = {
  Mi: function (a) {
    null == a && (a = 10000);
    window.clearTimeout(this.re);
    this.re = window.setTimeout(G(this, this.To), a)
  },
  bo: function (a, b) {
    var c = this;
    this.ck(this.Ra.setRemoteDescription(a).then(function () {
      return c.Ra.createAnswer()
    }), b, 500)
  },
  eo: function () {
    this.ck(this.Ra.createOffer(), [
    ], 1000)
  },
  ck: function (a, b, c) {
    var d = this;
    a.then(function (a) {
      return d.Ra.setLocalDescription(a).then(function () {
        return a
      })
    }).then(function (a) {
      function e() {
        return a
      }
      for (var g = 0; g < b.length;) d.yj(b[g++]);
      return lc.Dr(d.Sh, c).then(e, e)
    }).then(function (a) {
      d.di(a)
    })['catch'](function () {
      d.Tf()
    })
  },
  co: function (a) {
    var b = this,
      c = {
        id: this.Vc.length,
        negotiated: !0,
        ordered: a.kj
      };
    a.reliable || (c.maxRetransmits = 0);
    a = this.Ra.createDataChannel(a.name, c);
    a.binaryType = 'arraybuffer';
    a.onopen = function () {
      for (var a = 0, c = b.Vc; a < c.length;) if ('open' != c[a++].readyState) return;
      null != b.zd && b.zd()
    };
    a.onclose = function () {
      b.Tf()
    };
    a.onmessage = function () {
      b.Tf()
    };
    this.Vc.push(a)
  },
  yj: function (a) {
    var b = this;
    window.setTimeout(function () {
      return b.Ra.addIceCandidate(a)
    }, this.ak)
  },
  To: function () {
    this.Tf()
  },
  Tf: function () {
    null != this.bd && this.bd();
    this.ia()
  },
  ia: function () {
    this.Tj();
    this.Ra.close()
  },
  Tj: function () {
    window.clearTimeout(this.re);
    this.di = this.zd = this.jg = this.bd = null;
    this.Ra.onicecandidate = null;
    this.Ra.ondatachannel = null;
    this.Ra.onsignalingstatechange = null;
    this.Ra.oniceconnectionstatechange = null;
    for (var a = 0, b = this.Vc; a < b.length;) {
      var c = b[a];
      ++a;
      c.onopen = null;
      c.onclose = null;
      c.onmessage = null
    }
  },
  f: Va
};
var gc = Ab['bas.basnet.ConnectionRequestResponse'] = {
  Gf: !0,
  nh: [
    'Accept',
    'Reject'
  ],
  hn: {
    nb: 0,
    eb: 'bas.basnet.ConnectionRequestResponse',
    toString: ga
  },
  kh: (X = function (a) {
    return {
      nb: 1,
      reason: a,
      eb: 'bas.basnet.ConnectionRequestResponse',
      toString: ga
    }
  }, X.Ae = [
    'reason'
  ], X)
};
Sa.b = !0;
Sa.vk = function (a) {
  try {
    var b = nc.gf(a.candidate);
    if ('srflx' == b.Jr) return b.Xo
  } catch (c) {
  }
  return null
};
Sa.prototype = {
  ia: function () {
    window.clearTimeout(this.Ul);
    window.clearTimeout(this.ke);
    this.ke = null;
    window.clearInterval(this.ol);
    this.X.onmessage = null;
    this.X.onerror = null;
    this.X.onclose = null;
    this.X.onopen = null;
    this.X.close();
    this.X = null;
    this.qk()
  },
  Fi: function (a) {
    var b = this;
    if (null != this.Mc || null != a) {
      if (null != this.Mc && null != a && this.Mc.byteLength == a.byteLength) {
        for (var c = new Uint8Array(this.Mc), d = new Uint8Array(a), e = !1, f = 0, g = this.Mc.byteLength; f < g;) {
          var k = f++;
          if (c[k] != d[k]) {
            e = !0;
            break
          }
        }
        if (!e) return
      }
      this.Mc = a.slice(0);
      this.Ag = !0;
      null != this.X && 1 == this.X.readyState && null == this.ke && (this.Ai(), this.ke = window.setTimeout(function () {
        b.ke = null;
        1 == b.X.readyState && b.Ag && b.Ai()
      }, 10000))
    }
  },
  Ei: function (a) {
    function b() {
      null != c.X && 1 == c.X.readyState && c.nf != c.dm && c.cm();
      c.Ql = null
    }
    var c = this;
    this.nf = a;
    null == this.Ql && (b(), this.Ql = window.setTimeout(b, 1000))
  },
  Ji: function (a) {
    function b(a) {
      a = a.sitekey;
      if (null == a) throw new q(null);
      null != d.ef && d.ef(a, function (a) {
        d.Ji(a)
      })
    }
    function c(a) {
      var b = a.url;
      if (null == b) throw new q(null);
      a = a.token;
      if (null == a) throw new q(null);
      d.X = new WebSocket(b +
        '?token=' + a);
      d.X.binaryType = 'arraybuffer';
      d.X.onopen = function () {
        d.So()
      };
      d.X.onclose = function (a) {
        d.Mh(4001 != a.code)
      };
      d.X.onerror = function () {
        d.Mh(!0)
      };
      d.X.onmessage = G(d, d.Ph)
    }
    null == a && (a = '');
    var d = this;
    M.zl(this.xr, 'token=' + this.Dg + '&rcr=' + a, M.vj).then(function (a) {
      switch (a.action) {
        case 'connect':
          c(a);
          break;
        case 'recaptcha':
          b(a)
      }
    })['catch'](function () {
      d.Mh(!0)
    })
  },
  So: function () {
    var a = this;
    null != this.Mc && this.Ai();
    0 != this.nf && this.cm();
    this.ol = window.setInterval(function () {
      a.zi()
    }, 40000)
  },
  Ph: function (a) {
    a = new F(new DataView(a.data), !1);
    switch (a.B()) {
      case 1:
        this.Oh(a);
        break;
      case 4:
        this.Nh(a);
        break;
      case 5:
        this.No(a);
        break;
      case 6:
        this.Qo(a)
    }
  },
  Oh: function (a) {
    var b = a.hb(),
      c = U.Zr(a.sb(a.B())),
      d,
      e,
      f;
    try {
      a = new F(new DataView(pako.inflateRaw(a.sb()).buffer), !1);
      d = 0 != a.B();
      e = a.ic();
      for (var g = a.wg(), k = [
      ], l = 0; l < g.length;) k.push(new RTCIceCandidate(g[l++]));
      f = k
    } catch (t) {
      this.sf(b, 0);
      return
    }
    this.Ro(b, c, e, f, a, d)
  },
  Ro: function (a, b, c, d, e, f) {
    var g = this;
    if (16 <= this.od.size) this.sf(a, 4104);
    else if (this.th.has(b)) this.sf(a, 4102);
    else {
      for (var k = [
      ], l = 0; l < d.length;) {
        var t = Sa.vk(d[l++]);
        if (null != t) {
          if (this.If.has(t)) {
            this.sf(a, 4102);
            return
          }
          k.push(t)
        }
      }
      if (null != this.Vj && (l = new F(e.o), l.a = e.a, e = this.Vj(b, l), 1 == e.nb)) {
        this.sf(a, e.reason);
        return
      }
      var h = new Va(a, this.Vf, this.In);
      f && (h.ak = 2500);
      h.oe = k;
      h.gd = b;
      this.od.set(a, h);
      h.bd = function () {
        g.Nc(0, h, null);
        g.od['delete'](h.$)
      };
      h.zd = function () {
        g.od['delete'](h.$);
        g.Nc(0, h, null);
        null != g.bl && g.bl(new Nb(h))
      };
      h.di = function (a) {
        g.Bi(h, a, h.Uf, null);
        h.Sh.then(function () {
          g.Nc(0, h, null)
        });
        h.jg = function (a) {
          g.yi(h, a)
        }
      };
      h.Mi();
      h.bo(new RTCSessionDescription({
        sdp: c,
        type: 'offer'
      }), d)
    }
  },
  Nh: function (a) {
    var b = a.hb(),
      c;
    try {
      a = new F(new DataView(pako.inflateRaw(a.sb()).buffer), !1),
        c = new RTCIceCandidate(a.wg())
    } catch (d) {
      return
    }
    this.Mo(b, c)
  },
  Mo: function (a, b) {
    var c = this.od.get(a);
    if (null != c) {
      var d = Sa.vk(b);
      if (null != d && (c.oe.push(d), this.If.has(d))) return;
      c.yj(b)
    }
  },
  No: function (a) {
    this.$ = a.ie(a.B());
    null != this.kg && this.kg(this.$)
  },
  Qo: function (a) {
    this.Dg = a.ie(a.o.byteLength - a.a)
  },
  Nc: function (a, b, c) {
    if (!b.hl) {
      0 ==
        a && (b.hl = !0);
      b = b.$;
      var d = w.ha(32, !1);
      d.l(a);
      d.tb(b);
      null != c && d.Vb(pako.deflateRaw(c.Sb()));
      this.X.send(d.Hd())
    }
  },
  sf: function (a, b) {
    var c = w.ha(16, !1);
    c.l(0);
    c.tb(a);
    c.Ub(b);
    this.X.send(c.Hd())
  },
  zi: function () {
    var a = w.ha(1, !1);
    a.l(8);
    this.X.send(a.Hd())
  },
  Ai: function () {
    this.Ag = !1;
    var a = w.ha(256, !1);
    a.l(7);
    null != this.Mc && a.Mg(this.Mc);
    this.X.send(a.Hd())
  },
  cm: function () {
    var a = w.ha(2, !1);
    a.l(9);
    a.l(this.nf ? 1 : 0);
    this.X.send(a.Hd());
    this.dm = this.nf
  },
  Bi: function (a, b, c, d) {
    var e = w.ha(32, !1);
    e.mc(b.sdp);
    e.Ng(c);
    null != d && e.Vb(d.Sb());
    this.Nc(1, a, e)
  },
  yi: function (a, b) {
    var c = w.ha(32, !1);
    c.Ng(b);
    this.Nc(4, a, c)
  },
  qk: function () {
    for (var a = this.od.values(), b = a.next(); !b.done;) {
      var c = b.value,
        b = a.next();
      c.ia()
    }
    this.od.clear()
  },
  Mh: function (a) {
    var b = this;
    this.qk();
    window.clearTimeout(this.ke);
    this.ke = null;
    this.Ag = !1;
    window.clearInterval(this.ol);
    window.clearTimeout(this.Ul);
    a && (this.Ul = window.setTimeout(function () {
      b.Ji()
    }, this.Zq + Math.random() * this.$q | 0))
  },
  zn: function (a) {
    for (var b = 0, c = a.oe; b < c.length;) this.If.add(c[b++]);
    null != a.gd && this.th.add(a.gd);
    return {
      Rs: a.oe,
      Ps: a.gd
    }
  },
  Ud: function () {
    this.If.clear();
    this.th.clear()
  },
  f: Sa
};
nc.b = !0;
nc.gf = function (a) {
  a = a.split(' ');
  if ('typ' != a[6]) throw new q(null);
  return {
    Jr: a[7],
    Xo: a[4]
  }
};
Nb.b = !0;
Nb.prototype = {
  Br: function () {
    return window.performance.now() - this.ym
  },
  Rb: function (a, b) {
    if (this.wd) {
      var c = this.Vc[a];
      if ('open' == c.readyState) {
        var d = b.Kg();
        try {
          c.send(d)
        } catch (e) {
          window.console.log(e instanceof q ? e.Ta : e)
        }
      }
    }
  },
  ia: function () {
    window.clearTimeout(this.Am);
    this.wd && (this.wd = !1, this.Ra.close(), null != this.cf && this.cf())
  },
  f: Nb
};
var pc = {
  b: !0,
  description: function (a) {
    switch (a) {
      case 4001:
        return 'The room was closed.';
      case 4100:
        return 'The room is full.';
      case 4101:
        return 'Wrong password.';
      case 4102:
        return 'You are banned from this room.';
      case 4103:
        return 'Incompatible game version.';
      default:
        return 'Connection closed (' + a + ')'
    }
  }
};
I.b = !0;
I.yo = function () {
  try {
    return window.crypto.subtle.generateKey(I.qh, !0, [
      'sign',
      'verify'
    ]).then(function (a) {
      var b = a.privateKey;
      return window.crypto.subtle.exportKey('jwk', b).then(function (a) {
        var c = a.y,
          e = a.d,
          f = new I;
        f.Yi = a.x;
        f.Zi = c;
        f.Zj = e;
        f.Al = b;
        return f
      })
    })
  } catch (a) {
    return Promise.reject(a instanceof q ? a.Ta : a)
  }
};
I.xo = function (a) {
  a = a.split('.');
  if (4 != a.length || 'idkey' != a[0]) return Promise.reject('Invalid id format');
  var b = a[1],
    c = a[2],
    d = a[3];
  return I.Xr(b, c, d).then(function (a) {
    var e = new I;
    e.Yi = b;
    e.Zi = c;
    e.Zj = d;
    e.Al = a;
    return e
  })
};
I.Rr = function (a, b) {
  try {
    var c = new F(new DataView(a.buffer, a.byteOffset, a.byteLength), !1);
    c.B();
    var d = c.sb(c.Ob()),
      e = c.sb(),
      f = new F(new DataView(d.buffer, d.byteOffset, d.byteLength), !1),
      g = f.ic(),
      k = f.ic(),
      l = f.sb();
    if (l.byteLength != b.byteLength) return Promise.reject(null);
    for (var c = 0, t = l.byteLength; c <
      t;) {
      var h = c++;
      if (l[h] != b[h]) return Promise.reject(null)
    }
    return I.Wr(g, k).then(function (a) {
      return window.crypto.subtle.verify(I.mm, a, e, d)
    }).then(function (a) {
      if (!a) throw new q(null);
      return g
    })
  } catch (jc) {
    return Promise.reject(jc instanceof q ? jc.Ta : jc)
  }
};
I.Xr = function (a, b, c) {
  try {
    return window.crypto.subtle.importKey('jwk', {
      crv: 'P-256',
      ext: !0,
      key_ops: [
        'sign'
      ],
      kty: 'EC',
      d: c,
      x: a,
      y: b
    }, I.qh, !0, [
      'sign'
    ])
  } catch (d) {
    return Promise.reject(d instanceof q ? d.Ta : d)
  }
};
I.Wr = function (a, b) {
  try {
    return window.crypto.subtle.importKey('jwk', {
      crv: 'P-256',
      ext: !0,
      key_ops: [
        'verify'
      ],
      kty: 'EC',
      x: a,
      y: b
    }, I.qh, !0, [
      'verify'
    ])
  } catch (c) {
    return Promise.reject(c instanceof q ? c.Ta : c)
  }
};
I.prototype = {
  Ir: function () {
    return 'idkey.' + this.Yi + '.' + this.Zi + '.' + this.Zj
  },
  wr: function (a) {
    try {
      var b = w.ha(1024);
      b.l(1);
      var c = b.a;
      b.Ub(0);
      var d = b.a;
      b.mc(this.Yi);
      b.mc(this.Zi);
      b.Vb(a);
      var e = b.a - d;
      b.o.setUint16(c, e, b.Sa);
      var f = new Uint8Array(b.o.buffer, b.o.byteOffset + d, e);
      return window.crypto.subtle.sign(I.mm, this.Al, f).then(function (a) {
        b.Mg(a);
        return b.Sb()
      })
    } catch (g) {
      return Promise.reject(g instanceof q ? g.Ta : g)
    }
  },
  f: I
};
Ja.b = !0;
Ja.gp = function () {
  if (null != Ja.li) return Ja.li;
  Ja.li = new Promise(function (a, b) {
    var c = window.grecaptcha;
    null != c ? a(c) : (c = window.document.createElement('script'), c.src = 'https://www.google.com/recaptcha/api.js?onload=___recaptchaload&render=explicit', window.document.head.appendChild(c), window.___recaptchaload = function () {
      a(window.grecaptcha)
    }, c.onerror = function () {
      b(null)
    })
  });
  return Ja.li
};
Ba.b = !0;
Ba.cg = function (a) {
  // CHECKPOINT overwrite bo nie mogę perfectscrollbara
  return true;
};
mc.b = !0;
mc.ts = function () {
  var a = window;
  a.RTCPeerConnection = a.webkitRTCPeerConnection || a.mozRTCPeerConnection || a.RTCPeerConnection;
  a.RTCIceCandidate = a.webkitRTCIceCandidate || a.mozRTCIceCandidate || a.RTCIceCandidate;
  a.RTCSessionDescription = a.webkitRTCSessionDescription || a.mozRTCSessionDescription || a.RTCSessionDescription;
  var b = new RTCPeerConnection({
    iceServers: [
    ]
  });
  try {
    b.createAnswer()['catch'](function () {
    })
  } catch (e) {
    var a = a.RTCPeerConnection.prototype,
      c = a.createOffer,
      d = a.createAnswer;
    a.createOffer = function (a) {
      var b = this;
      return new Promise(function (d, e) {
        c.call(b, d, e, a)
      })
    };
    a.createAnswer = function (a) {
      var b = this;
      return new Promise(function (c, e) {
        d.call(b, c, e, a)
      })
    }
  }
};
Ca.b = !0;
Ca.ar = function (a, b) {
  Ca.Xl(new Blob([a], {
    type: 'octet/stream'
  }), b)
};
Ca.br = function (a, b) {
  Ca.Xl(new Blob([a], {
    type: 'text/plain'
  }), b)
};
Ca.Xl = function (a, b) {
  var c = window.document.createElement('a');
  c.style.display = 'display: none';
  window.document.body.appendChild(c);
  var d = URL.createObjectURL(a);
  c.href = d;
  c.download = b;
  c.click();
  URL.revokeObjectURL(d);
  c.remove()
};
Db.b = !0;
Db.prototype = {
  set: function (a) {
    this.value !=
      a && (this.value = a, this.Ja.textContent = '' + this.value)
  },
  f: Db
};
v.b = !0;
v.Ea = function (a) {
  var b = new Map,
    c = 0;
  for (a = a.querySelectorAll('[data-hook]'); c < a.length;) {
    var d = a[c++];
    b.set(d.getAttribute('data-hook'), d)
  }
  return b
};
v.Ga = function (a, b) {
  null == b && (b = 'div');
  var c = window.document.createElement(b);
  c.innerHTML = a;
  return c.firstElementChild
};
v.xe = function (a, b) {
  a.parentElement.replaceChild(b, a)
};
v.Cf = function (a) {
  for (var b = a.firstChild; null != b;) a.removeChild(b),
    b = a.firstChild
};
zb.b = !0;
zb.eh = function (a) {
  return new Promise(function (b, c) {
    a.onsuccess = function () {
      b(a.result)
    };
    a.onerror = c
  })
};
lc.b = !0;
lc.Dr = function (a, b) {
  return new Promise(function (c, d) {
    var e = window.setTimeout(function () {
      d('Timed out')
    }, b);
    a.then(function (a) {
      window.clearTimeout(e);
      c(a)
    }, function (a) {
      window.clearTimeout(e);
      d(a)
    })
  })
};
Mb.b = !0;
Mb.prototype = {
  add: function (a) {
    for (var b = this.$a.length, c = 0, d = this.Qd = 0; d < b;) {
      var e = d++,
        f = this.$a[e];
      f.index++;
      f.weight *= 0.97;
      this.$a[c].index < f.index && (c = e);
      this.Qd += f.weight
    }
    b >= this.rs ? (b = this.$a[c], this.Qd -= b.weight, this.$a.splice(c, 1)) : b = new bc;
    b.value = a;
    b.weight = 1;
    b.index = 0;
    this.Qd += b.weight;
    for (a = 0; a < this.$a.length && this.$a[a].value <= b.value;) ++a;
    this.$a.splice(a, 0, b)
  },
  $g: function (a) {
    if (0 == this.$a.length) return 0;
    if (1 == this.$a.length) return this.$a[0].value;
    a *= this.Qd;
    for (var b = this.$a[0].weight, c = 0; c < this.$a.length - 1 && !(b >= a);) ++c,
      b += this.$a[c].weight;
    return this.$a[c].value
  },
  max: function () {
    return 0 == this.$a.length ? 0 : this.$a[this.$a.length - 1].value
  },
  f: Mb
};
bc.b = !0;
bc.prototype = {
  f: bc
};
ac.b = !0;
ac.prototype = {
  stop: function () {
    this.hj.fc = null;
    this.hj.T.km(null);
    this.Nd.o.setUint16(0, this.Xm, this.Nd.Sa);
    this.Nd.Vb(this.Df.Sb());
    var a = pako.deflateRaw(this.Nd.Sb()),
      b = w.ha(a.byteLength + 32);
    b.Og('HBR2');
    b.tb(this.version);
    b.tb(this.hj.Y - this.ah);
    b.Vb(a);
    return b.Sb()
  },
  f: ac
};
var xb = Ab['bas.marf.net.ConnFailReason'] = {
  Gf: !0,
  nh: [
    'Cancelled',
    'PeerFailed',
    'Rejected',
    'Other'
  ],
  hh: {
    nb: 0,
    eb: 'bas.marf.net.ConnFailReason',
    toString: ga
  },
  jh: {
    nb: 1,
    eb: 'bas.marf.net.ConnFailReason',
    toString: ga
  },
  lh: (X = function (a) {
    return {
      nb: 2,
      reason: a,
      eb: 'bas.marf.net.ConnFailReason',
      toString: ga
    }
  }, X.Ae = [
    'reason'
  ], X),
  ih: (X = function (a) {
    return {
      nb: 3,
      description: a,
      eb: 'bas.marf.net.ConnFailReason',
      toString: ga
    }
  }, X.Ae = [
    'description'
  ], X)
};
xa.b = !0;
xa.xh = function (a) {
  switch (a.nb) {
    case 0:
      return 'Cancelled';
    case 1:
      return 'Failed to connect to peer.';
    case 2:
      return pc.description(a.reason);
    case 3:
      return a.description
  }
};
xa.ma = V;
xa.prototype = C(V.prototype, {
  ia: function (a) {
    null != this.pc && (this.pc.bd = null, this.pc.Gn(), this.pc = null);
    window.clearTimeout(this.re);
    null != this.pa && (this.pa.cf = null, this.pa.ia(), this.pa = null);
    this.ek = null == a ? 'Connection closed' : a;
    this.tf(4)
  },
  tf: function (a) {
    this.pd != a && (this.pd = a, null !=
      this.Ad && this.Ad(a))
  },
  wd: function () {
    return 3 == this.pd
  },
  C: function () {
    this.wd() && window.performance.now() - this.zm > this.nn && this.zi();
    this.Xc = window.performance.now() * this.Ac + this.Qi.$g(0.5) - this.Y;
    this.Oj()
  },
  Sf: function () {
    return this.wd() ? (0 > this.bc && (this.bc = 0), this.wk(window.performance.now() * this.Ac + this.Qi.$g(0.5) - this.Y + this.bc + this.rd, this.ug)) : this.T
  },
  Oj: function () {
    0 > this.Xc && (this.Xc = 0);
    this.Xc > this.Ff && (this.Xc = this.Ff)
  },
  uq: function (a) {
    switch (a.B()) {
      case 0:
        this.rq(a);
        break;
      case 1:
        this.qq(a);
        break;
      case 2:
        this.nq(a);
        break;
      case 3:
        this.wq(a);
        break;
      case 4:
        this.tq(a);
        break;
      case 5:
        this.pq(a);
        break;
      case 6:
        this.vq(a)
    }
  },
  rq: function (a) {
    var b = this;
    a = a.sb(a.Ab());
    var c = Promise.resolve(null);
    null != this.Je && (c = this.Je.wr(a));
    c['catch'](function () {
      return null
    }).then(function (a) {
      b.ir(a)
    })
  },
  qq: function (a) {
    a = pako.inflateRaw(a.sb());
    a = new F(new DataView(a.buffer, a.byteOffset, a.byteLength));
    this.uc = a.Ob();
    this.Y = a.hb();
    this.te = a.hb();
    this.cc = a.Ab();
    this.Xc = 10;
    for (this.T.ja(a); 0 < a.o.byteLength - a.a;) this.Cg(this.Gm(a));
    window.clearTimeout(this.re);
    this.tf(3)
  },
  ir: function (a) {
    var b = w.ha();
    b.l(0);
    null != a ? (b.lb(a.byteLength), b.Vb(a)) : b.lb(0);
    b.lb(this.Uh.byteLength);
    b.Mg(this.Uh);
    this.Rb(b);
    this.Uh = null
  },
  Rb: function (a, b) {
    null == b && (b = 0);
    this.pa.Rb(b, a)
  },
  Gm: function (a) {
    var b = a.hb(),
      c = a.Ab(),
      d = a.Ob(),
      e = a.hb();
    a = m.fh(a);
    a.P = d;
    a.ue = e;
    a.mb = b;
    a.da = c;
    return a
  },
  nq: function (a) {
    a = this.Gm(a);
    this.Cg(a);
    a.P == this.uc && this.ug.Ds(a.ue);
    this.Bl()
  },
  vq: function (a) {
    a = m.fh(a);
    a.P = 0;
    a.ue = 0;
    a.apply(this.T);
    null != this.fc && this.fc(a)
  },
  wq: function (a) {
    var b = a.hb();
    a = a.hb();
    this.pi.push({
      frame: b,
      yf: a
    });
    this.Bl()
  },
  Bl: function () {
    if (3 == this.pd) {
      for (var a = 0, b = this.pi; a < b.length;) {
        var c = b[a];
        ++a;
        c.frame <= this.Y || c.yf == this.te + this.cc + this.le.bs(c.frame) && this.vn(c.frame - this.Y)
      }
      for (var a = 0, b = this.pi, c = 0, d = b.length; c < d;) {
        var e = b[c++];
        e.frame > this.Y && (b[a] = e, ++a)
      }
      for (; b.length > a;) b.pop();
      this.ug.Cs(this.Y)
    }
  },
  pq: function (a) {
    var b = 0 != a.B(),
      c = a.ic(),
      d = '';
    0 < a.o.byteLength - a.a && (d = a.ic());
    a = b ? 'You were banned' : 'You were kicked';
    '' != d && (a += ' by ' + d);
    '' != c && (a += ' (' +
      c + ')');
    this.ia(a)
  },
  tq: function (a) {
    var b = a.u();
    a = a.u();
    var c = window.performance.now() - a;
    this.Qi.add(b - a * this.Ac);
    this.sg.add(c);
    for (var d = b = 0, e = this.Di; d < e.length;) {
      var f = e[d];
      ++d;
      if (f > a) break;
      f < a ? y.i(this.dl, - 1) : y.i(this.dl, c);
      ++b
    }
    this.Di.splice(0, b)
  },
  zi: function () {
    var a = window.performance.now();
    this.zm = a;
    this.Di.push(a);
    var b = this.sg.$g(0.5) | 0,
      c = w.ha();
    c.l(2);
    c.s(a);
    c.lb(b);
    this.Rb(c, 2)
  },
  vn: function (a) {
    this.zj(a);
    this.Xc -= a;
    this.Oj()
  },
  ra: function (a) {
    if (3 == this.pd) {
      var b = this.Ap++,
        c = 0;
      0 > this.bc && (this.bc = 0);
      a.zf.Aa && (c = this.Y + (this.Xc | 0) + this.bc);
      var d = w.ha();
      d.l(1);
      d.tb(c);
      d.tb(b);
      m.lj(a, d);
      this.Rb(d);
      a.zf.Ba && (a.ue = b, a.P = this.uc, a.mb = c, this.ug.Rm(a))
    }
  },
  f: xa
}); Lb.b = !0; Lb.ma = V; Lb.prototype = C(V.prototype, {
  ia: function () {
    this.Ic.ia();
    for (var a = 0, b = this.ac; a < b.length;) {
      var c = b[a++].pa;
      c.cf = null;
      c.lg = null;
      c.ia()
    }
  },
  to: function (a, b, c, d) {
    var e = this.Ie.get(a);
    if (null != e) {
      if (d) {
        var f = this.Ic.zn(e.pa);
        this.Kj.set(a, f)
      }
      a = w.ha();
      a.l(5);
      a.l(d ? 1 : 0);
      a.mc(b);
      null == c && (c = '');
      a.mc(c);
      e.Rb(a);
      e.pa.ia()
    }
  },
  Ud: function () {
    this.Ic.Ud();
    this.Kj.clear()
  },
  Fi: function (a) {
    this.Ic.Fi(a)
  },
  Ei: function (a) {
    this.Ic.Ei(a)
  },
  ra: function (a) {
    a.P = 0;
    var b = this.Y + this.wi + this.bc;
    a.zf.Aa || (b = this.Y);
    a.mb = b;
    this.Cg(a);
    this.Ci();
    0 < this.ac.length && this.Eg(this.Zh(a), 1)
  },
  C: function () {
    var a = ((window.performance.now() - this.Li) * this.Ac | 0) - this.Y;
    0 < a && this.zj(a);
    7 <= this.Y - this.Kk && this.Ci();
    this.Y - this.Jk >= this.Mn && (this.Ci(), this.gr())
  },
  Sf: function () {
    0 > this.bc && (this.bc = 0);
    return this.wk((window.performance.now() - this.Li) * this.Ac - this.Y + this.wi + this.bc + this.rd)
  },
  Oo: function (a, b) {
    if (this.ac.length >= this.fg) return gc.kh(4100);
    try {
      if (b.Ob() != this.Sr) throw new q(null);
    } catch (d) {
      return gc.kh(4103)
    }
    try {
      var c = b.zb();
      if (null != this.Ib && c != this.Ib) throw new q(null);
    } catch (d) {
      return gc.kh(4101)
    }
    return gc.hn
  },
  Lp: function (a) {
    var b = this;
    if (this.ac.length >= this.fg) a.ia();
    else {
      var c = new $b(a);
      this.ac.push(c);
      a.lg = function (a) {
        a = new F(new DataView(a));
        b.oq(a, c)
      };
      a.cf = function () {
        D.remove(b.ac, c);
        b.Ie['delete'](c.$);
        y.i(b.Ip, c.$)
      };
      a = w.ha(1 + c.He.byteLength);
      a.l(0);
      a.lb(c.He.byteLength);
      a.Vb(c.He);
      c.Rb(a)
    }
  },
  Zh: function (a) {
    var b = w.ha();
    b.l(2);
    this.il(a, b);
    return b
  },
  il: function (a, b) {
    b.tb(a.mb);
    b.lb(a.da);
    b.Ub(a.P);
    b.tb(a.ue);
    m.lj(a, b)
  },
  Ci: function () {
    if (!(0 >= this.Y - this.Kk) && 0 != this.ac.length) {
      var a = w.ha();
      a.l(3);
      a.tb(this.Y);
      a.tb(this.te);
      this.Eg(a, 2);
      this.Kk = this.Y
    }
  },
  Eg: function (a, b) {
    null == b && (b = 0);
    for (var c = 0, d = this.ac; c < d.length;) {
      var e = d[c];
      ++c;
      e.yg && e.Rb(a, b)
    }
  },
  hr: function (a) {
    var b = w.ha();
    b.l(1);
    var c = w.ha();
    c.Ub(a.$);
    c.tb(this.Y);
    c.tb(this.te);
    c.lb(this.cc);
    this.T.ga(c);
    for (var d = this.le.list, e = 0, f = d.length; e < f;) this.il(d[e++], c);
    b.Vb(pako.deflateRaw(c.Sb()));
    a.Rb(b)
  },
  gr: function () {
    this.Jk = this.Y;
    if (0 != this.ac.length) {
      var a = new Ua;
      a.mb = this.Y;
      a.da = this.cc++;
      a.P = 0;
      a.Rg = this.T.Ao();
      this.Eg(this.Zh(a))
    }
  },
  yq: function (a, b) {
    var c = this,
      d = a.sb(a.Ab()),
      e = a.sb(a.Ab()),
      f = b.He;
    b.He = null;
    I.Rr(d, f)['catch'](function () {
      return null
    }).then(function (a) {
      try {
        if (- 1 != c.ac.indexOf(b)) {
          b.Ns = a;
          var d = c.up++;
          b.$ = d;
          c.Ie.set(d, b);
          ia.i(c.Hp, d, new F(new DataView(e.buffer, e.byteOffset, e.byteLength), !1));
          b.yg = !0;
          c.hr(b)
        }
      } catch (l) {
        c.xk(b, l instanceof q ? l.Ta : l)
      }
    })
  },
  oq: function (a, b) {
    this.C();
    try {
      if (!b.Ho.Cm()) throw new q(1);
      var c = a.B();
      if (b.yg) switch (c) {
        case 1:
          this.zq(a, b);
          break;
        case 2:
          this.sq(a, b);
          break;
        default:
          throw new q(0);
      } else if (0 == c) this.yq(a, b);
      else throw new q(0);
      if (0 < a.o.byteLength - a.a) throw new q(2);
    } catch (d) {
      this.xk(b, d instanceof q ? d.Ta : d)
    }
  },
  xk: function (a, b) {
    window.console.log(b);
    this.Ie['delete'](a.$);
    D.remove(this.ac, a);
    a.yg && null != this.$k && this.$k(a.$);
    a.pa.ia()
  },
  sq: function (a, b) {
    var c = a.u();
    b.yb = a.Ab();
    var d = w.ha();
    d.l(4);
    d.s((window.performance.now() - this.Li) * this.Ac + this.wi);
    d.s(c);
    b.Rb(d, 2)
  },
  zq: function (a, b) {
    var c = a.hb(),
      d = a.hb(),
      e = m.fh(a),
      f = e.zf.oj;
    if (null != f) {
      var g = b.xj.get(f);
      null == g && (g = new tb(f.$i, f.uj), b.xj.set(f, g));
      if (!g.Cm()) throw new q(3);
    }
    f = this.Y;
    g = this.Y + 120;
    e.ue = d;
    e.P = b.$;
    e.mb = c < f ? f : c > g ? g : c;
    e.$m(this.T) && (this.Cg(e), this.Eg(this.Zh(e), 1))
  },
  f: Lb
}); $b.b = !0; $b.prototype = {
  Rb: function (a, b) {
    null == b && (b = 0);
    this.pa.Rb(b, a)
  },
  f: $b
}; Zb.b = !0; Ib.b = !0; Ib.prototype = {
  eval: function (a) {
    var b = this.Yb.length - 1;
    if (a <= this.Yb[0]) return this.Yb[1];
    if (a >= this.Yb[b]) return this.Yb[b - 2];
    for (var c = 0, b = b / 5 | 0; ;) {
      var d = b + c >>> 1;
      a > this.Yb[5 * d] ? c = d + 1 : b = d - 1;
      if (!(c <= b)) break
    }
    c = 5 * b;
    b = this.Yb[c];
    a = (a - b) / (this.Yb[c + 5] - b);
    b = a * a;
    d = b * a;
    return (2 * d - 3 * b + 1) * this.Yb[c + 1] + (d - 2 * b + a) * this.Yb[c + 2] + (- 2 * d + 3 * b) * this.Yb[c + 3] + (d - b) * this.Yb[c + 4]
  },
  f: Ib
}; M.b = !0; M.Pl = function (a, b, c, d, e) {
  return new Promise(function (f, g) {
    var k = new XMLHttpRequest;
    k.open(b, a);
    k.responseType = c;
    k.onload = function () {
      200 <= k.status && 300 > k.status ? null != k.response ? f(k.response) :
        g(null) : g('status: ' + k.status)
    };
    k.onerror = function (a) {
      g(a)
    };
    null != e && k.setRequestHeader('Content-type', e);
    k.send(d)
  })
}; M.L = function (a, b) {
  return M.Pl(a, 'GET', b, null)
}; M.tk = function (a) {
  return M.L(a, 'json').then(function (a) {
    var b = a.error;
    if (null != b) throw new q(b);
    return a.data
  })
}; M.mq = function (a, b, c) {
  return M.Pl(a, 'POST', 'json', b, c)
}; M.zl = function (a, b, c) {
  return M.mq(a, b, c).then(function (a) {
    var b = a.error;
    if (null != b) throw new q(b);
    return a.data
  })
}; A.b = !0; A.i = function (a) {
  null != a && a()
}; tb.b = !0; tb.prototype = {
  Cm: function (a) {
    null == a && (a = 1);
    this.C();
    return a <= this.oc ? (this.oc -= a, !0) : !1
  },
  Cr: function (a) {
    this.C();
    a -= this.oc;
    return 0 >= a ? 0 : this.Ve + a * this.Si - window.performance.now()
  },
  Zn: function (a, b) {
    var c = this.Cr(a);
    this.oc -= a;
    window.setTimeout(b, c | 0)
  },
  C: function () {
    var a = window.performance.now(),
      b = Math.floor((a - this.Ve) / this.Si);
    this.Ve += b * this.Si;
    this.oc += b;
    this.oc >= this.Nj && (this.oc = this.Nj, this.Ve = a)
  },
  f: tb
}; Hb.b = !0; Hb.gf = function (a) {
  var b = new fc('([^&=]+)=?([^&]*)', 'g');
  a = a.substring(1);
  for (var c = 0, d = new Map; b.os(a, c);) {
    var c = b.Wm(1),
      c = decodeURIComponent(c.split('+').join(' ')),
      e = b.Wm(2);
    d.set(c, decodeURIComponent(e.split('+').join(' ')));
    c = b.ps();
    c = c.mj + c.ms
  }
  return d
}; Hb.L = function () {
  return Hb.gf("")
}; ub.b = !0; ub.cq = function (a) {
  if (3 > a.length) throw new q('Not enough arguments');
  if (7 < a.length) throw new q('Too many arguments');
  var b = new Pa,
    c = new ka;
  b.Sg = c;
  switch (a[1]) {
    case 'blue':
      c.fb = [
        p.xa.R
      ];
      b.ea = p.xa;
      break;
    case 'red':
      c.fb = [
        p.fa.R
      ];
      b.ea = p.fa;
      break;
    default:
      throw new q('First argument must be either "red" or "blue"');
  }
  if ('clear' == a[2]) return b;
  c.hd = 256 * K.parseInt(a[2]) / 360 | 0;
  c.ed = K.parseInt('0x' + a[3]);
  if (4 < a.length) {
    c.fb = [
    ];
    for (var d = 4, e = a.length; d < e;) c.fb.push(K.parseInt('0x' + a[d++]))
  }
  return b
};
ub.prototype = {
  gf: function (a) {
    var b = this;
    if ('/' != a.charAt(0)) return !1;
    if (1 == a.length) return !0;
    a = J.Gs(D.substr(a, 1, null)).split(' ');
    var c = a[0];
    switch (c) {
      case 'avatar':
        2 == a.length && (this.fm(a[1]), this.ba('Avatar set'));
        break;
      case 'checksum':
        var d = this.ya.T.S;
        a = d.w;
        d.Pe() ? this.ba('Current stadium is original: "' + a + '"') : (d = J.Vg(d.Sj(), 8), this.ba('Stadium: "' + a + '" (checksum: ' + d + ')'));
        break;
      case 'clear_avatar':
        this.fm(null);
        this.ba('Avatar cleared');
        break;
      case 'clear_bans':
        null == this.Ud ? this.ba('Only the host can clear bans') : (this.Ud(), this.ba('All bans have been cleared'));
        break;
      case 'clear_password':
        null == this.Fg ? this.ba('Only the host can change the password') : (this.Fg(null), this.ba('Password cleared'));
        break;
      case 'colors':
        try {
          d = ub.cq(a),
            this.ya.ra(d)
        } catch (g) {
          a = g instanceof q ? g.Ta : g,
            'string' == typeof a && this.ba(a)
        }
        break;
      case 'extrapolation':
        2 == a.length ? (a = K.parseInt(a[1]), null != a && - 200 <= a && 200 >= a ? (n.A.rd.Xa(a), this.ya.gm(a), this.ba('Extrapolation set to ' + a + ' msec')) : this.ba('Extrapolation must be a value between -200 and 50 milliseconds')) : this.ba('Extrapolation requires a value in milliseconds.');
        break;
      case 'handicap':
        2 == a.length ? (a = K.parseInt(a[1]), null != a && 0 <= a && 300 >= a ? (this.ya.kr(a), this.ba('Ping handicap set to ' + a + ' msec')) : this.ba('Ping handicap must be a value between 0 and 300 milliseconds')) : this.ba('Ping handicap requires a value in milliseconds.');
        break;
      case 'kick_ratelimit':
        if (4 > a.length) this.ba('Usage: /kick_ratelimit <min> <rate> <burst>');
        else {
          var d = K.parseInt(a[1]),
            e = K.parseInt(a[2]);
          a = K.parseInt(a[3]);
          null == d || null == e || null == a ? this.ba('Invalid arguments') : this.ya.ra(ma.la(d, e, a))
        }
        break;
      case 'recaptcha':
        if (null == this.jm) this.ba('Only the host can set recaptcha mode');
        else try {
          if (2 == a.length) {
            switch (a[1]) {
              case 'off':
                e = !1;
                break;
              case 'on':
                e = !0;
                break;
              default:
                throw new q(null);
            }
            this.jm(e);
            this.ba('Room join Recaptcha ' + (e ? 'enabled' : 'disabled'))
          } else throw new q(null);
        } catch (g) {
          this.ba('Usage: /recaptcha <on|off>')
        }
        break;
      case 'set_password':
        2 == a.length && (null == this.Fg ? this.ba('Only the host can change the password') : (this.Fg(a[1]), this.ba('Password set')));
        break;
      case 'store':
        var f = this.ya.T.S;
        f.Pe() ? this.ba('Can\'t store default stadium.') : Z.Es().then(function () {
          return Z.add(f)
        }).then(function () {
          b.ba('Stadium stored')
        }, function () {
          b.ba('Couldn\'t store stadium')
        });
        break;
      default:
        this.ba('Unrecognized command: "' + c + '"')
    }
    return !0
  },
  fm: function (a) {
    null != a && (a = U.Qc(a, 2));
    n.A.sh.Xa(a);
    this.ya.ra(ra.la(a))
  },
  f: ub
};
Ha.b = !0;
ba.b = !0;
ba.Yl = function (a) {
  var b = new Date;
  Ca.ar(a, 'HBReplay-' + b.getFullYear() + '-' + J.Af('' + (b.getMonth() + 1)) + '-' + J.Af('' + b.getDate()) + '-' + J.Af('' + b.getHours()) + 'h' + J.Af('' + b.getMinutes()) + 'm.hbr2')
};
ba.Bq = function (a) {
  for (var b = a.T.I, c = [
  ], d = 0, e = 0, f = 0; f < b.length;) {
    var g = b[f];
    ++f;
    g.ea == p.Ia && c.push(g.V);
    g.ea ==
      p.fa ? ++d : g.ea == p.xa && ++e
  }
  f = c.length;
  0 != f && (b = function () {
    return c.splice(Math.random() * c.length | 0, 1)[0]
  }, e == d ? 2 > f || (a.ra(S.la(b(), p.fa)), a.ra(S.la(b(), p.xa))) : (d = e > d ? p.fa : p.xa, a.ra(S.la(b(), d))))
};
ba.prototype = {
  zr: function () {
    this.Ed = new ac(this.ya, 3)
  },
  vr: function (a) {
    var b = this;
    a = new gb(a);
    a.qb = function () {
      b.j.bb(null)
    };
    a.ei = function (a, d, e) {
      b.ya.ra(Y.la(a, d, e));
      b.j.bb(null)
    };
    this.j.bb(a.g)
  },
  ia: function () {
    window.document.removeEventListener('keydown', G(this, this.Bd));
    window.document.removeEventListener('keyup', G(this, this.Cd));
    window.onbeforeunload = null;
    window.cancelAnimationFrame(this.De);
    this.ob.ia();
    window.clearInterval(this.Gh);
    window.clearInterval(this.Qr);
    window.clearTimeout(this.Nf)
  },
  Wq: function (a) {
    for (var b = [
    ], c = 0, d = this.ya.T.I; c < d.length;) {
      var e = d[c];
      ++c;
      e.ea == a && b.push(S.la(e.V, p.Ia))
    }
    for (a = 0; a < b.length;) this.ya.ra(b[a++])
  },
  bf: function () {
    this.De = window.requestAnimationFrame(G(this, this.bf));
    this.ob.C();
    this.ya.C();
    this.Kc()
  },
  Kc: function () {
    var a = window.performance.now();
    1 == n.A.Fh.L() && 28.333333333333336 >
      a - this.$c || (this.$c = a, this.sd++, this.uf(), a = this.ya.T.na(this.ya.uc), null != a && (this.xi = a.cb), this.j.C(this.ya))
  },
  Gp: function (a) {
    var b = this;
    this.Of.gf(a) || this.Jn.Zn(1, function () {
      var c = new Na;
      c.Tc = a;
      b.ya.ra(c)
    })
  },
  Fp: function (a) {
    var b = this;
    this.zh = a;
    null == this.Nf && (this.Nf = window.setTimeout(function () {
      b.Nf = null;
      b.bm(b.zh)
    }, 1000), this.bm(this.zh))
  },
  bm: function (a) {
    a != this.Ik && (this.ya.ra(na.la(a ? 0 : 1)), this.Ik = a)
  },
  Bm: function () {
    if (null != this.ya.T.K) {
      var a = new Oa;
      a.Bf = 120 != this.ya.T.K.Oa;
      this.ya.ra(a)
    }
  },
  Bd: function (a) {
    switch (a.keyCode) {
      case 9:
      case 13:
        this.j.Qa.gb.focus();
        a.preventDefault();
        break;
      case 27:
        if (this.j.Zo()) this.j.bb(null);
        else {
          var b = this.j;
          b.me(!b.Gd)
        }
        a.preventDefault();
        break;
      case 49:
        n.A.Tb.Xa(1);
        break;
      case 50:
        n.A.Tb.Xa(2);
        break;
      case 51:
        n.A.Tb.Xa(3);
        break;
      case 52:
        n.A.Tb.Xa(0);
        break;
      case 80:
        this.Bm();
        break;
      default:
        this.ob.Bd(a.code)
    }
  },
  uf: function () {
    var a = n.A.Tb.L(),
      b = this.j.Fb,
      c = b.Eb;
    c.zg = n.A.Sl.L();
    0 == a ? (b.Gg(!0), c.kf = 1, c.jf = 0, c.xf = 0) : (b.Gg(!1), c.xf = 35, - 1 == a ? c.jf = 450 : (c.jf = 0, c.kf = 1 + 0.25 * (a - 1)))
  },
  Cd: function (a) {
    this.ob.Cd(a.code)
  },
  f: ba
};
Gb.b = !0;
Gb.prototype = {
  Ti: function (a) {
    var b = this.j.Qa.Bc,
      c = [
      ],
      d = 0;
    for (a = a.I; d < a.length;) {
      var e = a[d];
      ++d;
      c.push({
        w: e.w,
        $: e.V
      })
    }
    b.Hj = c
  },
  ri: function (a) {
    function b(a) {
      return null == a ? '' : ' by ' + a.w
    }
    var c = this,
      handlers = {};
    removeRoomListener(a, this.roomHandlers); // ponowne ri dawniej nadpisywało pola
    this.Ti(a);
    handlers.tl = function (b) {
      c.j.Qa.Gb('' + b.w + ' has joined');
      n.Na.cd(n.Na.$o);
      c.Ti(a)
    };
    handlers.ul = function (d, e, f, g) {
      y.i(c.Op, d.V);
      null == e ? d = '' + d.w + ' has left' : (vb.i(c.Np, d.V, e, null != g ? g.w : null, f), d = '' + d.w + ' was ' + (f ? 'banned' : 'kicked') + b(g) + ('' != e ? ' (' + e + ')' :
        ''));
      c.j.Qa.Gb(d);
      n.Na.cd(n.Na.ep);
      c.Ti(a)
    };
    handlers.rl = function (a, b) {
      var d = null != c.Rh && - 1 != b.indexOf(c.Rh);
      c.j.Qa.ba('' + a.w + ': ' + b, d ? 'highlight' : null);
      n.A.om.L() && d ? n.Na.cd(n.Na.zk) : n.A.Hi.L() && n.Na.cd(n.Na.Rj)
    };
    handlers.Vl = function (a, b, f, g) {
      c.j.Qa.pp(a, b, f);
      if (n.A.Hi.L()) switch (g) {
        case 1:
          n.Na.cd(n.Na.Rj);
          break;
        case 2:
          n.Na.cd(n.Na.zk)
      }
    };
    handlers.ji = function () {
      n.Na.cd(n.Na.bp);
      // kopnięcie
    };
    handlers.Ni = function (a) {
      n.Na.cd(n.Na.Io);
      var b = c.j.Fb.Eb.td;
      if (playSounds) b.Pa(a == p.fa ? b.Fq : b.Bn);
      // gol
      // współrzędne piłki (BALL COORDINATES): this.K.Ma.K.ta.F[0].a
    };
    handlers.Oi = function (a) {
      // ktoś wygrał
      var b = c.j.Fb.Eb.td;
      if (playSounds) b.Pa(a == p.fa ? b.Gq : b.Cn);
      c.j.Qa.Gb('' + a.w + ' team won the match')
    };
    handlers.ml = function (a, e, f) {
      e && !f && c.j.Qa.Gb('Game paused' + b(a))
    };
    handlers.Pi = function () {
      var a = c.j.Fb.Eb.td;
      // koniec
      if (playSounds) a.Pa(a.Ar)
    };
    handlers.Ki = function (a) {
      c.j.me(!1);
      c.j.Fb.Eb.td.Nn();
      c.j.Qa.Gb('Game started' + b(a))
    };
    handlers.vf = function (a) {
      null != a && c.j.Qa.Gb('Game stopped' + b(a))
    };
    handlers.Ii = function (a, e) {
      if (!e.Pe()) {
        var d = J.Vg(e.Sj(), 8);
        c.j.Qa.Gb('Stadium "' + e.w + '" (' + d + ') loaded' + b(a))
      }
    };
    handlers.sl = function (a) {
      c.j.Qa.Gb('' + a.w + ' ' + (a.Ld ? 'has desynchronized' : 'is back in sync'))
    };
    handlers.xl = function (d, e, f) {
      null != a.K && c.j.Qa.Gb('' +
        e.w + ' was moved to ' + f.w + b(d))
    };
    handlers.ii = function (a, e) {
      var d = e.w;
      c.j.Qa.Gb((e.cb ? '' + d + ' was given admin rights' : '' + d + '\'s admin rights were taken away') + b(a))
    };
    handlers.wl = function (a, b) {
      c.j.Fb.Eb.Po(a, b)
    };
    handlers.Hk = function (a, e, f, g) {
      c.j.Qa.Gb('Kick Rate Limit set to (min: ' + e + ', rate: ' + f + ', burst: ' + g + ')' + b(a))
    };
    this.roomHandlers = handlers;
    addRoomListener(a, handlers)
  },
  Lr: function (a) {
    removeRoomListener(a, this.roomHandlers)
  },
  f: Gb
};
Ra.b = !0;
Ra.Fk = function (a) {
  switch (n.A.tg.L().L(a)) {
    case 'Down':
      return 2;
    case 'Kick':
      return 16;
    case 'Left':
      return 4;
    case 'Right':
      return 8;
    case 'Up':
      return 1;
    default:
      return 0
  }
};
Ra.prototype = {
  ia: function () {
    window.document.removeEventListener('focusout', G(this, this.al))
  },
  C: function () {
    var a = this.$d;
    if (null != this.ng && a != this.Yf) {
      this.Yf = a;
      var b = new Ga;
      b.input = a;
      this.ng(b)
    }
  },
  Bd: function (a) {
    this.$d |= Ra.Fk(a)
  },
  Cd: function (a) {
    this.$d &= ~Ra.Fk(a)
  },
  al: function () {
    if (null != this.ng && 0 != this.Yf) {
      this.Yf = this.$d = 0;
      var a = new Ga;
      a.input = 0;
      this.ng(a)
    }
  },
  f: Ra
};
T.b = !0;
T.Hh = function (a) {
  return T.Rf(JSON.parse(a))
};
T.Rf = function (a) {
  var b = new T;
  b.Ec = a.lat;
  b.Gc = a.lon;
  b.ub = a.code.toLowerCase();
  return b
};
T.Fo = function () {
  return M.tk(/*n.Ee + 'api/geo'*/"https://kpias760.github.io/haxball-replay-analyzer.github.io/pliki/geo.json").then(function (a) {
    return T.Rf(a)
  })
  //return false;
};
T.prototype = {
  se: function () {
    return JSON.stringify({
      lat: this.Ec,
      lon: this.Gc,
      code: this.ub
    })
  },
  f: T
};
Yb.b = !0;
Yb.prototype = {
  Lh: function () {
    return null != this.Ne.L() ? this.Ne.L() : null != this.Me.L() ? this.Me.L() : new T
  },
  f: Yb
};
Xb.b = !0;
Xb.Pm = function () {
  try {
    var a = window.localStorage;
    a.getItem('');
    if (0 == a.length) {
      var b = '_hx_' + Math.random();
      a.setItem(b, b);
      a.removeItem(b)
    }
    return a
  } catch (c) {
    return null
  }
};
wa.b = !0;
wa.prototype = {
  L: function () {
    return this.Hm
  },
  Xa: function (a) {
    this.Hm = a;
    if (null != this.Yh) try {
      var b = this.Ur(a);
      null == b ? this.Yh.removeItem(this.w) : this.Yh.setItem(this.w, b)
    } catch (c) {
    }
  },
  f: wa
};
W.b = !0;
W.Rf = function (a) {
  for (var b = new W, c = ec.Mm(a), d = 0; d < c.length;) {
    var e = c[d];
    ++d;
    b.Yc.set(e, a[e])
  }
  return b
};
W.Hh = function (a) {
  return W.Rf(JSON.parse(a))
};
W.$j = function () {
  var a = new W;
  a.Pa('ArrowUp', 'Up');
  a.Pa('KeyW', 'Up');
  a.Pa('ArrowDown', 'Down');
  a.Pa('KeyS', 'Down');
  a.Pa('ArrowLeft', 'Left');
  a.Pa('KeyA', 'Left');
  a.Pa('ArrowRight', 'Right');
  a.Pa('KeyD', 'Right');
  a.Pa('KeyX', 'Kick');
  a.Pa('Space', 'Kick');
  a.Pa('ControlLeft', 'Kick');
  a.Pa('ControlRight', 'Kick');
  a.Pa('ShiftLeft', 'Kick');
  a.Pa('ShiftRight', 'Kick');
  a.Pa('Numpad0', 'Kick');
  return a
};
W.prototype = {
  Pa: function (a, b) {
    this.Yc.set(a, b)
  },
  L: function (a) {
    return this.Yc.get(a)
  },
  Jq: function (a) {
    this.Yc['delete'](a)
  },
  Eo: function (a) {
    for (var b = [
    ], c = this.Yc.keys(), d = c.next(); !d.done;) {
      var e = d.value,
        d = c.next();
      this.Yc.get(e) == a && b.push(e)
    }
    return b
  },
  se: function () {
    for (var a = {
    }, b = this.Yc.keys(), c = b.next(); !c.done;) {
      var d = c.value,
        c = b.next();
      a[d] = this.Yc.get(d)
    }
    return JSON.stringify(a)
  },
  f: W
};
n.b = !0;
Wb.b = !0;
Wb.prototype = {
  f: Wb
};
u.b = !0;
u.qp = function () {
  mc.ts();
  x.fj(function () {
    u.jk(u.xq)
  });
  u.hp()
};
u.hp = function () {
  var a = n.A.Gj.L();
  if (null == a) I.yo().then(function (a) {
    u.Je = a;
    n.A.Gj.Xa(a.Ir())
  })['catch'](function () {
    return {
    }
  });
  else I.xo(a).then(function (a) {
    return u.Je = a
  })['catch'](function () {
    return {
    }
  })
};
u.Bo = function () {
  var a = Xb.Pm();
  return null != a ? null != a.getItem('crappy_router') : !1
};
u.jk = function (a) {
  var b = new kb(n.A.fe.L());
  b.cl = function (b) {
    n.A.fe.Xa(b);
    n.Na.Tl();
    a()
  };
  x.La(b.g);
  // CHECKPOINT koment
  // b.Cb.focus()
};
u.kk = function (a, b) {
  var c = new Q(a);
  c.Va = b;
  x.La(c.g)
};
u.no = function (a, b) {
  function c() {
    var a = new Ka('Failed', null);
    a.Va = function () {
      u.xb()
    };
    x.La(a.g)
  }
  function d(b) {
    b = b.sitekey;
    if (null == b) throw new q(null);
    u.kk(b, function (b) {
      e(a, b)
    })
  }
  x.La((new P('Connecting', 'Connecting...', [
  ])).g);
  var e;
  e = function (a, e) {
    M.zl(n.Ee +
      'api/client', 'room=' + a + '&rcr=' + e, M.vj).then(function (a) {
        switch (a.action) {
          case 'connect':
            a = a.token;
            if (null == a) throw new q(null);
            b(a);
            break;
          case 'recaptcha':
            d(a);
            break;
          default:
            throw new q(null);
        }
      })['catch'](function () {
        c()
      })
  };
  e(a, '')
};
u.xq = function () {
  var a = Hb.L(),
    b = a.get('c'),
    c = a.get('p');
  a.get('v');
  null != b ? null != c ? u.Dh(b) : u.Pf(b) : u.xb()
};
u.xb = function () {
  var a = new Aa(n.A.Lh());
  x.La(a.Ja);
  a.Ym = function (b) {
    if (9 != b.vd.Id) {
      var c;
      9 > b.vd.Id ? (b = 'Old version room', c = 'The room is running an older version, an update must have happened recently.') : (b = 'New version', c = 'The room is running a new version of haxball, refresh the site to update.');
      var d = new P(b, c, [
        'Ok'
      ]);
      x.La(d.g);
      d.Va = function () {
        x.La(a.Ja);
        return d.Va = null
      }
    } else b.vd.Ib ? u.Dh(b.$) : u.Pf(b.$)
  };
  a.ws = function () {
    u.oo()
  };
  a.vs = function () {
    u.jk(u.xb)
  };
  a.ys = function () {
    u.mk()
  };
  a.xs = function (a) {
    u.po(a)
  }
};
u.mk = function () {
  var a = new aa(!0),
    b = window.document.createElement('div');
  b.className = 'view-wrapper';
  b.appendChild(a.g);
  x.La(b);
  a.qb = function () {
    u.xb()
  };
  a.Ep = function () {
    var a = new mb,
      b = window.document.createElement('div');
    b.className = 'view-wrapper';
    b.appendChild(a.g);
    x.La(b);
    return a.qb = function () {
      u.mk()
    }
  }
};
u.$h = function (a, b) {
  return '' + window.location.origin + '/play?c=' + a + (b ? '&p=1' : '')
};
u.oo = function () {
  var a = n.A.fe.L(),
    b = new ib('' + a + '\'s room');
  x.La(b.g);
  b.ci = function () {
    u.xb()
  };
  b.Jp = function (b) {
    function c() {
      if (!b.Ks) {
        var a = new Fb;
        a.Id = 9;
        a.w = g.jc;
        a.I = g.I.length;
        a.Xe = l.fg + 1;
        a.ub = f.ub;
        a.Ib = null != l.Ib;
        a.Ec = f.Ec;
        a.Gc = f.Gc;
        var c = w.ha(16);
        a.ga(c);
        a = c.Kg();
        l.Fi(a)
      }
    }
    x.La((new P('Tworzenie ruma', 'Connecting...', [
    ])).g);
    var e = null,
      f = n.A.Lh(),
      g = new fa;
    g.jc = b.name;
    var k = new ea;
    k.w = a;
    k.cb = !0;
    k.Kd = f.ub;
    k.Xb = n.A.sh.L();
    g.I.push(k);
    var l = new Lb({
      iceServers: n.Vf,
      ij: 'https://kpias760.github.io/haxball-replay-analyzer.github.io/pliki/host.json',
      //ij: "pliki/host.json",
      state: g,
      version: 9
    });
    l.fg = b.qs - 1;
    l.Ib = b.password;
    c();
    var t = new ba(l),
      h = !1;
    l.ef = function (a, b) {
      u.kk(a, function (a) {
        b(a);
        x.La(t.j.g);
        return h = !0
      })
    };
    var m = window.setInterval(function () {
      var a = la.la(l);
      l.ra(a)
    }, 3000);
    l.$k = function (a) {
      null != g.na(a) && (a = Y.la(a, 'Bad actor', !1), l.ra(a))
    };
    l.Hp = function (a, b) {
      var d = b.ic();
      if (25 < d.length) throw new q('name too long');
      var e = b.ic();
      if (3 < e.length) throw new q('country too long');
      var f = b.zb();
      if (null != f && 2 < f.length) throw new q('avatar too long');
      d = oa.la(a, d, e, f);
      l.ra(d);
      c()
    };
    l.Ip = function (a) {
      null != g.na(a) && (a = Y.la(a, null, !1), l.ra(a))
    };
    l.kg = function (a) {
      e = a;
      t.Bg = u.$h(a, null != l.Ib);
      h || (h = !0, x.La(t.j.g))
    };
    t.Ih.Np = function (a, b, c, d) {
      l.to(a, b, c, d)
    };
    t.Ih.Op = function () {
      c()
    };
    t.j.de = function () {
      l.ia();
      t.ia();
      u.xb();
      window.clearInterval(m)
    };
    t.Of.Fg = function (a) {
      l.Ib = a;
      c();
      null != e && (t.Bg = u.$h(e, null != l.Ib))
    };
    t.Of.jm = function (a) {
      l.Ei(a)
    };
    t.Of.Ud = G(l, l.Ud)
  }
};
u.Dh = function (a) {
  var b = new Za;
  x.La(b.g);
  b.Va = function (b) {
    null == b ? u.xb() : u.Pf(a, b)
  }
};
var analysisSeq = 0; // numer wczytania: wynik starszej analizy (przerwanej nową powtórką) pomijamy
u.po = function (a) {
  var seq = ++analysisSeq;
  replayerHooks.onProgress(0);
  // statystyki bez odtwarzacza, w Web Workerze (TD-019); odtwarzacz otwiera się po nich
  analyzeInWorker(a, {
    progressEvery: 2000,
    framePreview: framePreviewSupported(),
    onProgress: function (v) { seq === analysisSeq && replayerHooks.onProgress(v) }
  }).then(function (result) {
    seq === analysisSeq && u.analysisDone(a, result)
  }, function (e) {
    if (seq !== analysisSeq || e && e.cancelled) return;
    // błąd wersji z Workera: ten sam obiekt błędu HaxBalla co przy analizie na głównym wątku
    null != e && null != e.replayVersion && (e = new Kb(e.replayVersion));
    u.replayError(e)
  })
};
u.analysisDone = function (a, result) {
  try {
    lastAnalysis = result;
    currentReplayVersion = result && result.header ? result.header.version : null;
    if (null != currentReplayVersion && 3 > currentReplayVersion) currentReplayAutoStyle = 'classic';
    players = result.playerEntries.map(function (p) { return { V: p.id, w: p.name } });
    replayerHooks.onProgress(1);
    replayerHooks.onPlayerList(result.playerList);
    replayerHooks.onPlayerPos(result.playerPos);
    replayerHooks.onStats(result.matches, result.race || null);
    replayerHooks.onRaceStats(result.race || null);
  } catch (e) {
    u.replayError(e);
    return
  }
  // odtwarzacz potrzebuje zasobów gry (res.dat): bez nich renderer rzuca wyjątek (TD-033)
  if (gameResources.ready) u.openPlayer(a);
  else if (null != gameResources.error) u.resourcesFailed();
  else gameResources.pending = a // otworzy go x.fj po wczytaniu zasobów
};
// komunikat i powrót z ekranu „Analyzing...” do listy
u.resourcesFailed = function () {
  replayerHooks.onReplayError('download_failed');
  replayerHooks.onMessage(RESOURCES_ERROR_MESSAGE, 'darkred', 10);
  leaveReplayer()
};
u.openPlayer = function (a) {
  try {
    // odtwarzacz tylko do oglądania: start na początku, pauza, 1x (ha)
    var b = new Vb(new Jb(new Uint8Array(a), new fa));
    activeReplayer = b;
    b.je.de = function () {
      if (activeReplayer === b) activeReplayer = null;
      b.ia();
      u.xb()
    };
    playSounds = true; // dawniej włączało je programowe kliknięcie "spddown" po analizie
    x.La(b.j.g);
    bringReplayer();
    playedSinceOpen = !1;
    closeClipDialog();
    currentReplayBytes = new Uint8Array(a);
    createTimingTower(b);
    replayerHooks.onPlayerOpened();
    startReplayScan(a)
  } catch (e) {
    u.replayError(e)
  }
};
u.replayError = function (e) {
  var a;
  var c = e instanceof q ? e.Ta : e;
  replayerHooks.onReplayError(c instanceof Kb ? 'bad_version' : c && ('replay_too_long' === c.code || 'replay_too_large' === c.code) ? 'too_long' : 'analysis_failed');
  if (c instanceof Kb) a = new P('Incompatible replay version', 'The replay file is of a different version. You can open simple player, without stats', [
    'Open player',
    'Cancel'
  ]),
    x.La(a.g),
    a.Va = function (a) {
      window.top.open('https://www.haxball.com' + '/replay?v=' + c.Id, '_self')
      //0 == a ? (/*a = window.top.location,*/window.top.open('https://www.haxball.com'+'/replay?v=' + c.Id, '_self'))  : u.xb()
    };
  else {
    // przekroczony limit analizy (@hbra/replay-core, TD-042, TD-043): powiedz który
    var why = 'Couldn\'t load the file.';
    c && 'replay_too_long' === c.code && (why = 'The replay is too long to analyze (limit: ' + Math.round(c.limit / 216000) + ' h of game time).');
    c && 'replay_too_large' === c.code && (why = 'The replay is too large to analyze (over ' + Math.round(c.limit / 1048576) + ' MB after decompression).');
    var d = new P('Replay error', why, [
      'Ok'
    ]);
    x.La(d.g);
    d.Va = function () {
      d.Va = null;
      // u.xb()
      leaveReplayer();
    }
  }
};
u.Pf = function (a, b, c) {
  try {
    var d = u.Bo(),
      e = new fa,
      f = w.ha();
    f.mc(n.A.fe.L());
    f.mc(n.A.Lh().ub);
    f.Db(n.A.sh.L());
    var g = n.Vf,
      k = n.Vr,
      l = f.Kg(),
      t = new xa(a, {
        iceServers: g,
        ij: k,
        state: e,
        version: 9,
        Ms: l,
        password: b,
        cn: d,
        gn: c,
        ds: u.Je
      }),
      h = new jb;
    h.ba('Connecting to master...');
    h.vh.onclick = function () {
      t.Ad = null;
      t.df = null;
      t.ia();
      u.xb()
    };
    x.La(h.g);
    var m = function (a, b) {
      var c = new Ka(a, b);
      c.Va = function () {
        u.xb()
      };
      x.La(c.g)
    },
      p = function () {
        var a = new P('Connection Failed', '', [
          'Ok'
        ]);
        a.Vd.innerHTML = '<p>Failed to connect to room host.</p><p>If this problem persists please see the <a href=\'https://github.com/haxball/haxball-issues/wiki/Connection-Issues\' target=\'_blank\'>troubleshooting guide</a>.</p>';
        a.Va = function () {
          u.xb()
        };
        x.La(a.g)
      },
      r = function () {
        var b = new ba(t);
        t.dl = function (a) {
          b.j.pe.qr((10 * t.sg.$g(0.5) | 0) / 10);
          b.j.pe.or((10 * t.sg.max() | 0) / 10);
          b.j.pe.nl.tn(a)
        };
        b.Bg = u.$h(a, !1);
        x.La(b.j.g);
        b.j.de = function () {
          t.Ad = null;
          t.ia();
          b.ia();
          u.xb()
        };
        t.Ad = function () {
          t.Ad = null;
          b.ia();
          var a = null == b.Ed ? null : b.Ed.stop();
          m(t.ek, a)
        }
      };
    t.df = function (c) {
      t.df = null;
      t.Ad = null;
      switch (c.nb) {
        case 1:
          p();
          break;
        case 2:
          switch (c.reason) {
            case 4004:
              u.no(a, function (c) {
                u.Pf(a, b, c)
              });
              break;
            case 4101:
              null == b ? u.Dh(a) : m(xa.xh(c), null);
              break;
            default:
              m(xa.xh(c), null)
          }
          break;
        default:
          m(xa.xh(c), null)
      }
    };
    t.Ad = function (a) {
      switch (a) {
        case 1:
          h.ba('Connecting to peer...');
          break;
        case 2:
          h.ba('Awaiting state...');
          break;
        case 3:
          r()
      }
    };
    t.Sp = function () {
      h.ba('Trying reverse connection...')
    }
  } catch (ic) {
    window.console.log(ic instanceof q ? ic.Ta : ic),
      c = new P('Unexpected Error', '', [
      ]),
      c.Vd.innerHTML = 'An error ocurred while attempting to join the room.<br><br>This might be caused by a browser extension, try disabling all extensions and refreshing the site.<br><br>The error has been printed to the inspector console.',
      x.La(c.g)
  }
};
x.b = !0;
x.ks = function () {
  // CHECKPOINT overwrite
  return true;
  try {
    return window.self != window.top
  } catch (a) {
    return !0
  }
};
x.Wg = function (a) {
  return new Promise(function (b, c) {
    var d = window.document.createElement('img');
    d.onload = function () {
      URL.revokeObjectURL(d.src);
      d.onload = null;
      b(d)
    };
    d.onerror = function () {
      URL.revokeObjectURL(d.src);
      c(null)
    };
    return d.src = URL.createObjectURL(new Blob([a], {
      type: 'image/png'
    }))
  })
};
x.fj = function (a) {
  x.ks() && x.es(function () {
    kc.fj();
    var b;
    null == n.A.Me.L() ? T.Fo().then(function (a) {
      n.A.Me.Xa(a)
    }, function () {
      return {
      }
    }) : b = Promise.resolve(null);
    return Promise.all([M.L('https://kpias760.github.io/haxball-replay-analyzer.github.io/pliki/res.dat', 'arraybuffer').then(function (a) {
      a = new JSZip(a);
      n.Na = new Ub(a);
      return Promise.all([n.Na.ro,
      x.Wg(a.file('images/grass.png').asArrayBuffer()).then(function (a) {
        return n.Ko = a
      }),
      x.Wg(a.file('images/concrete.png').asArrayBuffer()).then(function (a) {
        return n.Vn = a
      }),
      x.Wg(a.file('images/concrete2.png').asArrayBuffer()).then(function (a) {
        return n.Tn = a
      }),
      x.Wg(a.file('images/typing.png').asArrayBuffer()).then(function (a) {
        return n.Dm = a
      })])
    }),
      b]).then(function () {
        gameResources.ready = true;
        var fieldTex = { grass: n.Ko, concrete: n.Vn, concrete2: n.Tn };
        fieldTextureListeners.splice(0).forEach(function (fn) {
          try { fn(fieldTex); } catch (err) { console.error(err); }
        });
        x.us(a);
        // powtórka wczytana, zanim doszły zasoby: odtwarzacz teraz
        var pending = gameResources.pending;
        gameResources.pending = null;
        null != pending && u.openPlayer(pending)
      }, function (err) {
        // dawniej nieobsłużone: x.us się nie wykonywało, a wczytanie powtórki kończyło się TypeError (TD-033)
        console.error('HBRA: game resources (res.dat) failed to load', err);
        gameResources.error = err;
        if (null != gameResources.pending) {
          // powtórka czekała na zasoby: komunikat i powrót z ekranu „Analyzing...”
          gameResources.pending = null;
          u.resourcesFailed()
        } else replayerHooks.onMessage(RESOURCES_ERROR_MESSAGE, 'darkred', 10)
      })
  })
};
// zasoby gry z res.dat (dźwięki, obrazki boiska); bez nich odtwarzacz nie ruszy, statystyki tak
var gameResources = { ready: false, error: null, pending: null };
var fieldTextureListeners = [];
export function getFieldTextures() {
  return gameResources.ready ? { grass: n.Ko, concrete: n.Vn, concrete2: n.Tn } : null;
}
export function onFieldTexturesReady(fn) {
  if (gameResources.ready) {
    fn(getFieldTextures());
    return function () {};
  }
  fieldTextureListeners.push(fn);
  return function () {
    fieldTextureListeners = fieldTextureListeners.filter(function (f) { return f !== fn; });
  };
}
var RESOURCES_ERROR_MESSAGE = 'Error: game resources didn\'t load, so the replay player can\'t start. Check your connection and refresh the page.';
// kontener okien (x.La); tworzony przy pierwszym użyciu, żeby komunikat błędu działał także przed x.us
x.kontener = function () {
  null == x.Pg && (x.Pg = window.document.createElement('div'), window.document.body.appendChild(x.Pg));
  return x.Pg
};
x.es = function (a) {
  for (var b = Modernizr, c = 'canvas dataview es6collections peerconnection promises websockets'.split(' '), d = [
  ], e = 0; e < c.length;) {
    var f = c[e];
    ++e;
    b[f] || d.push(f)
  }
  0 != d.length ? (window.document.body.innerHTML = '', x.Pg = window.document.createElement('div'), window.document.body.appendChild(x.Pg), a = new Wa(d), x.La(a.g)) : a()
};
x.us = function (a) {
  // CHECKPOINT return
  // return;
  // window.document.body.innerHTML = '';
  x.kontener();
  var b = null,
    b = function () {
      n.Na.Tl();
      window.document.removeEventListener('click', b, !0)
    };
  window.document.addEventListener('click', b, !0);
  a()
};
x.La = function (a) {
  null !=
    x.Vm && x.Vm.remove();
  null != a && (x.kontener().appendChild(a), x.Vm = a)
};
Vb.b = !0;
Vb.prototype = {
  ia: function () {
    window.document.removeEventListener('keydown', G(this, this.Bd));
    window.document.removeEventListener('keyup', G(this, this.Cd));
    window.onbeforeunload = null;
    window.cancelAnimationFrame(this.De);
    window.clearInterval(this.Gh);
    null != this.j && null != this.j.Qa && this.j.Qa.destroy();
  },
  bf: function () {
    this.De = window.requestAnimationFrame(G(this, this.bf));
    // w trakcie nagrywania (B-54) czas powtórki ustawia tylko nagrywanie, nie zegar
    if (captureActive === this) return;
    this.ya.C();
    this.Kc()
  },
  Kc: function () {
    // nagrywanie (B-54) rysuje samo, tick po ticku; zwykła pętla czeka
    if (captureActive === this) return;
    this.je.C();
    var a = window.performance.now();
    1 == n.A.Fh.L() && 28.333333333333336 > a - this.$c || (this.$c = a, this.sd++, this.uf(n.A.Tb.L()), 0 < this.ya.Fd || this.j.C(this.ya));
    updateTimingTower(this)
  },
  Bd: function (a) {
    // klawisze należą do strony albo okna nad odtwarzaczem (Esc zamyka tylko to, co na wierzchu)
    if (window.document.body.classList.contains('hbra-page-open') || window.document.getElementById('game-stats')) return;
    // skróty odtwarzacza (B-36): bez otwartego okna (ustawienia, statystyki, nagrywanie)
    var act = shortcutAction(a);
    if (null != act && !this.j.Zo() && !isRecorderBusy()) {
      // przycisk z fokusem (np. play po kliknięciu) kliknąłby się jeszcze raz po puszczeniu spacji
      a.target && 'BUTTON' === a.target.tagName && a.target.blur();
      runShortcut(act, playerShortcutTarget(this)) && a.preventDefault();
      return;
    }
    switch (a.keyCode) {
      case 27:
        var b = this.j;
        b.me(!b.Gd);
        a.preventDefault();
        break;
      case 49:
        n.A.Tb.Xa(1);
        break;
      case 50:
        n.A.Tb.Xa(2);
        break;
      case 51:
        n.A.Tb.Xa(3);
        break;
      case 52:
        n.A.Tb.Xa(0);
        break;
      case 67:
        if (!a.ctrlKey && !a.altKey && !a.metaKey && !this.j.Zo() && !window.document.getElementById('game-stats')) {
          var tag = a.target && a.target.tagName ? a.target.tagName.toUpperCase() : '';
          if ('INPUT' !== tag && 'TEXTAREA' !== tag && 'SELECT' !== tag) {
            this.j.toggleChat();
            a.preventDefault();
          }
        }
    }
  },
  uf: function (a) {
    var b = this.j.Fb;
    var modern = isModernUiActive();
    var viewEl = this.j.g;
    viewEl.classList.toggle('modern-ui', modern);
    viewEl.classList.toggle('classic-ui', !modern);
    this.j.Qa.setClassicMode(!modern);
    var chatHidden = this.j.Qa.bf;
    viewEl.classList.toggle('chat-hidden', chatHidden);
    if (modern) {
      this.j.Wr(n.A.chatOpacity.L());
      this.j.Vr('full' == n.A.chatBgMode.L());
    } else {
      this.j.Vr(!1);
    }
    var overlay = modern && 0 != a && !this.j.Gd;
    viewEl.classList.toggle('chat-overlay', overlay);
    var chatH = overlay && !chatHidden ? this.j.Qa.g.getBoundingClientRect().height : 0;
    if (0 == a) {
      b.Gg(!0);
      b.Eb.kf = 1;
      b.Eb.jf = 0;
      b.Eb.xf = 0;
      b.Eb.Ch = 0;
    } else if (0 > a) {
      b.Gg(!1);
      b.Eb.xf = 35;
      b.Eb.jf = modern ? 610 : 450;
      b.Eb.kf = 1;
      b.Eb.Ch = chatH * window.devicePixelRatio;
    } else {
      b.Gg(!1);
      b.Eb.xf = 35;
      b.Eb.jf = 0;
      b.Eb.kf = 1 + 0.25 * (a - 1);
      b.Eb.Ch = chatH * window.devicePixelRatio;
    }
  },
  Cd: function () {
  },
  f: Vb
};
Fb.b = !0;
Fb.prototype = {
  Pj: function () {
    this.w = U.Qc(this.w, 40);
    this.ub = U.Qc(this.ub, 3)
  },
  ga: function (a) {
    this.Pj();
    a.Sa = !0;
    a.Ub(this.Id);
    a.Im(this.w);
    a.Im(this.ub);
    a.Wi(this.Ec);
    a.Wi(this.Gc);
    a.l(this.Ib ? 1 : 0);
    a.l(this.Xe);
    a.l(this.I);
    a.Sa = !1
  },
  ja: function (a) {
    a.Sa = !0;
    this.Id = a.Ob();
    this.w = a.El();
    this.ub = a.El();
    this.Ec = a.mi();
    this.Gc = a.mi();
    this.Ib = 0 != a.B();
    this.Xe = a.B();
    this.I = a.B();
    a.Sa = !1;
    if (30 < this.I || 30 < this.Xe) throw new q(null);
    this.Pj()
  },
  f: Fb
};
va.b = !0;
va.parse = function (a) {
  a.B();
  for (var b = [
  ]; 0 != a.o.byteLength - a.a;) {
    var c = a.ie(a.Ob()),
      d = a.Cl(a.Ob());
    try {
      var e = new Fb;
      e.ja(new F(new DataView(d), !1));
      var f = new Wb;
      f.vd = e;
      f.$ = c;
      b.push(f)
    } catch (g) {
    }
  }
  return b
};
va.js = function (a, b, c, d) {
  return Math.acos(Math.sin(a) * Math.sin(c) + Math.cos(a) * Math.cos(c) * Math.cos(b - d))
};
va.Hs = function (a, b) {
  for (var c = a.Ec, d = a.Gc, e = 0; e < b.length;) {
    var f = b[e];
    ++e;
    var g = f.vd;
    f.Le = 6378 * va.js(0.017453292519943295 * g.Ec, 0.017453292519943295 * g.Gc, 0.017453292519943295 * c, 0.017453292519943295 * d);
    isFinite(f.Le) || (f.Le = 22000)
  }
};
va.get = function () {
  return M.L(/*n.Ee + */'https://kpias760.github.io/haxball-replay-analyzer.github.io/pliki/geo.json', 'arraybuffer').then(function (a) {
    return va.parse(new F(new DataView(a), !1))
  })
};
Z.b = !0;
Z['delete'] = function (a) {
  return null == window.indexedDB ? Promise.reject('IndexedDB not supported by browser.') : new Promise(function (b, c) {
    var d = window.indexedDB.open('stadiums', 1);
    d.onblocked = d.onerror = c;
    d.onupgradeneeded = function (a) {
      var b = d.result;
      b.onerror = c;
      1 > a.oldVersion && (b.createObjectStore('files', {
        autoIncrement: !0
      }), b.createObjectStore('meta', {
        keyPath: 'id'
      }))
    };
    d.onsuccess = function () {
      var e = d.result;
      e.onerror = c;
      var f = e.transaction(['meta',
        'files'], 'readwrite');
      f.onerror = f.onabort = function (a) {
        c(a);
        e.close()
      };
      f.oncomplete = function () {
        b(0);
        e.close()
      };
      f.objectStore('files')['delete'](a);
      f.objectStore('meta')['delete'](a)
    }
  })
};
Z.get = function (a) {
  return null == window.indexedDB ? Promise.reject('IndexedDB not supported by browser.') : new Promise(function (b, c) {
    var d = window.indexedDB.open('stadiums', 1);
    d.onblocked = d.onerror = c;
    d.onupgradeneeded = function (a) {
      var b = d.result;
      b.onerror = c;
      1 > a.oldVersion && (b.createObjectStore('files', {
        autoIncrement: !0
      }), b.createObjectStore('meta', {
        keyPath: 'id'
      }))
    };
    d.onsuccess = function () {
      var e = d.result;
      e.onerror = c;
      var f = e.transaction(['files']);
      f.onerror = f.onabort = function (a) {
        c(a);
        e.close()
      };
      f.oncomplete = function () {
        e.close()
      };
      zb.eh(f.objectStore('files').get(a)).then(function (a) {
        try {
          var d = new h;
          d.Lk(a);
          b(d)
        } catch (l) {
          c(l instanceof q ? l.Ta : l)
        }
      }, c)
    }
  })
};
Z.getAll = function () {
  return null == window.indexedDB ? Promise.reject('IndexedDB not supported by browser.') : new Promise(function (a, b) {
    var c = window.indexedDB.open('stadiums', 1);
    c.onblocked = c.onerror = b;
    c.onupgradeneeded = function (a) {
      var d = c.result;
      d.onerror = b;
      1 > a.oldVersion && (d.createObjectStore('files', {
        autoIncrement: !0
      }), d.createObjectStore('meta', {
        keyPath: 'id'
      }))
    };
    c.onsuccess = function () {
      var d = c.result;
      d.onerror = b;
      var e = d.transaction(['meta']);
      e.onerror = e.onabort = function (a) {
        b(a);
        d.close()
      };
      e.oncomplete = function () {
        d.close()
      };
      zb.eh(e.objectStore('meta').getAll()).then(a, b)
    }
  })
};
Z.Es = function () {
  var a = window.navigator.storage;
  if (null == a || null == a.persist) return Promise.resolve(!1);
  try {
    return a.persisted().then(function (b) {
      return b ? !0 : a.persist()
    })['catch'](function () {
      return !1
    })
  } catch (b) {
    return Promise.resolve(!1)
  }
};
Z.add = function (a) {
  return null == window.indexedDB ? Promise.reject('IndexedDB not supported by browser.') : new Promise(function (b, c) {
    var d = window.indexedDB.open('stadiums', 1);
    d.onblocked = d.onerror = c;
    d.onupgradeneeded = function (a) {
      var b = d.result;
      b.onerror = c;
      1 > a.oldVersion && (b.createObjectStore('files', {
        autoIncrement: !0
      }), b.createObjectStore('meta', {
        keyPath: 'id'
      }))
    };
    d.onsuccess = function () {
      var e = d.result;
      e.onerror = c;
      var f = e.transaction(['files',
        'meta'], 'readwrite');
      f.onerror = f.onabort = function (a) {
        c(a);
        e.close()
      };
      f.oncomplete = function () {
        b(0);
        e.close()
      };
      try {
        zb.eh(f.objectStore('files').add(a.se())).then(function (b) {
          b = {
            name: a.w,
            id: b
          };
          return zb.eh(f.objectStore('meta').add(b))
        })['catch'](c)
      } catch (g) {
        c(0)
      }
    }
  })
};
Ub.b = !0;
Ub.prototype = {
  Tl: function () {
    this.c.resume()
  },
  cd: function (a) {
    var b = this.c.createBufferSource();
    b.buffer = a;
    b.connect(this.ag);
    if (playSounds) b.start()
  },
  im: function (a) {
    this.ag.gain.value = a
  },
  f: Ub
};
Tb.b = !0;
Tb.prototype = {
  update: function () {
    var a = window.performance.now(),
      b = a - this.Um;
    this.Um = a;
    this.ve += (this.dh - this.ve) * this.Js;
    this.Ef -= b;
    0 >= this.Ef && (this.Ef = this.dh = 0);
    0 >= this.dh && 0.05 > this.ve && (window.clearInterval(this.gh), this.gh = null, this.ve = 0);
    this.Tg.gain.value = n.A.nm.L() ? this.ve : 0
  },
  qj: function (a) {
    var b = this;
    this.dh = a;
    this.Ef = 166.66666666666666;
    null == this.gh && (this.gh = window.setInterval(function () {
      b.update()
    }, 17), this.Um = window.performance.now())
  },
  connect: function (a) {
    this.Tg.connect(a)
  },
  Ls: function (a) {
    var b = a.K;
    if (null != b) if (2 == b.Bb) 0 >= b.Oa && this.qj(1);
    else if (1 == b.Bb) {
      var c = b.ta.F[0],
        d = null,
        e = null,
        f = null,
        g = 0,
        k = null,
        l = null,
        t = null,
        h = 0,
        m = p.fa.Ch,
        n = 0;
      for (a = a.I; n < a.length;) {
        var q = a[n];
        ++n;
        if (null != q.H) {
          var r = q.H.a,
            v = c.a,
            u = r.x - v.x,
            r = r.y - v.y,
            u = u * u + r * r;
          if (q.ea == p.fa) {
            if (null == d || d.a.x * m < q.H.a.x * m) d = q.H;
            if (null == e || e.a.x * m > q.H.a.x * m) e = q.H;
            if (null == f || u < g) f = q.H,
              g = u
          } else if (q.ea == p.xa) {
            if (null == k || k.a.x * m < q.H.a.x * m) k = q.H;
            if (null == l || l.a.x * m > q.H.a.x * m) l = q.H;
            if (null == t || u < h) t = q.H,
              h = u
          }
        }
      }
      null != l && null != e && 0 >= b.Oa && (f.a.x > l.a.x && c.a.x > l.a.x && 20 < c.a.x && this.qj(0.3), t.a.x < e.a.x && c.a.x < e.a.x && - 20 > c.a.x && this.qj(0.3))
    }
  },
  f: Tb
}; N.b = !0; N.lc = function (a) {
  return 'rgba(' + [(a & 16711680) >>> 16,
  (a & 65280) >>> 8,
  a & 255].join() + ',255)'
}; N.Gi = function (a, b) {
  a.imageSmoothingEnabled = b;
  a.mozImageSmoothingEnabled = b
}; N.prototype = {
  Po: function (a, b) {
    var c = this.dd.get(a.V);
    if (null != c) switch (b) {
      case 0:
        c.Xf = !0;
        break;
      case 1:
        c.Xf = !1
    }
  },
  Pr: function () {
    if (null != this.sa.parentElement) {
      var a = window.devicePixelRatio * this.zg,
        b = this.sa.getBoundingClientRect(),
        c = Math.round(b.width * a),
        a = Math.round(b.height * a);
      if (this.sa.width !=
        c || this.sa.height != a) this.sa.width = c,
          this.sa.height = a
    }
  },
  Kc: function (a, b) {
    // nagrywanie klatka po klatce (B-54): stały krok czasu zamiast zegara (kamera piłki, animacje)
    var c = window.performance.now(),
      d = null != rendererFixedDt ? rendererFixedDt : (c - this.$c) / 1000;
    this.$c = c;
    this.Jg.clear();
    this.Pr();
    N.Gi(this.c, !0);
    this.c.resetTransform();
    if (null != a.K) {
      var c = a.K,
        e = c.ta,
        f = a.na(b),
        g = null != f ? f.H : null,
        k = 0 != this.jf ? this.sa.height / this.jf : this.kf * window.devicePixelRatio * this.zg,
        h = this.xf * this.zg,
        ch = Math.min(this.Ch * this.zg, Math.max(0, this.sa.height - h - 10)),
        m = c.S.Ye,
        n = this.sa.width / k;
      0 < m && n > m && (n = m, k = this.sa.width / m);
      m = Math.max(1, (this.sa.height - h - ch) / k);
      this.Mr(c, g, n, m, d);
      for (var p = 0, q = a.I; p < q.length;) {
        var r = q[p];
        ++p;
        if (null != r.H) {
          var u = this.dd.get(r.V);
          null == u && (u = new Ea, this.dd.set(r.V, u));
          u.C(r, a);
          this.Jg.set(r.H, u)
        }
      }
      this.c.translate(this.sa.width / 2, (this.sa.height + h - ch) / 2);
      this.c.scale(k, k);

      // a.I[i].V - id gracza
      // a.I[i].H nie może być null

      // this.c.translate(-a.I[1].H.a.x, -a.I[1].H.a.y)

      var translatetoDisc = {
        x: this.Ya.x,
        y: this.Ya.y
      }
      if (playerToFollow != 0) {
        // gracz po id w bieżącym pokoju (a.na); indeks z listy wejść `players` nie pasuje do a.I
        // po wejściach przed grą, wyjściach i zmianie kolejności graczy (TD-034)
        var followedPlayer = a.na(Number(playerToFollow));
        if ((null == followedPlayer || null == followedPlayer.H) && null != followNick) {
          for (var fi = 0; fi < a.I.length; fi++) if (a.I[fi].w === followNick && null != a.I[fi].H) followedPlayer = a.I[fi];
        }
        // pozycja NaN (TD-052): zostaje kamera piłki
        if (null != followedPlayer && null != followedPlayer.H && followedPlayer.H.a.x == followedPlayer.H.a.x && followedPlayer.H.a.y == followedPlayer.H.a.y) {
          translatetoDisc.x = followedPlayer.H.a.x;
          translatetoDisc.y = followedPlayer.H.a.y;
        }
      }
      // przypięty punkt (Shift+klik) ma pierwszeństwo; ograniczony tak, żeby kadr nie wychodził
      // poza stadion, jak kamera piłki (Xn)
      if (null != cameraPoint) {
        var halfW = 0.5 * n, halfH = 0.5 * m;
        translatetoDisc = {
          x: n > 2 * c.S.$b ? 0 : Math.min(c.S.$b - halfW, Math.max(- c.S.$b + halfW, cameraPoint.x)),
          y: m > 2 * c.S.qc ? 0 : Math.min(c.S.qc - halfH, Math.max(- c.S.qc + halfH, cameraPoint.y))
        };
      }
      this.c.translate(- translatetoDisc.x, - translatetoDisc.y);
      // środek widoku dla tła (Sq) i strzałek graczy poza kadrem (nk): przy Player To Follow
      // to śledzony gracz, nie kamera piłki this.Ya (TD-051)
      this.viewCenter = translatetoDisc;
      // wybór gracza kliknięciem (TD-038): odwrotność pełnego przekształcenia działa przy każdym
      // powiększeniu, skalowaniu rozdzielczości i devicePixelRatio
      followView.toWorld = this.c.getTransform().inverse();
      followView.room = a;
      // CHECKPOINT moment, w którym widok centruje się na piłce
      this.c.lineWidth = 3;
      this.Sq(c.S);
      this.Rq(c.S);
      k = e.F;
      h = 0;
      for (p = e.pb; h < p.length;) this.Mq(p[h++], k);
      this.Lq(a, n, m);
      this.Nq(a, f);
      null != g && this.Pq(g.a);
      this.c.lineWidth = 2;
      ///// odtąd rysuje kulki każdego gracza (bez nicków)
      f = 0;
      for (g = a.I; f < g.length;) n = g[f],
        ++f,
        m = n.H,
        null != m && this.Ll(m, this.dd.get(n.V));
      /////////////////////////////////////////// dotąd
      f = 0;
      for (e = e.F; f < e.length;) {
        g = e[f];
        ++f;
        if (null == this.Jg.get(g)) {
          // jak klient HaxBalla z 2026: pierwszy dysk spoza graczy z ujemnym promieniem kończy rysowanie (TD-052)
          if (0 > g.Z) break;
          this.Ll(g, null)
        }
      }
      this.c.lineWidth = 3;
      this.c.resetTransform();
      var hudTop = this.xf * this.zg;
      this.c.translate(this.sa.width / 2, hudTop + (this.sa.height - hudTop - ch) / 2);
      this.Oq(c);
      0 >= c.Oa && (this.td.C(d), this.td.Kc(this.c));
      this.Jg.clear();
      this.Kq(a)
    }
  },
  Kq: function (a) {
    var b = new Set,
      c = 0;
    for (a = a.I; c < a.length;) b.add(a[c++].V);
    c = this.dd.keys();
    for (a = c.next(); !a.done;) {
      var d = a.value;
      a = c.next();
      if (!b.has(d)) this.dd['delete'](d)
    }
  },
  Mr: function (a, b, c, d, e) {
    var f,
      g;
    if (null != b && 1 == a.S.Ge) g = b.a,
      f = g.x,
      g = g.y;
    else if (g = a.ta.F[0].a, f = g.x, g = g.y, null != b) {
      var k = b.a;
      f = 0.5 * (f + k.x);
      g = 0.5 * (g + k.y);
      var h = 0.5 * c,
        m = 0.5 * d;
      b = k.x - h + 50;
      var n = k.y - m + 50,
        h = k.x + h - 50,
        k = k.y + m - 50;
      f = f > h ? h : f < b ? b : f;
      g = g > k ? k : g < n ? n : g
    }
    n = 60 * e;
    1 < n && (n = 1);
    // cel kamery NaN (pozycja dysku ustawiona skryptem): kamera stoi, zamiast zostać NaN na stałe (TD-052)
    if (f == f && g == g) {
      b = e = this.Ya;
      n *= 0.04;
      h = b.x;
      b = b.y;
      e.x = h + (f - h) * n;
      e.y = b + (g - b) * n
    }
    this.Xn(c, d, a.S)
  },
  Xn: function (a, b, c) {
    a > 2 * c.$b ? this.Ya.x = 0 : this.Ya.x + 0.5 * a > c.$b ? this.Ya.x = c.$b - 0.5 * a : this.Ya.x - 0.5 * a < - c.$b && (this.Ya.x = - c.$b + 0.5 * a);
    b > 2 * c.qc ? this.Ya.y = 0 : this.Ya.y + 0.5 * b > c.qc ? this.Ya.y = c.qc - 0.5 * b : this.Ya.y - 0.5 * b < - c.qc && (this.Ya.y = - c.qc + 0.5 * b)
  },
  Pq: function (a) {
    this.c.beginPath();
    this.c.strokeStyle = 'white';
    this.c.globalAlpha = 0.3;
    this.c.arc(a.x, a.y, 25, 0, 2 * Math.PI, !1);
    this.c.stroke();
    this.c.globalAlpha = 1
  },
  Oq: function (a) {
    var b = 0 < a.Oa;
    this.lr(b);
    b && (120 != a.Oa && (a = a.Oa / 120 * 200, this.c.fillStyle = 'white', this.c.fillRect(0.5 * - a, 100, a, 20)), this.td.eq.Tq(this.c))
  },
  lr: function (a) {
    this.Dk != a && (this.sa.style.filter = a ? 'grayscale(70%)' : '', this.Dk = a)
  },
  Wl: function (a, b, c, d, e, f) {
    d = b + d;
    e = c + e;
    a.beginPath();
    a.moveTo(d - f, c);
    a.arcTo(d, c, d, c + f, f);
    a.lineTo(d, e - f);
    a.arcTo(d, e, d - f, e, f);
    a.lineTo(b + f, e);
    a.arcTo(b, e, b, e - f, f);
    a.lineTo(b, c + f);
    a.arcTo(b, c, b + f, c, f);
    a.closePath()
  },
  Sq: function (a) {
    var b = this;
    N.Gi(this.c, !1);
    var c = a.Td,
      d = a.Sd;
    if (1 == a.ld) this.c.save(),
      this.c.resetTransform(),
      this.c.fillStyle = N.lc(a.jd),
      this.c.fillRect(0, 0, this.sa.width, this.sa.height),
      this.c.restore(),
      this.c.strokeStyle = '#C7E6BD',
      this.c.fillStyle = this.Lo,
      this.Wl(this.c, - c, - d, 2 * c, 2 * d, a.Uc),
      this.c.save(),
      this.c.scale(2, 2),
      this.c.fill(),
      this.c.restore(),
      this.c.moveTo(0, - d),
      this.c.lineTo(0, d),
      this.c.stroke(),
      this.c.beginPath(),
      this.c.arc(0, 0, a.kd, 0, 2 * Math.PI),
      this.c.stroke();
    else if (2 == a.ld) {
      this.c.strokeStyle = '#E9CC6E';
      this.c.save();
      this.c.beginPath();
      this.c.rect(this.viewCenter.x - 10000, this.viewCenter.y - 10000, 20000, 20000);
      this.c.scale(2, 2);
      this.c.fillStyle = this.Un;
      this.c.fill();
      this.c.restore();
      this.c.save();
      this.Wl(this.c, - c, - d, 2 * c, 2 * d, a.Uc);
      this.c.scale(2, 2);
      this.c.fillStyle = this.Wn;
      this.c.fill();
      this.c.restore();
      this.c.stroke();
      this.c.beginPath();
      this.c.moveTo(0, - d);
      this.c.setLineDash([15,
        15]);
      this.c.lineTo(0, d);
      this.c.stroke();
      this.c.setLineDash([]);
      var e = a.Fe,
        c = c - e;
      e < a.Uc && (c = 0);
      e = function (c, e, h) {
        b.c.beginPath();
        b.c.strokeStyle = c;
        b.c.arc(0, 0, a.kd, - 1.5707963267948966, 1.5707963267948966, h);
        0 != e && (b.c.moveTo(e, - d), b.c.lineTo(e, d));
        b.c.stroke()
      };
      e('#85ACF3', c, !1);
      e('#E18977', - c, !0)
    } else this.c.save(),
      this.c.resetTransform(),
      this.c.fillStyle = N.lc(a.jd),
      this.c.fillRect(0, 0, this.sa.width, this.sa.height),
      this.c.restore();
    N.Gi(this.c, !0)
  },
  Nq: function (a, b) {
    var liveData = getLiveRatingData();
    var showLive = !!liveData && activeLiveRatingEnabled() && null != activeReplayer && null != activeReplayer.ya;
    var liveRecTick = showLive ? Math.round(activeReplayer.ya.Qb * 0.06) : 0;
    var liveMode = showLive ? activeLiveRatingMode() : 'live';
    for (var c = n.A.Ak.L(), d = 0, e = a.I; d < e.length;) {
      var f = e[d];
      ++d;
      var g = f.H;
      if (null != g) {
        var g = g.a,
          h = this.dd.get(f.V);
        c && h.Xf && this.c.drawImage(n.Dm, g.x - 0.5 * n.Dm.width, g.y - 35);
        f != b && h.so(this.c, g.x, g.y + 50);
        if (showLive) {
          var liveState = lookupPlayerLiveState(liveData, f.w, liveRecTick, liveMode);
          if (liveState) drawPlayerLiveRating(this.c, g.x, g.y, liveState);
        }
      }
    }
  },
  Ll: function (a, b) {
    // dysk z ujemnym promieniem (skrypt pokoju, zdarzenie ob) jest niewidoczny: arc() rzuciłby
    // IndexSizeError i przerwał klatkę; tak samo robi klient HaxBalla z 2026 (TD-052)
    if (0 > a.Z) return;
    this.c.beginPath();
    null == b ? (this.c.fillStyle = N.lc(a.R), this.c.strokeStyle = 'black') : (this.c.fillStyle = b.Ij, this.c.strokeStyle = b.lo);
    this.c.beginPath();
    this.c.arc(a.a.x, a.a.y, a.Z, 0, 2 * Math.PI, !1);
    if (null != b) {
      this.c.save();
      var c = a.Z / 32;
      this.c.translate(a.a.x, a.a.y);
      this.c.scale(c, c);
      this.c.translate(- 32, - 32);
      this.c.fill();
      this.c.restore()
    } else - 1 != (a.R | 0) && this.c.fill();
    this.c.stroke()
  },
  Rq: function (a) {
    if (null !=
      a) {
      var b = 0;
      for (a = a.U; b < a.length;) this.Qq(a[b++])
    }
  },
  Mq: function (a, b) {
    if (!(0 > a.R)) {
      this.c.beginPath();
      this.c.strokeStyle = N.lc(a.R);
      var c = b[a.Yd],
        d = b[a.Zd];
      null != c && null != d && (c = c.a, d = d.a, this.c.moveTo(c.x, c.y), this.c.lineTo(d.x, d.y), this.c.stroke())
    }
  },
  Qq: function (a) {
    if (a.Za) {
      this.c.beginPath();
      this.c.strokeStyle = N.lc(a.R);
      var b = a.W.a,
        c = a.ca.a;
      if (0 != 0 * a.vb) this.c.moveTo(b.x, b.y),
        this.c.lineTo(c.x, c.y);
      else {
        a = a.Xd;
        var d = b.x - a.x,
          b = b.y - a.y;
        this.c.arc(a.x, a.y, Math.sqrt(d * d + b * b), Math.atan2(b, d), Math.atan2(c.y -
          a.y, c.x - a.x))
      }
      this.c.stroke()
    }
  },
  Lq: function (a, b, c) {
    var d = a.K;
    if (null != d) for (d = d.ta.F[0], this.nk(d.a, d.R, b, c), d = 0, a = a.I; d < a.length;) {
      var e = a[d];
      ++d;
      null != e.H && this.nk(e.H.a, e.ea.R, b, c)
    }
  },
  nk: function (a, b, c, d) {
    c = 0.5 * c - 25;
    d = 0.5 * d - 25;
    var e = this.viewCenter,
      f = a.x - e.x,
      e = a.y - e.y,
      g = - c,
      h = - d,
      l = this.viewCenter;
    c = l.x + (f > c ? c : f < g ? g : f);
    d = l.y + (e > d ? d : e < h ? h : e);
    f = a.x - c;
    a = a.y - d;
    900 < f * f + a * a && (this.c.fillStyle = 'rgba(0,0,0,0.5)', this.pk(c + 2, d + 2, Math.atan2(a, f)), this.c.fillStyle = N.lc(b), this.pk(c - 2, d - 2, Math.atan2(a, f)))
  },
  pk: function (a, b, c) {
    this.c.save();
    this.c.translate(a, b);
    this.c.rotate(c);
    this.c.beginPath();
    this.c.moveTo(15, 0);
    this.c.lineTo(0, 7);
    this.c.lineTo(0, - 7);
    this.c.closePath();
    this.c.fill();
    this.c.restore()
  },
  Xq: function () {
    for (var a = this.dd.values(), b = a.next(); !b.done;) {
      var c = b.value,
        b = a.next();
      c.Xf = !1
    }
  },
  f: N
};
R.b = !0;
R.prototype = {
  zo: function () {
    return 2.31 + 0.1155 * (this.We.length - 1)
  },
  Kc: function (a, b) {
    var c = b / 2.31,
      d = 0;
    a.imageSmoothingEnabled = !0;
    for (var e = 0, f = this.We; e < f.length;) {
      var g = f[e];
      ++e;
      var h = c - 0.05 * d,
        l = 180 * R.kn.eval(h) * (0 != (d & 1) ? - 1 : 1);
      a.globalAlpha = R.jn.eval(h);
      a.drawImage(g, l - 0.5 * g.width, 35 * - (this.We.length - 1) + 70 * d - 0.5 * g.height);
      a.globalAlpha = 1;
      ++d
    }
    a.imageSmoothingEnabled = !1
  },
  Tq: function (a) {
    var b = 0;
    a.imageSmoothingEnabled = !0;
    for (var c = 0, d = this.We; c < d.length;) {
      var e = d[c];
      ++c;
      a.drawImage(e, 0.5 * - e.width, 35 * - (this.We.length - 1) + 70 * b - 0.5 * e.height);
      ++b
    }
    a.imageSmoothingEnabled = !1
  },
  lc: function (a) {
    return 'rgba(' + [(a & 16711680) >>> 16,
    (a & 65280) >>> 8,
    a & 255].join() + ',255)'
  },
  sp: function (a, b) {
    var c = window.document.createElement('canvas'),
      d = c.getContext('2d', null);
    d.font = '900 70px Arial Black,Arial Bold,Gadget,sans-serif';
    c.width = Math.ceil(d.measureText(a).width) + 7;
    c.height = 90;
    d.font = '900 70px Arial Black,Arial Bold,Gadget,sans-serif';
    d.textAlign = 'left';
    d.textBaseline = 'middle';
    d.fillStyle = 'black';
    d.fillText(a, 7, 52);
    d.fillStyle = this.lc(b);
    d.fillText(a, 0, 45);
    return c
  },
  f: R
};
Sb.b = !0;
Sb.prototype = {
  Pa: function (a) {
    this.ab.push(a)
  },
  Nn: function () {
    this.ab = [
    ];
    this.xc = 0
  },
  C: function (a) {
    0 < this.ab.length && (this.xc += a, this.xc > this.ab[0].zo() && (this.xc = 0, this.ab.shift()))
  },
  Kc: function (a) {
    0 < this.ab.length && this.ab[0].Kc(a, this.xc)
  },
  f: Sb
};
Ea.b = !0;
Ea.Ln = function (a, b) {
  if (a.hd != b.hd || a.ed != b.ed) return !1;
  var c = a.fb,
    d = b.fb;
  if (c.length != d.length) return !1;
  for (var e = 0, f = c.length; e < f;) {
    var g = e++;
    if (c[g] != d[g]) return !1
  }
  return !0
};
Ea.ao = function (a, b) {
  a.hd = b.hd;
  a.ed = b.ed;
  a.fb = b.fb.slice(0)
};
Ea.prototype = {
  fo: function () {
    var a = window.document.createElement('canvas');
    a.width = 160;
    a.height = 34;
    this.vl = a.getContext('2d', null)
  },
  Or: function () {
    var a = this.vl;
    a.resetTransform();
    a.clearRect(0, 0, 160, 34);
    a.font = '26px sans-serif';
    a.fillStyle = 'white';
    160 < a.measureText(this.w).width ? (a.textAlign = 'left', a.translate(2, 29)) : (a.textAlign = 'center', a.translate(80, 29));
    a.fillText(this.w, 0, 0) //CHECKPOINT w tym miejscu podpisuje kulkę gracza
  },
  so: function (a, b, c) {
    a.drawImage(this.vl.canvas, 0, 0, 160, 34, b - 40, c - 34, 80, 17)
  },
  C: function (a, b) {
    if (null != a.H) {
      var c = n.A.xm.L() ? b.kb[a.ea.$] : a.ea.wm,
        d = null != a.Jd ? a.Jd : a.Xb,
        e = n.A.lm.L() && null != d;
      if (!Ea.Ln(this.kb, c) || !e && a.Jb != this.uh || e && this.Jf != d) Ea.ao(this.kb, c),
        e ? (this.Jf = d, this.uh = - 1) : (this.Jf = '' + a.Jb, this.uh = a.Jb),
        this.Hq(this.Jf)
    }
    this.lo = 0 < b.K.Oa || !a.Wb ? 'black' : a.Wb && 0 >= a.Sc && 0 <= a.yc ? 'white' : 'black';
    a.w != this.w && (this.w = a.w, this.Or())
  },
  Hq: function (a) {
    var b = this.kb.fb;
    if (!(1 > b.length)) {
      this.rb.save();
      this.rb.translate(32, 32);
      this.rb.rotate(3.141592653589793 * this.kb.hd / 128);
      for (var c = - 32, d = 64 / b.length, e = 0; e < b.length;) this.rb.fillStyle = N.lc(b[e++]),
        this.rb.fillRect(c, - 32, d + 4, 64),
        c += d;
      this.rb.restore();
      this.rb.fillStyle = N.lc(this.kb.ed);
      this.rb.textAlign = 'center';
      this.rb.textBaseline = 'alphabetic';
      this.rb.font = '900 34px \'Arial Black\',\'Arial Bold\',Gadget,sans-serif';
      this.rb.fillText(a, 32, 44);
      this.Ij = this.rb.createPattern(this.rb.canvas, 'no-repeat')
    }
  },
  f: Ea
};
mb.b = !0;
mb.prototype = {
  ki: function (a) {
    for (var b = this, c = 0, d = Ha.ab.length >> 2; c < d;) {
      var e = c++,
        f = [
          e
        ],
        g = Ha.ab[e << 2],
        e = Ha.ab[(e << 2) + 1].toLowerCase(),
        h = [
          window.document.createElement('div')
        ];
      h[0].className = 'elem';
      h[0].innerHTML = '<div class="flagico f-' + e + '"></div> ' + g;
      a.appendChild(h[0]);
      h[0].onclick = function (a, c) {
        return function () {
          null != b.rf && b.rf.Ja.classList.remove('selected');
          b.wh.disabled = !1;
          b.rf = {
            Ja: a[0],
            index: c[0]
          };
          a[0].classList.add('selected')
        }
      }(h, f);
      h[0].ondblclick = function (a) {
        return function () {
          b.Zl(a[0])
        }
      }(f)
    }
  },
  Zl: function (a) {
    var b = new T;
    b.ub = Ha.ab[(a << 2) + 1].toLowerCase();
    b.Ec = Ha.ab[(a << 2) + 2];
    b.Gc = Ha.ab[(a << 2) + 3];
    n.A.Ne.Xa(b);
    A.i(this.qb)
  },
  f: mb
};
Da.b = !0;
Da.Yo = function (a) {
  return a.parentElement.querySelector(':hover') == a
};
Da.prototype = {
  toggleHidden: function () {
    this.setHidden(!this.bf);
  },
  setHidden: function (hidden) {
    hidden = !!hidden;
    if (this.bf === hidden) {
      this.Af();
      return;
    }
    this.bf = hidden;
    null != n.A && null != n.A.chatHidden && n.A.chatHidden.Xa(this.bf);
    this.Af();
    null != this.onHiddenChange && this.onHiddenChange(this.bf);
    if (!this.bf) {
      var logEl = this.dc;
      null != this.scrollTimer && window.clearTimeout(this.scrollTimer);
      this.scrollTimer = window.setTimeout(function () {
        logEl.scrollTop = logEl.scrollHeight;
      }, 200);
    }
  },
  setClassicMode: function (classic) {
    classic = !!classic;
    if (this.classicMode === classic) return;
    this.classicMode = classic;
    classic && null != this.dragCleanup && this.dragCleanup();
    this.Af();
  },
  qk: function () {
    if (this.bf) return 0;
    if (this.classicMode) return 130;
    return clampChatHeight(null != n.A && null != n.A.chatHeight ? n.A.chatHeight.L() : 160);
  },
  Af: function () {
    var h = this.qk();
    this.g.classList.toggle('chat-hidden', this.bf);
    this.g.style.height = h + 'px';
  },
  destroy: function () {
    null != this.dragCleanup && this.dragCleanup();
    null != this.scrollTimer && (window.clearTimeout(this.scrollTimer), this.scrollTimer = null);
  },
  pp: function (a, b, c) {
    var d = window.document.createElement('p');
    d.className = 'announcement';
    d.textContent = a;
    0 <= b && (d.style.color = N.lc(b));
    switch (c) {
      case 1:
      case 4:
        d.style.fontWeight = 'bold';
        break;
      case 2:
      case 5:
        d.style.fontStyle = 'italic'
    }
    switch (c) {
      case 3:
      case 4:
      case 5:
        d.style.fontSize = '12px'
    }
    this.Ok(d)
  },
  Ok: function (a) {
    var b = this.dc.clientHeight,
      b = this.dc.scrollTop + b - this.dc.scrollHeight >= 0.5 * - b || !Da.Yo(this.dc);
    this.ji.appendChild(a);
    b && (this.dc.scrollTop = this.dc.scrollHeight);
    for (a = b ? 50 : 100; this.ji.childElementCount > a;) this.ji.firstElementChild.remove();
    // this.vg.update()
  },
  ba: function (a, b) {
    var c = window.document.createElement('p');
    null != b && (c.className = b);
    c.textContent = a;
    this.Ok(c)
  },
  Gb: function (a) {
    this.ba(a, 'notice');
  },
  f: Da
};
lb.b = !0;
lb.vo = function (a) {
  return - 1 != '.$^{[(|)*+?\\'.indexOf(a) ? '\\' + a : a
};
lb.prototype = {
  Qh: function () {
    this.Ui(null)
  },
  Hn: function (a, b) {
    var c = this.Iq.exec(D.substr(a, 0, b));
    if (null != c) {
      var d = c[0],
        e = new RegExp(D.substr(d, 1, null).split('').map(lb.vo).join('.*?'), 'i');
      this.Ek = '#' == d.charAt(0);
      this.si = c.index;
      this.Vq = d.length;
      this.Ml = a;
      for (var c = function (a) {
        a = e.exec(a.w);
        return null == a ? - 1 : a.index + a[0].length
      }, d = [
      ], f = 0, g = this.Hj; f < g.length;) {
        var h = g[f];
        ++f;
        var l = c(h);
        0 <= l && d.push({
          dn: l,
          item: h
        })
      }
      d.sort(function (a, b) {
        return a.dn - b.dn
      });
      this.Ui(d)
    } else this.Ui(null)
  },
  lk: function (a) {
    a = this.Ek ? '#' + a.$ : '@' + J.replace(a.w, ' ', '_');
    this.Rp(D.substr(this.Ml, 0, this.si) + a + ' ' + D.substr(this.Ml, this.si + this.Vq, null), this.si + a.length + 1)
  },
  Ui: function (a) {
    var b = this,
      c = null != a && 0 != a.length;
    this.Mb.hidden || v.Cf(this.Mb);
    this.Wc = null;
    this.Mb.hidden = !c;
    if (c) {
      for (var c = [
      ], d = 0; d < a.length;) {
        var e = a[d++],
          f = window.document.createElement('div'),
          e = [
            e.item
          ],
          g = e[0].w;
        this.Ek && (g = '(' + e[0].$ + ') ' + g);
        f.textContent = g;
        this.Mb.appendChild(f);
        f.onclick = function (a) {
          return function () {
            b.lk(a[0])
          }
        }(e);
        c.push({
          item: e[0],
          Ja: f
        })
      }
      this.Wc = c;
      this.Wc[0].Ja.classList.toggle('selected', !0);
      this.wc = 0
    }
  },
  Qj: function (a) {
    if (null != this.Wc) {
      var b = this.wc;
      this.wc += a;
      a = this.Wc.length - 1;
      0 > this.wc ? this.wc = a : this.wc > a && (this.wc = 0);
      a = this.Wc[this.wc];
      b != this.wc && (a.Ja.classList.toggle('selected', !0), this.Wc[b].Ja.classList.toggle('selected', !1));
      a = a.Ja;
      b = a.offsetTop;
      a = b + a.offsetHeight;
      var c = this.Mb.scrollTop +
        this.Mb.clientHeight;
      b < this.Mb.scrollTop ? this.Mb.scrollTop = b : a > c && (this.Mb.scrollTop = a - this.Mb.clientHeight)
    }
  },
  qo: function () {
    null != this.Wc && (this.lk(this.Wc[this.wc].item), this.Qh())
  },
  f: lb
};
kb.b = !0;
kb.prototype = {
  Dc: function () {
    var a = this.Cb.value;
    return 25 >= a.length ? 0 < a.length : !1
  },
  C: function () {
    //this.af.disabled = !this.Dc()
  },
  f: kb
};
jb.b = !0;
jb.prototype = {
  ba: function (a) {
    var b = window.document.createElement('p');
    b.textContent = a;
    this.dc.appendChild(b)
  },
  f: jb
};
ib.b = !0;
ib.prototype = {
  Fj: function (a) {
    this.Fm = a;
    this.Em.textContent = 'Show in room list: ' + (a ? 'No' : 'Yes')
  },
  Dc: function () {
    var a = this.$e.value;
    return 40 >= a.length ? 0 < a.length : !1
  },
  C: function () {
    this.Wj.disabled = !this.Dc()
  },
  f: ib
};
Ka.b = !0;
Ka.prototype = {
  f: Ka
};
hb.b = !0;
hb.prototype = {
  Gg: function (a) {
    this.g.classList.toggle('restricted', a)
  },
  C: function (a) {
    var b = a.K;
    // checkpoint czas w s.ms: b.Hc
    null != b && (this.xc.tr(60 * a.Da), this.xc.sr(b.Hc), this.Kb.set(b.Kb), this.Pb.set(b.Pb), this.Eb.Kc(a, this.Nb))
  },
  f: hb
};
Rb.b = !0;
Rb.prototype = {
  Wd: function (a, b) {
    var c = window.document.createElement('span');
    c.textContent = a;
    c.className = b;
    return c
  },
  sr: function (a) {
    if (a != this.Ke) {
      var b = Math.floor(a % 60),
        c = a / 60 | 0,
        d = a - Math.floor(a),
        e = d.toFixed(3);
      if (e == 1) {
        b++;
        e = "0.0000";
      }
      // checkpoint czas
      this.cr.textContent = '' + b % 10;
      this.dr.textContent = '' + (b / 10 | 0) % 10;
      this.yp.textContent = '' + c % 10;
      this.zp.textContent = '' + (c / 10 | 0) % 10;
      this.dziesiate.textContent = '' + Math.floor(e * 10);
      this.setne.textContent = '' + e.charAt(3);
      this.tysieczne.textContent = '' + e.charAt(4);
      this.Ke = a
    }
    this.Jl();
    this.Kl()
  },
  tr: function (a) {
    this.Da = a;
    this.Jl();
    this.Kl()
  },
  Jl: function () {
    this.pr(0 != this.Da && this.Ke > this.Da)
  },
  Kl: function () {
    this.ur(this.Ke < this.Da && this.Ke > this.Da - 30)
  },
  pr: function (a) {
    a != this.hk && (this.bq.className = a ? 'overtime on' : 'overtime', this.hk = a)
  },
  ur: function (a) {
    a != this.ik && (this.g.className = a ? 'game-timer-view time-warn' : 'game-timer-view', this.ik = a)
  },
  f: Rb
};
ja.b = !0;
ja.prototype = {
  Wr: function (a) {
    if (a != a || 0.5 > a) a = 0.5;
    if (1 < a) a = 1;
    this.ul != a && (this.ul = a, this.g.style.setProperty('--chat-opacity', '' + a));
  },
  Vr: function (a) {
    a = !!a;
    this.tl != a && (this.tl = a, this.g.classList.toggle('chat-bg-full', a));
  },
  toggleChat: function () {
    this.Qa.toggleHidden();
  },
  syncChatHiddenUi: function (hidden) {
    this.g.classList.toggle('chat-hidden', !!hidden);
    if (null != this.chatToggleBtn) {
      var lbl = this.chatToggleBtn.querySelector('.btn-label');
      var tip = this.chatToggleBtn.querySelector('.tooltip');
      if (lbl) lbl.textContent = hidden ? 'Show chat' : 'Hide chat';
      if (tip) tip.textContent = hidden ? 'Show chat [C]' : 'Hide chat [C]';
      this.chatToggleBtn.classList.toggle('chat-is-hidden', !!hidden);
    }
  },
  C: function (a) {
    null == a.T.K && this.me(!0);
    A.i(this.yl);
    this.bi.disabled = null == a.T.K;
    this.Gd ? this.Wa.C(a.T, a.T.na(a.uc)) : (a = a.Sf(), this.Fb.C(a), n.Na.Xj.Ls(a))
  },
  me: function (a) {
    this.Gd != a && (this.Gd = a, this.g.classList.toggle('showing-room-view', this.Gd), this.Gd ? (this.Jh.appendChild(this.Wa.g), this.Fb.g.remove()) : (this.Jh.appendChild(this.Fb.g), this.Wa.g.remove()))
  },
  Zo: function () {
    return null != ja.kq
  },
  bb: function (a, b) {
    v.Cf(this.hf);
    ja.kq = a;
    null != a ? (this.hf.style.display = 'flex', this.hf.appendChild(a), this.yl = b) : (this.hf.style.display = 'none', this.yl = null)
  },
  f: ja
};
gb.b = !0;
gb.prototype = {
  Aj: function (a) {
    this.Jj = a;
    this.An.textContent = a ? 'Yes' : 'No'
  },
  f: gb
};
gxd.prototype = {
  Aj: function (a) {
    this.Jj = a;
    //this.An.textContent = a ? 'Yes' : 'No'
  },
  f: gb
};
fb.b = !0;
fb.prototype = {
  f: fb
};
eb.b = !0;
eb.prototype = {
  Lg: function () {
    this.hi.disabled = null == this.jb;
    this.bk.disabled = null == this.jb || null == this.jb.Lm;
    this.rk.disabled = null == this.jb
  },
  Sk: function (a, b, c) {
    var d = this,
      e = window.document.createElement('div');
    e.textContent = a;
    e.className = 'elem';
    null != c && e.classList.add('custom');
    var f = {
      Ja: e,
      Pd: b,
      Lm: c
    };
    e.onclick = function () {
      null != d.jb && d.jb.Ja.classList.remove('selected');
      d.jb = f;
      e.classList.add('selected');
      d.Lg()
    };
    e.ondblclick = function () {
      d.jb = f;
      d.Lg();
      return d.hi.onclick()
    };
    return e
  },
  ki: function (a) {
    for (var b = this, c = h.Kh(), d = 0; d < c.length;) {
      var e = [
        c[d]
      ];
      ++d;
      e = this.Sk(e[0].w, function (a) {
        return function () {
          return Promise.resolve(a[0])
        }
      }(e), null);
      a.appendChild(e)
    }
    Z.getAll().then(function (c) {
      for (var d = 0; d < c.length;) {
        var e = c[d];
        ++d;
        var f = [
          e.id
        ],
          e = b.Sk(e.name, function (a) {
            return function () {
              return Z.get(a[0])
            }
          }(f), function (a) {
            return function () {
              return Z['delete'](a[0])
            }
          }(f));
        a.appendChild(e)
      }
      b.vg.update()
    })
  },
  f: eb
};
Qb.b = !0;
Qb.prototype = {
  tn: function (a) {
    0 > a ? (a = 150, this.c.fillStyle = '#c13535') : this.c.fillStyle = 'green';
    var b = this.Vi,
      c = this.yk,
      d = this.Ah++;
    this.Ah >= b && (this.Ah = 0);
    this.fq[d] = a;
    this.c.clearRect(d, 0, 1, c);
    a = a * c / this.vp;
    this.c.fillRect(d, c - a, 1, a);
    this.Eh.clearRect(0, 0, b, c);
    this.Eh.drawImage(this.sa, b - d - 1, 0);
    this.Eh.drawImage(this.sa, - d - 1, 0)
  },
  f: Qb
};
db.b = !0;
db.prototype = {
  C: function (a, b) {
    var c = a.na(this.Nb);
    null == c ? A.i(this.qb) : (this.Nr(c), this.Hf.disabled = !b || 0 == this.Nb, this.Qe.disabled = !b || 0 == this.Nb)
  },
  Nr: function (a) {
    this.fe != a.w && this.Ej(a.w);
    this.ql != a.cb && this.Dj(a.cb)
  },
  Ej: function (a) {
    this.fe = a;
    this.Ze.textContent = a
  },
  Dj: function (a) {
    this.ql = a;
    this.Hf.textContent = a ? 'Remove Admin' : 'Give Admin'
  },
  f: db
};
cb.b = !0;
cb.prototype = {
  C: function (a, b) {
    this.g.draggable = b;
    this.yb != a.yb && (this.yb = a.yb, this.rg.textContent = '' + this.yb);
    this.un != a.cb && this.em(a.cb)
  },
  em: function (a) {
    this.un = a;
    this.g.className = 'player-list-item' + (a ? ' admin' : '')
  },
  f: cb
};
za.b = !0;
za.prototype = {
  C: function (a, b, c, d) {
    var e = this;
    this.Vh.disabled = b || c;
    this.vi.disabled = c;
    b = new Set;
    c = this.xd.keys();
    for (var f = c.next(); !f.done;) {
      var g = f.value,
        f = c.next();
      b.add(g)
    }
    for (c = 0; c < a.length;) f = a[c],
      ++c,
      g = this.xd.get(f.V),
      null == g && (g = new cb(f), g.ff = function (a) {
        y.i(e.ff, a)
      }, this.xd.set(f.V, g), this.ab.appendChild(g.g)),
      g.C(f, d),
      b['delete'](f.V);
    d = b.values();
    for (b = d.next(); !b.done;) c = b.value,
      b = d.next(),
      this.xd.get(c).g.remove(),
      this.xd['delete'](c);
    d = 0;
    for (b = a.length -
      1; d < b;) f = d++,
        c = this.xd.get(a[f].V).g,
        f = this.xd.get(a[f + 1].V).g,
        c.nextSibling != f && this.ab.insertBefore(c, f)
  },
  f: za
};
Q.b = !0;
Q.prototype = {
  f: Q
};
ha.b = !0;
ha.Wk = function (a) {
  a = a / 1000 | 0;
  return (a / 60 | 0) + ':' + J.Af(K.ye(a % 60))
};
ha.prototype = {
  C: function () {
    this.Er.textContent = ha.Wk(this.ti.Qb);
    this.Aq.style.width = 100 * this.ti.Go() + '%';
    !this.Wf || 0 < this.ti.Fd || (this.Wf = !1, this.Up())
  },
  f: ha
};
bb.b = !0;
bb.prototype = {
  nr: function (a) {
    this.gk != a && (this.gk = a, this.Zf.value = a)
  },
  f: bb
};
ab.b = !0;
ab.prototype = {
  f: ab
};
Aa.b = !0;
Aa.As = function (a) {
  return Promise.race([new Promise(function (a, c) {
    return window.setTimeout(function () {
      c(null)
    }, 5000)
  }),
    a])
};
Aa.prototype = {
  Om: function () {
    function a() {
      b.pj.disabled = !1;
      b.bn(c)
    }
    var b = this;
    this.en(null);
    this.pj.disabled = !0;
    v.Cf(this.gj);
    var c = [
    ];
    this.dj = [
    ];
    Aa.As(va.get().then(function (a) {
      return c = a
    }, function () {
      return {
      }
    })).then(a, a)
  },
  bn: function (a) {
    var b = this;
    this.dj = a;
    va.Hs(this.gs, a);
    a.sort(function (a, b) {
      return a.Le - b.Le
    });
    v.Cf(this.gj);
    for (var c = 0, d = 0, e = !this.fs.Ta, f = !this.zs.Ta, g = 0; g < a.length;) {
      var h = [
        a[g]
      ];
      ++g;
      var l = h[0].vd;
      if (!(e && l.I >= l.Xe || f && l.Ib)) {
        var m = [
          new ab(h[0])
        ];
        m[0].Ja.ondblclick = function (a) {
          return function () {
            y.i(b.Ym, a[0])
          }
        }(h);
        m[0].Ja.onclick = function (a) {
          return function () {
            b.en(a[0])
          }
        }(m);
        this.gj.appendChild(m[0].Ja);
        c += l.I;
        ++d
      }
    }
    // CHECKPOINT komentuję poniżej
    // this.Bs.update()
  },
  en: function (a) {
    null != this.Od && this.Od.Ja.classList.remove('selected');
    this.Od = a;
    null != this.Od && this.Od.Ja.classList.add('selected');
    this.Tm.disabled = null == this.Od
  },
  f: Aa
};
$a.b = !0;
$a.prototype = {
  Il: function () {
    var a = this;
    M.tk(/*n.Ee + 'api/notice'*/"https://kpias760.github.io/haxball-replay-analyzer.github.io/pliki/notice.json").then(function (b) {
      var c = b.content;
      null != c && '' != c && $a.On != c && (a.$n.innerHTML = c, a.Xk.hidden = !1, a.nd.onclick = function () {
        $a.On = c;
        return a.Xk.hidden = !0
      })
    })
  },
  f: $a
};
Za.b = !0;
Za.prototype = {
  Dc: function () {
    var a = this.Cb.value;
    return 30 >= a.length ? 0 < a.length : !1
  },
  C: function () {
    this.af.disabled = !this.Dc()
  },
  f: Za
};
Ya.b = !0;
Ya.prototype = {
  Th: function (a, b, c, d) {
    var e = this;
    v.xe(a, b.g);
    b.mg = function (a, b) {
      ia.i(e.mg, a, b)
    };
    b.ee = function (a) {
      y.i(e.ee, a)
    };
    b.Kp = function (a) {
      ia.i(e.mg, d, a)
    };
    b.ff = function (a) {
      y.i(e.ff, a)
    }
  },
  Tk: function (a) {
    for (var b = [
    ], c = 0; c <
      a;) {
      var d = c++;
      b.push(null == d ? 'null' : '' + d)
    }
    return b
  },
  Uk: function (a, b) {
    for (var c = 0; c < b.length;) {
      var d = b[c++],
        e = window.document.createElement('option');
      e.textContent = d;
      a.appendChild(e)
    }
  },
  rr: function (a) {
    this.Fl.classList.toggle('active', a)
  },
  C: function (a, b) {
    this.Uq != a.jc && (this.Uq = a.jc, this.jc.textContent = a.jc);
    var c = null == b ? !1 : b.cb;
    this.fk != c && (this.g.className = 'room-view' + (c ? ' admin' : ''), this.fk = c);
    var d = !c || null != a.K;
    this.wf.disabled = d;
    this.qf.disabled = d;
    this.sm.disabled = d;
    d = null != a.K;
    this.tm.hidden = d;
    this.vm.hidden = !d;
    this.gi.hidden = !d;
    this.wf.selectedIndex = a.Da;
    this.qf.selectedIndex = a.ib;
    this.rm.textContent = a.S.w;
    this.rm.classList.toggle('custom', !a.S.Pe());
    var e = a.Pc;
    this.Hl.C(a.I.filter(function (a) {
      return a.ea == p.fa
    }), e, d, c);
    this.Lj.C(a.I.filter(function (a) {
      return a.ea == p.xa
    }), e, d, c);
    this.qm.C(a.I.filter(function (a) {
      return a.ea == p.Ia
    }), e, d, c);
    this.Rl.disabled = d;
    this.Xh != a.Pc && this.Bj(a.Pc);
    d && (c = 120 == a.K.Oa, this.ll != c && this.Cj(c))
  },
  Bj: function (a) {
    this.Xh = a;
    this.Nk.innerHTML = this.Xh ? '<i class=\'icon-lock\'></i>Unlock' :
      '<i class=\'icon-lock-open\'></i>Lock'
  },
  Cj: function (a) {
    this.ll = a;
    this.gi.innerHTML = '<i class=\'icon-pause\'></i>' + (this.ll ? 'Resume (P)' : 'Pause (P)')
  },
  f: Ya
};
aa.b = !0;
aa.prototype = {
  f: aa
};
P.b = !0;
P.prototype = {
  f: P
};
Xa.b = !0;
Xa.prototype = {
  qr: function (a) {
    this.rg.textContent = null == a ? 'null' : '' + a
  },
  or: function (a) {
    this.wp.textContent = '' + a
  },
  hm: function (a) {
    if (this.wo !== undefined) {
      this.wo.textContent = null == a ? 'null' : '' + a
    }
  },
  f: Xa
};
Wa.b = !0;
Wa.prototype = {
  f: Wa
};
hc.b = !0;
hc.Is = function (a, b) {
  var c = new Uint8Array(this, a, null == b ? null : b - a),
    d = new Uint8Array(c.byteLength);
  d.set(c);
  return d.buffer
};
var rc = 0;
String.prototype.f = String;
String.b = !0;
Array.b = !0;
Date.prototype.f = Date;
Date.b = 'Date';
Object.defineProperty(q.prototype, 'message', {
  get: function () {
    return String(this.Ta)
  }
});
null == ArrayBuffer.prototype.slice && (ArrayBuffer.prototype.slice = hc.Is);
Va.Yn = {
  mandatory: {
    OfferToReceiveAudio: !1,
    OfferToReceiveVideo: !1
  }
};
I.qh = {
  name: 'ECDSA',
  namedCurve: 'P-256'
};
I.mm = {
  name: 'ECDSA',
  hash: {
    name: 'SHA-256'
  }
};
Ba.Uo = [
  'click-rail',
  'drag-thumb',
  'wheel',
  'touch'
];
Zb.Km = [
  {
    name: 'ro',
    reliable: !0,
    kj: !0
  },
  {
    name: 'ru',
    reliable: !0,
    kj: !1
  },
  {
    name: 'uu',
    reliable: !1,
    kj: !1
  }
];
M.vj = 'application/x-www-form-urlencoded';
Ha.ab = [
  'Afghanistan',
  'AF',
  33.3,
  65.1,
  'Albania',
  'AL',
  41.1,
  20.1,
  'Algeria',
  'DZ',
  28,
  1.6,
  'American Samoa',
  'AS',
  - 14.2,
  - 170.1,
  'Andorra',
  'AD',
  42.5,
  1.6,
  'Angola',
  'AO',
  - 11.2,
  17.8,
  'Anguilla',
  'AI',
  18.2,
  - 63,
  'Antigua and Barbuda',
  'AG',
  17,
  - 61.7,
  'Argentina',
  'AR',
  - 34.5,
  - 58.4,
  'Armenia',
  'AM',
  40,
  45,
  'Aruba',
  'AW',
  12.5,
  - 69.9,
  'Australia',
  'AU',
  - 25.2,
  133.7,
  'Austria',
  'AT',
  47.5,
  14.5,
  'Azerbaijan',
  'AZ',
  40.1,
  47.5,
  'Bahamas',
  'BS',
  25,
  - 77.3,
  'Bahrain',
  'BH',
  25.9,
  50.6,
  'Bangladesh',
  'BD',
  23.6,
  90.3,
  'Barbados',
  'BB',
  13.1,
  - 59.5,
  'Belarus',
  'BY',
  53.7,
  27.9,
  'Belgium',
  'BE',
  50.5,
  4.4,
  'Belize',
  'BZ',
  17.1,
  - 88.4,
  'Benin',
  'BJ',
  9.3,
  2.3,
  'Bermuda',
  'BM',
  32.3,
  - 64.7,
  'Bhutan',
  'BT',
  27.5,
  90.4,
  'Bolivia',
  'BO',
  - 16.2,
  - 63.5,
  'Bosnia and Herzegovina',
  'BA',
  43.9,
  17.6,
  'Botswana',
  'BW',
  - 22.3,
  24.6,
  'Bouvet Island',
  'BV',
  - 54.4,
  3.4,
  'Brazil',
  'BR',
  - 14.2,
  - 51.9,
  'British Indian Ocean Territory',
  'IO',
  - 6.3,
  71.8,
  'British Virgin Islands',
  'VG',
  18.4,
  - 64.6,
  'Brunei',
  'BN',
  4.5,
  114.7,
  'Bulgaria',
  'BG',
  42.7,
  25.4,
  'Burkina Faso',
  'BF',
  12.2,
  - 1.5,
  'Burundi',
  'BI',
  - 3.3,
  29.9,
  'Cambodia',
  'KH',
  12.5,
  104.9,
  'Cameroon',
  'CM',
  7.3,
  12.3,
  'Canada',
  'CA',
  56.1,
  - 106.3,
  'Cape Verde',
  'CV',
  16,
  - 24,
  'Cayman Islands',
  'KY',
  19.5,
  - 80.5,
  'Central African Republic',
  'CF',
  6.6,
  20.9,
  'Chad',
  'TD',
  15.4,
  18.7,
  'Chile',
  'CL',
  - 35.6,
  - 71.5,
  'China',
  'CN',
  35.8,
  104.1,
  'Christmas Island',
  'CX',
  - 10.4,
  105.6,
  'Colombia',
  'CO',
  4.5,
  - 74.2,
  'Comoros',
  'KM',
  - 11.8,
  43.8,
  'Congo [DRC]',
  'CD',
  - 4,
  21.7,
  'Congo [Republic]',
  'CG',
  - 0.2,
  15.8,
  'Cook Islands',
  'CK',
  - 21.2,
  - 159.7,
  'Costa Rica',
  'CR',
  9.7,
  - 83.7,
  'Croatia',
  'HR',
  45.1,
  15.2,
  'Cuba',
  'CU',
  21.5,
  - 77.7,
  'Cyprus',
  'CY',
  35.1,
  33.4,
  'Czech Republic',
  'CZ',
  49.8,
  15.4,
  'Côte d\'Ivoire',
  'CI',
  7.5,
  - 5.5,
  'Denmark',
  'DK',
  56.2,
  9.5,
  'Djibouti',
  'DJ',
  11.8,
  42.5,
  'Dominica',
  'DM',
  15.4,
  - 61.3,
  'Dominican Republic',
  'DO',
  18.7,
  - 70.1,
  'Ecuador',
  'EC',
  - 1.8,
  - 78.1,
  'Egypt',
  'EG',
  26.8,
  30.8,
  'El Salvador',
  'SV',
  13.7,
  - 88.8,
  'Equatorial Guinea',
  'GQ',
  1.6,
  10.2,
  'Eritrea',
  'ER',
  15.1,
  39.7,
  'Estonia',
  'EE',
  58.5,
  25,
  'Ethiopia',
  'ET',
  9.1,
  40.4,
  'Faroe Islands',
  'FO',
  61.8,
  - 6.9,
  'Fiji',
  'FJ',
  - 16.5,
  179.4,
  'Finland',
  'FI',
  61.9,
  25.7,
  'France',
  'FR',
  46.2,
  2.2,
  'French Guiana',
  'GF',
  3.9,
  - 53.1,
  'French Polynesia',
  'PF',
  - 17.6,
  - 149.4,
  'Gabon',
  'GA',
  - 0.8,
  11.6,
  'Gambia',
  'GM',
  13.4,
  - 15.3,
  'Georgia',
  'GE',
  42.3,
  43.3,
  'Germany',
  'DE',
  51.1,
  10.4,
  'Ghana',
  'GH',
  7.9,
  - 1,
  'Gibraltar',
  'GI',
  36.1,
  - 5.3,
  'Greece',
  'GR',
  39,
  21.8,
  'Greenland',
  'GL',
  71.7,
  - 42.6,
  'Grenada',
  'GD',
  12.2,
  - 61.6,
  'Guadeloupe',
  'GP',
  16.9,
  - 62,
  'Guam',
  'GU',
  13.4,
  144.7,
  'Guatemala',
  'GT',
  15.7,
  - 90.2,
  'Guinea',
  'GN',
  9.9,
  - 9.6,
  'Guinea-Bissau',
  'GW',
  11.8,
  - 15.1,
  'Guyana',
  'GY',
  4.8,
  - 58.9,
  'Haiti',
  'HT',
  18.9,
  - 72.2,
  'Honduras',
  'HN',
  15.1,
  - 86.2,
  'Hong Kong',
  'HK',
  22.3,
  114.1,
  'Hungary',
  'HU',
  47.1,
  19.5,
  'Iceland',
  'IS',
  64.9,
  - 19,
  'India',
  'IN',
  20.5,
  78.9,
  'Indonesia',
  'ID',
  - 0.7,
  113.9,
  'Iran',
  'IR',
  32.4,
  53.6,
  'Iraq',
  'IQ',
  33.2,
  43.6,
  'Ireland',
  'IE',
  53.4,
  - 8.2,
  'Israel',
  'IL',
  31,
  34.8,
  'Italy',
  'IT',
  41.8,
  12.5,
  'Jamaica',
  'JM',
  18.1,
  - 77.2,
  'Japan',
  'JP',
  36.2,
  138.2,
  'Jordan',
  'JO',
  30.5,
  36.2,
  'Kazakhstan',
  'KZ',
  48,
  66.9,
  'Kenya',
  'KE',
  - 0,
  37.9,
  'Kiribati',
  'KI',
  - 3.3,
  - 168.7,
  'Kosovo',
  'XK',
  42.6,
  20.9,
  'Kuwait',
  'KW',
  29.3,
  47.4,
  'Kyrgyzstan',
  'KG',
  41.2,
  74.7,
  'Laos',
  'LA',
  19.8,
  102.4,
  'Latvia',
  'LV',
  56.8,
  24.6,
  'Lebanon',
  'LB',
  33.8,
  35.8,
  'Lesotho',
  'LS',
  - 29.6,
  28.2,
  'Liberia',
  'LR',
  6.4,
  - 9.4,
  'Libya',
  'LY',
  26.3,
  17.2,
  'Liechtenstein',
  'LI',
  47.1,
  9.5,
  'Lithuania',
  'LT',
  55.1,
  23.8,
  'Luxembourg',
  'LU',
  49.8,
  6.1,
  'Macau',
  'MO',
  22.1,
  113.5,
  'Macedonia [FYROM]',
  'MK',
  41.6,
  21.7,
  'Madagascar',
  'MG',
  - 18.7,
  46.8,
  'Malawi',
  'MW',
  - 13.2,
  34.3,
  'Malaysia',
  'MY',
  4.2,
  101.9,
  'Maldives',
  'MV',
  3.2,
  73.2,
  'Mali',
  'ML',
  17.5,
  - 3.9,
  'Malta',
  'MT',
  35.9,
  14.3,
  'Marshall Islands',
  'MH',
  7.1,
  171.1,
  'Martinique',
  'MQ',
  14.6,
  - 61,
  'Mauritania',
  'MR',
  21,
  - 10.9,
  'Mauritius',
  'MU',
  - 20.3,
  57.5,
  'Mayotte',
  'YT',
  - 12.8,
  45.1,
  'Mexico',
  'MX',
  23.6,
  - 102.5,
  'Micronesia',
  'FM',
  7.4,
  150.5,
  'Moldova',
  'MD',
  47.4,
  28.3,
  'Monaco',
  'MC',
  43.7,
  7.4,
  'Mongolia',
  'MN',
  46.8,
  103.8,
  'Montenegro',
  'ME',
  42.7,
  19.3,
  'Montserrat',
  'MS',
  16.7,
  - 62.1,
  'Morocco',
  'MA',
  31.7,
  - 7,
  'Mozambique',
  'MZ',
  - 18.6,
  35.5,
  'Myanmar [Burma]',
  'MM',
  21.9,
  95.9,
  'Namibia',
  'NA',
  - 22.9,
  18.4,
  'Nauru',
  'NR',
  - 0.5,
  166.9,
  'Nepal',
  'NP',
  28.3,
  84.1,
  'Netherlands',
  'NL',
  52.1,
  5.2,
  'Netherlands Antilles',
  'AN',
  12.2,
  - 69,
  'New Caledonia',
  'NC',
  - 20.9,
  165.6,
  'New Zealand',
  'NZ',
  - 40.9,
  174.8,
  'Nicaragua',
  'NI',
  12.8,
  - 85.2,
  'Niger',
  'NE',
  17.6,
  8,
  'Nigeria',
  'NG',
  9,
  8.6,
  'Niue',
  'NU',
  - 19,
  - 169.8,
  'Norfolk Island',
  'NF',
  - 29,
  167.9,
  'North Korea',
  'KP',
  40.3,
  127.5,
  'Northern Mariana Islands',
  'MP',
  17.3,
  145.3,
  'Norway',
  'NO',
  60.4,
  8.4,
  'Oman',
  'OM',
  21.5,
  55.9,
  'Pakistan',
  'PK',
  30.3,
  69.3,
  'Palau',
  'PW',
  7.5,
  134.5,
  'Palestinian Territories',
  'PS',
  31.9,
  35.2,
  'Panama',
  'PA',
  8.5,
  - 80.7,
  'Papua New Guinea',
  'PG',
  - 6.3,
  143.9,
  'Paraguay',
  'PY',
  - 23.4,
  - 58.4,
  'Peru',
  'PE',
  - 9.1,
  - 75,
  'Philippines',
  'PH',
  12.8,
  121.7,
  'Pitcairn Islands',
  'PN',
  - 24.7,
  - 127.4,
  'Poland',
  'PL',
  51.9,
  19.1,
  'Portugal',
  'PT',
  39.3,
  - 8.2,
  'Puerto Rico',
  'PR',
  18.2,
  - 66.5,
  'Qatar',
  'QA',
  25.3,
  51.1,
  'Romania',
  'RO',
  45.9,
  24.9,
  'Russia',
  'RU',
  61.5,
  105.3,
  'Rwanda',
  'RW',
  - 1.9,
  29.8,
  'Réunion',
  'RE',
  - 21.1,
  55.5,
  'Saint Helena',
  'SH',
  - 24.1,
  - 10,
  'Saint Kitts',
  'KN',
  17.3,
  - 62.7,
  'Saint Lucia',
  'LC',
  13.9,
  - 60.9,
  'Saint Pierre',
  'PM',
  46.9,
  - 56.2,
  'Saint Vincent',
  'VC',
  12.9,
  - 61.2,
  'Samoa',
  'WS',
  - 13.7,
  - 172.1,
  'San Marino',
  'SM',
  43.9,
  12.4,
  'Saudi Arabia',
  'SA',
  23.8,
  45,
  'Scotland',
  'SCT',
  56.5,
  4.2,
  'Senegal',
  'SN',
  14.4,
  - 14.4,
  'Serbia',
  'RS',
  44,
  21,
  'Seychelles',
  'SC',
  - 4.6,
  55.4,
  'Sierra Leone',
  'SL',
  8.4,
  - 11.7,
  'Singapore',
  'SG',
  1.3,
  103.8,
  'Slovakia',
  'SK',
  48.6,
  19.6,
  'Slovenia',
  'SI',
  46.1,
  14.9,
  'Solomon Islands',
  'SB',
  - 9.6,
  160.1,
  'Somalia',
  'SO',
  5.1,
  46.1,
  'South Africa',
  'ZA',
  - 30.5,
  22.9,
  'South Georgia',
  'GS',
  - 54.4,
  - 36.5,
  'South Korea',
  'KR',
  35.9,
  127.7,
  'Spain',
  'ES',
  40.4,
  - 3.7,
  'Sri Lanka',
  'LK',
  7.8,
  80.7,
  'Sudan',
  'SD',
  12.8,
  30.2,
  'Suriname',
  'SR',
  3.9,
  - 56,
  'Svalbard and Jan Mayen',
  'SJ',
  77.5,
  23.6,
  'Swaziland',
  'SZ',
  - 26.5,
  31.4,
  'Sweden',
  'SE',
  60.1,
  18.6,
  'Switzerland',
  'CH',
  46.8,
  8.2,
  'Syria',
  'SY',
  34.8,
  38.9,
  'São Tomé and Príncipe',
  'ST',
  0.1,
  6.6,
  'Taiwan',
  'TW',
  23.6,
  120.9,
  'Tajikistan',
  'TJ',
  38.8,
  71.2,
  'Tanzania',
  'TZ',
  - 6.3,
  34.8,
  'Thailand',
  'TH',
  15.8,
  100.9,
  'Timor-Leste',
  'TL',
  - 8.8,
  125.7,
  'Togo',
  'TG',
  8.6,
  0.8,
  'Tokelau',
  'TK',
  - 8.9,
  - 171.8,
  'Tonga',
  'TO',
  - 21.1,
  - 175.1,
  'Trinidad and Tobago',
  'TT',
  10.6,
  - 61.2,
  'Tunisia',
  'TN',
  33.8,
  9.5,
  'Turkey',
  'TR',
  38.9,
  35.2,
  'Turkmenistan',
  'TM',
  38.9,
  59.5,
  'Turks and Caicos Islands',
  'TC',
  21.6,
  - 71.7,
  'Tuvalu',
  'TV',
  - 7.1,
  177.6,
  'U.S. Minor Outlying Islands',
  'UM',
  0,
  0,
  'U.S. Virgin Islands',
  'VI',
  18.3,
  - 64.8,
  'Uganda',
  'UG',
  1.3,
  32.2,
  'Ukraine',
  'UA',
  48.3,
  31.1,
  'United Arab Emirates',
  'AE',
  23.4,
  53.8,
  'United Kingdom',
  'GB',
  55.3,
  - 3.4,
  'United States',
  'US',
  37,
  - 95.7,
  'Uruguay',
  'UY',
  - 32.5,
  - 55.7,
  'Uzbekistan',
  'UZ',
  41.3,
  64.5,
  'Vanuatu',
  'VU',
  - 15.3,
  166.9,
  'Vatican City',
  'VA',
  41.9,
  12.4,
  'Venezuela',
  'VE',
  6.4,
  - 66.5,
  'Vietnam',
  'VN',
  14,
  108.2,
  'Wallis and Futuna',
  'WF',
  - 13.7,
  - 177.1,
  'Western Sahara',
  'EH',
  24.2,
  - 12.8,
  'Yemen',
  'YE',
  15.5,
  48.5,
  'Zambia',
  'ZM',
  - 13.1,
  27.8,
  'Zimbabwe',
  'ZW',
  - 19,
  29.1
];
n.Vr = 'wss://p2p.haxball.com/';
n.Ee = 'https://haxball-replay-analyzer.github.io/';
n.Vf = [
  {
    urls: 'stun:stun.l.google.com:19302'
  }
];
n.A = new Yb;
R.jn = new Ib([0,
  0,
  2,
  1,
  0,
  0.35,
  1,
  0,
  1,
  0,
  0.7,
  1,
  0,
  0,
  0,
  1]);
R.kn = new Ib([0,
  - 1,
  3,
  0,
  0,
  0.35,
  0,
  0,
  0,
  0,
  0.65,
  0,
  0,
  1,
  3,
  1]);
mb.N = '<div class=\'dialog change-location-view\'><h1>Change Location</h1><div class=\'splitter\'><div class=\'list\' data-hook=\'list\'></div><div class=\'buttons\'><button data-hook=\'change\'>Change</button><button data-hook=\'cancel\'>Cancel</button></div></div></div>';
Da.N = '<div class=\'chatbox-view\'><div class=\'chatbox-view-contents\'><div data-hook=\'drag\' class=\'drag\'></div><div data-hook=\'log\' class=\'log subtle-thin-scrollbar\'><div data-hook=\'log-contents\' class=\'log-contents\'><p>Controls:<br/>Move: WASD or Arrows<br/>Kick: X, Space, Ctrl, Shift, Numpad 0<br/>View: Numbers 1 to 4<br/>Toggle chat: C<br/>Follow a player: click on them<br/>Pin the camera: Shift+click</p></div></div><div class=\'autocompletebox\' data-hook=\'autocompletebox\'></div><div class=\'input\'><input data-hook=\'input\' type=\'text\' /><button data-hook=\'send\'>Send</button></div></div></div>';
kb.N = '<div class=\'choose-nickname-view\'><img src="https://kpias760.github.io/haxball-replay-analyzer.github.io/images/falafcio.png" /><div class=\'dialog\'><h1>Haxball Replay Analyzer</h1><div style=\'display: none\' class=\'label-input\'><label>Nick:</label><input data-hook=\'input\' type=\'text\' /></div><button id=\'button_ok\' data-hook=\'ok\'>Start</button></div></div>';
jb.N = '<div class=\'connecting-view\'><div class=\'dialog\'><h1>Connecting</h1><div class=\'connecting-view-log\' data-hook=\'log\'></div><button data-hook=\'cancel\'>Cancel</button></div></div>';
ib.N = '<div class=\'create-room-view\'><div class=\'dialog\'><h1>Create room</h1><div class=\'label-input\'><label>Room name:</label><input data-hook=\'name\' required /></div><div class=\'label-input\'><label>Password:</label><input data-hook=\'pass\' /></div><div class=\'label-input\'><label>Max players:</label><select data-hook=\'max-pl\'></select></div><button data-hook=\'unlisted\'></button><div class=\'row\'><button data-hook=\'cancel\'>Cancel</button><button data-hook=\'create\'>Create</button></div></div></div>';
Ka.N = '<div class=\'disconnected-view\'><div class=\'dialog basic-dialog\'><h1>Disconnected</h1><p data-hook=\'reason\'></p><div class=\'buttons\'><button data-hook=\'ok\'>Ok</button><button data-hook=\'replay\'>Save replay</button></div></div></div>';
hb.N = '<div id=\'game-state-view\' class=\'game-state-view\'><div class=\'bar-container\'><div class=\'bar\'><div class=\'scoreboard\'><div class=\'teamicon red\'></div><div class=\'score\' data-hook=\'red-score\'>0</div><div>-</div><div class=\'score\' data-hook=\'blue-score\'>0</div><div class=\'teamicon blue\'></div></div><div data-hook=\'timer\'></div></div></div><div class=\'canvas\' data-hook=\'canvas\'></div></div>';
ja.N = '<div class=\'game-view\' tabindex=\'-1\'><div class=\'top-section\' data-hook=\'gameplay-section\'></div><div class=\'bottom-section\'><div data-hook=\'stats\'></div><div data-hook=\'chatbox\'></div></div><div class=\'buttons\'><button data-hook=\'menu\'>☰ <span class=\'btn-label\'>Menu</span><span class=\'tooltip\'>Toggle room menu [Escape]</span></button><button id="settings_button" data-hook=\'settings\'>⛭ <span class=\'btn-label\'>Settings</span><span class=\'tooltip\'>Settings</span></button><button id=\'button_staty\' data-hook=\'staty\'>📈 <span class=\'btn-label\'>Game stats</span><span class=\'tooltip\'>Game stats</span></button><button id=\'button_toggle_chat\' data-hook=\'togglechat\'>💬 <span class=\'btn-label\'>Hide chat</span><span class=\'tooltip\'>Hide chat [C]</span></button><button id=\'button_gif\' data-hook=\'gif_creator\' style=\'display:none\'>📷 <span class=\'btn-label\'>Create GIF</span></button></div><div id="popups" data-hook=\'popups\'></div></div>';
gb.N = '<div class=\'dialog kick-player-view\'><h1 id="tytul" data-hook=\'title\'></h1><div class=label-input><label>Reason: </label><input type=\'text\' data-hook=\'reason\' /></div><button data-hook=\'ban-btn\'><i class=\'icon-block\'></i>Ban from rejoining: <span data-hook=\'ban-text\'></span></button><div class="row"><button data-hook=\'close\'>Cancel</button><button data-hook=\'kick\'>Kick</button></div></div>';
gxd.N = '';
exd.N = '<div class=\'simple-dialog-view\'><div class=\'dialog basic-dialog\'><h1 data-hook=\'title\'></h1><p data-hook=\'content\'></p><div class=\'buttons\' data-hook=\'buttons\'></div></div></div>';
fb.N = '<div class=\'dialog basic-dialog leave-room-view\'><h1>Leave room?</h1><p>Are you sure you want to leave the room?</p><div class=\'buttons\'><button data-hook=\'cancel\'>Cancel</button><button data-hook=\'leave\'><i class=\'icon-logout\'></i>Leave</button></div></div>';
eb.N = '<div class=\'dialog pick-stadium-view\'><h1>Pick a stadium</h1><div class=\'splitter\'><div class=\'list\' data-hook=\'list\'></div><div class=\'buttons\'><button data-hook=\'pick\'>Pick</button><button data-hook=\'delete\'>Delete</button><div class=\'file-btn\'><label for=\'stadfile\'>Load</label><input id=\'stadfile\' type=\'file\' accept=\'.hbs\' data-hook=\'file\'/></div><button data-hook=\'export\'>Export</button><div class=\'spacer\'></div><button data-hook=\'cancel\'>Cancel</button></div></div></div>';
db.N = '<div class=\'dialog\' style=\'min-width:200px\'><h1 data-hook=\'name\'></h1><button data-hook=\'admin\'></button><button data-hook=\'kick\'>Kick</button><button data-hook=\'close\'>Close</button></div>';
cb.N = '<div class=\'player-list-item\'><div data-hook=\'flag\' class=\'flagico\'></div><div data-hook=\'name\'></div><div data-hook=\'ping\'></div></div>';
za.N = '<div class=\'player-list-view\'><div class=\'buttons\'><button data-hook=\'join-btn\'>Join</button><button data-hook=\'reset-btn\' class=\'admin-only\'></button></div><div class=\'list\' data-hook=\'list\'></div></div>';
ha.N = '<div class=\'replay-controls-view\'><button id=\'reset_button\' data-hook=\'reset\'>⏮<span class="tooltip">Reset</span></button><button id=\'play_button\' data-hook=\'play\'><i data-hook=\'playicon\'></i><span class="tooltip">Play/Pause [Space]<br>±5 s [←/→] · frame [,/.]</span></button><div data-hook=\'spd\'>1x</div><button id=\'spddown\' data-hook=\'spddn\'>-<span class="tooltip">Slower</span></button><button data-hook=\'spdup\'>+<span class="tooltip">Faster</span></button><div data-hook=\'time\'>00:00</div><div class=\'timebar\' data-hook=\'timebar\'><div class=\'barbg\'><div class=\'bar\' data-hook=\'progbar\'></div></div><canvas class=\'framepreview\' data-hook=\'framepreview\' aria-hidden=\'true\' hidden></canvas><div class=\'timetooltip\' data-hook=\'timetooltip\'></div></div><button id=\'button_clip\' data-hook=\'clip\'>Clip<span class="tooltip tooltip-left">Record a GIF or video, cut the replay</span></button><button id=\'button_leave\' data-hook=\'leave\'>Leave</button></div>';
bb.N = '<div class=\'dialog basic-dialog room-link-view\'><h1>Room link</h1><p>Use this url to link others directly into this room.</p><input data-hook=\'link\' readonly></input><div class=\'buttons\'><button data-hook=\'close\'>Close</button><button data-hook=\'copy\'>Copy to clipboard</button></div></div>';
ab.tj = '<tr><td><span data-hook=\'tag\'></span><span data-hook=\'name\'></span></td><td data-hook=\'players\'></td><td data-hook=\'pass\'></td><td><div data-hook=\'flag\' class=\'flagico\'></div><span data-hook=\'distance\'></span></td></tr>';
Aa.tj = '<div></div>';
Za.N = '<div class=\'room-password-view\'><div class=\'dialog\'><h1>Password required</h1><div class=\'label-input\'><label>Password:</label><input data-hook=\'input\' /></div><div class=\'buttons\'><button data-hook=\'cancel\'>Cancel</button><button data-hook=\'ok\'>Ok</button></div></div></div>';
Ya.N = '<div id=\'room-view\' class=\'room-view\'><div class=\'container\'><h1 data-hook=\'room-name\'></h1><div class=\'header-btns\'><button data-hook=\'rec-btn\'><i class=\'icon-circle\'></i>Rec</button><button data-hook=\'link-btn\'><i class=\'icon-link\'></i>Link</button><button data-hook=\'leave-btn\'><i class=\'icon-logout\'></i>Leave</button></div><div class=\'teams\'><div class=\'tools admin-only\'><button data-hook=\'auto-btn\'>Auto</button><button data-hook=\'rand-btn\'>Rand</button><button data-hook=\'lock-btn\'>Lock</button><button data-hook=\'reset-all-btn\'>Reset</button></div><div data-hook=\'red-list\'></div><div data-hook=\'spec-list\'></div><div data-hook=\'blue-list\'></div><div class=\'spacer admin-only\'></div></div><div class=\'settings\'><div><label class=\'lbl\'>Time limit</label><select data-hook=\'time-limit-sel\'></select></div><div><label class=\'lbl\'>Score limit</label><select data-hook=\'score-limit-sel\'></select></div><div><label class=\'lbl\'>Stadium</label><label class=\'val\' data-hook=\'stadium-name\'>testing the stadium name</label><button class=\'admin-only\' data-hook=\'stadium-pick\'>Pick</button></div></div><div class=\'controls admin-only\'><button data-hook=\'start-btn\'><i class=\'icon-play\'></i>Start game</button><button data-hook=\'stop-btn\'><i class=\'icon-stop\'></i>Stop game</button><button data-hook=\'pause-btn\'><i class=\'icon-pause\'></i>Pause</button></div></div></div>';
aa.N = '<div class=\'dialog settings-view\'><h1>Settings</h1><button data-hook=\'close\'>Close</button><div class=\'tabs\'><button data-hook=\'soundbtn\'>Sound</button><button data-hook=\'videobtn\'>Video</button><button data-hook=\'inputbtn\'>Input</button><button data-hook=\'miscbtn\'>Misc</button></div><div data-hook=\'presskey\' tabindex=\'-1\'><div>Press a key</div></div><div class=\'tabcontents\'><div class=\'section\' data-hook=\'miscsec\'><div class=\'loc\' data-hook=\'loc\'></div><div class=\'loc\' data-hook=\'loc-ovr\'></div><button data-hook=\'loc-ovr-btn\'></button></div><div class=\'section\' data-hook=\'soundsec\'><div data-hook="tsound-main">Sounds enabled</div><div data-hook="tsound-chat">Chat sound enabled</div><div data-hook="tsound-highlight">Nick highlight sound enabled</div><div data-hook="tsound-crowd">Crowd sound enabled</div></div><div class=\'section\' data-hook=\'inputsec\'></div><div class=\'section\' data-hook=\'videosec\'><div>Viewport Mode:<select data-hook=\'viewmode\'><option>Dynamic</option><option>Restricted 840x410</option><option>Full 1x Zoom</option><option>Full 1.25x Zoom</option><option>Full 1.5x Zoom</option><option>Full 1.75x Zoom</option><option>Full 2x Zoom</option><option>Full 2.25x Zoom</option><option>Full 2.5x Zoom</option></select></div><div>Player UI Style:<select data-hook=\'uistyle\'><option>Auto (by replay date)</option><option>Modern</option><option>Classic</option></select></div><div>FPS Limit:<select data-hook=\'fps\'><option>None (Recommended)</option><option>30</option></select></div><div>Resolution Scaling:<select data-hook=\'resscale\'><option>100%</option><option>75%</option><option>50%</option><option>25%</option></select></div><div>Player To Follow:<select data-hook=\'follow\'>' + playersToFollowList() + '</select></div><div data-hook="tvideo-teamcol">Custom team colors enabled</div><div data-hook="tvideo-showindicators">Show chat indicators</div><div data-hook="tvideo-showavatars">Show player avatars</div><div data-hook="tvideo-liverating">Show live ratings (opt-in)</div><div>Live rating mode:<select data-hook=\'liveratingmode\'><option>Live (growing time)</option><option>Audit (fixed match scale)</option></select></div><div class="option-row"><label style="cursor:pointer;text-decoration:underline;font-size:12px;">Load live rating JSON<input type="file" accept=".json" data-hook="liveratingfile" style="display:none"></label></div><div class="option-row"><div class="option-label">Chat opacity</div><div class="option-value" data-hook="chatopacity-value">0.8</div><input class="slider" type="range" min="0.5" max="1" step="0.01" data-hook="chatopacity-range"></div><div>Chat background width:<select data-hook=\'chatbgmode\'><option>Full</option><option>Compact</option></select></div></div></div></div>';
aa.$l = 0;
P.N = '<div class=\'simple-dialog-view\'><div class=\'dialog basic-dialog\'><h1 data-hook=\'title\'></h1><p data-hook=\'content\'></p><div class=\'buttons\' data-hook=\'buttons\'></div></div></div>';
Xa.N = '<div class=\'stats-view\'><div data-hook=\'graph\'></div></div>';
Wa.N = '<div class=\'unsupported-browser-view\'><div class=\'dialog\'><h1>Firefox issue</h1><p>Sorry! It seems that the newest version of Firefox has some major bug, that doesn\'t allow </p><p>The missing features are: <span data-hook=\'features\'></span></p><h2>Recommended browsers:</h2><div><a href="https://www.mozilla.org/firefox/new/"><img src="images/firefox-icon.png"/>Firefox</a></div><div><a href="https://www.google.com/chrome/"><img src="images/chrome-icon.png"/>Chrome</a></div><div><a href="http://www.opera.com/"><img src="images/opera-icon.png"/>Opera</a></div></div></div>';

// Start interfejsu odtwarzacza (DOM, zasoby, IndexedDB). Dawniej u.qp() przy imporcie
// modułu; teraz woła go src/index.js przed pierwszym renderem Reacta.
export function startApp() {
  u.qp()
}
