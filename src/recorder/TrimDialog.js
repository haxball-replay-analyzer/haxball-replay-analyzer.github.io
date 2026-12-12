// Okno „Clip” odtwarzacza: zakres ± N s od bieżącego ticku (B-06) dla nagrania GIF / wideo (B-54),
// kamera na wybranym graczu (B-05) i wycięcie pliku .hbr2 (B-34, gdy rdzeń ma trimReplay). Kod HBRA, MIT.
//
//   openTrimDialog(player, { onClose }) → { close() }
//
// player (adapter z game2.js): jak w Recorder.js oraz { currentTick(), totalTicks, players: [nick…],
//   replayBytes() → Uint8Array | null, replayName, pause() }.
import { MAX_CLIP_SECONDS, recordClip, supportedVideoType } from './Recorder.js';
import { selectRegion } from './RegionSelector.js';
import { TICKS_PER_SEC, frameStep, outputSize, regionPixels } from './frameSource.js';

export var DEFAULT_SECONDS = 5;

// zakres ticków ± sekund od ticku, przycięty do powtórki (umowa U6: domyślnie ± 5 s)
export function clipRange(tick, before, after, totalTicks) {
  var from = Math.max(0, Math.round(tick - before * TICKS_PER_SEC));
  var to = Math.min(Math.max(0, totalTicks), Math.round(tick + after * TICKS_PER_SEC));
  if (to - from > MAX_CLIP_SECONDS * TICKS_PER_SEC) to = from + MAX_CLIP_SECONDS * TICKS_PER_SEC;
  return { fromTick: from, toTick: Math.max(from, to) };
}

export function formatTick(tick) {
  var s = Math.floor(tick / TICKS_PER_SEC), m = Math.floor(s / 60);
  return m + ':' + (10 > s % 60 ? '0' : '') + (s % 60);
}

function formatBytes(n) {
  return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
}

function safeName(s) {
  return String(s || 'replay').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'replay';
}

// trimReplay z @hbra/replay-core (pakiet WYCINEK, umowa U6); bez niego przycisk .hbr2 zostaje ukryty
var trimReplayPromise = null;
function loadTrimReplay() {
  if (null == trimReplayPromise) {
    trimReplayPromise = import('@hbra/replay-core').then(function (core) {
      return 'function' === typeof core.trimReplay ? core.trimReplay : null;
    }, function () { return null });
  }
  return trimReplayPromise;
}

function el(tag, attrs, children) {
  var e = document.createElement(tag);
  attrs && Object.keys(attrs).forEach(function (k) {
    if ('text' === k) e.textContent = attrs[k];
    else if ('className' === k) e.className = attrs[k];
    else e.setAttribute(k, attrs[k]);
  });
  (children || []).forEach(function (c) { c && e.appendChild(c) });
  return e;
}

function option(value, label, selected) {
  var o = el('option', { value: value, text: label });
  selected && (o.selected = true);
  return o;
}

