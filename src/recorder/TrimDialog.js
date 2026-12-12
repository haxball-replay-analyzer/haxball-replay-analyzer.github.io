// Okno „Clip” odtwarzacza: zakres od–do (B-06: domyślnie ± N s od bieżącego ticku, „Set start here”,
// „Set end here”, pola czasu), nagranie GIF / wideo (B-54) z kamerą na wybranym graczu (B-05)
// i wycięcie pliku .hbr2 (B-34, trimReplay z @hbra/replay-core w encoder.worker.js). Kod HBRA, MIT.
//
//   openTrimDialog(player, { onClose }) → { close(), busy }   busy: trwa nagrywanie
//
// player (adapter z game2.js): jak w Recorder.js oraz { currentTick(), totalTicks, players: [nick…],
//   replayBytes() → Uint8Array | null, replayName, pause() }.
// Okno nie zasłania odtwarzacza (tło bez zdarzeń myszy): pasek czasu i Play działają, więc
// „Set start here” / „Set end here” biorą tick, w którym odtwarzacz jest w chwili kliknięcia.
import { MAX_CLIP_SECONDS, recordClip, supportedVideoType } from './Recorder.js';
import { selectRegion } from './RegionSelector.js';
import { TICKS_PER_SEC, frameStep, outputSize, regionPixels } from './frameSource.js';

export var DEFAULT_SECONDS = 5;

function clampTick(v, total) {
  var t = Math.round(Number(v));
  if (!isFinite(t)) t = 0;
  return Math.max(0, Math.min(total, t));
}

// zakres ± sekund od ticku, przycięty do powtórki (bez limitu długości klipu)
export function aroundRange(tick, before, after, totalTicks) {
  var total = Math.max(0, Math.floor(Number(totalTicks) || 0));
  var from = clampTick(tick - before * TICKS_PER_SEC, total);
  var to = clampTick(tick + after * TICKS_PER_SEC, total);
  return { fromTick: from, toTick: Math.max(from, to) };
}

// zakres ticków ± sekund od ticku, przycięty do powtórki i do 60 s (umowa U6: domyślnie ± 5 s)
export function clipRange(tick, before, after, totalTicks) {
  var r = aroundRange(tick, before, after, totalTicks);
  if (r.toTick - r.fromTick > MAX_CLIP_SECONDS * TICKS_PER_SEC) r.toTick = r.fromTick + MAX_CLIP_SECONDS * TICKS_PER_SEC;
  return r;
}

// Zakres od–do w tickach powtórki (60 na sekundę), przycięty do [0, totalTicks].
//   error: null | 'empty' (koniec nie jest po początku); canRecord: GIF / wideo do 60 s.
// Wycięcie .hbr2 nie ma limitu długości.
export function cutRange(fromTick, toTick, totalTicks) {
  var total = Math.max(0, Math.floor(Number(totalTicks) || 0));
  var from = clampTick(fromTick, total), to = clampTick(toTick, total);
  var ticks = Math.max(0, to - from);
  return {
    fromTick: from,
    toTick: to,
    ticks: ticks,
    seconds: ticks / TICKS_PER_SEC,
    error: 0 < ticks ? null : 'empty',
    canRecord: 0 < ticks && ticks <= MAX_CLIP_SECONDS * TICKS_PER_SEC
  };
}

export function formatTick(tick) {
  var s = Math.floor(tick / TICKS_PER_SEC), m = Math.floor(s / 60);
  return m + ':' + (10 > s % 60 ? '0' : '') + (s % 60);
}

// czas z dziesiątymi sekundy do pól „Start” / „End”: 8:35.2
export function formatTimeInput(tick) {
  var tenths = Math.floor(Math.max(0, tick) * 10 / TICKS_PER_SEC);
  return formatTick(Math.floor(tenths / 10) * TICKS_PER_SEC) + '.' + (tenths % 10);
}

// Czas wpisany przez gracza → tick albo null: „95”, „95.5”, „1:35”, „1:35.5”, „1:02:03” (przecinek też).
export function parseTimeInput(text) {
  var parts = String(null == text ? '' : text).trim().replace(',', '.').split(':');
  if (3 < parts.length) return null;
  var seconds = 0;
  for (var i = 0; i < parts.length; i++) {
    var last = i === parts.length - 1;
    if (!(last ? /^\d+(\.\d*)?$|^\.\d+$/ : /^\d+$/).test(parts[i])) return null;
    var v = Number(parts[i]);
    // poza pierwszą częścią minuty i sekundy < 60
    if (0 < i && 60 <= v) return null;
    seconds = seconds * 60 + v;
  }
  return Math.round(seconds * TICKS_PER_SEC);
}

