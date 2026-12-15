// Podgląd klatki nad paskiem czasu odtwarzacza (B-60), kod HBRA, MIT.
//
//   createFrameCollector()               kolektor do analyzeReplay({ collectors }): stan boiska co sekundę
//   frameIndexAt(frames, tick)           numer zapisanej klatki dla ticku powtórki
//   frameRoom(frames, index)             klatka jako „pokój” o polach silnika (S, K.ta.F, I, kb) do boardDraw.js
//   previewCamera(room, opts)            kadr miniatury: całe boisko albo śledzony gracz / piłka / grupa aut
//   drawPreview(canvas, frames, index, opts)
//   framePreviewSupported()              czy urządzenie ma mysz (na telefonie podglądu nie ma)
//
// Kosztowna jest symulacja do danego ticku, a analiza i tak ją robi. Zapisujemy więc sam stan (pozycje
// dysków), a obrazek powstaje dopiero przy najechaniu na pasek (ok. 2 ms). Gotowe obrazki wydłużały
// analizę kilka razy (kompresja) i miały kadr ustalony przed wyborem „Player To Follow”.
//
// Bez DOM na poziomie modułu: kolektor działa w Web Workerze i w Node (testy).
import { drawJoints, drawOtherDiscs, drawPlayerDisc, drawSegments, drawWorldBackground } from './boardDraw.js';

export const FRAME_EVERY = 60; // ticków między klatkami (1 s powtórki)

const FIT_MIN_SCALE = 0.12; // mniejsza skala całego boiska = gracze to kropki, więc kadr na akcji
const CROP_SCALE = 0.3;
// Wszystko na obrazku jest w skali boiska, jak w grze: bez powiększania graczy, piłki i nicków.
const NICK_WIDTH = 80; // pole nicku w grze (game2.js, Ea.so): szerszy nick jest ucięty z prawej

// Pola stadionu potrzebne do rysowania: zwykły obiekt, więc przejdzie przez postMessage z każdej mapy.
function boardOf(st) {
  return {
    ld: st.ld, Td: st.Td, Sd: st.Sd, Uc: st.Uc, kd: st.kd, jd: st.jd, Fe: st.Fe, $b: st.$b, qc: st.qc,
    U: st.U.filter((s) => s.Za).map((s) => ({
      Za: true,
      R: s.R,
      vb: s.vb,
      W: { a: { x: s.W.a.x, y: s.W.a.y } },
      ca: { a: { x: s.ca.a.x, y: s.ca.a.y } },
      Xd: s.Xd ? { x: s.Xd.x, y: s.Xd.y } : null
    }))
  };
}

// Wynik (`result`): { every, stadiums, layouts, layoutOf, offsets, positions } albo null po błędzie.
//   layouts[k]: to, co zmienia się rzadko (stadion, kolory drużyn, promienie i kolory dysków, kto jest
//   którym dyskiem, połączenia); layoutOf[i]: układ klatki i; positions od offsets[i]: x, y kolejnych dysków.
// Błąd kolektora wyłącza tylko podgląd: analiza i statystyki idą dalej.
export function createFrameCollector() {
  const stadiums = [], stadiumIndex = new Map();
  const layouts = [], layoutOf = [], offsets = [], positions = [];
  let lastKey = null, failed = false;

  function sample(room) {
    const st = room.S;
    let si = stadiumIndex.get(st);
    if (si === undefined) {
      si = stadiums.length;
      stadiums.push(boardOf(st));
      stadiumIndex.set(st, si);
    }
    const game = room.K && room.K.ta ? room.K.ta : null;
    const discs = game ? game.F : [];
    const joints = game && game.pb ? game.pb : [];
    const owner = new Map();
    if (game) for (const p of room.I) if (p.H) owner.set(p.H, p);

    // teams/ids: -1 = dysk spoza graczy
    const radii = [], colors = [], teams = [], ids = [], nicks = [], avatars = [];
    for (const d of discs) {
      const p = owner.get(d);
      radii.push(d.Z);
      colors.push(d.R);
      teams.push(p && p.ea ? p.ea.$ : -1);
      ids.push(p ? p.V : -1);
      nicks.push(p ? p.w : null);
      // jak w grze: awatar ustawiony przez pokój, potem własny, potem numer na koszulce
      avatars.push(p ? String(p.Jd ?? p.Xb ?? p.Jb ?? '') : null);
    }
    const kb = [null, 1, 2].map((t) => t && room.kb[t] ? { ed: room.kb[t].ed, hd: room.kb[t].hd, fb: room.kb[t].fb.slice() } : null);
    const pb = joints.map((j) => ({ R: j.R, Yd: j.Yd, Zd: j.Zd }));
    const layout = { stadium: si, inGame: game !== null, radii, colors, teams, ids, nicks, avatars, kb, pb };
    const key = JSON.stringify(layout);
    if (key !== lastKey) {
      layouts.push(layout);
      lastKey = key;
    }
    layoutOf.push(layouts.length - 1);
    offsets.push(positions.length);
    for (const d of discs) positions.push(d.a.x, d.a.y);
  }

  function guarded(room) {
    if (failed) return;
    try {
      sample(room);
    } catch (e) {
      failed = true;
      console.error('HBRA: frame preview disabled', e);
    }
  }

  return {
    attach: guarded, // klatka 0: stan początkowy
    onTick: function (tick, room) {
      if (tick % FRAME_EVERY === 0) guarded(room);
    },
    get result() {
      if (failed || layoutOf.length === 0) return null;
      return {
        every: FRAME_EVERY,
        stadiums,
        layouts,
        layoutOf: Uint32Array.from(layoutOf),
        offsets: Uint32Array.from(offsets),
        positions: Float32Array.from(positions)
      };
    }
  };
}

