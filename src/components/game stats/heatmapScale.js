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

// Dwuwymiarowe rozmieszczanie podpisów kropek (poniżej, powyżej, prawo, lewo, skosy i dalsze miejsca)
// z unikaniem innych podpisów, kropek i wyjścia poza boisko (`bounds`).
// Wynik: [{ dx, dy, anchor, far }] w kolejności `nodes`.
export function labelPositions(nodes, fs, bounds = null, maxChars = 10) {
  if (!Array.isArray(nodes) || nodes.length === 0) return [];
  const step = fs * 1.35;
  const labelBox = (n, dx, dy, anchor) => {
    const chars = Math.max(1, Math.min(Array.from(String(n.nick || '')).length, maxChars));
    const w = Math.max(fs * 1.4, chars * fs * 0.72 + fs * 0.8);
    const cx = n.x + dx;
    const x0 = anchor === 'start' ? cx : anchor === 'end' ? cx - w : cx - w / 2;
    const x1 = x0 + w;
    const cy = n.y + dy;
    return { x0, x1, y0: cy - fs * 0.95, y1: cy + fs * 0.30 };
  };
  const overlapArea = (a, b, pad = 0) => {
    const ox = Math.min(a.x1 + pad, b.x1 + pad) - Math.max(a.x0 - pad, b.x0 - pad);
    if (ox <= 0) return 0;
    const oy = Math.min(a.y1 + pad, b.y1 + pad) - Math.max(a.y0 - pad, b.y0 - pad);
    return oy > 0 ? ox * oy : 0;
  };
  const dotBoxes = nodes.map((n) => {
    const p = n.r + fs * 0.15;
    return { x0: n.x - p, x1: n.x + p, y0: n.y - p, y1: n.y + p };
  });
  const order = nodes.map((_, i) => i).sort((a, b) => nodes[a].y - nodes[b].y || nodes[a].x - nodes[b].x || a - b);
  const placed = [];
  const out = new Array(nodes.length);

  for (const i of order) {
    const n = nodes[i];
    const r = n.r;
    const below = r + fs * 1.05;
    const above = -(r + fs * 0.35);
    const mid = fs * 0.35;
    const g = r + fs * 0.45;
    const candidates = [
      { dx: 0, dy: below, anchor: 'middle' },
      { dx: 0, dy: above, anchor: 'middle' },
      { dx: g, dy: mid, anchor: 'start' },
      { dx: -g, dy: mid, anchor: 'end' },
      { dx: g, dy: below, anchor: 'start' },
      { dx: -g, dy: below, anchor: 'end' },
      { dx: g, dy: above, anchor: 'start' },
      { dx: -g, dy: above, anchor: 'end' }
    ];
    for (let k = 1; k <= 5; k++) {
      candidates.push(
        { dx: 0, dy: below + k * step, anchor: 'middle' },
        { dx: 0, dy: above - k * step, anchor: 'middle' }
      );
      const sx = g + k * fs * 1.1;
      for (const dy of [mid, below, above, below + step, above - step, below + 2 * step, above - 2 * step]) {
        candidates.push(
          { dx: sx, dy, anchor: 'start' },
          { dx: -sx, dy, anchor: 'end' }
        );
      }
      candidates.push(
        { dx: g, dy: below + k * step, anchor: 'start' },
        { dx: -g, dy: below + k * step, anchor: 'end' },
        { dx: g, dy: above - k * step, anchor: 'start' },
        { dx: -g, dy: above - k * step, anchor: 'end' }
      );
    }

    const penalty = (c) => {
      const b = labelBox(n, c.dx, c.dy, c.anchor);
      let cost = 0;
      for (const p of placed) {
        const area = overlapArea(b, p, fs * 0.12);
        if (area > 0) cost += 500 + (1000 * area) / (fs * fs);
      }
      for (let j = 0; j < dotBoxes.length; j++) {
        if (j === i) continue;
        if (overlapArea(b, dotBoxes[j], 0) > 0) cost += 200;
      }
      if (bounds) {
        const m = fs * 0.2;
        if (b.x0 < bounds.minX + m) cost += 300 + (bounds.minX + m - b.x0);
        if (b.x1 > bounds.maxX - m) cost += 300 + (b.x1 - (bounds.maxX - m));
        if (b.y0 < bounds.minY + m) cost += 300 + (bounds.minY + m - b.y0);
        if (b.y1 > bounds.maxY - m) cost += 300 + (b.y1 - (bounds.maxY - m));
      }
      cost += (Math.hypot(c.dx, c.dy) / fs) * 0.01;
      return cost;
    };

    let best = candidates[0];
    let bestCost = Infinity;
    for (const c of candidates) {
      const v = penalty(c);
      if (v < bestCost) {
        bestCost = v;
        best = c;
      }
      if (v < 1) break;
    }
    placed.push(labelBox(n, best.dx, best.dy, best.anchor));
    out[i] = {
      dx: best.dx,
      dy: best.dy,
      anchor: best.anchor,
      far: Math.hypot(best.dx, best.dy) > r + fs * 1.9
    };
  }
  return out;
}
