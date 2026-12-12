// Koder GIF bez zależności (B-54, B-05), kod HBRA, MIT. Działa w Web Workerze i w Node.
//
//   const gif = createGifEncoder({ width, height, loop: 0 });
//   gif.addFrame(rgba, delayCs);   // rgba: Uint8Array/Uint8ClampedArray długości width*height*4
//   const bytes = gif.finish();    // Uint8Array z plikiem .gif (GIF89a)
//
// Każda klatka ma własną paletę (do 256 kolorów): gdy klatka ma najwyżej 256 różnych kolorów,
// paleta jest dokładna; inaczej median cut na histogramie 15-bitowym (5 bitów na kanał).
// Bez ditheringu (płaskie kolory boiska dobrze się kompresują). Kompresja LZW zgodna ze
// specyfikacją GIF89a (kody 3–12 bitów, kod czyszczenia po zapełnieniu słownika 4096 kodów).

function ByteWriter(initial) {
  this.buf = new Uint8Array(initial || 65536);
  this.len = 0;
}
ByteWriter.prototype.ensure = function (n) {
  if (this.len + n <= this.buf.length) return;
  var cap = this.buf.length * 2;
  while (cap < this.len + n) cap *= 2;
  var next = new Uint8Array(cap);
  next.set(this.buf.subarray(0, this.len));
  this.buf = next;
};
ByteWriter.prototype.byte = function (b) {
  this.ensure(1);
  this.buf[this.len++] = b & 255;
};
ByteWriter.prototype.u16 = function (v) {
  this.ensure(2);
  this.buf[this.len++] = v & 255;
  this.buf[this.len++] = (v >> 8) & 255;
};
ByteWriter.prototype.bytes = function (arr) {
  this.ensure(arr.length);
  this.buf.set(arr, this.len);
  this.len += arr.length;
};
ByteWriter.prototype.result = function () {
  return this.buf.slice(0, this.len);
};

// ---- paleta ----

// dokładna paleta, gdy klatka ma najwyżej maxColors kolorów; inaczej null
function exactPalette(rgba, maxColors) {
  var map = new Map(), colors = [];
  var n = rgba.length >> 2, indices = new Uint8Array(n);
  var lastKey = -1, lastIdx = 0;
  for (var i = 0, p = 0; i < n; i++, p += 4) {
    var key = (rgba[p] << 16) | (rgba[p + 1] << 8) | rgba[p + 2];
    if (key !== lastKey) {
      var idx = map.get(key);
      if (undefined === idx) {
        if (colors.length >= maxColors) return null;
        idx = colors.length;
        map.set(key, idx);
        colors.push(key);
      }
      lastKey = key;
      lastIdx = idx;
    }
    indices[i] = lastIdx;
  }
  var palette = new Uint8Array(colors.length * 3);
  for (var c = 0; c < colors.length; c++) {
    palette[c * 3] = (colors[c] >> 16) & 255;
    palette[c * 3 + 1] = (colors[c] >> 8) & 255;
    palette[c * 3 + 2] = colors[c] & 255;
  }
  return { palette: palette, indices: indices };
}