function stamp(tick) {
  return formatTick(tick).replace(':', 'm') + 's';
}

function safeName(s) {
  return String(s || 'replay').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'replay';
}

// nazwa pliku z czasem wycinka: <powtórka>-8m35s-8m45s.hbr2
export function rangeFileName(name, fromTick, toTick, ext) {
  return safeName(name) + '-' + stamp(fromTick) + '-' + stamp(toTick) + '.' + ext;
}

// komunikat dla gracza z błędu trimReplay (pole code, umowa U6)
export function trimErrorText(e) {
  var code = e && e.code;
  if ('unsupported_version' === code) {
    return 'Cutting works only for replays from the current HaxBall version (format 3)' + (null != e.version ? '; this file is format ' + e.version : '') + '.';
  }
  if ('invalid_range' === code) return 'The range is empty: set the end after the start.';
  if ('not_a_replay' === code) return 'This file is not a HaxBall replay, so it cannot be cut.';
  if ('corrupt_replay' === code) return 'The replay file is damaged, so it cannot be cut.';
  return 'Cutting the replay failed: ' + (e && e.message || e);
}

function formatBytes(n) {
  return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
}

function formatSeconds(s) {
  return s.toFixed(s % 1 ? 1 : 0) + ' s';
}

// @hbra/replay-core (trimReplay, readReplayHeader); bez trimReplay sekcja .hbr2 zostaje ukryta
var corePromise = null;
function loadCore() {
  if (null == corePromise) {
    corePromise = import('@hbra/replay-core').then(function (core) {
      return 'function' === typeof core.trimReplay ? core : null;
    }, function () { return null });
  }
  return corePromise;
}

function cancelledError() {
  var e = new Error('cutting cancelled');
  e.cancelled = true;
  return e;
}

