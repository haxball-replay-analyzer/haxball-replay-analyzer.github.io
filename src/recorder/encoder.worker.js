// Web Worker: kodowanie GIF (B-54, B-05) i wycinanie .hbr2 (B-34) poza głównym wątkiem. Kod HBRA, MIT.
//
// Wejście:  { type: 'start', width, height, loop }       nowy plik (loop: 0 = bez końca)
//           { type: 'frame', rgba: ArrayBuffer, delayCs } klatka RGBA width×height (bufor przekazany)
//           { type: 'finish' }                           koniec: plik wraca jako 'done'
//           { type: 'trim', bytes: ArrayBuffer, fromTick, toTick }  wycięcie .hbr2 (trimReplay, umowa U6)
// Wyjście:  { type: 'frame', frames, bytes }             po każdej klatce (postęp, rozmiar)
//           { type: 'done', bytes: ArrayBuffer, frames }  gotowy plik .gif
//           { type: 'trimmed', bytes: ArrayBuffer }       wycięty plik .hbr2
//           { type: 'error', message, code, version }    code i version z błędu trimReplay
import { trimReplay } from '@hbra/replay-core';
import { createGifEncoder } from './gifEncoder.js';

var gif = null;

self.onmessage = function (ev) {
  var data = ev.data || {};
  try {
    if ('start' === data.type) {
      gif = createGifEncoder({ width: data.width, height: data.height, loop: null == data.loop ? 0 : data.loop });
    } else if ('frame' === data.type) {
      if (null == gif) throw new Error('GIF: no start');
      gif.addFrame(new Uint8ClampedArray(data.rgba), data.delayCs);
      self.postMessage({ type: 'frame', frames: gif.frames, bytes: gif.byteLength });
    } else if ('finish' === data.type) {
      if (null == gif) throw new Error('GIF: no start');
      var out = gif.finish();
      var frames = gif.frames;
      gif = null;
      self.postMessage({ type: 'done', bytes: out.buffer, frames: frames }, [out.buffer]);
    } else if ('trim' === data.type) {
      var cut = trimReplay(new Uint8Array(data.bytes), { fromTick: data.fromTick, toTick: data.toTick });
      var buf = 0 === cut.byteOffset && cut.byteLength === cut.buffer.byteLength ? cut.buffer : cut.slice().buffer;
      self.postMessage({ type: 'trimmed', bytes: buf }, [buf]);
    }
  } catch (e) {
    gif = null;
    self.postMessage({ type: 'error', message: String(e && e.message || e), code: e && e.code, version: e && e.version });
  }
};
