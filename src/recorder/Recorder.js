// Nagrywanie wycinka powtórki: GIF albo wideo (B-54), z kamerą na graczu (B-05). Kod HBRA, MIT.
//
//   recordClip(player, options, { onProgress }) → { promise, cancel() }
//     options: { fromTick, toTick, format: 'gif'|'video', fps, scale, maxWidth, region, camera, overlay }
//     promise → { blob, mime, ext, frames, width, height }
//
// player (adapter z game2.js): { canvas, beginCapture(), endCapture(), renderTick(tick, dt),
//   overlayInfo(), setCamera(camera) → funkcja przywracająca poprzednią kamerę }
//
// GIF: klatka po klatce (szybciej niż w czasie rzeczywistym), kodowanie w encoder.worker.js
// (bez Workera: na głównym wątku). Wideo: MediaRecorder na canvasie wyjściowym; MediaRecorder liczy
// czas zegarem, więc klatki idą w tempie powtórki (10 s nagrania = 10 s), ale treść każdej klatki
// to dokładnie wybrany tick (bez zgubionych klatek). Karta w tle zwalnia nagrywanie wideo.
import { createGifEncoder } from './gifEncoder.js';
import { createFrameSource, frameStep, frameTicks, gifDelays, TICKS_PER_SEC } from './frameSource.js';

export var MAX_CLIP_SECONDS = 60;

var VIDEO_TYPES = [
  { mime: 'video/mp4;codecs=avc1', ext: 'mp4' },
  { mime: 'video/webm;codecs=vp9', ext: 'webm' },
  { mime: 'video/webm;codecs=vp8', ext: 'webm' },
  { mime: 'video/webm', ext: 'webm' },
  { mime: 'video/mp4', ext: 'mp4' }
];

// pierwszy format wideo obsługiwany przez MediaRecorder w tej przeglądarce, inaczej null
export function supportedVideoType() {
  if ('undefined' === typeof MediaRecorder || 'function' !== typeof MediaRecorder.isTypeSupported) return null;
  if ('undefined' === typeof HTMLCanvasElement || !HTMLCanvasElement.prototype.captureStream) return null;
  for (var i = 0; i < VIDEO_TYPES.length; i++) {
    try {
      if (MediaRecorder.isTypeSupported(VIDEO_TYPES[i].mime)) return VIDEO_TYPES[i];
    } catch {
      /* następny */
    }
  }
  return null;
}

// oddanie sterowania przeglądarce bez dławienia setTimeout w karcie w tle
var yieldChannel = null, yieldQueue = [];
function yieldToBrowser() {
  if ('undefined' === typeof MessageChannel) return new Promise(function (r) { setTimeout(r, 0) });
  if (null == yieldChannel) {
    yieldChannel = new MessageChannel();
    yieldChannel.port1.onmessage = function () {
      var fn = yieldQueue.shift();
      fn && fn();
    };
  }
  return new Promise(function (r) {
    yieldQueue.push(r);
    yieldChannel.port2.postMessage(0);
  });
}

function sleep(ms) {
  return new Promise(function (r) { setTimeout(r, Math.max(0, ms)) });
}

function cancelledError() {
  var e = new Error('recording cancelled');
  e.cancelled = true;
  return e;
}