// w dół, jak czas w dymku (pełne sekundy)
export function frameIndexAt(frames, tick) {
  const i = Math.floor((Number(tick) || 0) / frames.every);
  return Math.max(0, Math.min(i, frames.layoutOf.length - 1));
}

export function frameRoom(frames, index) {
  const layout = frames.layouts[frames.layoutOf[index]];
  const from = frames.offsets[index];
  const F = layout.radii.map((r, i) => ({
    a: { x: frames.positions[from + 2 * i], y: frames.positions[from + 2 * i + 1] },
    Z: r,
    R: layout.colors[i]
  }));
  const I = [];
  for (let i = 0; i < F.length; i++) {
    if (layout.ids[i] !== -1) I.push({ V: layout.ids[i], H: F[i], ea: { $: layout.teams[i] }, w: layout.nicks[i], Xb: layout.avatars[i] });
  }
  return { S: frames.stadiums[layout.stadium], K: layout.inGame ? { ta: { F, pb: layout.pb } } : null, I, kb: layout.kb };
}

function finite(a) {
  return a != null && Number.isFinite(a.x) && Number.isFinite(a.y);
}

// auto w największej grupie: najmniejsza mediana odległości do pozostałych
function packCenter(players) {
  let best = null, bestD = Infinity;
  for (const p of players) {
    const ds = players.map((o) => Math.hypot(o.H.a.x - p.H.a.x, o.H.a.y - p.H.a.y)).sort((a, b) => a - b);
    const d = ds[ds.length >> 1];
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best ? best.H.a : null;
}

// środek kadru w jednej osi: nie poza stadion, jak kamera gry
function clampAxis(v, view, half) {
  return view >= 2 * half ? 0 : Math.max(-half + view / 2, Math.min(half - view / 2, v));
}

// opts: { width, height, racing, followIds: [id…], point: {x, y} | null }
export function previewCamera(room, opts) {
  const halfW = room.S.$b || 420, halfH = room.S.qc || 200;
  const fit = Math.min(opts.width / (2 * halfW), opts.height / (2 * halfH));
  const players = room.I.filter((p) => finite(p.H.a));
  const followed = players.find((p) => (opts.followIds || []).includes(p.V)) || null;
  // bez gry (przerwa między meczami) nie ma na co kierować kadru
  if (!room.K || (!opts.racing && fit >= FIT_MIN_SCALE)) return { x: 0, y: 0, scale: fit, followed };
  const scale = Math.max(fit, CROP_SCALE);
  const ball = room.K ? room.K.ta.F[0] : null;
  const target = (opts.point && finite(opts.point) ? opts.point : null) ||
    (followed ? followed.H.a : null) ||
    (!opts.racing && ball && finite(ball.a) ? ball.a : null) ||
    packCenter(players) || { x: 0, y: 0 };
  return {
    x: clampAxis(target.x, opts.width / scale, halfW),
    y: clampAxis(target.y, opts.height / scale, halfH),
    scale,
    followed
  };
}

// nick pod graczem w jednostkach boiska: rozmiar i położenie jak w grze (Ea.Or, Ea.so w game2.js)
function drawNick(ctx, p) {
  if (!p.w || !finite(p.H.a)) return;
  const x = p.H.a.x, y = p.H.a.y;
  if (ctx.measureText(p.w).width <= NICK_WIDTH) {
    ctx.textAlign = 'center';
    ctx.fillText(p.w, x, y + 30.5);
    return;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - NICK_WIDTH / 2, y + 16, NICK_WIDTH, 17);
  ctx.clip();
  ctx.textAlign = 'left';
  ctx.fillText(p.w, x - NICK_WIDTH / 2 + 1, y + 30.5);
  ctx.restore();
}

// canvas: rozmiar w pikselach = opts.width/height (CSS) × opts.dpr; opts.textures: getFieldTextures() z game2.js;
// opts.labels: nicki i awatary
export function drawPreview(canvas, frames, index, opts) {
  const ctx = canvas.getContext('2d');
  const dpr = opts.dpr || 1;
  const room = frameRoom(frames, index);
  const cam = previewCamera(room, opts);
  const F = room.K ? room.K.ta.F : [];

  const players = new Set(room.I.map((p) => p.H));

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(cam.scale * dpr, cam.scale * dpr);
  ctx.translate(-cam.x, -cam.y);
  drawWorldBackground(ctx, room.S, cam, canvas.width, canvas.height, opts.textures);
  drawSegments(ctx, room.S);
  drawJoints(ctx, F, room.K ? room.K.ta.pb : []);
  if (cam.followed) {
    // jak obwódka własnego gracza w grze (Pq)
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 3;
    ctx.arc(cam.followed.H.a.x, cam.followed.H.a.y, 25, 0, 2 * Math.PI);
    ctx.stroke();
  }
  if (opts.labels) {
    ctx.font = '13px sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'white';
    for (const p of room.I) drawNick(ctx, p);
  }
  for (const p of room.I) drawPlayerDisc(ctx, { ...p, w: null, Xb: opts.labels ? p.Xb : null }, room);
  drawOtherDiscs(ctx, F, players);
  ctx.restore();
  if (!room.K) {
    // przerwa między meczami: puste, przyciemnione boisko
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
}

export function framePreviewSupported() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}
