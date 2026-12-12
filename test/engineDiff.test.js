// Testy skryptu różnicowego silnika HaxBalla (B-37): scripts/engine-diff.js.
// Fragmenty silników niżej są sztuczne (napisane do testu, nie z klienta HaxBall): „nasz” w stylu ES5
// (function + prototype, jak haxball.js), „nowy” w stylu ES6 (klasy) z innymi nazwami po minifikacji.
//   npm test
'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'engine-diff.js');
const { diffEngineSources, hasDifferences, report } = require(SCRIPT);

const PHYSICS = { ca: 'dysk' };

// Nasz silnik: czytnik, pisarz, baza zdarzeń, trzy zdarzenia, dysk; dopiski jak w HBRA (version, słuchacz).
const OURS = `
function C(a, b) { var c = Object.create(a); for (var d in b) c[d] = b[d]; return c }
function F(a) { this.o = a; this.a = 0 }
F.prototype = {
  B: function () { return this.o.getUint8(this.a++) },
  M: function () { var a = this.o.getInt32(this.a); this.a += 4; return a },
  u: function () { var a = this.o.getFloat64(this.a); this.a += 8; return a }
};
function w(a) { this.o = a; this.a = 0 }
w.prototype = {
  l: function (a) { this.o.setUint8(this.a++, a) },
  O: function (a) { this.o.setInt32(this.a, a); this.a += 4 },
  s: function (a) { this.o.setFloat64(this.a, a); this.a += 8 }
};
function m() {}
m.prototype = { apply: function () { throw 1 }, ua: function () { throw 1 }, va: function () { throw 1 } };
m.Ha = function (a) { m.list.push(a) };
m.list = [];
function Aa() {}
Aa.prototype = C(m.prototype, {
  apply: function (a) { a.go(this.x, this.y) },
  ua: function (a) { a.O(this.x); a.l(this.y) },
  va: function (a, version) { this.x = a.M(); this.y = null == version || 3 <= version ? a.B() : 0 }
});
function Bb() {}
Bb.prototype = C(m.prototype, { apply: function (a) { a.stop(this.z) }, ua: function (a) { a.s(this.z) }, va: function (a) { this.z = a.u() } });
function Cc() {}
Cc.prototype = C(m.prototype, { apply: function (a) { a.start() }, ua: function () {}, va: function () {} });
function ca() { this.Ca = 0.99; this.m = 0.5; this.Z = 10; this.D = null; this.a = null }
ca.prototype = {
  C: function (a) {
    var b = this.D;
    b.x *= this.Ca;
    b.y *= this.Ca;
    var footballStats = this.statsListener;
    null != footballStats && footballStats.onTick(this);
    this.a.x += b.x;
    this.a.y += b.y
  }
};
function kc() { m.Ha(Aa); m.Ha(Bb); m.Ha(Cc) }
`;

// Nowy silnik: to samo w klasach ES6, inne nazwy, inny układ deklaracji. Zmiany w wariantach przez podmianę.
function theirs({ damping = '0.99', yRead = 'Xb', extra = false } = {}) {
  return `'use strict';
(function () {
  class J {
    constructor(a) { this.o = a; this.a = 0 }
    Xb() { return this.o.getUint8(this.a++) }
    Yb() { let a = this.o.getInt32(this.a); this.a += 4; return a }
    Zb() { let a = this.o.getFloat64(this.a); this.a += 8; return a }
  }
  class A {
    constructor(a) { this.o = a; this.a = 0 }
    k(a) { this.o.setUint8(this.a++, a) }
    n(a) { this.o.setInt32(this.a, a); this.a += 4 }
    q(a) { this.o.setFloat64(this.a, a); this.a += 8 }
  }
  class p {
    apply() { throw 1 }
    xa() { throw 1 }
    wa() { throw 1 }
    static Ja(a) { p.list.push(a) }
  }
  class Ya extends p {
    apply(a) { a.go(this.e, this.f) }
    xa(a) { a.n(this.e); a.k(this.f) }
    wa(a) { this.e = a.Yb(); this.f = a.${yRead}() }
  }
  class Zb extends p { apply(a) { a.stop(this.t) } xa(a) { a.q(this.t) } wa(a) { this.t = a.Zb() } }
  class Qq extends p { apply(a) { a.start() } xa() {} wa() {} }
  class Rr extends p { apply(a) { a.ping(this.g) } xa(a) { a.k(this.g) } wa(a) { this.g = a.Xb() } }
  class da {
    constructor() { this.ha = ${damping}; this.fb = 0.5; this.Tc = 10; this.Ea = null; this.ib = null }
    A() { let b = this.Ea; b.x = b.x * this.ha; b.y = b.y * this.ha; this.ib.x += b.x; this.ib.y += b.y }
  }
  function Nc() { p.Ja(Ya), p.Ja(Zb), p.Ja(Qq)${extra ? ', p.Ja(Rr)' : ''} }
})();
`;
}

