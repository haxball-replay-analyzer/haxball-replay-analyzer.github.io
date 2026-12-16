// Czysta geometria torów wyścigowych, hashowanie map i detekcja linii start-meta (MIT).
// Bez DOM i bez modułów Node (ES2022: działa w Node i w Web Workerze).

const DEFAULT_CAR_RADIUS = 15;
const STEP_TOLERANCE = 2;
const ARC_CHORD = 12;
const MAX_ARC_POINTS = 256;
const MIN_CURVE = 10;
const MAX_CURVE = 340;
const CAR_COLLIDE_MASK = 63; // ball(1) | red(2) | blue(4) | redKO(8) | blueKO(16) | wall(32)
const KICKOFF_MASK = 24; // redKO(8) | blueKO(16)

const FLAG_BITS = {
  ball: 1,
  red: 2,
  blue: 4,
  redKO: 8,
  blueKO: 16,
  wall: 32,
  kick: 64,
  score: 128,
  all: 63,
  c0: 268435456,
  c1: 536870912,
  c2: 1073741824,
  c3: -2147483648
};

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

function utf8Bytes(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return new Uint8Array(bytes);
}

/**
 * Pure ES SHA-256 hex digest without Node or WebCrypto dependencies.
 * @param {string|Uint8Array|ArrayBuffer} input
 * @returns {string}
 */
export function sha256Hex(input) {
  const data = input instanceof Uint8Array
    ? input
    : (input instanceof ArrayBuffer ? new Uint8Array(input) : utf8Bytes(String(input)));
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(data);
  buf[data.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ]);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  let out = '';
  for (let i = 0; i < 8; i++) out += h[i].toString(16).padStart(8, '0');
  return out;
}

function toNum(v, fallback = null) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function normVec(x, y) {
  const len = Math.hypot(x, y);
  return len > 1e-9 ? { x: x / len, y: y / len } : null;
}

function flagsToBits(flags, fallbackBits) {
  if (typeof flags === 'number') return flags | 0;
  if (!Array.isArray(flags)) return fallbackBits;
  let bits = 0;
  for (const flag of flags) {
    if (flag in FLAG_BITS) bits |= FLAG_BITS[flag];
  }
  return bits;
}

function bitsToFlags(bits) {
  if ((bits & CAR_COLLIDE_MASK) === CAR_COLLIDE_MASK && (bits & ~CAR_COLLIDE_MASK) === 0) return ['all'];
  const out = [];
  if (bits & 1) out.push('ball');
  if (bits & 2) out.push('red');
  if (bits & 4) out.push('blue');
  if (bits & 8) out.push('redKO');
  if (bits & 16) out.push('blueKO');
  if (bits & 32) out.push('wall');
  if (bits & 64) out.push('kick');
  if (bits & 128) out.push('score');
  if (bits & 268435456) out.push('c0');
  if (bits & 536870912) out.push('c1');
  if (bits & 1073741824) out.push('c2');
  if (bits & -2147483648) out.push('c3');
  return out;
}

function colorFromInt(n) {
  if (n == null || n < 0) return 'transparent';
  return (n >>> 0).toString(16).padStart(6, '0').slice(-6);
}

