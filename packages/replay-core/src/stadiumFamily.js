// Odczyt stadionu (decyzja 39, B-52): wymiary, bramki, fizyka, tło, nazwa i skróty SHA-256.
// Bez reguł klasyfikatora: rodzinę stadionu (tryb gry) liczy prywatny serwer z tego odczytu.
// Kanoniczny .hbs i skrót fizyki jak w hbra-ai (src/corpus/stadium-hash.js, commit 3a72e91), więc skrót
// wbudowanej mapy jest ten sam. Bez modułów Node: SHA-256 z raceGeometry.js (Node i Web Worker).
//   stadiumSummary(game.S)  ->  { v, hbsSha256, physicsSha256, name, width, height, goalWidth, ... } | null

import { sha256Hex } from './stats/raceGeometry.js';

const C_MASK_FLAGS = [
  [1, 'ball'],
  [2, 'red'],
  [4, 'blue'],
  [8, 'redKO'],
  [16, 'blueKO'],
  [32, 'wall'],
  [64, 'kick'],
  [128, 'score'],
  [268435456, 'c0'],
  [536870912, 'c1'],
  [1073741824, 'c2'],
  [-2147483648, 'c3']
];

function round6(v) {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n * 1e6) / 1e6;
  return r === 0 ? 0 : r;
}

function intColor(x) {
  if (x === null || x === undefined) return 'transparent';
  if (x < 0) return 'transparent';
  if (x === 0) return '000000';
  return (x >>> 0).toString(16).toUpperCase();
}

function decodeMask(x) {
  if (x === 63) return ['all'];
  const out = [];
  for (const [bit, name] of C_MASK_FLAGS) {
    if ((x & bit) !== 0) out.push(name);
  }
  return out;
}

function normalizedMask(x) {
  return decodeMask(x).slice().sort();
}

function canonicalStringify(val) {
  if (val === null || typeof val !== 'object') {
    return JSON.stringify(val);
  }
  if (Array.isArray(val)) {
    return '[' + val.map((item) => canonicalStringify(item)).join(',') + ']';
  }
  const keys = Object.keys(val).sort();
  const parts = [];
  for (const k of keys) {
    if (val[k] === undefined) continue;
    parts.push(`${JSON.stringify(k)}:${canonicalStringify(val[k])}`);
  }
  return '{' + parts.join(',') + '}';
}

function sha256Json(obj) {
  return sha256Hex(canonicalStringify(obj));
}

