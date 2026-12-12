// xG (B-21): cechy strzału, etykiety, sumy meczu i wynik analizy na publicznych próbkach.
//   npm test
'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let core;
const loadCore = async () => (core ??= await import('@hbra/replay-core'));
const FIXTURES = path.join(__dirname, 'fixtures');
const GOAL = { x0: 100, y0: -50, x1: 100, y1: 50 };
const BALL = { x: 0, y: 0, vx: 5, vy: 0 };
const TO = { x: 100, y: 0 };

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

describe('xG (B-21)', () => {
  it('shotFeatures: geometria strzału na pustą bramkę', async () => {
    const { shotFeatures } = await loadCore();
    const f = shotFeatures(BALL, TO, GOAL, 1, 10, [], 2.4);
    close(f.dist, 100);
    close(f.angle, 2 * Math.atan(0.5));
    close(f.speed, 5);
    close(f.flight, 20); // bez tłumienia: 100 px / 5 px na tick
    close(f.offset, 0);
    close(f.goalWidth, 100);
    assert.equal(f.blockers, 0);
    assert.equal(f.goalSide, 0);
    // tłumienie 0,99: droga po n tickach = v (1 - 0,99^n) / 0,01
    const g = shotFeatures(BALL, TO, GOAL, 0.99, 10, [], 2.4);
    close(5 * (1 - Math.pow(0.99, g.flight)) / 0.01, 100, 1e-6);
    // strzał przy słupku
    close(shotFeatures(BALL, { x: 100, y: 45 }, GOAL, 1, 10, [], 2.4).offset, 0.9);
  });

  it('shotFeatures: rywal na drodze piłki i bramkarz', async () => {
    const { shotFeatures } = await loadCore();
    // rywal na torze w połowie drogi: zapas ujemny, blokuje
    const onPath = shotFeatures(BALL, TO, GOAL, 1, 10, [{ x: 50, y: 0, r: 15 }], 2.4);
    assert.equal(onPath.blockers, 1);
    close(onPath.pathGap, -25);
    close(onPath.reach, -25 - 2.4 * 10);
    close(onPath.pressure, 50 - 25);
    assert.equal(onPath.goalSide, 1);
    close(onPath.keeper, 50);
    // rywal daleko za strzelcem: nie zdąży
    const behind = shotFeatures(BALL, TO, GOAL, 1, 10, [{ x: -400, y: 300, r: 15 }], 0.1);
    assert.equal(behind.blockers, 0);
    assert.ok(behind.reach > 0);
    assert.equal(behind.goalSide, 0);
  });

  it('xgFromFeatures: 0–1, trzy miejsca; bramkarz w miejscu strzału, blok i odległość obniżają xG', async () => {
    const { shotFeatures, xgFromFeatures } = await loadCore();
    // strzał w y = 20 przy bramce x = 100; dwóch rywali za piłką, bramkarz na linii strzału albo z boku
    const to = { x: 100, y: 20 };
    const defense = (keeper, ...more) => [keeper, { x: -150, y: 120, r: 15 }, { x: -150, y: -120, r: 15 }, ...more];
    const onLine = { x: 95, y: 20, r: 15 }, aside = { x: 60, y: -120, r: 15 };
    const xg = (bx, opponents) => xgFromFeatures(shotFeatures({ x: bx, y: 20, vx: 8, vy: 0 }, to, GOAL, 0.99, 10, opponents, 2.4));
    for (const bx of [40, -100, -300, -500]) {
      const open = xg(bx, defense(aside)), saved = xg(bx, defense(onLine)), blocked = xg(bx, defense(aside, { x: bx + 30, y: 22, r: 15 }));
      for (const v of [open, saved, blocked]) {
        assert.ok(v >= 0 && v <= 1);
        assert.equal(Math.round(v * 1000) / 1000, v);
      }
      assert.ok(open > saved, `x ${bx}: ${open} > ${saved}`);
      assert.ok(open > blocked, `x ${bx}: ${open} > ${blocked}`);
    }
    assert.ok(xg(40, defense(aside)) > xg(-300, defense(aside)));
    assert.ok(xg(-300, defense(aside)) > xg(-500, defense(aside)));
  });

  it('shotOutcomes: gol strzelca bez kopnięcia po drodze', async () => {
    const { shotOutcomes } = await loadCore();
    const m = {
      shots: [
        { player: 'a', team: 'Red', tick: 10 }, // gol a
        { player: 'a', team: 'Red', tick: 100 }, // po nim kopie b, gol b
        { player: 'c', team: 'Blue', tick: 200 }, // gol samobójczy rywala: nie
        { player: 'a', team: 'Red', tick: 300 }, // obrona (dotknięcie ciałem), piłka wpada: gol a
        { player: 'b', team: 'Red', tick: 400 } // bez gola
      ],
      kicks: [
        { player: 'a', tick: 10 }, { player: 'a', tick: 100 }, { player: 'b', tick: 130 },
        { player: 'c', tick: 200 }, { player: 'a', tick: 300 }, { player: 'b', tick: 400 }, { player: 'c', tick: 450 }
      ],
      goals: [
        { tick: 40, for: 'Red', scorer: 'a', ownGoal: false },
        { tick: 150, for: 'Red', scorer: 'b', ownGoal: false },
        { tick: 230, for: 'Red', scorer: 'x (own goal)', ownGoal: true },
        { tick: 340, for: 'Red', scorer: 'a', ownGoal: false }
      ]
    };
    assert.deepEqual(shotOutcomes(m), [true, false, false, true, false]);
  });

  it('applyMatchXg: sumy drużyn i graczy; „space” i mapa bez bramek = null', async () => {
    const { applyMatchXg, XG_MODEL } = await loadCore();
    const stadium = { goals: [{}, {}] };
    const m = applyMatchXg({
      stadium,
      spaceMode: false,
      shots: [{ player: 'a', team: 'Red', xg: 0.1 }, { player: 'a', team: 'Red', xg: 0.2 }, { player: 'b', team: 'Blue', xg: 0.35 }],
      player: [{ nick: 'a' }, { nick: 'b' }, { nick: 'c' }]
    });
    assert.equal(m.xgRed, 0.3);
    assert.equal(m.xgBlue, 0.35);
    assert.deepEqual(m.player.map((p) => p.xg), [0.3, 0.35, 0]);
    assert.equal(m.xgModel, XG_MODEL);
    assert.match(XG_MODEL, /^hbra-xg-\d+$/);
    for (const bad of [{ stadium, spaceMode: true }, { stadium: { goals: [] }, spaceMode: false }, { spaceMode: false }]) {
      const n = applyMatchXg({ ...bad, shots: [{ player: 'a', team: 'Red', xg: 0.5 }], player: [{ nick: 'a' }] });
      assert.equal(n.xgRed, null);
      assert.equal(n.xgBlue, null);
      assert.equal(n.xgModel, null);
      assert.equal(n.shots[0].xg, null);
      assert.equal(n.player[0].xg, null);
    }
  });

  it('analyzeReplay: xG na próbkach z 2020 r. i syntetycznych', async () => {
    const { analyzeReplay, XG_MODEL } = await loadCore();
    const files = ['2020-05-07.hbr2', 'HBReplay-2020-04-02-23h11m.hbr2', 'synthetic/classic.hbr2', 'synthetic/real-soccer-damping.hbr2'];
    for (const file of files) {
      const r = analyzeReplay(fs.readFileSync(path.join(FIXTURES, file)), { collectPlayerPos: false });
      for (const m of r.matches) {
        assert.equal(m.xgModel, XG_MODEL, file);
        let red = 0, blue = 0;
        for (const s of m.shots) {
          assert.ok(typeof s.xg === 'number' && s.xg >= 0 && s.xg <= 1, `${file}: xg ${s.xg}`);
          assert.equal(s.xgFeatures, undefined); // cechy tylko z opcją xgFeatures
          if (s.team === 'Red') red += s.xg;
          else blue += s.xg;
        }
        close(m.xgRed, Math.round(red * 1000) / 1000, 1e-9);
        close(m.xgBlue, Math.round(blue * 1000) / 1000, 1e-9);
        const players = m.player.reduce((a, p) => a + p.xg, 0);
        close(players, m.xgRed + m.xgBlue, 0.002 * m.player.length);
      }
    }
    // to samo dwa razy; z opcją xgFeatures te same xG i surowe cechy
    const bytes = fs.readFileSync(path.join(FIXTURES, '2020-05-07.hbr2'));
    const a = analyzeReplay(bytes, { collectPlayerPos: false });
    const b = analyzeReplay(bytes, { collectPlayerPos: false, xgFeatures: true });
    assert.deepEqual(a.matches.map((m) => m.shots.map((s) => s.xg)), b.matches.map((m) => m.shots.map((s) => s.xg)));
    assert.ok(b.matches[0].shots.every((s) => typeof s.xgFeatures.dist === 'number'));
  });

  it('analyzeReplay: tryb „space” bez xG', async () => {
    const { analyzeReplay } = await loadCore();
    const r = analyzeReplay(fs.readFileSync(path.join(FIXTURES, 'synthetic/space.hbr2')), { collectPlayerPos: false });
    for (const m of r.matches) {
      assert.equal(m.spaceMode, true);
      assert.equal(m.xgModel, null);
      assert.equal(m.xgRed, null);
      assert.ok(m.shots.every((s) => s.xg === null));
    }
  });
});
