// B-23, B-25, B-35: czyste funkcje map widoku statystyk (bez Reacta i DOM; testy: test/heatmapScale.test.js).
//
// Heatmapa: siatka 64 × 32 z rdzenia (`match.heatmapGrid`, statsVersion 4) albo, dla starszych danych,
// ta sama siatka policzona tu z pozycji gracza (`playerPos`). Skala jasności: logarytm liczby próbek
// względem 98. percentyla niepustych komórek (B-35), zamiast stałej alfy kółek (blade długie wyścigi,
// wysycone długie mecze). Paleta termiczna z przezroczystym początkiem, żeby boisko było widać.

export const GRID_COLS = 64;
export const GRID_ROWS = 32;
export const GRID_MARGIN = 0.1;
export const TICKS_PER_SECOND = 60;

// Obszar siatki jak w rdzeniu (heatmapGrid.js): połowy tła (bez tła: połowy stadionu) + 10%, środek w (0, 0).
export function gridBounds(stadium) {
  const bg = (stadium && stadium.bg) || {};
  const hw = bg.width > 0 ? bg.width : (stadium && stadium.width) || 1;
  const hh = bg.height > 0 ? bg.height : (stadium && stadium.height) || 1;
  const xMax = Math.max(1, Math.round((1 + GRID_MARGIN) * hw));
  const yMax = Math.max(1, Math.round((1 + GRID_MARGIN) * hh));
  return { cols: GRID_COLS, rows: GRID_ROWS, xMin: -xMax, xMax, yMin: -yMax, yMax };
}

function cellIndex(g, x, y) {
  let c = Math.floor(((x - g.xMin) * g.cols) / (g.xMax - g.xMin));
  let r = Math.floor(((y - g.yMin) * g.rows) / (g.yMax - g.yMin));
  c = c < 0 ? 0 : c >= g.cols ? g.cols - 1 : c;
  r = r < 0 ? 0 : r >= g.rows ? g.rows - 1 : r;
  return r * g.cols + c;
}

// Siatka gracza z pozycji `[{x, y}]` (jedna pozycja = jeden tick): starsze dane bez heatmapGrid.
export function gridFromPositions(positions, bounds) {
  const counts = new Uint32Array(bounds.cols * bounds.rows);
  if (Array.isArray(positions)) {
    for (let i = 0; i < positions.length; i++) {
      const p = positions[i];
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) counts[cellIndex(bounds, p.x, p.y)]++;
    }
  }
  return { ...bounds, sampleEvery: 1, counts };
}

// Wpis gracza z `match.heatmapGrid` ('red' / 'blue'): najpierw wpis drużyny gracza, inaczej suma wszystkich
// wpisów tego nicku. null, gdy siatki nie ma albo gracz nie ma próbek.
export function playerGridFrom(grid, nick, team) {
  if (!grid || !Array.isArray(grid.players)) return null;
  const all = grid.players.filter((p) => p && p.nick === nick && p.counts);
  if (all.length === 0) return null;
  const own = all.filter((p) => String(p.team).toLowerCase() === team);
  const use = own.length > 0 ? own : all;
  const n = grid.cols * grid.rows;
  const counts = new Uint32Array(n);
  for (const p of use) for (let i = 0; i < n; i++) counts[i] += p.counts[i] || 0;
  return { cols: grid.cols, rows: grid.rows, xMin: grid.xMin, xMax: grid.xMax, yMin: grid.yMin, yMax: grid.yMax, sampleEvery: grid.sampleEvery || 1, counts };
}

// Wartość „pełnej jasności”: 98. percentyl niepustych komórek (pojedyncze komórki z setkami próbek,
// np. bramkarz stojący w miejscu, nie gaszą reszty mapy). 0, gdy siatka jest pusta.
export function scaleMax(counts) {
  const nz = [];
  for (let i = 0; i < counts.length; i++) if (counts[i] > 0) nz.push(counts[i]);
  if (nz.length === 0) return 0;
  nz.sort((a, b) => a - b);
  return nz[Math.min(nz.length - 1, Math.floor(0.98 * (nz.length - 1)))];
}