// Wycięcie .hbr2 poza głównym wątkiem (encoder.worker.js, wiadomość 'trim'): długa powtórka liczy się
// do początku zakresu (ok. 2 ms na 1000 ticków), więc strona nie zamarza. Bez Workera (albo gdy się
// nie wczytał) to samo na głównym wątku, po chwili na narysowanie komunikatu.
//   trimInBackground(bytes, { fromTick, toTick }) → { promise → Uint8Array, cancel() }
export function trimInBackground(bytes, range) {
  var worker = null, done = false, timer = null, job = {};
  job.promise = new Promise(function (resolve, reject) {
    function finish() {
      done = true;
      if (null != worker) worker.terminate(), worker = null;
      if (null != timer) clearTimeout(timer), timer = null;
    }
    function fail(e) {
      if (done) return;
      finish();
      reject(e);
    }
    function runHere() {
      if (done) return;
      timer = setTimeout(function () {
        timer = null;
        loadCore().then(function (core) {
          if (done) return;
          if (null == core) throw new Error('cutting is not available');
          var out = core.trimReplay(bytes, range);
          if (done) return;
          finish();
          resolve(out);
        }).catch(fail);
      }, 30);
    }
    job.cancel = function () { fail(cancelledError()) };

    try {
      if ('undefined' !== typeof Worker) worker = new Worker(new URL('./encoder.worker.js', import.meta.url), { type: 'module' });
    } catch {
      worker = null;
    }
    if (null == worker) return runHere();
    var heard = false;
    worker.onmessage = function (ev) {
      heard = true;
      var m = ev.data || {};
      if (done) return;
      if ('trimmed' === m.type) {
        finish();
        resolve(new Uint8Array(m.bytes));
      } else if ('error' === m.type) {
        var e = new Error(m.message);
        null != m.code && (e.code = m.code);
        null != m.version && (e.version = m.version);
        fail(e);
      }
    };
    worker.onerror = function (e) {
      if (done) return;
      e && e.preventDefault && e.preventDefault();
      if (heard) return fail(new Error(e && e.message || 'cutting failed'));
      // Worker się nie wczytał: na głównym wątku
      worker.terminate();
      worker = null;
      runHere();
    };
    var copy = bytes.slice().buffer; // kopia: plik odtwarzacza zostaje na miejscu
    worker.postMessage({ type: 'trim', bytes: copy, fromTick: range.fromTick, toTick: range.toTick }, [copy]);
  });
  return job;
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
  var total = player.totalTicks;
  var anchorTick = player.currentTick();
  var first = clipRange(anchorTick, DEFAULT_SECONDS, DEFAULT_SECONDS, total);
  var state = { fromTick: first.fromTick, toTick: first.toTick, region: null, job: null, url: null, cut: 'loading' };
  var video = supportedVideoType();

  var startInput = el('input', { type: 'text', inputmode: 'decimal', className: 'clip-time', 'aria-label': 'Start time', spellcheck: 'false' });
  var endInput = el('input', { type: 'text', inputmode: 'decimal', className: 'clip-time', 'aria-label': 'End time', spellcheck: 'false' });
  var startHere = el('button', { type: 'button', text: 'Set start here', title: 'Start at the current moment of the player' });
  var endHere = el('button', { type: 'button', text: 'Set end here', title: 'End at the current moment of the player' });
  var before = el('input', { type: 'number', min: '0', max: String(MAX_CLIP_SECONDS), step: '1', value: String(DEFAULT_SECONDS), 'aria-label': 'Seconds before' });
  var after = el('input', { type: 'number', min: '0', max: String(MAX_CLIP_SECONDS), step: '1', value: String(DEFAULT_SECONDS), 'aria-label': 'Seconds after' });
  var aroundNow = el('button', { type: 'button', text: 'Around now', title: 'Seconds before and after the current moment of the player' });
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
  var recordHint = el('span', { className: 'clip-hint' });
  var cutBtn = el('button', { type: 'button', className: 'clip-hbr2', text: 'Cut replay (.hbr2)' });
  var cutHint = el('span', { className: 'clip-hint', text: 'Saves this part as a replay file.' });
  var cutSection = el('div', { className: 'clip-section clip-cut' }, [
    el('h3', { text: 'Replay file' }),
    el('div', { className: 'clip-row' }, [cutBtn, cutHint])
  ]);
  cutSection.hidden = true;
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
    el('div', { className: 'clip-row' }, [el('label', { text: 'Start' }), startInput, startHere]),
    el('div', { className: 'clip-row' }, [el('label', { text: 'End' }), endInput, endHere]),
    el('div', { className: 'clip-row' }, [el('label', { text: 'Around' }), before, el('span', { text: 's before,' }), after, el('span', { text: 's after' }), aroundNow]),
    el('div', { className: 'clip-row' }, [el('label', { text: 'Length' }), rangeText]),
    el('div', { className: 'clip-section' }, [
      el('h3', { text: 'GIF or video' }),
      el('div', { className: 'clip-row' }, [el('label', { text: 'Camera' }), camera]),
      el('div', { className: 'clip-row' }, [el('label', { text: 'Area' }), areaText, areaBtn, areaReset]),
      el('div', { className: 'clip-row' }, [
        el('label', { text: 'Format' }),
        formatGif, el('label', { for: 'hbra-clip-gif', text: 'GIF' }),
        formatVideo, el('label', { for: 'hbra-clip-video', text: video ? 'Video (' + video.ext.toUpperCase() + ')' : 'Video (not supported)' })
      ]),
      el('div', { className: 'clip-row' }, [el('label', { text: 'Quality' }), fps, width, sizeText]),
      el('div', { className: 'clip-row' }, [recordBtn, recordHint])
    ]),
    cutSection,
    progressRow,
    error,
    result,
    el('div', { className: 'clip-buttons' }, [closeBtn])
  ]);
  var backdrop = el('div', { className: 'hbra-clip-backdrop' }, [dialog]);
  document.body.appendChild(backdrop);

  function isGif() { return formatGif.checked }
  function range() { return cutRange(state.fromTick, state.toTick, total) }
  function setRange(from, to) {
    // nowy zakres: stary link (GIF, wideo, .hbr2) dotyczy innego fragmentu, więc znika
    if (state.url && (from !== state.fromTick || to !== state.toTick)) clearResult();
    state.fromTick = from;
    state.toTick = to;
    startInput.value = formatTimeInput(from);
    endInput.value = formatTimeInput(to);
    startInput.classList.remove('invalid');
    endInput.classList.remove('invalid');
    update();
  }
  function setAround(tick) {
    anchorTick = tick;
    var b = Math.max(0, Number(before.value) || 0);
    var a = Math.max(0, Number(after.value) || 0);
    var r = aroundRange(tick, b, a, total);
    setRange(r.fromTick, r.toTick);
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
    var busy = null != state.job;
    rangeText.textContent = r.error
      ? 'The end must be after the start'
      : formatSeconds(r.seconds) + ' (' + formatTick(r.fromTick) + ' – ' + formatTick(r.toTick) + ')';
    rangeText.classList.toggle('invalid', !!r.error);
    var px = regionPixels(state.region, player.canvas.width, player.canvas.height);
    var size = outputSize(px, 1, Number(width.value) || 0);
    var frames = Math.floor(r.ticks / frameStep(Number(fps.value) || 20)) + 1;
    sizeText.textContent = size.width + '×' + size.height + ', ' + frames + ' frames';
    areaText.textContent = null == state.region ? 'Whole view' : Math.round(px.w) + '×' + Math.round(px.h) + ' px';
    areaReset.hidden = null == state.region;
    recordBtn.textContent = isGif() ? 'Record GIF' : 'Record video';
    recordBtn.disabled = !r.canRecord || busy;
    recordHint.textContent = !r.error && !r.canRecord ? 'Clips can be up to ' + MAX_CLIP_SECONDS + ' s (the replay file has no limit).' : '';
    cutBtn.disabled = !!r.error || busy || 'ok' !== state.cut;
  }
  function setBusy(busy) {
    progressRow.hidden = !busy;
    [startInput, endInput, startHere, endHere, before, after, aroundNow, camera, areaBtn, areaReset, formatGif, fps, width, recordBtn, cutBtn].forEach(function (c) { c.disabled = busy });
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
    return link;
  }
  function camChoice() {
    var v = camera.value;
    if ('ball' === v) return { type: 'ball' };
    if (0 === v.indexOf('p:')) return { type: 'player', nick: v.slice(2) };
    return null;
  }
  // pole czasu: zatwierdzenie (Enter, wyjście z pola); zły zapis zostaje w polu z czerwoną ramką
  function onTimeChange(input, isStart) {
    var tick = parseTimeInput(input.value);
    if (null == tick) {
      input.classList.add('invalid');
      error.textContent = 'Use minutes:seconds, for example 8:35 or 8:35.5.';
      return;
    }
    error.textContent = '';
    tick = Math.min(total, tick);
    isStart ? setRange(tick, state.toTick) : setRange(state.fromTick, tick);
  }

  startInput.addEventListener('change', function () { onTimeChange(startInput, true) });
  endInput.addEventListener('change', function () { onTimeChange(endInput, false) });
  startHere.addEventListener('click', function () { setRange(Math.min(total, player.currentTick()), state.toTick) });
  endHere.addEventListener('click', function () { setRange(state.fromTick, Math.min(total, player.currentTick())) });
  [before, after].forEach(function (c) {
    c.addEventListener('input', function () { setAround(anchorTick) });
  });
  aroundNow.addEventListener('click', function () { setAround(player.currentTick()) });
  [width, fps].forEach(function (c) { c.addEventListener('input', update); c.addEventListener('change', update) });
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
    if (!r.canRecord) return;
    var gif = isGif();
    setBusy(true);
    progress.value = 0;
    progressText.textContent = '';
    var job = recordClip(player, {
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
    state.job = { kind: 'record', cancel: job.cancel };
    job.promise.then(function (out) {
      showResult(out.blob, rangeFileName(player.replayName, r.fromTick, r.toTick, out.ext), gif, !gif);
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
  cutBtn.addEventListener('click', function () {
    var bytes = player.replayBytes();
    var r = range();
    if (null == bytes || r.error || 'ok' !== state.cut) return;
    clearResult();
    setBusy(true);
    progress.removeAttribute('value'); // bez postępu: pasek „w toku”
    progressText.textContent = 'Cutting the replay…';
    var job = trimInBackground(bytes, { fromTick: r.fromTick, toTick: r.toTick });
    state.job = { kind: 'cut', cancel: job.cancel };
    job.promise.then(function (out) {
      showResult(new Blob([out], { type: 'application/octet-stream' }), rangeFileName(player.replayName, r.fromTick, r.toTick, 'hbr2'), false, false);
    }, function (e) {
      if (!(e && e.cancelled)) {
        console.error(e);
        error.textContent = trimErrorText(e);
      }
    }).then(function () {
      state.job = null;
      progress.value = 0;
      setBusy(false);
      update();
    });
  });
  cancelBtn.addEventListener('click', function () {
    state.job && state.job.cancel();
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
  // sekcja .hbr2: gdy rdzeń ma trimReplay i jest plik; inna wersja pliku: przycisk wyłączony z powodem
  loadCore().then(function (core) {
    var bytes = player.replayBytes();
    if (null == core || null == bytes) return;
    cutSection.hidden = false;
    state.cut = 'ok';
    if (!core.isReplayFile(bytes)) {
      state.cut = 'unavailable';
      cutHint.textContent = trimErrorText({ code: 'not_a_replay' });
    } else {
      var version = core.readReplayHeader(bytes).version;
      if (3 !== version) {
        state.cut = 'unavailable';
        cutHint.textContent = trimErrorText({ code: 'unsupported_version', version: version });
      }
    }
    update();
  });

  fillFps();
  setRange(state.fromTick, state.toTick);
  recordBtn.focus();
  return { close: close, get busy() { return null != state.job && 'record' === state.job.kind } };
}