// median cut na histogramie 32×32×32: pudełko z największą wagą × rozpiętością dzielone wzdłuż
// najdłuższego kanału w medianie ważonej; kolor pudełka = średnia ważona pikseli
function medianCutPalette(rgba, maxColors) {
  var n = rgba.length >> 2;
  var count = new Uint32Array(32768), sr = new Float64Array(32768), sg = new Float64Array(32768), sb = new Float64Array(32768);
  for (var i = 0, p = 0; i < n; i++, p += 4) {
    var r = rgba[p], g = rgba[p + 1], b = rgba[p + 2];
    var bin = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    count[bin]++;
    sr[bin] += r;
    sg[bin] += g;
    sb[bin] += b;
  }
  var bins = [];
  for (var k = 0; k < 32768; k++) if (count[k]) bins.push(k);
  function channel(binIdx, ch) {
    return 0 === ch ? (binIdx >> 10) & 31 : 1 === ch ? (binIdx >> 5) & 31 : binIdx & 31;
  }
  function makeBox(list) {
    var min = [31, 31, 31], max = [0, 0, 0], weight = 0;
    for (var j = 0; j < list.length; j++) {
      var bb = list[j];
      weight += count[bb];
      for (var ch = 0; ch < 3; ch++) {
        var v = channel(bb, ch);
        v < min[ch] && (min[ch] = v);
        v > max[ch] && (max[ch] = v);
      }
    }
    var longest = 0, span = -1;
    for (var c2 = 0; c2 < 3; c2++) if (max[c2] - min[c2] > span) span = max[c2] - min[c2], longest = c2;
    return { list: list, weight: weight, span: span, ch: longest };
  }
  var boxes = [makeBox(bins)];
  while (boxes.length < maxColors) {
    var best = -1, bestScore = 0;
    for (var bi = 0; bi < boxes.length; bi++) {
      var bx = boxes[bi];
      if (bx.list.length < 2 || bx.span <= 0) continue;
      var score = bx.weight * (bx.span + 1);
      if (score > bestScore) bestScore = score, best = bi;
    }
    if (0 > best) break;
    var box = boxes[best], ch3 = box.ch;
    box.list.sort(function (a, b) { return channel(a, ch3) - channel(b, ch3) });
    var half = box.weight / 2, acc = 0, cut = 1;
    for (var m = 0; m < box.list.length - 1; m++) {
      acc += count[box.list[m]];
      if (acc >= half) {
        cut = m + 1;
        break;
      }
      cut = m + 1;
    }
    boxes.splice(best, 1, makeBox(box.list.slice(0, cut)), makeBox(box.list.slice(cut)));
  }
  var palette = new Uint8Array(boxes.length * 3);
  for (var q = 0; q < boxes.length; q++) {
    var tr = 0, tg = 0, tb = 0, tw = 0, L = boxes[q].list;
    for (var z = 0; z < L.length; z++) tr += sr[L[z]], tg += sg[L[z]], tb += sb[L[z]], tw += count[L[z]];
    palette[q * 3] = Math.round(tr / tw);
    palette[q * 3 + 1] = Math.round(tg / tw);
    palette[q * 3 + 2] = Math.round(tb / tw);
  }
  // kolor pikseli → najbliższy kolor palety (raz na kubełek histogramu)
  var lookup = new Int16Array(32768).fill(-1);
  var indices = new Uint8Array(n);
  var colorsN = boxes.length;
  for (var i2 = 0, p2 = 0; i2 < n; i2++, p2 += 4) {
    var bin2 = ((rgba[p2] >> 3) << 10) | ((rgba[p2 + 1] >> 3) << 5) | (rgba[p2 + 2] >> 3);
    var hit = lookup[bin2];
    if (0 > hit) {
      var cr = sr[bin2] / count[bin2], cg = sg[bin2] / count[bin2], cb = sb[bin2] / count[bin2];
      var bestD = Infinity;
      for (var c3 = 0; c3 < colorsN; c3++) {
        var dr = palette[c3 * 3] - cr, dg = palette[c3 * 3 + 1] - cg, db = palette[c3 * 3 + 2] - cb;
        var d = dr * dr + dg * dg + db * db;
        if (d < bestD) bestD = d, hit = c3;
      }
      lookup[bin2] = hit;
    }
    indices[i2] = hit;
  }
  return { palette: palette, indices: indices };
}

// { palette: Uint8Array(3·n), indices: Uint8Array(piksele) }, n ≤ maxColors
export function quantize(rgba, maxColors) {
  maxColors = Math.max(2, Math.min(256, maxColors || 256));
  return exactPalette(rgba, maxColors) || medianCutPalette(rgba, maxColors);
}

// ---- LZW ----

// słownik kodów bez czyszczenia tablic: klucz (prefiks << 8 | bajt) ważny, gdy stamp[klucz] == gen
var dictStamp = null, dictCode = null, dictGen = 0;