// Poziom 0..1 komórki (skala logarytmiczna).
export function heatLevel(count, max) {
  if (!(count > 0) || !(max > 0)) return 0;
  return Math.min(1, Math.log1p(count) / Math.log1p(max));
}

// Paleta termiczna: [poziom, r, g, b, alfa 0..255].
export const HEAT_STOPS = [
  [0, 40, 30, 120, 0],
  [0.15, 50, 60, 200, 110],
  [0.35, 20, 170, 220, 160],
  [0.55, 90, 210, 90, 190],
  [0.75, 250, 220, 40, 215],
  [0.9, 250, 120, 30, 230],
  [1, 255, 245, 235, 240]
];

export function heatColor(t) {
  const v = t <= 0 ? 0 : t >= 1 ? 1 : t;
  for (let i = 1; i < HEAT_STOPS.length; i++) {
    const b = HEAT_STOPS[i];
    if (v <= b[0]) {
      const a = HEAT_STOPS[i - 1];
      const k = (v - a[0]) / (b[0] - a[0]);
      return [0, 1, 2, 3].map((j) => Math.round(a[j + 1] + (b[j + 1] - a[j + 1]) * k));
    }
  }
  const last = HEAT_STOPS[HEAT_STOPS.length - 1];
  return [last[1], last[2], last[3], last[4]];
}

// Gradient CSS legendy (te same punkty co paleta).
export function heatGradientCss() {
  return 'linear-gradient(to right, ' + HEAT_STOPS.map((s) => `rgba(${s[1]}, ${s[2]}, ${s[3]}, ${(Math.max(s[4], 40) / 255).toFixed(2)}) ${Math.round(s[0] * 100)}%`).join(', ') + ')';
}

// Piksele RGBA siatki (wiersz 0 = yMin, jak w rdzeniu) do ImageData o wymiarach cols × rows.
export function heatPixels(counts, cols, rows, max) {
  const px = new Uint8ClampedArray(cols * rows * 4);
  const lut = new Map();
  for (let i = 0; i < cols * rows; i++) {
    const c = counts[i];
    if (!(c > 0)) continue;
    let rgba = lut.get(c);
    if (rgba === undefined) {
      rgba = heatColor(heatLevel(c, max));
      lut.set(c, rgba);
    }
    px[i * 4] = rgba[0];
    px[i * 4 + 1] = rgba[1];
    px[i * 4 + 2] = rgba[2];
    px[i * 4 + 3] = rgba[3];
  }
  return px;
}

// Sekundy gry w komórce dla liczby próbek.
export function cellSeconds(count, sampleEvery) {
  return (count * (sampleEvery || 1)) / TICKS_PER_SECOND;
}

// Czy heatmapa meczu to ślad jazdy (kółka z `playerPos`) zamiast siatki: na torze komórka 64 × 32 jest szersza
// niż tor i rozmywa linię jazdy. Mapa bez 2 bramek (`heatmapGrid: null` z rdzenia) albo tor wykrytego wyścigu.
export function usesDrivingTrace(match, race) {
  if (!match) return false;
  if (match.heatmapGrid === null) return true;
  return Boolean(race && race.detection && race.detection.mode === 'racing' &&
    race.track && match.stadium && match.stadium.name === race.track.name);
}

// Przezroczystość kółka śladu: auto mija każde miejsce tylko kilka razy, więc krótka jazda ma mocniejsze kółka,
// a długa słabsze (stała alfa dawała blady albo zalany tor, B-35).
export function traceAlpha(count) {
  return count > 0 ? Math.min(0.25, Math.max(0.025, 180 / count)) : 0;
}

// Średnia pozycja z siatki (środki komórek ważone liczbą próbek). null, gdy brak próbek.
export function gridAverage(g) {
  if (!g || !g.counts) return null;
  const cw = (g.xMax - g.xMin) / g.cols, ch = (g.yMax - g.yMin) / g.rows;
  let n = 0, sx = 0, sy = 0;
  for (let r = 0; r < g.rows; r++) {
    for (let c = 0; c < g.cols; c++) {
      const v = g.counts[r * g.cols + c];
      if (!v) continue;
      n += v;
      sx += v * (g.xMin + (c + 0.5) * cw);
      sy += v * (g.yMin + (r + 0.5) * ch);
    }
  }
  return n > 0 ? { x: sx / n, y: sy / n, samples: n } : null;
}