const diff = (code) => diffEngineSources({ file: 'ours.js', code: OURS }, { file: 'theirs.js', code }, { physics: PHYSICS });

describe('engine-diff: sztuczne fragmenty silnika', () => {
  it('ten sam silnik w innym stylu i z dopiskami HBRA: bez różnic', () => {
    const r = diff(theirs());
    assert.equal(r.ours.registration, 'm.Ha');
    assert.equal(r.theirs.registration, 'p.Ja');
    assert.equal(r.ours.reader, 'F');
    assert.equal(r.theirs.writer, 'A');
    assert.deepEqual(r.events.map((e) => [e.id, e.ours, e.theirs, e.status]), [[0, 'Aa', 'Ya', 'same'], [1, 'Bb', 'Zb', 'same'], [2, 'Cc', 'Qq', 'same']]);
    // pola: int32 i uint8 (gałąź version dla wersji 3), float64; zdarzenie bez pól
    assert.deepEqual(r.events.map((e) => [e.read, e.write]), [['int32>0 uint8>1', 'int32>0 uint8>1'], ['float64>0', 'float64>0'], ['', '']]);
    assert.deepEqual(r.physics[0].functions.map((f) => [f.name, f.status]), [['constructor', 'same'], ['C', 'same']]);
    assert.equal(hasDifferences(r), false);
    assert.match(report(r, false), /takie same 3, zmienione 0/);
  });

  it('inna stała fizyki: para funkcji z listą liczb tylko u nas i tylko w nowym', () => {
    const r = diff(theirs({ damping: '0.98' }));
    const ctor = r.physics[0].functions.find((f) => f.name === 'constructor');
    assert.equal(ctor.status, 'constants');
    assert.deepEqual(ctor.removed, [0.99]);
    assert.deepEqual(ctor.added, [0.98]);
    assert.equal(r.summary.physics.constants, 1);
    assert.equal(hasDifferences(r), true);
  });

  it('inny typ pola zdarzenia i nowa klasa zdarzenia', () => {
    const r = diff(theirs({ yRead: 'Yb', extra: true }));
    assert.equal(r.events[0].status, 'changed');
    assert.match(r.events[0].details[0], /odczyt: \[int32>0 uint8>1\] → \[int32>0 int32>1\]/);
    assert.equal(r.events[3].status, 'added');
    assert.equal(r.events[3].theirs, 'Rr');
    assert.deepEqual([r.summary.events.changed, r.summary.events.added], [1, 1]);
    assert.equal(hasDifferences(r), true);
  });

  it('brak klasy fizyki w naszym pliku jest różnicą', () => {
    const r = diffEngineSources({ file: 'o', code: OURS }, { file: 't', code: theirs() }, { physics: { zz: 'brak' } });
    assert.equal(r.summary.physics.missingClasses, 1);
    assert.equal(hasDifferences(r), true);
  });
});

describe('engine-diff: wiersz poleceń', () => {
  it('nasz haxball.js porównany z sobą: 24 klasy zdarzeń, fizyka bez różnic, kod 0', () => {
    const ours = path.join(ROOT, 'packages', 'replay-core', 'src', 'haxball.js');
    const res = spawnSync(process.execPath, [SCRIPT, ours, '--json'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr);
    const r = JSON.parse(res.stdout);
    assert.equal(r.summary.events.ours, 24);
    assert.equal(r.summary.events.same, 24);
    assert.equal(r.summary.physics.changed + r.summary.physics.constants + r.summary.physics.unmatched + r.summary.physics.missingClasses, 0);
    assert.ok(r.summary.physics.same > 50);
  });

  it('pliki tymczasowe: kod 1 przy różnicy, 2 bez argumentu', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hbra-engine-diff-'));
    try {
      const o = path.join(dir, 'ours.js');
      const t = path.join(dir, 'game-min-test.js');
      fs.writeFileSync(o, OURS);
      fs.writeFileSync(t, theirs({ yRead: 'Yb' }));
      const res = spawnSync(process.execPath, [SCRIPT, t, '--ours=' + o], { cwd: ROOT, encoding: 'utf8' });
      assert.equal(res.status, 1, res.stderr);
      assert.match(res.stdout, /#0 Aa → Ya: changed/);
      const usage = spawnSync(process.execPath, [SCRIPT], { cwd: ROOT, encoding: 'utf8' });
      assert.equal(usage.status, 2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