export function openTrimDialog(player, options) {
  options = options || {};
  player.pause();
  var centerTick = player.currentTick();
  var state = { before: DEFAULT_SECONDS, after: DEFAULT_SECONDS, region: null, job: null, url: null };
  var video = supportedVideoType();

  var before = el('input', { type: 'number', min: '0', max: String(MAX_CLIP_SECONDS), step: '1', value: String(DEFAULT_SECONDS), 'aria-label': 'Seconds before' });
  var after = el('input', { type: 'number', min: '0', max: String(MAX_CLIP_SECONDS), step: '1', value: String(DEFAULT_SECONDS), 'aria-label': 'Seconds after' });
  var rangeText = el('span', { className: 'clip-range-text' });
  var camera = el('select', { 'aria-label': 'Camera' }, [option('current', 'Current camera', true), option('ball', 'Ball')]);
  player.players.forEach(function (nick) { camera.appendChild(option('p:' + nick, nick)) });
  var areaText = el('span', { className: 'clip-area-text', text: 'Whole view' });
  var areaBtn = el('button', { type: 'button', text: 'Select area…' });
  var areaReset = el('button', { type: 'button', text: 'Whole view' });
  var formatGif = el('input', { type: 'radio', name: 'hbra-clip-format', value: 'gif', id: 'hbra-clip-gif' });
  formatGif.checked = true;
  var formatVideo = el('input', { type: 'radio', name: 'hbra-clip-format', value: 'video', id: 'hbra-clip-video' });
  if (!video) formatVideo.disabled = true;
  var fps = el('select', { 'aria-label': 'Frames per second' });
  var width = el('select', { 'aria-label': 'Width' }, [
    option('320', '320 px'), option('480', '480 px'), option('640', '640 px', true), option('960', '960 px'), option('1280', '1280 px'), option('0', 'Original')
  ]);
  var sizeText = el('span', { className: 'clip-size-text' });
  var recordBtn = el('button', { type: 'button', className: 'clip-record', text: 'Record' });
  var hbrBtn = el('button', { type: 'button', className: 'clip-hbr2', text: 'Download .hbr2' });
  hbrBtn.hidden = true;
  var closeBtn = el('button', { type: 'button', text: 'Close' });
  var progress = el('progress', { max: '1', value: '0' });
  var progressText = el('span', { className: 'clip-progress-text' });
  var cancelBtn = el('button', { type: 'button', text: 'Cancel' });
  var progressRow = el('div', { className: 'clip-progress' }, [progress, progressText, cancelBtn]);
  progressRow.hidden = true;
  var result = el('div', { className: 'clip-result' });
  var error = el('div', { className: 'clip-error', role: 'alert' });

  var dialog = el('div', { className: 'hbra-clip-dialog', role: 'dialog', 'aria-label': 'Clip' }, [
    el('h2', { text: 'Clip' }),
    el('div', { className: 'clip-row' }, [el('label', { text: 'Seconds before' }), before, el('label', { text: 'after' }), after]),
    el('div', { className: 'clip-row' }, [rangeText]),
    el('div', { className: 'clip-row' }, [el('label', { text: 'Camera' }), camera]),
    el('div', { className: 'clip-row' }, [el('label', { text: 'Area' }), areaText, areaBtn, areaReset]),
    el('div', { className: 'clip-row' }, [
      el('label', { text: 'Format' }),
      formatGif, el('label', { for: 'hbra-clip-gif', text: 'GIF' }),
      formatVideo, el('label', { for: 'hbra-clip-video', text: video ? 'Video (' + video.ext.toUpperCase() + ')' : 'Video (not supported)' })
    ]),
    el('div', { className: 'clip-row' }, [el('label', { text: 'Quality' }), fps, width, sizeText]),
    el('div', { className: 'clip-buttons' }, [recordBtn, hbrBtn, closeBtn]),
    progressRow,
    error,
    result
  ]);
  var backdrop = el('div', { className: 'hbra-clip-backdrop' }, [dialog]);
  document.body.appendChild(backdrop);

  function isGif() { return formatGif.checked }
  function range() {
    var b = Math.max(0, Math.min(MAX_CLIP_SECONDS, Number(before.value) || 0));
    var a = Math.max(0, Math.min(MAX_CLIP_SECONDS, Number(after.value) || 0));
    return clipRange(centerTick, b, a, player.totalTicks);
  }
  function fillFps() {
    var list = isGif() ? [10, 15, 20, 30] : [30, 60];
    var keep = Number(fps.value);
    var chosen = 0 <= list.indexOf(keep) ? keep : (isGif() ? 20 : 30);
    fps.textContent = '';
    list.forEach(function (f) { fps.appendChild(option(String(f), f + ' fps', f === chosen)) });
  }
  function update() {
    var r = range();
    var seconds = (r.toTick - r.fromTick) / TICKS_PER_SEC;
    rangeText.textContent = formatTick(r.fromTick) + ' – ' + formatTick(r.toTick) + ' (' + seconds.toFixed(seconds % 1 ? 1 : 0) + ' s)';
    var px = regionPixels(state.region, player.canvas.width, player.canvas.height);
    var size = outputSize(px, 1, Number(width.value) || 0);
    var frames = Math.floor((r.toTick - r.fromTick) / frameStep(Number(fps.value) || 20)) + 1;
    sizeText.textContent = size.width + '×' + size.height + ', ' + frames + ' frames';
    areaText.textContent = null == state.region ? 'Whole view' : Math.round(px.w) + '×' + Math.round(px.h) + ' px';
    areaReset.hidden = null == state.region;
    recordBtn.textContent = isGif() ? 'Record GIF' : 'Record video';
    recordBtn.disabled = r.toTick <= r.fromTick || null != state.job;
  }
  function setBusy(busy) {
    progressRow.hidden = !busy;
    [before, after, camera, areaBtn, areaReset, formatGif, fps, width, recordBtn, hbrBtn].forEach(function (c) { c.disabled = busy });
    formatVideo.disabled = busy || !video;
  }
  function clearResult() {
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = null;
    result.textContent = '';
    error.textContent = '';
  }
  function showResult(blob, fileName, isImage, isVideo) {
    clearResult();
    state.url = URL.createObjectURL(blob);
    if (isImage) result.appendChild(el('img', { src: state.url, alt: 'Clip preview' }));
    if (isVideo) {
      var v = el('video', { src: state.url, controls: '', loop: '', muted: '', playsinline: '' });
      result.appendChild(v);
    }
    var link = el('a', { href: state.url, download: fileName, className: 'clip-download', text: 'Download ' + fileName + ' (' + formatBytes(blob.size) + ')' });
    result.appendChild(link);
  }
  function camChoice() {
    var v = camera.value;
    if ('ball' === v) return { type: 'ball' };
    if (0 === v.indexOf('p:')) return { type: 'player', nick: v.slice(2) };
    return null;
  }
  function baseName(r) {
    return safeName(player.replayName) + '-' + formatTick(r.fromTick).replace(':', 'm') + 's';
  }

  [before, after, width, fps].forEach(function (c) { c.addEventListener('input', update); c.addEventListener('change', update) });
  [formatGif, formatVideo].forEach(function (c) { c.addEventListener('change', function () { fillFps(); update() }) });
  areaBtn.addEventListener('click', function () {
    backdrop.hidden = true;
    selectRegion(player.canvas).then(function (region) {
      backdrop.hidden = false;
      if (null != region) state.region = region.fw >= 0.999 && region.fh >= 0.999 ? null : region;
      update();
    });
  });
  areaReset.addEventListener('click', function () {
    state.region = null;
    update();
  });
  recordBtn.addEventListener('click', function () {
    clearResult();
    var r = range();
    var gif = isGif();
    setBusy(true);
    progress.value = 0;
    progressText.textContent = '';
    state.job = recordClip(player, {
      fromTick: r.fromTick,
      toTick: r.toTick,
      format: gif ? 'gif' : 'video',
      fps: Number(fps.value) || (gif ? 20 : 30),
      maxWidth: Number(width.value) || 0,
      region: state.region,
      camera: camChoice()
    }, {
      onProgress: function (v, info) {
        progress.value = v;
        progressText.textContent = Math.round(v * 100) + '% (' + info.frames + ' frames)';
      }
    });
    state.job.promise.then(function (out) {
      showResult(out.blob, baseName(r) + '.' + out.ext, gif, !gif);
    }, function (e) {
      if (!(e && e.cancelled)) {
        console.error(e);
        error.textContent = 'Recording failed: ' + (e && e.message || e);
      }
    }).then(function () {
      state.job = null;
      setBusy(false);
      update();
    });
  });
  cancelBtn.addEventListener('click', function () {
    state.job && state.job.cancel();
  });
  hbrBtn.addEventListener('click', function () {
    loadTrimReplay().then(function (trimReplay) {
      var bytes = player.replayBytes();
      if (!trimReplay || !bytes) return;
      clearResult();
      var r = range();
      try {
        var out = trimReplay(bytes, { fromTick: r.fromTick, toTick: r.toTick });
        showResult(new Blob([out], { type: 'application/octet-stream' }), baseName(r) + '.hbr2', false, false);
      } catch (e) {
        console.error(e);
        error.textContent = 'Cutting the replay failed: ' + (e && e.message || e);
      }
    });
  });
  function close() {
    if (state.job) state.job.cancel();
    window.removeEventListener('keydown', onKey, true);
    clearResult();
    backdrop.remove();
    options.onClose && options.onClose();
  }
  function onKey(e) {
    if ('Escape' === e.key && !backdrop.hidden && null == state.job) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }
  closeBtn.addEventListener('click', close);
  window.addEventListener('keydown', onKey, true);
  loadTrimReplay().then(function (trimReplay) {
    hbrBtn.hidden = !trimReplay || !player.replayBytes();
  });

  fillFps();
  update();
  recordBtn.focus();
  return { close: close, get busy() { return null != state.job } };
}