// Średnia pozycja z listy pozycji `[{x, y}]`. null, gdy pusta.
export function positionsAverage(positions) {
  if (!Array.isArray(positions)) return null;
  let n = 0, sx = 0, sy = 0;
  for (const p of positions) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    n++;
    sx += p.x;
    sy += p.y;
  }
  return n > 0 ? { x: sx / n, y: sy / n, samples: n } : null;
}

const swapTeam = (t) => (t === 'Red' ? 'Blue' : t === 'Blue' ? 'Red' : t);

// „Connect 2 halves”: siatka połączonego meczu. Druga połowa ma drużyny zamienione (Blue z 2. połowy to
// Red z 1.). null, gdy któraś połowa nie ma siatki albo obszary się różnią.
export function mergeHalvesGrid(a, b) {
  if (!a || !b || a.cols !== b.cols || a.rows !== b.rows || a.xMin !== b.xMin || a.xMax !== b.xMax || a.yMin !== b.yMin || a.yMax !== b.yMax) return null;
  const players = [], byKey = new Map();
  const add = (p, team) => {
    const k = team + '|' + p.nick;
    let e = byKey.get(k);
    if (!e) {
      e = { nick: p.nick, team, counts: new Array(a.cols * a.rows).fill(0) };
      byKey.set(k, e);
      players.push(e);
    }
    for (let i = 0; i < e.counts.length; i++) e.counts[i] += p.counts[i] || 0;
  };
  for (const p of a.players || []) add(p, p.team);
  for (const p of b.players || []) add(p, swapTeam(p.team));
  return { ...a, players };
}

// Zamiana drużyny w zdarzeniach drugiej połowy („Connect 2 halves”).
export function swapEventTeams(list) {
  return Array.isArray(list) ? list.map((e) => (e && e.team ? { ...e, team: swapTeam(e.team) } : e)) : [];
}

// Sieć podań drużyny: `match.passNetwork` (statsVersion 4) albo, gdy go nie ma, z podań z odbiorcą.
// Wynik: [{ from, to, count }].
export function teamPassLinks(match, team) {
  const T = team === 'red' ? 'Red' : 'Blue';
  if (match.passNetwork && Array.isArray(match.passNetwork[T])) return match.passNetwork[T];
  const at = new Map(), out = [];
  for (const p of match.passes || []) {
    if (!p || p.receiver == null || p.team !== T) continue;
    const k = p.player + '\u0000' + p.receiver;
    let e = at.get(k);
    if (!e) {
      e = { from: p.player, to: p.receiver, count: 0 };
      at.set(k, e);
      out.push(e);
    }
    e.count++;
  }
  return out;
}

// Pary graczy bez kierunku: { a, b, ab, ba, total }, od najczęstszej.
export function passPairs(links) {
  const at = new Map(), out = [];
  for (const l of links || []) {
    if (!l || l.from === l.to) continue;
    const [a, b] = l.from < l.to ? [l.from, l.to] : [l.to, l.from];
    const k = a + '\u0000' + b;
    let e = at.get(k);
    if (!e) {
      e = { a, b, ab: 0, ba: 0, total: 0 };
      at.set(k, e);
      out.push(e);
    }
    if (l.from === a) e.ab += l.count; else e.ba += l.count;
    e.total += l.count;
  }
  return out.sort((x, y) => y.total - x.total);
}

// Strzelec gola do wyświetlenia: nick bez przyrostka „ (own goal)” i znacznik gola samobójczego
// (`ownGoal` z rdzenia od statsVersion 4; starsze dane: tylko przyrostek).
export function goalScorer(goal) {
  const raw = goal && goal.scorer != null ? String(goal.scorer) : null;
  const suffix = ' (own goal)';
  const hasSuffix = raw != null && raw.endsWith(suffix);
  const ownGoal = goal && typeof goal.ownGoal === 'boolean' ? goal.ownGoal : hasSuffix;
  return { name: hasSuffix ? raw.slice(0, -suffix.length) : raw, ownGoal };
}

