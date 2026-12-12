// Web Worker: kodowanie GIF poza głównym wątkiem (B-54, B-05). Kod HBRA, MIT.
//
// Wejście:  { type: 'start', width, height, loop }       nowy plik (loop: 0 = bez końca)
//           { type: 'frame', rgba: ArrayBuffer, delayCs } klatka RGBA width×height (bufor przekazany)
//           { type: 'finish' }                           koniec: plik wraca jako 'done'
// Wyjście:  { type: 'frame', frames, bytes }             po każdej klatce (postęp, rozmiar)
//           { type: 'done', bytes: ArrayBuffer, frames }  gotowy plik .gif
//           { type: 'error', message }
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
    }
  } catch (e) {
    gif = null;
    self.postMessage({ type: 'error', message: String(e && e.message || e) });
  }
};