// surowe dane LZW (bez podziału na bloki) dla indeksów pikseli i minimalnego rozmiaru kodu
export function lzwEncode(indices, minCodeSize) {
  if (null == dictStamp) {
    dictStamp = new Int32Array(4096 * 256);
    dictCode = new Int16Array(4096 * 256);
  }
  var out = new ByteWriter(Math.max(1024, indices.length >> 1));
  var clear = 1 << minCodeSize, eoi = clear + 1;
  var codeSize = minCodeSize + 1, next = eoi + 1;
  var cur = 0, curBits = 0;
  function emit(code) {
    cur |= code << curBits;
    curBits += codeSize;
    while (curBits >= 8) {
      out.byte(cur & 255);
      cur >>>= 8;
      curBits -= 8;
    }
  }
  function reset() {
    dictGen++;
    if (dictGen > 0x3fffffff) {
      dictStamp.fill(0);
      dictGen = 1;
    }
    codeSize = minCodeSize + 1;
    next = eoi + 1;
  }
  reset();
  emit(clear);
  if (0 === indices.length) {
    emit(eoi);
    if (curBits > 0) out.byte(cur & 255);
    return out.result();
  }
  var prefix = indices[0];
  for (var i = 1; i < indices.length; i++) {
    var k = indices[i];
    var key = (prefix << 8) | k;
    if (dictStamp[key] === dictGen) {
      prefix = dictCode[key];
      continue;
    }
    emit(prefix);
    if (4096 === next) {
      // słownik pełny: kod czyszczenia (jeszcze 12 bitów), od nowa
      emit(clear);
      reset();
    } else {
      // rozmiar kodu rośnie, zanim wpis przekroczy bieżący zakres (ten sam moment co u dekodera)
      if (next >= (1 << codeSize)) codeSize++;
      dictStamp[key] = dictGen;
      dictCode[key] = next++;
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (curBits > 0) out.byte(cur & 255);
  return out.result();
}

// ---- plik ----

export function createGifEncoder(options) {
  var width = options.width | 0, height = options.height | 0;
  if (!(width > 0 && height > 0 && width < 65536 && height < 65536)) throw new Error('GIF: bad size ' + width + 'x' + height);
  var maxColors = options.maxColors || 256;
  var w = new ByteWriter(Math.max(65536, width * height));
  var frames = 0, finished = false;
  w.bytes([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]); // GIF89a
  w.u16(width);
  w.u16(height);
  w.byte(0x70); // bez globalnej palety, 8 bitów koloru
  w.byte(0);
  w.byte(0);
  if (null != options.loop && options.loop >= 0) {
    // NETSCAPE2.0: liczba powtórzeń (0 = bez końca)
    w.bytes([0x21, 0xff, 0x0b, 0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, 0x03, 0x01]);
    w.u16(options.loop);
    w.byte(0);
  }
  return {
    get frames() { return frames },
    get byteLength() { return w.len },
    addFrame: function (rgba, delayCs) {
      if (finished) throw new Error('GIF: already finished');
      if (rgba.length !== width * height * 4) throw new Error('GIF: frame size ' + rgba.length + ' != ' + width * height * 4);
      var q = quantize(rgba, maxColors);
      var colors = q.palette.length / 3;
      var bits = 1;
      while ((1 << bits) < colors) bits++;
      // Graphic Control Extension: opóźnienie w setnych sekundy, bez przezroczystości
      w.bytes([0x21, 0xf9, 0x04, 0x04]);
      w.u16(Math.max(0, Math.round(delayCs || 0)));
      w.byte(0);
      w.byte(0);
      // Image Descriptor z lokalną paletą 2^bits kolorów
      w.byte(0x2c);
      w.u16(0);
      w.u16(0);
      w.u16(width);
      w.u16(height);
      w.byte(0x80 | (bits - 1));
      var table = new Uint8Array(3 << bits);
      table.set(q.palette);
      w.bytes(table);
      var minCode = Math.max(2, bits);
      w.byte(minCode);
      var data = lzwEncode(q.indices, minCode);
      for (var off = 0; off < data.length; off += 255) {
        var len = Math.min(255, data.length - off);
        w.byte(len);
        w.bytes(data.subarray(off, off + len));
      }
      w.byte(0);
      frames++;
    },
    finish: function () {
      if (!finished) {
        w.byte(0x3b);
        finished = true;
      }
      return w.result();
    }
  };
}