function lexCompare(a, b) {
  const sa = canonicalStringify(a);
  const sb = canonicalStringify(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function buildHbsObject(st) {
  const vertexes = (st.J || []).map((v) => ({
    x: round6(v.a.x),
    y: round6(v.a.y),
    bCoef: round6(v.m),
    cMask: decodeMask(v.h),
    cGroup: decodeMask(v.v)
  }));

  const vertexIdx = new Map();
  for (let i = 0; i < (st.J || []).length; i++) {
    vertexIdx.set(st.J[i], i);
  }

  const segments = (st.U || []).map((s) => {
    const v0 = vertexIdx.get(s.W) ?? 0;
    const v1 = vertexIdx.get(s.ca) ?? 0;
    const curveF = Number.isFinite(s.vb) ? round6(s.vb) : null;
    const curve = curveF !== null && curveF !== 0 ? round6(Math.abs(114.59155902616465 * Math.atan(1 / curveF))) : 0;
    return {
      v0,
      v1,
      bias: round6(s.Cc),
      bCoef: round6(s.m),
      curve,
      curveF,
      vis: Boolean(s.Za),
      cMask: decodeMask(s.h),
      cGroup: decodeMask(s.v),
      color: intColor(s.R)
    };
  });

  const discs = (st.F || []).map((d) => ({
    pos: [round6(d.a.x), round6(d.a.y)],
    speed: [round6(d.D.x), round6(d.D.y)],
    gravity: [round6(d.oa.x), round6(d.oa.y)],
    radius: round6(d.Z),
    bCoef: round6(d.m),
    invMass: round6(d.aa),
    damping: round6(d.Ca),
    color: intColor(d.R),
    cMask: decodeMask(d.h),
    cGroup: decodeMask(d.v)
  }));

  const ballPhysics = discs.length > 0 ? { ...discs[0] } : null;
  if (ballPhysics) delete ballPhysics.pos;

  const bg = {
    type: st.ld === 1 ? 'grass' : st.ld === 2 ? 'hockey' : 'none',
    width: round6(st.Td),
    height: round6(st.Sd),
    kickOffRadius: round6(st.kd),
    cornerRadius: round6(st.Uc),
    goalLine: round6(st.Fe)
  };
  const bgColor = intColor(st.jd);
  if (bg.type === 'grass' || bgColor !== '718C5A') {
    bg.color = bgColor;
  }

  return {
    name: String(st.w ?? ''),
    width: round6(st.$b),
    height: round6(st.qc),
    maxViewWidth: round6(st.Ye),
    cameraFollow: st.Ge === 1 ? 'player' : 'ball',
    spawnDistance: round6(st.kc),
    kickOffReset: st.pf ? 'full' : 'partial',
    bg,
    canBeStored: Boolean(st.Lf),
    redSpawnPoints: (st.Dd || []).map((p) => [round6(p.x), round6(p.y)]),
    blueSpawnPoints: (st.md || []).map((p) => [round6(p.x), round6(p.y)]),
    playerPhysics: {
      bCoef: round6(st.ge.m),
      invMass: round6(st.ge.aa),
      damping: round6(st.ge.Ca),
      acceleration: round6(st.ge.Ce),
      kickingAcceleration: round6(st.ge.Te),
      kickingDamping: round6(st.ge.Ue),
      kickStrength: round6(st.ge.Re),
      cGroup: decodeMask(st.ge.v),
      gravity: [round6(st.ge.oa.x), round6(st.ge.oa.y)],
      radius: round6(st.ge.Z),
      kickback: round6(st.ge.Se)
    },
    ballPhysics,
    vertexes,
    segments,
    goals: (st.tc || []).map((g) => ({
      p0: [round6(g.W.x), round6(g.W.y)],
      p1: [round6(g.ca.x), round6(g.ca.y)],
      team: g.qe && g.qe.$ === 1 ? 'red' : 'blue'
    })),
    planes: (st.qa || []).map((p) => ({
      normal: [round6(p.wa.x), round6(p.wa.y)],
      dist: round6(p.Ua),
      bCoef: round6(p.m),
      cMask: decodeMask(p.h),
      cGroup: decodeMask(p.v)
    })),
    discs: discs.slice(1),
    joints: (st.pb || []).map((j) => ({
      d0: j.Yd,
      d1: j.Zd,
      length: j.Hb >= j.ec ? round6(j.Hb) : [round6(j.Hb), round6(j.ec)],
      color: intColor(j.R),
      strength: j.ne === Infinity ? 'rigid' : round6(j.ne)
    }))
  };
}

function buildPhysicsObject(st) {
  const discs = (st.F || []).map((d) => ({
    pos: [round6(d.a.x), round6(d.a.y)],
    speed: [round6(d.D.x), round6(d.D.y)],
    gravity: [round6(d.oa.x), round6(d.oa.y)],
    radius: round6(d.Z),
    bCoef: round6(d.m),
    invMass: round6(d.aa),
    damping: round6(d.Ca),
    cMask: normalizedMask(d.h),
    cGroup: normalizedMask(d.v)
  }));

  const ballPhysics = discs.length > 0 ? { ...discs[0] } : null;
  if (ballPhysics) delete ballPhysics.pos;

  // Keep only discs that can actually collide or belong to a collision group.
  const physDiscs = [];
  for (let i = 1; i < (st.F || []).length; i++) {
    const raw = st.F[i];
    if ((raw.h ?? 0) !== 0 || (raw.v ?? 0) !== 0) {
      physDiscs.push(discs[i]);
    }
  }

  // Collision-only segments anchored directly by vertex coordinates (order-independent, preserves vb sign).
  const collSegments = [];
  for (const s of st.U || []) {
    if ((s.h ?? 0) === 0) continue;
    collSegments.push({
      p0: [round6(s.W.a.x), round6(s.W.a.y)],
      p1: [round6(s.ca.a.x), round6(s.ca.a.y)],
      bias: round6(s.Cc),
      bCoef: round6(s.m),
      curveF: Number.isFinite(s.vb) ? round6(s.vb) : null,
      cMask: normalizedMask(s.h),
      cGroup: normalizedMask(s.v)
    });
  }
  collSegments.sort(lexCompare);

  const collVertexes = [];
  for (const v of st.J || []) {
    if ((v.h ?? 0) === 0) continue;
    collVertexes.push({
      x: round6(v.a.x),
      y: round6(v.a.y),
      bCoef: round6(v.m),
      cMask: normalizedMask(v.h),
      cGroup: normalizedMask(v.v)
    });
  }
  collVertexes.sort(lexCompare);

  const collPlanes = [];
  for (const p of st.qa || []) {
    if ((p.h ?? 0) === 0) continue;
    collPlanes.push({
      normal: [round6(p.wa.x), round6(p.wa.y)],
      dist: round6(p.Ua),
      bCoef: round6(p.m),
      cMask: normalizedMask(p.h),
      cGroup: normalizedMask(p.v)
    });
  }
  collPlanes.sort(lexCompare);

  const goals = (st.tc || []).map((g) => ({
    p0: [round6(g.W.x), round6(g.W.y)],
    p1: [round6(g.ca.x), round6(g.ca.y)],
    team: g.qe && g.qe.$ === 1 ? 'red' : 'blue'
  }));
  goals.sort(lexCompare);

  const joints = (st.pb || []).map((j) => ({
    d0: j.Yd,
    d1: j.Zd,
    length: j.Hb >= j.ec ? round6(j.Hb) : [round6(j.Hb), round6(j.ec)],
    strength: j.ne === Infinity ? 'rigid' : round6(j.ne)
  }));

  return {
    width: round6(st.$b),
    height: round6(st.qc),
    spawnDistance: round6(st.kc),
    kickOffReset: Boolean(st.pf),
    redSpawnPoints: (st.Dd || []).map((p) => [round6(p.x), round6(p.y)]),
    blueSpawnPoints: (st.md || []).map((p) => [round6(p.x), round6(p.y)]),
    playerPhysics: {
      bCoef: round6(st.ge.m),
      invMass: round6(st.ge.aa),
      damping: round6(st.ge.Ca),
      acceleration: round6(st.ge.Ce),
      kickingAcceleration: round6(st.ge.Te),
      kickingDamping: round6(st.ge.Ue),
      kickStrength: round6(st.ge.Re),
      cGroup: normalizedMask(st.ge.v),
      gravity: [round6(st.ge.oa.x), round6(st.ge.oa.y)],
      radius: round6(st.ge.Z),
      kickback: round6(st.ge.Se)
    },
    ballPhysics,
    goals,
    planes: collPlanes,
    segments: collSegments,
    vertexes: collVertexes,
    discs: physDiscs,
    joints
  };
}

/** Wersja kształtu odczytu; serwer odrzuca inne. */
export const STADIUM_SUMMARY_VERSION = 1;

/**
 * Odczyt stadionu klienta (`game.S`) do wysłania w `setStats`; null, gdy stadionu nie da się odczytać.
 * Pola liczbowe: liczba albo null. Nazwa do 100 znaków.
 */
// Stadion klienta (game.S) nie zmienia się po wczytaniu (dyski gry to kopie rp()),
// więc odczyt liczymy raz na obiekt stadionu; zwracamy kopię, żeby mecze nie dzieliły obiektu.
const summaryCache = new WeakMap();
export function stadiumSummary(rawSt) {
  if (!rawSt || !rawSt.ge) return null;
  let cached = summaryCache.get(rawSt);
  if (cached === undefined) { cached = stadiumSummaryUncached(rawSt); summaryCache.set(rawSt, cached); }
  return cached === null ? null : cloneData(cached);
}
// Kopia danych odczytu (obiekty, tablice, liczby, napisy, null); rdzeń nie używa structuredClone (ES2022).
function cloneData(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(cloneData);
  const out = {};
  for (const k of Object.keys(v)) out[k] = cloneData(v[k]);
  return out;
}
function stadiumSummaryUncached(rawSt) {
  const hbs = buildHbsObject(rawSt);
  const phys = buildPhysicsObject(rawSt);

  let goalWidth = null;
  if (hbs.goals.length > 0) {
    const g = hbs.goals[0];
    goalWidth = round6(Math.hypot(g.p1[0] - g.p0[0], g.p1[1] - g.p0[1]));
  }
  const bp = hbs.ballPhysics;
  const pp = hbs.playerPhysics;
  return {
    v: STADIUM_SUMMARY_VERSION,
    hbsSha256: sha256Json(hbs),
    physicsSha256: sha256Json(phys),
    name: [...(hbs.name || '')].slice(0, 100).join(''),
    width: hbs.width ?? 0,
    height: hbs.height ?? 0,
    goalWidth,
    goalCount: hbs.goals.length,
    segmentCount: phys.segments.length,
    ballRadius: bp ? bp.radius : null,
    ballBcoef: bp ? bp.bCoef : null,
    ballDamping: bp ? bp.damping : null,
    ballInvMass: bp ? bp.invMass : null,
    playerBcoef: pp.bCoef,
    playerRadius: pp.radius,
    playerAccel: pp.acceleration,
    playerKickingAccel: pp.kickingAcceleration,
    playerKickStrength: pp.kickStrength,
    bgType: hbs.bg.type,
    bgWidth: hbs.bg.width ?? null,
    bgHeight: hbs.bg.height ?? null
  };
}