function normalizeColor(c) {
  if (typeof c === 'number') return colorFromInt(c);
  if (Array.isArray(c) && c.length >= 3) {
    return c.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  }
  if (typeof c === 'string') {
    const s = c.trim().toLowerCase().replace(/^#/, '');
    return s || '000000';
  }
  return '000000';
}

function traitProp(obj, traits, key, fallback) {
  if (obj && obj[key] !== undefined) return obj[key];
  if (obj && typeof obj.trait === 'string' && traits && traits[obj.trait] && traits[obj.trait][key] !== undefined) {
    return traits[obj.trait][key];
  }
  return fallback;
}

// Arc expansion matching HaxBall / mapCheck.js
function arcPoints(a, b, degrees) {
  let from = a;
  let to = b;
  let angle = degrees;
  if (angle < 0) {
    from = b;
    to = a;
    angle = -angle;
  }
  angle %= 360;
  if (angle <= MIN_CURVE || angle >= MAX_CURVE) return [a, b];
  const theta = (angle * Math.PI) / 180;
  const half = { x: (to.x - from.x) / 2, y: (to.y - from.y) / 2 };
  const cot = 1 / Math.tan(theta / 2);
  const center = { x: from.x + half.x - half.y * cot, y: from.y + half.y + half.x * cot };
  const radius = Math.hypot(from.x - center.x, from.y - center.y);
  if (!Number.isFinite(radius) || radius === 0) return [a, b];
  const start = Math.atan2(from.y - center.y, from.x - center.x);
  const count = Math.min(MAX_ARC_POINTS, Math.max(1, Math.ceil((radius * theta) / ARC_CHORD)));
  const points = [];
  for (let i = 0; i <= count; i++) {
    const t = start + (theta * i) / count;
    points.push({ x: center.x + radius * Math.cos(t), y: center.y + radius * Math.sin(t) });
  }
  points[0] = from;
  points[count] = to;
  return points;
}

/**
 * Normalizes a HaxBall `room.S` stadium instance or parsed `.hbs` object into a common structure.
 * @param {object} stadium
 * @returns {object|null}
 */
export function extractStadiumData(stadium) {
  if (!stadium || typeof stadium !== 'object') return null;

  const isInternal = Array.isArray(stadium.U) && Array.isArray(stadium.J) && stadium.ge != null;
  let name;
  let cameraFollow;
  let goalsCount;
  let redSpawns;
  let blueSpawns;
  let playerPhysics;
  const segments = [];

  if (isInternal) {
    name = typeof stadium.w === 'string' ? stadium.w : null;
    cameraFollow = stadium.Ge === 1 ? 'player' : 'ball';
    goalsCount = Array.isArray(stadium.tc) ? stadium.tc.length : 0;
    redSpawns = (stadium.Dd || []).map((p) => ({ x: p.x, y: p.y }));
    blueSpawns = (stadium.md || []).map((p) => ({ x: p.x, y: p.y }));
    const ge = stadium.ge;
    const cGroupBits = ge.v | 0;
    playerPhysics = {
      bCoef: toNum(ge.m, 0.5),
      invMass: toNum(ge.aa, 0.5),
      damping: toNum(ge.Ca, 0.96),
      acceleration: toNum(ge.Ce, 0.1),
      kickingAcceleration: toNum(ge.Te, 0.07),
      kickingDamping: toNum(ge.Ue, 0.96),
      kickStrength: toNum(ge.Re, 5),
      cGroupBits,
      cGroup: bitsToFlags(cGroupBits).sort(),
      gravity: [toNum(ge.oa && ge.oa.x, 0), toNum(ge.oa && ge.oa.y, 0)],
      radius: toNum(ge.Z, DEFAULT_CAR_RADIUS),
      kickback: toNum(ge.Se, 0)
    };
    const carGroupBits = 6 | cGroupBits;
    for (const s of stadium.U) {
      if (!s || !s.W || !s.W.a || !s.ca || !s.ca.a) continue;
      const cMaskBits = s.h | 0;
      const segGroupBits = s.v | 0;
      const curve = Number.isFinite(s.vb)
        ? (s.vb === 0 ? 180 : (2 * Math.atan2(1, s.vb) * 180) / Math.PI)
        : 0;
      const stopsCars = (cMaskBits & carGroupBits) !== 0 && (segGroupBits & CAR_COLLIDE_MASK) !== 0;
      const kickoffOnly = segGroupBits !== 0 && (segGroupBits & ~KICKOFF_MASK) === 0;
      const nonCarColliding = (cMaskBits & carGroupBits) === 0;
      segments.push({
        ax: s.W.a.x,
        ay: s.W.a.y,
        bx: s.ca.a.x,
        by: s.ca.a.y,
        curve,
        vis: s.Za !== false,
        color: colorFromInt(s.R),
        cMaskBits,
        cGroupBits: segGroupBits,
        stopsCars,
        kickoffOnly,
        nonCarColliding
      });
    }
  } else {
    name = typeof stadium.name === 'string' ? stadium.name : null;
    cameraFollow = stadium.cameraFollow === 'player' ? 'player' : 'ball';
    goalsCount = Array.isArray(stadium.goals) ? stadium.goals.length : 0;
    const parseSpawnList = (list) =>
      Array.isArray(list)
        ? list
          .filter((p) => Array.isArray(p) && p.length >= 2 && toNum(p[0]) !== null && toNum(p[1]) !== null)
          .map((p) => ({ x: toNum(p[0]), y: toNum(p[1]) }))
        : [];
    redSpawns = parseSpawnList(stadium.redSpawnPoints);
    blueSpawns = parseSpawnList(stadium.blueSpawnPoints);
    const pp = stadium.playerPhysics || {};
    const cGroupBits = flagsToBits(pp.cGroup, 0);
    const grav = Array.isArray(pp.gravity) ? pp.gravity : [0, 0];
    playerPhysics = {
      bCoef: toNum(pp.bCoef, 0.5),
      invMass: toNum(pp.invMass, 0.5),
      damping: toNum(pp.damping, 0.96),
      acceleration: toNum(pp.acceleration, 0.1),
      kickingAcceleration: toNum(pp.kickingAcceleration, 0.07),
      kickingDamping: toNum(pp.kickingDamping, 0.96),
      kickStrength: toNum(pp.kickStrength, 5),
      cGroupBits,
      cGroup: bitsToFlags(cGroupBits).sort(),
      gravity: [toNum(grav[0], 0), toNum(grav[1], 0)],
      radius: toNum(pp.radius, DEFAULT_CAR_RADIUS),
      kickback: toNum(pp.kickback, 0)
    };
    const carGroupBits = 6 | cGroupBits;
    const traits = stadium.traits || {};
    const vertexes = Array.isArray(stadium.vertexes) ? stadium.vertexes : [];
    for (const s of Array.isArray(stadium.segments) ? stadium.segments : []) {
      if (!s) continue;
      const a = vertexes[s.v0];
      const b = vertexes[s.v1];
      const ax = a ? toNum(a.x) : null;
      const ay = a ? toNum(a.y) : null;
      const bx = b ? toNum(b.x) : null;
      const by = b ? toNum(b.y) : null;
      if (ax === null || ay === null || bx === null || by === null) continue;
      const cMaskBits = flagsToBits(traitProp(s, traits, 'cMask', ['all']), CAR_COLLIDE_MASK);
      const segGroupBits = flagsToBits(traitProp(s, traits, 'cGroup', ['wall']), 32);
      const curveF = toNum(traitProp(s, traits, 'curveF', null));
      const curve = curveF !== null
        ? (curveF === 0 ? 180 : (2 * Math.atan2(1, curveF) * 180) / Math.PI)
        : toNum(traitProp(s, traits, 'curve', 0), 0);
      const vis = traitProp(s, traits, 'vis', true) !== false;
      const color = normalizeColor(traitProp(s, traits, 'color', '000000'));
      const stopsCars = (cMaskBits & carGroupBits) !== 0 && (segGroupBits & CAR_COLLIDE_MASK) !== 0;
      const kickoffOnly = segGroupBits !== 0 && (segGroupBits & ~KICKOFF_MASK) === 0;
      const nonCarColliding = (cMaskBits & carGroupBits) === 0;
      segments.push({
        ax,
        ay,
        bx,
        by,
        curve,
        vis,
        color,
        cMaskBits,
        cGroupBits: segGroupBits,
        stopsCars,
        kickoffOnly,
        nonCarColliding
      });
    }
  }

  const permanentWalls = [];
  for (const s of segments) {
    if (!s.stopsCars || s.kickoffOnly) continue;
    const pts = arcPoints({ x: s.ax, y: s.ay }, { x: s.bx, y: s.by }, s.curve);
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1];
      const q = pts[i];
      if (Math.hypot(q.x - p.x, q.y - p.y) > 1e-6) {
        permanentWalls.push({ ax: p.x, ay: p.y, bx: q.x, by: q.y });
      }
    }
  }

  return {
    name,
    cameraFollow,
    goalsCount,
    redSpawns,
    blueSpawns,
    playerPhysics,
    segments,
    permanentWalls
  };
}