// koder GIF w Workerze z ograniczeniem kolejki; bez Workera ten sam koder na miejscu
function createGifSink(width, height) {
  var worker = null;
  try {
    if ('undefined' !== typeof Worker) worker = new Worker(new URL('./encoder.worker.js', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
  }
  if (null == worker) {
    var gif = createGifEncoder({ width: width, height: height, loop: 0 });
    return {
      add: function (imageData, delayCs) {
        gif.addFrame(imageData.data, delayCs);
        return Promise.resolve();
      },
      finish: function () { return Promise.resolve(gif.finish()) },
      dispose: function () { }
    };
  }
  var inFlight = 0, waiters = [], failure = null, finishResolve = null, finishReject = null;
  function wake() {
    var w = waiters;
    waiters = [];
    w.forEach(function (fn) { fn() });
  }
  worker.onmessage = function (ev) {
    var d = ev.data || {};
    if ('frame' === d.type) {
      inFlight--;
      wake();
    } else if ('done' === d.type) {
      finishResolve && finishResolve(new Uint8Array(d.bytes));
    } else if ('error' === d.type) {
      failure = new Error(d.message);
      finishReject && finishReject(failure);
      wake();
    }
  };
  worker.onerror = function (e) {
    failure = new Error(e && e.message || 'GIF worker failed');
    finishReject && finishReject(failure);
    wake();
  };
  worker.postMessage({ type: 'start', width: width, height: height, loop: 0 });
  return {
    add: function (imageData, delayCs) {
      if (failure) return Promise.reject(failure);
      inFlight++;
      var buf = imageData.data.buffer;
      worker.postMessage({ type: 'frame', rgba: buf, delayCs: delayCs }, [buf]);
      if (inFlight < 4) return Promise.resolve();
      return new Promise(function (r) { waiters.push(r) }).then(function () {
        if (failure) throw failure;
      });
    },
    finish: function () {
      if (failure) return Promise.reject(failure);
      return new Promise(function (resolve, reject) {
        finishResolve = resolve;
        finishReject = reject;
        worker.postMessage({ type: 'finish' });
      });
    },
    dispose: function () { worker.terminate() }
  };
}

export function recordClip(player, options, callbacks) {
  callbacks = callbacks || {};
  var cancelled = false;
  var onProgress = callbacks.onProgress || function () { };
  var fps = Math.max(1, Math.min(60, options.fps || 20));
  var step = frameStep(fps);
  var fromTick = Math.max(0, Math.round(options.fromTick));
  var toTick = Math.max(fromTick, Math.min(Math.round(options.toTick), fromTick + MAX_CLIP_SECONDS * TICKS_PER_SEC));
  var ticks = frameTicks(fromTick, toTick, fps);
  var dt = step / TICKS_PER_SEC;

  async function run() {
    var restoreCamera = player.setCamera(options.camera || null);
    player.beginCapture();
    var sink = null, recorder = null;
    try {
      var source = createFrameSource(player, {
        region: options.region || null,
        scale: options.scale || 1,
        maxWidth: options.maxWidth || 0,
        overlay: false !== options.overlay,
        readPixels: 'gif' === options.format
      });
      // rozbieg 2 s bez zapisu: kamera piłki (wygładzana) i animacje są jak przy zwykłym oglądaniu
      for (var pre = Math.max(0, fromTick - 2 * TICKS_PER_SEC); pre < fromTick; pre += step) {
        if (cancelled) throw cancelledError();
        source.frame(pre, dt);
      }
      if ('gif' === options.format) {
        sink = createGifSink(source.width, source.height);
        var delays = gifDelays(ticks.length, step);
        for (var i = 0; i < ticks.length; i++) {
          if (cancelled) throw cancelledError();
          source.frame(ticks[i], dt);
          await sink.add(source.grab(), delays[i]);
          onProgress((i + 1) / (ticks.length + 1), { frames: i + 1 });
          if (0 === i % 2) await yieldToBrowser();
        }
        var bytes = await sink.finish();
        onProgress(1, { frames: ticks.length });
        return { blob: new Blob([bytes], { type: 'image/gif' }), mime: 'image/gif', ext: 'gif', frames: ticks.length, width: source.width, height: source.height };
      }
      var type = supportedVideoType();
      if (null == type) throw new Error('This browser cannot record video (MediaRecorder). Try GIF.');
      var stream = source.canvas.captureStream(0);
      var track = stream.getVideoTracks()[0];
      var chunks = [];
      recorder = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 5000000 });
      recorder.ondataavailable = function (e) { e.data && e.data.size && chunks.push(e.data) };
      var stopped = new Promise(function (resolve, reject) {
        recorder.onstop = resolve;
        recorder.onerror = function (e) { reject(e && e.error || new Error('MediaRecorder error')) };
      });
      recorder.start(1000);
      var frameMs = 1000 / fps, t0 = performance.now();
      for (var k = 0; k < ticks.length; k++) {
        if (cancelled) throw cancelledError();
        source.frame(ticks[k], dt);
        track.requestFrame ? track.requestFrame() : stream.requestFrame && stream.requestFrame();
        onProgress((k + 1) / ticks.length, { frames: k + 1 });
        await sleep(t0 + (k + 1) * frameMs - performance.now());
      }
      recorder.stop();
      await stopped;
      track.stop();
      return { blob: new Blob(chunks, { type: type.mime.split(';')[0] }), mime: type.mime, ext: type.ext, frames: ticks.length, width: source.width, height: source.height };
    } finally {
      if (recorder && 'inactive' !== recorder.state) {
        try {
          recorder.stop();
        } catch {
          /* już zatrzymany */
        }
      }
      sink && sink.dispose();
      player.endCapture();
      restoreCamera && restoreCamera();
    }
  }

  return {
    frames: ticks.length,
    promise: run(),
    cancel: function () { cancelled = true }
  };
}
