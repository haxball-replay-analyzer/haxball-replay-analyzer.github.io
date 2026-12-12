// Klatki nagrania z odtwarzacza (B-54, B-05), kod HBRA, MIT.
//
// Droga B z BACKLOG B-54: odtwarzacz rysuje dowolny tick bez zegara (game2.js: skok tick po ticku
// i renderer ze stałym krokiem czasu), więc nagranie jest klatka po klatce, szybsze od czasu
// rzeczywistego i bez zgubionych klatek. Tutaj: wycięcie obszaru z canvasu boiska do klatki
// w rozmiarze wyjściowym i dorysowanie wyniku i czasu (w odtwarzaczu są w HTML, nie na canvasie).
//
//   player (z game2.js): { canvas, renderTick(tick, dtSeconds), overlayInfo() → { red, blue, seconds } | null }
//   region: { fx, fy, fw, fh } jako ułamki canvasu (0..1) albo null (cały widok)

export var TICKS_PER_SEC = 60;

// krok w tickach dla liczby klatek na sekundę (60 ticków = 1 s powtórki)
export function frameStep(fps) {
  return Math.max(1, Math.round(TICKS_PER_SEC / Math.max(1, fps)));
}

// ticki klatek od fromTick do toTick włącznie
export function frameTicks(fromTick, toTick, fps) {
  var step = frameStep(fps), out = [];
  for (var t = fromTick; t <= toTick; t += step) out.push(t);
  return out;
}

// opóźnienia GIF w setnych sekundy dla n klatek co `step` ticków (suma zgodna z czasem powtórki)
export function gifDelays(n, step) {
  var out = [], cs = step * 100 / TICKS_PER_SEC;
  for (var k = 0; k < n; k++) out.push(Math.round((k + 1) * cs) - Math.round(k * cs));
  return out;
}

// rozmiar wyjściowy: obszar × skala, parzyste wymiary (kodery wideo), najwyżej maxWidth szerokości
export function outputSize(region, scale, maxWidth) {
  var w = Math.max(2, region.w * scale), h = Math.max(2, region.h * scale);
  if (maxWidth && w > maxWidth) {
    h = h * maxWidth / w;
    w = maxWidth;
  }
  return { width: Math.max(2, Math.round(w / 2) * 2), height: Math.max(2, Math.round(h / 2) * 2) };
}

// obszar w pikselach canvasu z ułamków (przycięty do canvasu); null = cały canvas
export function regionPixels(region, canvasW, canvasH) {
  if (null == region) return { x: 0, y: 0, w: canvasW, h: canvasH };
  var x = Math.max(0, Math.min(Math.round(region.fx * canvasW), canvasW - 2));
  var y = Math.max(0, Math.min(Math.round(region.fy * canvasH), canvasH - 2));
  var w = Math.max(2, Math.min(Math.round(region.fw * canvasW), canvasW - x));
  var h = Math.max(2, Math.min(Math.round(region.fh * canvasH), canvasH - y));
  return { x: x, y: y, w: w, h: h };
}

function formatClock(seconds) {
  var s = Math.max(0, Math.floor(seconds));
  var m = Math.floor(s / 60);
  return m + ':' + (10 > s % 60 ? '0' : '') + (s % 60);
}

function drawOverlay(ctx, info, width) {
  if (null == info) return;
  var size = Math.max(10, Math.round(width / 40));
  ctx.save();
  ctx.font = '600 ' + size + 'px "Open Sans", Arial, sans-serif';
  ctx.textBaseline = 'middle';
  var text = info.red + ' - ' + info.blue + (null != info.seconds ? '   ' + formatClock(info.seconds) : '');
  var pad = Math.round(size * 0.45), sq = Math.round(size * 0.8);
  var tw = ctx.measureText(text).width;
  var boxW = pad * 4 + sq * 2 + tw, boxH = size + pad * 2;
  ctx.globalAlpha = 0.75;
  ctx.fillStyle = '#10161a';
  ctx.fillRect(pad, pad, boxW, boxH);
  ctx.globalAlpha = 1;
  var cy = pad + boxH / 2;
  ctx.fillStyle = '#e56e56';
  ctx.fillRect(pad * 2, cy - sq / 2, sq, sq);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, pad * 3 + sq, cy);
  ctx.fillStyle = '#5689e5';
  ctx.fillRect(pad * 3 + sq + tw + pad, cy - sq / 2, sq, sq);
  ctx.restore();
}

// Źródło klatek: frame(tick, dtSeconds) rysuje tick i zwraca canvas wyjściowy (do MediaRecorder)
// albo grab() → ImageData (do kodera GIF).
export function createFrameSource(player, options) {
  var src = player.canvas;
  var region = regionPixels(options.region, src.width, src.height);
  var size = outputSize(region, options.scale || 1, options.maxWidth || 0);
  var out = document.createElement('canvas');
  out.width = size.width;
  out.height = size.height;
  var ctx = out.getContext('2d', { alpha: false, willReadFrequently: !!options.readPixels });
  ctx.imageSmoothingQuality = 'high';
  return {
    canvas: out,
    width: size.width,
    height: size.height,
    region: region,
    frame: function (tick, dt) {
      player.renderTick(tick, dt);
      // canvas boiska mógł zmienić rozmiar (okno): obszar liczony od nowa, wyjście bez zmian
      var r = regionPixels(options.region, src.width, src.height);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, out.width, out.height);
      false !== options.overlay && drawOverlay(ctx, player.overlayInfo(), out.width);
      return out;
    },
    grab: function () {
      return ctx.getImageData(0, 0, out.width, out.height);
    }
  };
}