/**
 * SHA-256 hash of permanent car-stopping walls (ignores redKO/blueKO barriers, camera size, visuals).
 * A map without such walls has no track geometry: the hash is '' (not sha256("[]")), so all wall-less maps
 * (training maps, pitches bounded by planes) do not share one "track" key and never match a catalog entry.
 * @param {object} stadium `room.S`, `.hbs` object, or `extractStadiumData` result
 * @returns {string} hex digest, or '' without stadium or without car-stopping walls
 */
export function hashTrackGeometry(stadium) {
  const data = stadium && Array.isArray(stadium.permanentWalls) ? stadium : extractStadiumData(stadium);
  if (!data || data.permanentWalls.length === 0) return '';
  const round = (v) => Math.round(v * 10) / 10;
  const pieces = data.permanentWalls.map((w) => {
    let ax = round(w.ax);
    let ay = round(w.ay);
    let bx = round(w.bx);
    let by = round(w.by);
    if (ax > bx || (ax === bx && ay > by)) {
      [ax, bx] = [bx, ax];
      [ay, by] = [by, ay];
    }
    return [ax, ay, bx, by];
  });
  pieces.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
  return sha256Hex(JSON.stringify(pieces));
}

/**
 * SHA-256 hash of the `playerPhysics` properties that decide how the car drives: laps of one track with different
 * hashes are not comparable (B-41). `cGroup` is left out: two maps of Oschersleben differ only in it and the cars drive
 * the same; which walls stop the car is part of `hashTrackGeometry`.
 * @param {object} stadium
 * @returns {string}
 */
export function hashPlayerPhysics(stadium) {
  const data = stadium && stadium.playerPhysics ? stadium : extractStadiumData(stadium);
  if (!data) return '';
  const pp = data.playerPhysics;
  const r6 = (v) => Math.round((v || 0) * 1e6) / 1e6;
  const canonical = {
    acceleration: r6(pp.acceleration),
    bCoef: r6(pp.bCoef),
    damping: r6(pp.damping),
    gravity: [r6(pp.gravity && pp.gravity[0]), r6(pp.gravity && pp.gravity[1])],
    invMass: r6(pp.invMass),
    kickStrength: r6(pp.kickStrength),
    kickback: r6(pp.kickback),
    kickingAcceleration: r6(pp.kickingAcceleration),
    kickingDamping: r6(pp.kickingDamping),
    radius: r6(pp.radius)
  };
  return sha256Hex(JSON.stringify(canonical));
}

const sameStep = (a, b) => Math.abs(a.x - b.x) <= STEP_TOLERANCE && Math.abs(a.y - b.y) <= STEP_TOLERANCE;