// xG gracza: suma `shots[k].xg`, gdy strzały mają xG; inaczej `player[i].xg`; null, gdy brak xG.
export function playerXg(match, nick) {
  const shots = match.shots || [];
  if (shots.some((s) => s && typeof s.xg === 'number')) {
    let sum = 0;
    for (const s of shots) if (s && s.player === nick && typeof s.xg === 'number') sum += s.xg;
    return sum;
  }
  const p = (match.player || []).find((q) => q && q.nick === nick);
  return p && typeof p.xg === 'number' ? p.xg : null;
}

// Czy mecz ma xG (pakiet XG, umowa U2).
export function hasXg(match) {
  return Boolean(match) && (typeof match.xgRed === 'number' || (match.shots || []).some((s) => s && typeof s.xg === 'number'));
}

// xG drużyny ('red' / 'blue'): `xgRed`/`xgBlue`, inaczej suma strzałów drużyny.
export function teamXg(match, team) {
  const v = team === 'red' ? match.xgRed : match.xgBlue;
  if (typeof v === 'number') return v;
  const T = team === 'red' ? 'Red' : 'Blue';
  let sum = 0, any = false;
  for (const s of match.shots || []) {
    if (s && s.team === T && typeof s.xg === 'number') { sum += s.xg; any = true; }
  }
  return any ? sum : null;
}

// Podpisy kropek graczy bez nakładania (sieć podań, średnie pozycje): każdy podpis dostaje pierwsze miejsce
// z listy (pod kropką, nad nią, linię niżej, linię wyżej…), które nie zasłania innego podpisu ani kropki
// innego gracza. Gdy takiego nie ma, zostaje pod kropką.
// nodes: [{ x, y, r, nick }] w jednostkach gry, fs: wysokość czcionki w jednostkach gry.
// Wynik: przesunięcie linii bazowej podpisu względem środka kropki, w kolejności nodes.
export function labelOffsets(nodes, fs, maxChars = 10) {
  const placed = [];
  const box = (n, dy) => {
    // pogrubiona czcionka: ok. 0,68 wysokości na znak, plus odstęp między podpisami
    const w = Math.min(Array.from(String(n.nick)).length, maxChars) * fs * 0.68 + fs * 0.6;
    return { x0: n.x - w / 2, x1: n.x + w / 2, y0: n.y + dy - fs, y1: n.y + dy + fs * 0.25 };
  };
  const overlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const dots = nodes.map((n) => ({ x0: n.x - n.r, x1: n.x + n.r, y0: n.y - n.r, y1: n.y + n.r }));
  return nodes.map((n, i) => {
    // koszt miejsca: zasłonięty podpis liczy się podwójnie, zasłonięta kropka raz; wygrywa najtańsze,
    // przy remisie wcześniejsze na liście (pod kropką, nad nią, coraz dalej)
    const cost = (b) => 2 * placed.filter((p) => overlap(b, p)).length + dots.filter((d, j) => j !== i && overlap(b, d)).length;
    const below = n.r + fs * 1.05;
    const above = -(n.r + fs * 0.35);
    const candidates = [below, above];
    for (let k = 1; k <= 3; k++) candidates.push(below + fs * 1.15 * k, above - fs * 1.15 * k);
    let dy = below;
    let best = Infinity;
    for (const c of candidates) {
      const v = cost(box(n, c));
      if (v < best) { best = v; dy = c; }
      if (v === 0) break;
    }
    placed.push(box(n, dy));
    return dy;
  });
}