/**
 * Detects a regular 2-column starting grid at the beginning of a spawn list (mapGrid.js).
 * @param {{ x: number, y: number }[]} points
 * @returns {{ size: number, step: { x: number, y: number }, p1: { x: number, y: number }, p2: { x: number, y: number } } | null}
 */
export function regularGrid(points) {
  if (!Array.isArray(points) || points.length < 4) return null;
  for (let size = points.length; size >= 4; size--) {
    const step = { x: points[2].x - points[0].x, y: points[2].y - points[0].y };
    let regular = step.x !== 0 || step.y !== 0;
    for (let i = 2; i < size && regular; i++) {
      regular = sameStep({ x: points[i].x - points[i - 2].x, y: points[i].y - points[i - 2].y }, step);
    }
    if (regular) return { size, step, p1: points[0], p2: points[1] };
  }
  return null;
}

/**
 * Detects a clean closed lap in a sampled trajectory (track.mjs).
 * @param {({ x: number, y: number } | null)[]} points
 * @param {number} from
 * @param {{ closeDist?: number, minSamples?: number, maxSamples?: number }} [opts]
 * @returns {{ from: number, to: number } | null}
 */
export function findLap(points, from, { closeDist = 40, minSamples = 50, maxSamples = Infinity } = {}) {
  const p0 = points[from];
  const p1 = points[from + 1];
  if (!p0 || !p1) return null;
  const dir0 = normVec(p1.x - p0.x, p1.y - p0.y);
  if (!dir0) return null;
  let wentAway = false;
  const last = Math.min(points.length - 2, from + maxSamples);
  for (let k = from + 1; k <= last; k++) {
    const p = points[k];
    if (!p) return null;
    const d = Math.hypot(p.x - p0.x, p.y - p0.y);
    if (d > closeDist * 4) wentAway = true;
    if (!wentAway || k - from < minSamples || d >= closeDist) continue;
    let best = k;
    let bestD = d;
    while (best + 1 <= last && points[best + 1]) {
      const nd = Math.hypot(points[best + 1].x - p0.x, points[best + 1].y - p0.y);
      if (nd < bestD) {
        best++;
        bestD = nd;
      } else {
        break;
      }
    }
    const q = points[best + 1];
    if (!q) return null;
    const dir = normVec(q.x - points[best].x, q.y - points[best].y);
    if (dir && dir.x * dir0.x + dir.y * dir0.y > 0.7) return { from, to: best };
  }
  return null;
}

/**
 * Resamples a closed polyline to uniform arc-length spacing (track.mjs).
 */
export function resampleClosed(points, spacing = 10) {
  const pts = points.filter(Boolean);
  const n = pts.length;
  if (n < 3) throw new Error('track line needs at least 3 points');
  const cum = [0];
  for (let i = 1; i <= n; i++) {
    const a = pts[i - 1];
    const b = pts[i % n];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = cum[n];
  if (total <= 1e-6) throw new Error('track line has zero length');
  const count = Math.max(3, Math.round(total / spacing));
  const out = [];
  let seg = 0;
  for (let k = 0; k < count; k++) {
    const s = (k * total) / count;
    while (seg + 1 < n && cum[seg + 1] < s) seg++;
    const a = pts[seg];
    const b = pts[(seg + 1) % n];
    const len = cum[seg + 1] - cum[seg];
    const t = len > 0 ? (s - cum[seg]) / len : 0;
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

/**
 * Smooths a closed polyline with a +/- radius moving average (track.mjs).
 */
export function smoothClosed(points, radius = 2) {
  const n = points.length;
  const c = 2 * radius + 1;
  return points.map((_, i) => {
    let x = 0;
    let y = 0;
    for (let j = -radius; j <= radius; j++) {
      const p = points[(i + j + n) % n];
      x += p.x;
      y += p.y;
    }
    return { x: x / c, y: y / c };
  });
}

/**
 * Closed track centerline with tangent-aware projection for figure-8 intersections.
 */
export class TrackLine {
  constructor(points) {
    this.points = points;
    const n = points.length;
    this.cum = new Float64Array(n + 1);
    this.tangents = new Array(n);
    for (let i = 0; i < n; i++) {
      const a = points[i];
      const b = points[(i + 1) % n];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      this.cum[i + 1] = this.cum[i] + len;
      this.tangents[i] = len > 1e-9 ? { x: dx / len, y: dy / len } : { x: 1, y: 0 };
    }
    this.length = this.cum[n];
  }

  tangentAtSegment(i) {
    return this.tangents[(i + this.points.length) % this.points.length];
  }

  tangentAt(s) {
    return this.tangentAtSegment(this.segmentAt(s));
  }

  projectOnSegment(i, x, y) {
    const n = this.points.length;
    const a = this.points[i];
    const b = this.points[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((x - a.x) * dx + (y - a.y) * dy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = a.x + dx * t;
    const py = a.y + dy * t;
    return {
      s: this.cum[i] + t * (this.cum[i + 1] - this.cum[i]),
      dist2: (x - px) * (x - px) + (y - py) * (y - py)
    };
  }

  segmentAt(s) {
    s = this.wrap(s);
    let lo = 0;
    let hi = this.points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.cum[mid] <= s) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  wrap(s) {
    const L = this.length;
    if (L <= 0) return 0;
    return ((s % L) + L) % L;
  }

  diff(a, b) {
    const L = this.length;
    let d = this.wrap(a - b);
    if (d > L / 2) d -= L;
    return d;
  }

  pointAt(s) {
    const i = this.segmentAt(s);
    const n = this.points.length;
    const a = this.points[i];
    const b = this.points[(i + 1) % n];
    const len = this.cum[i + 1] - this.cum[i];
    const t = len > 0 ? (this.wrap(s) - this.cum[i]) / len : 0;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  /**
   * Projects (x, y) onto the track centerline, optionally filtering by velocity direction (vx, vy)
   * so intersecting figure-8 branches do not confuse the projection.
   */
  project(x, y, hintS = null, window = 200, maxLocalDist = 80, vx = null, vy = null) {
    const n = this.points.length;
    const velDir = vx != null && vy != null && Math.hypot(vx, vy) > 0.3 ? normVec(vx, vy) : null;

    const searchWindow = (alignDir) => {
      const i0 = this.segmentAt(hintS - window);
      const steps = Math.min(n, Math.ceil((2 * window) / (this.length / n)) + 2);
      let best = null;
      for (let k = 0; k < steps; k++) {
        const idx = (i0 + k) % n;
        if (alignDir) {
          const tan = this.tangents[idx];
          if (tan.x * alignDir.x + tan.y * alignDir.y < 0.2) continue;
        }
        const r = this.projectOnSegment(idx, x, y);
        if (!best || r.dist2 < best.dist2) best = r;
      }
      return best;
    };

    const searchGlobal = (alignDir) => {
      let best = null;
      for (let i = 0; i < n; i++) {
        if (alignDir) {
          const tan = this.tangents[i];
          if (tan.x * alignDir.x + tan.y * alignDir.y < 0.2) continue;
        }
        const r = this.projectOnSegment(i, x, y);
        if (!best || r.dist2 < best.dist2) best = r;
      }
      return best;
    };

    if (hintS != null) {
      let best = velDir ? searchWindow(velDir) : null;
      if (best && Math.sqrt(best.dist2) <= maxLocalDist) return { s: best.s, dist: Math.sqrt(best.dist2) };
      if (!velDir) {
        best = searchWindow(null);
        if (best && Math.sqrt(best.dist2) <= maxLocalDist) return { s: best.s, dist: Math.sqrt(best.dist2) };
      }
    }

    if (velDir) {
      const bestAligned = searchGlobal(velDir);
      if (bestAligned) return { s: bestAligned.s, dist: Math.sqrt(bestAligned.dist2) };
    }

    if (hintS != null && velDir) {
      const bestWinFallback = searchWindow(null);
      if (bestWinFallback && Math.sqrt(bestWinFallback.dist2) <= maxLocalDist) {
        return { s: bestWinFallback.s, dist: Math.sqrt(bestWinFallback.dist2) };
      }
    }

    const bestGlobal = searchGlobal(null);
    return { s: bestGlobal.s, dist: Math.sqrt(bestGlobal.dist2) };
  }

  /**
   * Returns a new TrackLine shifted so that arc length `s0` becomes `s = 0`.
   * @param {number} s0
   * @returns {TrackLine}
   */
  rotateStart(s0) {
    const s = this.wrap(s0);
    if (s <= 1e-6 || s >= this.length - 1e-6) return this;
    const idx = this.segmentAt(s);
    const p0 = this.pointAt(s);
    const rotated = [p0];
    const n = this.points.length;
    for (let k = 1; k <= n; k++) {
      const pt = this.points[(idx + k) % n];
      const prev = rotated[rotated.length - 1];
      if (Math.hypot(pt.x - prev.x, pt.y - prev.y) > 1e-4) rotated.push(pt);
    }
    const first = rotated[0];
    const last = rotated[rotated.length - 1];
    if (rotated.length > 3 && Math.hypot(first.x - last.x, first.y - last.y) <= 1e-4) rotated.pop();
    return new TrackLine(rotated);
  }
}

function directionVector(dir) {
  if (Array.isArray(dir) && dir.length >= 2) {
    return normVec(Number(dir[0]), Number(dir[1]));
  }
  if (dir === 'right') return { x: 1, y: 0 };
  if (dir === 'left') return { x: -1, y: 0 };
  if (dir === 'down') return { x: 0, y: 1 };
  if (dir === 'up') return { x: 0, y: -1 };
  return null;
}

function segmentIntersection(ax, ay, bx, by, cx, cy, dx, dy, eps = 1e-9) {
  const rX = bx - ax;
  const rY = by - ay;
  const sX = dx - cx;
  const sY = dy - cy;
  const den = rX * sY - rY * sX;
  if (Math.abs(den) < 1e-12) return null;
  const qpx = cx - ax;
  const qpy = cy - ay;
  const t = (qpx * sY - qpy * sX) / den;
  const u = (qpx * rY - qpy * rX) / den;
  if (t >= -eps && t <= 1 + eps && u >= -eps && u <= 1 + eps) {
    const tc = Math.max(0, Math.min(1, t));
    return { t: tc, u: Math.max(0, Math.min(1, u)), x: ax + tc * rX, y: ay + tc * rY };
  }
  return null;
}

function rayWallHit(ox, oy, dx, dy, walls, minDist = 5, maxDist = 450) {
  let best = null;
  const rx = ox + dx * maxDist;
  const ry = oy + dy * maxDist;
  for (const w of walls) {
    const hit = segmentIntersection(ox, oy, rx, ry, w.ax, w.ay, w.bx, w.by, 1e-6);
    if (!hit) continue;
    const dist = hit.t * maxDist;
    if (dist >= minDist && (best === null || dist < best.dist)) {
      best = { dist, x: hit.x, y: hit.y };
    }
  }
  return best;
}

function clipLineToWalls(mid, axisDir, walls, defaultHalfSpan) {
  const posHit = rayWallHit(mid.x, mid.y, axisDir.x, axisDir.y, walls, 5, Math.max(450, defaultHalfSpan * 2.5));
  const negHit = rayWallHit(mid.x, mid.y, -axisDir.x, -axisDir.y, walls, 5, Math.max(450, defaultHalfSpan * 2.5));
  const posDist = posHit ? posHit.dist : defaultHalfSpan;
  const negDist = negHit ? negHit.dist : defaultHalfSpan;
  return {
    p0: [mid.x - axisDir.x * negDist, mid.y - axisDir.y * negDist],
    p1: [mid.x + axisDir.x * posDist, mid.y + axisDir.y * posDist],
    hitBothWalls: Boolean(posHit && negHit),
    span: posDist + negDist
  };
}

function clusterFinishSegments(segments) {
  const raw = [];
  for (const s of segments) {
    if (!s.vis || Math.abs(s.curve) > 10) continue;
    if (!s.kickoffOnly && !s.nonCarColliding) continue;
    const dx = s.bx - s.ax;
    const dy = s.by - s.ay;
    const len = Math.hypot(dx, dy);
    if (len < 45 || len > 450) continue;
    const dir = normVec(dx, dy);
    if (!dir) continue;
    raw.push({
      ax: s.ax,
      ay: s.ay,
      bx: s.bx,
      by: s.by,
      mx: (s.ax + s.bx) / 2,
      my: (s.ay + s.by) / 2,
      dir,
      len,
      kickoffOnly: s.kickoffOnly,
      isFinishColor: s.color === 'ffffff' || s.color === 'be0029' || s.color === 'ff0000'
    });
  }

  const used = new Uint8Array(raw.length);
  const clusters = [];
  for (let i = 0; i < raw.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const base = raw[i];
    const group = [base];
    for (let j = i + 1; j < raw.length; j++) {
      if (used[j]) continue;
      const cand = raw[j];
      const dot = Math.abs(base.dir.x * cand.dir.x + base.dir.y * cand.dir.y);
      if (dot < 0.95) continue;
      if (Math.max(base.len, cand.len) / Math.min(base.len, cand.len) > 1.6) continue;
      const vx = cand.mx - base.mx;
      const vy = cand.my - base.my;
      const alongSeg = Math.abs(vx * base.dir.x + vy * base.dir.y);
      const perpSeg = Math.abs(vx * -base.dir.y + vy * base.dir.x);
      if (alongSeg <= 25 && perpSeg <= 20) {
        used[j] = 1;
        group.push(cand);
      }
    }
    let mx = 0;
    let my = 0;
    let dirX = 0;
    let dirY = 0;
    let len = 0;
    let hasKickoff = false;
    let hasFinishColor = false;
    for (const g of group) {
      mx += g.mx;
      my += g.my;
      const sign = g.dir.x * base.dir.x + g.dir.y * base.dir.y >= 0 ? 1 : -1;
      dirX += g.dir.x * sign;
      dirY += g.dir.y * sign;
      len += g.len;
      if (g.kickoffOnly) hasKickoff = true;
      if (g.isFinishColor) hasFinishColor = true;
    }
    const dir = normVec(dirX, dirY) || base.dir;
    const avgLen = len / group.length;
    const center = { x: mx / group.length, y: my / group.length };
    clusters.push({
      mx: center.x,
      my: center.y,
      ax: center.x - dir.x * (avgLen / 2),
      ay: center.y - dir.y * (avgLen / 2),
      bx: center.x + dir.x * (avgLen / 2),
      by: center.y + dir.y * (avgLen / 2),
      dir,
      len: avgLen,
      count: group.length,
      hasKickoff,
      hasFinishColor
    });
  }
  return clusters;
}

function lookupKnownTrack(knownTracks, geometryHash) {
  if (!knownTracks || !geometryHash) return null;
  if (knownTracks instanceof Map) return knownTracks.get(geometryHash) || null;
  if (Array.isArray(knownTracks)) {
    return knownTracks.find((t) => t && t.geometryHash === geometryHash) || null;
  }
  if (typeof knownTracks === 'object') return knownTracks[geometryHash] || null;
  return null;
}

function catalogFinishLine(entry) {
  const dirVec = directionVector(entry.direction) || { x: 1, y: 0 };
  let p0;
  let p1;
  const sl = entry.startLine || entry;
  if (Array.isArray(sl.p0) && Array.isArray(sl.p1)) {
    p0 = [Number(sl.p0[0]), Number(sl.p0[1])];
    p1 = [Number(sl.p1[0]), Number(sl.p1[1])];
  } else if (sl.x1 != null && sl.x2 != null && sl.y1 != null && sl.y2 != null) {
    const x1 = Number(sl.x1);
    const x2 = Number(sl.x2);
    const y1 = Number(sl.y1);
    const y2 = Number(sl.y2);
    if (Math.abs(dirVec.x) >= Math.abs(dirVec.y)) {
      // Strefa mety (x1..x2): wybieramy krawędź wejściową zgodnie z kierunkiem jazdy.
      const xe = dirVec.x >= 0 ? Math.min(x1, x2) : Math.max(x1, x2);
      p0 = [xe, y1];
      p1 = [xe, y2];
    } else {
      const ye = dirVec.y >= 0 ? Math.min(y1, y2) : Math.max(y1, y2);
      p0 = [x1, ye];
      p1 = [x2, ye];
    }
  } else {
    return null;
  }
  const checkpoints = entry.checkpoint1 && entry.checkpoint2
    ? [entry.checkpoint1, entry.checkpoint2]
    : null;
  return {
    source: 'catalog',
    p0,
    p1,
    direction: [dirVec.x, dirVec.y],
    knownTrackId: entry.id != null ? entry.id : null,
    name: entry.name || null,
    checkpoints
  };
}

/**
 * Cascade of start-finish line detection:
 * 1) `knownTracks` catalog match by `geometryHash`
 * 2) `.hbs` / starting-grid heuristic (kickoff or non-colliding finish stripe segments)
 * 3) `TrackLine` perpendicular cross-section fallback
 *
 * @param {object} stadium `room.S`, `.hbs`, or `extractStadiumData` output
 * @param {TrackLine | null} trackLine
 * @param {{ knownTracks?: Map | Array | object, geometryHash?: string, startPoint?: {x: number, y: number}, moveDir?: {x: number, y: number} }} [options]
 * @returns {{ source: 'catalog'|'hbs-heuristic'|'trackline', p0: number[], p1: number[], direction: number[], knownTrackId: string|number|null, name?: string|null, checkpoints?: object[]|null } | null}
 */
export function detectFinishLine(stadium, trackLine = null, options = {}) {
  const data = stadium && Array.isArray(stadium.permanentWalls) ? stadium : extractStadiumData(stadium);
  const geometryHash = options.geometryHash || (data ? hashTrackGeometry(data) : '');

  // Level 1: Known tracks catalog
  const entry = lookupKnownTrack(options.knownTracks, geometryHash);
  if (entry) {
    const cat = catalogFinishLine(entry);
    if (cat) return cat;
  }

  // Level 2: .hbs + grid / TrackLine heuristic
  if (data) {
    const clusters = clusterFinishSegments(data.segments);
    const spawns = data.redSpawns.length >= data.blueSpawns.length ? data.redSpawns : data.blueSpawns;
    const grid = regularGrid(spawns);
    const p1 = grid ? grid.p1 : (spawns[0] || options.startPoint || null);
    let driveDir = null;
    if (grid) {
      driveDir = normVec(-grid.step.x, -grid.step.y);
      if (options.moveDir) {
        const md = normVec(options.moveDir.x, options.moveDir.y);
        if (md && driveDir && md.x * driveDir.x + md.y * driveDir.y < -0.5) driveDir = md;
      }
    } else if (options.moveDir) {
      driveDir = normVec(options.moveDir.x, options.moveDir.y);
    }

    let bestCluster = null;
    let bestScore = -Infinity;
    let bestDir = driveDir;

    const tryAheadOfStart = () => {
      if (!p1 || !driveDir || clusters.length === 0) return;
      for (const c of clusters) {
        const vx = c.mx - p1.x;
        const vy = c.my - p1.y;
        const along = vx * driveDir.x + vy * driveDir.y;
        const across = Math.abs(vx * -driveDir.y + vy * driveDir.x);
        const perpAlignment = Math.abs(c.dir.x * driveDir.x + c.dir.y * driveDir.y);
        if (along < 5 || along > 450 || perpAlignment > 0.35 || across > Math.max(180, Math.min(c.len, 300))) continue;
        const clipped = clipLineToWalls({ x: c.mx, y: c.my }, c.dir, data.permanentWalls, c.len / 2);
        let score = 200 - along * 0.25 - across * 0.2;
        if (c.hasKickoff) score += 80;
        if (c.count >= 2) score += 60;
        if (c.hasFinishColor) score += 30;
        if (clipped.hitBothWalls) score += 40;
        if (score > bestScore) {
          bestScore = score;
          bestCluster = { cluster: c, clipped };
          bestDir = driveDir;
        }
      }
    };

    const tryTrackLineIntersect = () => {
      if (!trackLine || clusters.length === 0) return;
      const n = trackLine.points.length;
      for (const c of clusters) {
        for (let i = 0; i < n; i++) {
          const a = trackLine.points[i];
          const b = trackLine.points[(i + 1) % n];
          const hit = segmentIntersection(c.ax, c.ay, c.bx, c.by, a.x, a.y, b.x, b.y, 1e-4);
          if (!hit) continue;
          const tan = trackLine.tangentAtSegment(i);
          if (Math.abs(c.dir.x * tan.x + c.dir.y * tan.y) > 0.35) continue;
          const clipped = clipLineToWalls({ x: c.mx, y: c.my }, c.dir, data.permanentWalls, c.len / 2);
          let score = 100;
          if (c.hasKickoff) score += 120;
          if (c.count >= 2) score += 80;
          if (c.hasFinishColor) score += 40;
          if (clipped.hitBothWalls) score += 50;
          score += Math.min(40, c.len * 0.2);
          if (score > bestScore) {
            bestScore = score;
            bestCluster = { cluster: c, clipped };
            bestDir = tan;
          }
          break;
        }
      }
    };

    // Bez regularnego gridu ruch z miejsca startu bywa zjazdem ze strefy rozgrzewki, więc najpierw sprawdzamy TrackLine.
    if (!grid && trackLine) {
      tryTrackLineIntersect();
      if (!bestCluster) tryAheadOfStart();
    } else {
      tryAheadOfStart();
      if (!bestCluster) tryTrackLineIntersect();
    }

    if (bestCluster && bestDir) {
      const { cluster, clipped } = bestCluster;
      const p0Out = clipped.hitBothWalls ? clipped.p0 : [cluster.ax, cluster.ay];
      const p1Out = clipped.hitBothWalls ? clipped.p1 : [cluster.bx, cluster.by];
      return {
        source: 'hbs-heuristic',
        p0: [Math.round(p0Out[0] * 100) / 100, Math.round(p0Out[1] * 100) / 100],
        p1: [Math.round(p1Out[0] * 100) / 100, Math.round(p1Out[1] * 100) / 100],
        direction: [bestDir.x, bestDir.y],
        knownTrackId: null
      };
    }
  }

  // Level 3: TrackLine perpendicular fallback
  if (trackLine) {
    let s0 = 0;
    if (options.startPoint) {
      s0 = trackLine.project(options.startPoint.x, options.startPoint.y).s;
    }
    const origin = trackLine.pointAt(s0);
    const tan = trackLine.tangentAt(s0);
    const perp = { x: -tan.y, y: tan.x };
    const walls = data ? data.permanentWalls : [];
    const clipped = clipLineToWalls(origin, perp, walls, 120);
    return {
      source: 'trackline',
      p0: [Math.round(clipped.p0[0] * 100) / 100, Math.round(clipped.p0[1] * 100) / 100],
      p1: [Math.round(clipped.p1[0] * 100) / 100, Math.round(clipped.p1[1] * 100) / 100],
      direction: [tan.x, tan.y],
      knownTrackId: null
    };
  }

  return null;
}

/**
 * Checks whether movement segment `(ax, ay) -> (bx, by)` crosses `finishLine` with sub-tick fraction `t`.
 * Extends segment ends slightly by `endMargin` so cars hugging a wall are not missed.
 * @returns {{ t: number, forward: boolean, x: number, y: number } | null}
 */
export function crossesFinishLine(ax, ay, bx, by, finishLine, endMargin = 8) {
  if (!finishLine || !finishLine.p0 || !finishLine.p1 || !finishLine.direction) return null;
  const x0 = finishLine.p0[0];
  const y0 = finishLine.p0[1];
  const x1 = finishLine.p1[0];
  const y1 = finishLine.p1[1];
  const ldx = x1 - x0;
  const ldy = y1 - y0;
  const lineLen = Math.hypot(ldx, ldy);
  if (lineLen < 1e-6) return null;
  const ux = (ldx / lineLen) * endMargin;
  const uy = (ldy / lineLen) * endMargin;
  const hit = segmentIntersection(ax, ay, bx, by, x0 - ux, y0 - uy, x1 + ux, y1 + uy, 1e-6);
  if (!hit) return null;
  const dot = (bx - ax) * finishLine.direction[0] + (by - ay) * finishLine.direction[1];
  return {
    t: hit.t,
    forward: dot > 0,
    x: hit.x,
    y: hit.y
  };
}