// Przybliżona szerokość pogrubionego podpisu (w wysokościach czcionki), z zapasem na obrys.
function labelWidth(nick, maxChars) {
  let w = 0;
  for (const ch of Array.from(String(nick || '')).slice(0, maxChars)) {
    if (/[ijlI.,:;|!' ]/.test(ch)) w += 0.36;
    else if (/[mwMW@%]/.test(ch) || ch.codePointAt(0) >= 0x1100) w += 1;
    else if (/[A-Z]/.test(ch)) w += 0.7;
    else w += 0.62;
  }
  return Math.max(1, w) + 0.4;
}

// Prostokąt podpisu dla miejsca `p` = { dx, dy, anchor } (dy: linia bazowa).
export function labelBox(n, p, fs, maxChars = 10) {
  const w = labelWidth(n.nick, maxChars) * fs;
  const cx = n.x + p.dx;
  const x0 = p.anchor === 'start' ? cx - fs * 0.2 : p.anchor === 'end' ? cx - w + fs * 0.2 : cx - w / 2;
  return { x0, x1: x0 + w, y0: n.y + p.dy - fs * 0.95, y1: n.y + p.dy + fs * 0.3 };
}

const boxesOverlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// odstęp między prostokątem a brzegiem kropki (ujemny = nachodzą)
const dotGap = (b, n) => Math.hypot(n.x - clamp(n.x, b.x0, b.x1), n.y - clamp(n.y, b.y0, b.y1)) - n.r;

// Czy odcinek { x1, y1, x2, y2 } przechodzi przez prostokąt (obcinanie Lianga-Barsky'ego).
function lineHitsBox(l, b) {
  let t0 = 0, t1 = 1;
  const dx = l.x2 - l.x1, dy = l.y2 - l.y1;
  for (const [p, q] of [[-dx, l.x1 - b.x0], [dx, b.x1 - l.x1], [-dy, l.y1 - b.y0], [dy, b.y1 - l.y1]]) {
    if (p === 0) {
      if (q < 0) return false;
    } else if (p < 0) t0 = Math.max(t0, q / p);
    else t1 = Math.min(t1, q / p);
  }
  return t0 < t1;
}

function linesCross(a, b) {
  const side = (l, x, y) => (l.x2 - l.x1) * (y - l.y1) - (l.y2 - l.y1) * (x - l.x1);
  return side(a, b.x1, b.y1) * side(a, b.x2, b.y2) < 0 && side(b, a.x1, a.y1) * side(b, a.x2, a.y2) < 0;
}

function lineHitsDot(l, n) {
  const dx = l.x2 - l.x1, dy = l.y2 - l.y1;
  const t = clamp(((n.x - l.x1) * dx + (n.y - l.y1) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(l.x1 + t * dx - n.x, l.y1 + t * dy - n.y) < n.r;
}

// Rozmieszczanie podpisów kropek: wszystkie naraz, nie po kolei. Podpis ma nie zasłaniać innych podpisów
// ani kropek, mieścić się w `bounds` i być bliżej swojej kropki niż cudzej. Gdy się nie da, dostaje linię
// do swojej kropki. Wynik: [{ dx, dy, anchor, leader }] w kolejności `nodes`; leader = null albo odcinek
// { x1, y1, x2, y2 } od brzegu kropki do podpisu, w układzie mapy.
export function labelPositions(nodes, fs, bounds = null, maxChars = 10) {
  if (!Array.isArray(nodes) || nodes.length === 0) return [];

  const options = nodes.map((n, i) => {
    const r = n.r;
    const below = r + fs * 1.05, above = -(r + fs * 0.35), mid = fs * 0.35;
    const side = r + fs * 0.35, diag = r * 0.7 + fs * 0.1;
    const places = [
      { dx: 0, dy: below, anchor: 'middle' },
      { dx: 0, dy: above, anchor: 'middle' },
      { dx: side, dy: mid, anchor: 'start' },
      { dx: -side, dy: mid, anchor: 'end' },
      { dx: diag, dy: below - r * 0.2, anchor: 'start' },
      { dx: -diag, dy: below - r * 0.2, anchor: 'end' },
      { dx: diag, dy: above + r * 0.2, anchor: 'start' },
      { dx: -diag, dy: above + r * 0.2, anchor: 'end' }
    ];
    // dalsze miejsca dookoła kropki
    const hw = labelWidth(n.nick, maxChars) * fs / 2, hh = fs * 0.625;
    for (const gap of [0.8, 1.5, 2.4, 3.5, 5, 7]) {
      for (let k = 0; k < 16; k++) {
        const c = Math.cos(k * Math.PI / 8), s = Math.sin(k * Math.PI / 8);
        const d = r + gap * fs;
        places.push({
          dx: c * d + clamp(c * 3, -1, 1) * hw,
          dy: s * d + clamp(s * 3, -1, 1) * hh + fs * 0.325,
          anchor: 'middle'
        });
      }
    }
    return places.map((p, k) => {
      const box = labelBox(n, p, fs, maxChars);
      const own = Math.max(0, dotGap(box, n)) / fs;
      let cost = Math.max(0, own - 0.15) * 3 + Math.min(k, 8) * 0.05;
      let nearest = Infinity;
      nodes.forEach((o, j) => {
        if (j === i) return;
        const g = dotGap(box, o) / fs;
        if (g < 0) cost += 60;
        nearest = Math.min(nearest, g);
      });
      const unclear = nearest < own + 0.35;
      if (unclear) cost += 4 + 4 * (own + 0.35 - Math.max(0, nearest));
      if (bounds) {
        const out = Math.max(0, bounds.minX - box.x0) + Math.max(0, box.x1 - bounds.maxX) +
          Math.max(0, bounds.minY - box.y0) + Math.max(0, box.y1 - bounds.maxY);
        if (out > 0) cost += 300 + out / fs;
      }
      let leader = null;
      if (own > 0.6 || (unclear && own > 0.25)) {
        const x2 = clamp(n.x, box.x0, box.x1), y2 = clamp(n.y, box.y0, box.y1);
        const d = Math.hypot(x2 - n.x, y2 - n.y);
        leader = { x1: n.x + (x2 - n.x) * r / d, y1: n.y + (y2 - n.y) * r / d, x2, y2 };
        nodes.forEach((o, j) => { if (j !== i && lineHitsDot(leader, o)) cost += 15; });
      }
      return { place: { dx: p.dx, dy: p.dy, anchor: p.anchor, leader }, box, leader, cost };
    }).sort((a, b) => a.cost - b.cost);
  });

  const pairCost = (a, b) => {
    let cost = 0;
    if (boxesOverlap(a.box, b.box)) cost += 500;
    if (a.leader && lineHitsBox(a.leader, b.box)) cost += 40;
    if (b.leader && lineHitsBox(b.leader, a.box)) cost += 40;
    if (a.leader && b.leader && linesCross(a.leader, b.leader)) cost += 40;
    return cost;
  };

  // Najtańsze miejsce podpisu i przy ustalonych pozostałych (opcje są posortowane po własnym koszcie).
  const bestFor = (i, chosen) => {
    let best = null, bestCost = Infinity;
    for (const o of options[i]) {
      if (o.cost >= bestCost) break;
      let cost = o.cost;
      for (let j = 0; j < chosen.length && cost < bestCost; j++) {
        if (j !== i && chosen[j]) cost += pairCost(o, chosen[j]);
      }
      if (cost < bestCost) { best = o; bestCost = cost; }
    }
    return best;
  };
  const totalCost = (chosen) => {
    let total = 0;
    chosen.forEach((a, i) => {
      total += a.cost;
      for (let j = i + 1; j < chosen.length; j++) total += pairCost(a, chosen[j]);
    });
    return total;
  };

  const order = nodes.map((_, i) => i).sort((a, b) => nodes[a].y - nodes[b].y || nodes[a].x - nodes[b].x || a - b);
  let chosen = new Array(nodes.length).fill(null);
  for (const i of order) chosen[i] = bestFor(i, chosen);
  let total = totalCost(chosen);
  // Poprawianie: podpis próbuje tańszego miejsca, a podpisy, którym przeszkadza, szukają sobie nowego.
  for (let pass = 0; pass < 6; pass++) {
    let improved = false;
    for (const i of order) {
      for (const o of options[i].slice(0, 24)) {
        if (o === chosen[i]) continue;
        const next = chosen.slice();
        next[i] = o;
        for (const j of order) if (j !== i && pairCost(o, next[j]) > 0) next[j] = bestFor(j, next);
        const t = totalCost(next);
        if (t < total - 1e-9) { chosen = next; total = t; improved = true; }
      }
    }
    if (!improved) break;
  }
  return chosen.map((o) => o.place);
}
