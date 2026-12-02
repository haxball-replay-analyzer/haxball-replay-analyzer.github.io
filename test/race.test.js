// Testy jednostkowe i integracyjne rdzenia analizy wyścigów (@hbra/replay-core).
//   npm test
//   HBRA_RACE_REPLAY=<race.hbr2> HBRA_QUALI_REPLAY=<quali.hbr2> npm test
'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let core;
let hax;
const loadCore = async () => (core ??= await import('@hbra/replay-core'));
const loadHax = async () => (hax ??= await import('@hbra/replay-core/haxball'));

const FIXTURES = path.join(__dirname, 'fixtures');
const FOOTBALL_SAMPLES = ['2020-05-07', 'HBReplay-2020-04-02-23h11m'];

function makeOvalStadium({ withFinishStripes = true, withGrid = true, goals = [] } = {}) {
  const vertexes = [
    { x: -300, y: -250 }, { x: 300, y: -250 },
    { x: 300, y: 250 }, { x: -300, y: 250 },
    { x: -150, y: -90 }, { x: 150, y: -90 },
    { x: 150, y: 90 }, { x: -150, y: 90 },
    // Paski mety na górnej prostej (x = 0, y od -250 do -90)
    { x: 0, y: -250 }, { x: 0, y: -90 },
    { x: -4, y: -250 }, { x: -4, y: -90 },
    // Paski pomocnicze na dole (bariera KO w poprzek drogi? nie, tylko na mecie)
    { x: -80, y: -200 }, { x: -80, y: -170 }
  ];
  const segments = [
    { v0: 0, v1: 1, cMask: ['red', 'blue'], cGroup: ['wall'], vis: true, color: '333333' },
    { v0: 1, v1: 2, cMask: ['red', 'blue'], cGroup: ['wall'], vis: true, color: '333333' },
    { v0: 2, v1: 3, cMask: ['red', 'blue'], cGroup: ['wall'], vis: true, color: '333333' },
    { v0: 3, v1: 0, cMask: ['red', 'blue'], cGroup: ['wall'], vis: true, color: '333333' },
    { v0: 4, v1: 5, cMask: ['red', 'blue'], cGroup: ['wall'], vis: true, color: '333333' },
    { v0: 5, v1: 6, cMask: ['red', 'blue'], cGroup: ['wall'], vis: true, color: '333333' },
    { v0: 6, v1: 7, cMask: ['red', 'blue'], cGroup: ['wall'], vis: true, color: '333333' },
    { v0: 7, v1: 4, cMask: ['red', 'blue'], cGroup: ['wall'], vis: true, color: '333333' }
  ];
  if (withFinishStripes) {
    segments.push(
      { v0: 8, v1: 9, cMask: ['red', 'blue'], cGroup: ['redKO', 'blueKO'], vis: true, color: 'ffffff' },
      { v0: 10, v1: 11, cMask: ['red', 'blue'], cGroup: ['redKO', 'blueKO'], vis: true, color: 'be0029' }
    );
  }
  // Krótka bramka gridu (< 45 u), nie powinna mylić detekcji mety
  segments.push({ v0: 12, v1: 13, cMask: ['red', 'blue'], cGroup: ['redKO', 'blueKO'], vis: true, color: '75ade0' });

  const blueSpawnPoints = withGrid
    ? [[-60, -190], [-75, -140], [-110, -190], [-125, -140]]
    : [[0, 0]];

  return {
    name: 'Synthetic Oval',
    width: 600,
    height: 400,
    cameraFollow: 'player',
    redSpawnPoints: [],
    blueSpawnPoints,
    playerPhysics: {
      bCoef: 0.5,
      invMass: 0.5,
      damping: 0.96,
      acceleration: 0.1,
      kickingAcceleration: 0.07,
      kickingDamping: 0.96,
      kickStrength: 5,
      cGroup: [],
      gravity: [0, 0],
      radius: 15,
      kickback: 0
    },
    vertexes,
    segments,
    goals
  };
}

// Pozycja na owalnym torze o promieniu Rx=225, Ry=170 dla kąta theta (theta = -PI/2 na x=0, y=-170)
function ovalPose(theta, omega) {
  const rx = 225;
  const ry = 170;
  return {
    x: rx * Math.cos(theta),
    y: ry * Math.sin(theta),
    vx: -rx * Math.sin(theta) * omega,
    vy: ry * Math.cos(theta) * omega
  };
}

function makeFakeRoom(stadium, players) {
  const room = {
    S: stadium,
    I: players,
    K: null,
    na(id) {
      return this.I.find((p) => p.V === id) || null;
    }
  };
  return room;
}

describe('testy jednostkowe geometrii (raceGeometry)', () => {
  it('hashTrackGeometry ignoruje bariery KO oraz rozmiar kamery i wykrywa zmianę ściany', async () => {
    const { hashTrackGeometry } = await loadCore();
    const s1 = makeOvalStadium({ withFinishStripes: true });
    const s2 = makeOvalStadium({ withFinishStripes: false });
    s2.width = 1200;
    s2.height = 900;
    const h1 = hashTrackGeometry(s1);
    const h2 = hashTrackGeometry(s2);
    assert.equal(h1.length, 64);
    assert.equal(h1, h2);

    const s3 = makeOvalStadium({ withFinishStripes: true });
    s3.vertexes[1].x = 310;
    assert.notEqual(hashTrackGeometry(s3), h1);
  });

  it('hashPlayerPhysics wykrywa zmianę parametrów fizyki auta', async () => {
    const { hashPlayerPhysics } = await loadCore();
    const s1 = makeOvalStadium();
    const s2 = makeOvalStadium();
    s2.playerPhysics.acceleration = 0.12;
    assert.notEqual(hashPlayerPhysics(s1), hashPlayerPhysics(s2));
  });

  it('regularGrid rozpoznaje dwukolumnową siatkę i odrzuca nieregularną', async () => {
    const { regularGrid } = await loadCore();
    const g = regularGrid([
      { x: -60, y: -190 }, { x: -75, y: -140 },
      { x: -110, y: -190 }, { x: -125, y: -140 },
      { x: -160, y: -190 }, { x: -175, y: -140 }
    ]);
    assert.ok(g);
    assert.equal(g.size, 6);
    assert.deepEqual(g.step, { x: -50, y: 0 });
    assert.equal(regularGrid([{ x: 0, y: 0 }, { x: -50, y: 0 }]), null);
    assert.equal(regularGrid([
      { x: 0, y: 0 }, { x: 0, y: 50 }, { x: -50, y: 0 }, { x: -190, y: 50 }
    ]), null);
  });

  it('TrackLine na ósemce (skrzyżowanie) rzutuje zgodnie z wektorem prędkości', async () => {
    const { TrackLine, resampleClosed } = await loadCore();
    // Ósemka: Lissajous x = 400*sin(t), y = 200*sin(2t) przecina się w (0, 0) dla t=0 i t=PI
    const raw = [];
    const steps = 120;
    for (let i = 0; i < steps; i++) {
      const t = (2 * Math.PI * i) / steps;
      raw.push({ x: 400 * Math.sin(t), y: 200 * Math.sin(2 * t) });
    }
    const line = new TrackLine(resampleClosed(raw, 15));
    // W t = 0: x=0, y=0, dx/dt = 400, dy/dt = 400 (prawy górny kierunek) -> s blisko 0
    const pA = line.project(2, 2, null, 200, 80, 4, 4);
    // W t = PI: x=0, y=0, dx/dt = -400, dy/dt = 400 (lewy górny kierunek) -> s blisko L/2
    const pB = line.project(-2, 2, null, 200, 80, -4, 4);
    assert.ok(Math.abs(line.diff(pA.s, 0)) < 50);
    assert.ok(Math.abs(line.diff(pB.s, line.length / 2)) < 50);
  });

  it('detectFinishLine obsługuje całą kaskadę: catalog -> hbs-heuristic -> trackline', async () => {
    const { detectFinishLine, hashTrackGeometry, TrackLine, resampleClosed } = await loadCore();
    const sWith = makeOvalStadium({ withFinishStripes: true, withGrid: true });
    const geomHash = hashTrackGeometry(sWith);

    // Poziom 1: catalog
    const knownTracks = [{
      id: 'oval-1',
      name: 'Known Oval',
      geometryHash: geomHash,
      direction: 'right',
      startLine: { x1: -10, x2: 10, y1: -250, y2: -90 },
      checkpoint1: { x1: 150, x2: 300, y1: -50, y2: 50 },
      checkpoint2: { x1: -300, x2: -150, y1: -50, y2: 50 }
    }];
    const cat = detectFinishLine(sWith, null, { knownTracks });
    assert.equal(cat.source, 'catalog');
    assert.equal(cat.knownTrackId, 'oval-1');
    assert.deepEqual(cat.p0, [0, -250]);
    assert.deepEqual(cat.p1, [0, -90]);

    // Poziom 2a: hbs-heuristic z gridem
    const hbsGrid = detectFinishLine(sWith, null);
    assert.equal(hbsGrid.source, 'hbs-heuristic');
    assert.ok(Math.abs(hbsGrid.p0[0] - (-2)) <= 3);
    assert.ok(hbsGrid.direction[0] > 0.9);

    // Poziom 2b: hbs-heuristic bez gridu (spawn daleko od mety, z TrackLine)
    const raw = [];
    for (let i = 0; i < 60; i++) {
      const th = -Math.PI / 2 + (2 * Math.PI * i) / 60;
      raw.push({ x: 225 * Math.cos(th), y: 170 * Math.sin(th) });
    }
    const line = new TrackLine(resampleClosed(raw, 15));
    const sNoGrid = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    const hbsLine = detectFinishLine(sNoGrid, line);
    assert.equal(hbsLine.source, 'hbs-heuristic');
    assert.ok(Math.abs(hbsLine.p0[0] - (-2)) <= 3);

    // Poziom 3: fallback TrackLine bez pasków mety
    const sPlain = makeOvalStadium({ withFinishStripes: false, withGrid: false });
    const tl = detectFinishLine(sPlain, line, { startPoint: { x: 0, y: -170 } });
    assert.equal(tl.source, 'trackline');
    assert.ok(tl.p0 && tl.p1);
    assert.ok(Math.hypot(tl.p1[0] - tl.p0[0], tl.p1[1] - tl.p0[1]) > 100);
  });
});

describe('testy jednostkowe kolektora (createRaceStats)', () => {
  it('próbki piłkarskie wykrywane jako football bez naruszania statystyk', async () => {
    const { analyzeReplay, createRaceStats } = await loadCore();
    for (const name of FOOTBALL_SAMPLES) {
      const bytes = fs.readFileSync(path.join(FIXTURES, name + '.hbr2'));
      const base = analyzeReplay(bytes);
      const race = createRaceStats();
      const withRace = analyzeReplay(bytes, { collectors: [race] });
      assert.equal(race.result.detection.mode, 'football');
      assert.deepEqual(race.result.sessions, []);
      assert.equal(race.result.track.finishLine, null);
      assert.deepEqual(withRace.matches, base.matches);
      assert.deepEqual(withRace.goalTimes, base.goalTimes);
      assert.deepEqual(withRace.playerList, base.playerList);
    }
  });

  it('auto-detekcja: Parkour/Sumo bez pętli daje unknown, a knownTracks bez pełnego okrążenia daje racing', async () => {
    const { createRaceStats, hashTrackGeometry } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    const p1 = { V: 1, w: 'd1', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -60, y: -170 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [p1]);

    // Krótki ruch bez pętli (Parkour/Sumo) -> unknown
    const raceUnknown = createRaceStats();
    raceUnknown.attach(room);
    room.K = { Oa: 0, S: stadium };
    for (let tk = 1; tk <= 300; tk++) {
      p1.H.a.x += 1.2;
      p1.H.D.x = 1.2;
      raceUnknown.onTick(tk, room);
    }
    room.K = null;
    raceUnknown.detach();
    assert.equal(raceUnknown.result.detection.mode, 'unknown');
    assert.deepEqual(raceUnknown.result.sessions, []);

    // Ten sam krótki ruch ze znanym torem w knownTracks -> racing
    const geomHash = hashTrackGeometry(stadium);
    const raceKnown = createRaceStats({
      knownTracks: [{
        id: 'known-1',
        geometryHash: geomHash,
        direction: 'right',
        startLine: { x1: -5, x2: 5, y1: -250, y2: -90 }
      }]
    });
    p1.H.a.x = -60;
    raceKnown.attach(room);
    room.K = { Oa: 0, S: stadium };
    for (let tk = 1; tk <= 300; tk++) {
      p1.H.a.x += 1.2;
      p1.H.D.x = 1.2;
      raceKnown.onTick(tk, room);
    }
    room.K = null;
    raceKnown.detach();
    assert.equal(raceKnown.result.detection.mode, 'racing');
    assert.equal(raceKnown.result.track.finishLine.source, 'catalog');
    assert.equal(raceKnown.result.track.knownTrackId, 'known-1');
  });

  it('tryb solo (1 auto): poprawne czasy, bestLap, avgLap, consistency i cleanBestLap', async () => {
    const { createRaceStats } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    const p1 = { V: 1, w: 'solo_driver', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -80, y: -170 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [p1]);
    const race = createRaceStats();
    race.attach(room);
    room.K = { Oa: 0, S: stadium };

    let tick = 0;
    // Dojazd do mety + 3 okrążenia o długościach: 600 ticków (10s), 660 ticków (11s), 540 ticków (9s)
    const startTheta = -Math.PI / 2 - 0.3;
    for (let i = 0; i < 60; i++) {
      tick++;
      const th = startTheta + (0.3 * (i + 1)) / 60;
      const pose = ovalPose(th, 0.3 / 60);
      p1.H.a.x = pose.x; p1.H.a.y = pose.y;
      p1.H.D.x = pose.vx; p1.H.D.y = pose.vy;
      race.onTick(tick, room);
    }
    const lapTicks = [600, 660, 540];
    let theta = -Math.PI / 2;
    for (const dur of lapTicks) {
      const omega = (2 * Math.PI) / dur;
      for (let i = 0; i < dur; i++) {
        tick++;
        theta += omega;
        const pose = ovalPose(theta, omega);
        p1.H.a.x = pose.x; p1.H.a.y = pose.y;
        p1.H.D.x = pose.vx; p1.H.D.y = pose.vy;
        race.onTick(tick, room);
      }
    }
    room.K = null;
    race.detach();

    const r = race.result;
    assert.equal(r.detection.mode, 'racing');
    assert.equal(r.sessions.length, 1);
    const s = r.sessions[0];
    assert.equal(s.type, 'solo');
    assert.equal(s.laps.length, 3);
    assert.ok(s.laps.every((l) => l.valid && !l.botModified));
    assert.equal(s.standings.length, 1);
    const st = s.standings[0];
    assert.equal(st.lapsCompleted, 3);
    assert.ok(Math.abs(st.bestLapMs - 9000) <= 30);
    assert.ok(Math.abs(st.avgLapMs - 10000) <= 30);
    assert.ok(st.consistencyMs > 700 && st.consistencyMs < 900);
    assert.equal(st.cleanBestLap, true);
  });

  it('tryb race (2 auta ze startu z gridu), klasyfikacja i podział 1 gry przez ob', async () => {
    const { createRaceStats } = await loadCore();
    const { ob } = await loadHax();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: true });
    const d1 = { V: 1, w: 'fast', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -60, y: -190 }, D: { x: 0, y: 0 } } };
    const d2 = { V: 2, w: 'slow', Kd: 'de', ea: { $: 2 }, H: { a: { x: -75, y: -140 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [d1, d2]);
    const race = createRaceStats();
    race.attach(room);
    room.K = { Oa: 0, S: stadium };

    function runPart(startTick, postFinishTicks1, postFinishTicks2) {
      let tk = startTick;
      // 30 ticków postoju na gridzie
      for (let i = 0; i < 30; i++) {
        tk++;
        d1.H.D.x = 0; d1.H.D.y = 0;
        d2.H.D.x = 0; d2.H.D.y = 0;
        race.onTick(tk, room);
      }
      // Wyścig 2 okrążenia
      const total1 = postFinishTicks1;
      const total2 = postFinishTicks2;
      const maxT = Math.max(total1, total2);
      const startTh1 = -Math.PI / 2 - 0.25;
      const startTh2 = -Math.PI / 2 - 0.32;
      const om1 = (2 * Math.PI * 2 + 0.35) / total1;
      const om2 = (2 * Math.PI * 2 + 0.35) / total2;
      for (let i = 1; i <= maxT; i++) {
        tk++;
        const th1 = startTh1 + om1 * Math.min(i, total1);
        const th2 = startTh2 + om2 * Math.min(i, total2);
        const p1 = ovalPose(th1, i <= total1 ? om1 : 0);
        const p2 = ovalPose(th2, i <= total2 ? om2 : 0);
        d1.H.a.x = p1.x; d1.H.a.y = p1.y; d1.H.D.x = p1.vx; d1.H.D.y = p1.vy;
        d2.H.a.x = p2.x; d2.H.a.y = p2.y; d2.H.D.x = p2.vx; d2.H.D.y = p2.vy;
        race.onTick(tk, room);
      }
      return tk;
    }

    // Część 1: d1 szybszy niż d2
    let tk = runPart(0, 1200, 1320);

    // Masowy teleport ob z powrotem na grid (podział jednej gry na część 2!)
    const tp1 = new ob();
    tp1.Sm = true; tp1.ze = 1; tp1.Ka = [-60, -190, 0, 0, null, null, null, null, null, null]; tp1.Rc = [null, null, null];
    const tp2 = new ob();
    tp2.Sm = true; tp2.ze = 2; tp2.Ka = [-75, -140, 0, 0, null, null, null, null, null, null]; tp2.Rc = [null, null, null];
    d1.H.a.x = -60; d1.H.a.y = -190; d1.H.D.x = 0; d1.H.D.y = 0;
    d2.H.a.x = -75; d2.H.a.y = -140; d2.H.D.x = 0; d2.H.D.y = 0;
    race.onEvent(tp1, tk, room);
    race.onEvent(tp2, tk, room);

    // Część 2: d2 szybszy niż d1
    runPart(tk, 1320, 1180);

    room.K = null;
    race.detach();

    const r = race.result;
    assert.equal(r.detection.mode, 'racing');
    assert.equal(r.sessions.length, 2);
    assert.equal(r.sessions[0].type, 'race');
    assert.equal(r.sessions[1].type, 'race');
    assert.equal(r.sessions[0].standings[0].driverKey, 'fast');
    assert.equal(r.sessions[0].standings[0].gridPos, 1);
    assert.equal(r.sessions[0].standings[1].driverKey, 'slow');
    assert.equal(r.sessions[0].standings[1].gridPos, 2);
    assert.ok(r.sessions[0].standings[1].gapMs > 0);
    assert.equal(r.sessions[0].laps[0].standingStart, true);
    assert.equal(r.sessions[1].standings[0].driverKey, 'slow');
  });

  it('tryb quali (2 auta wjeżdżające niezależnie bez wspólnego startu)', async () => {
    const { createRaceStats } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    const d1 = { V: 1, w: 'q1', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -50, y: -170 }, D: { x: 4, y: 0 } } };
    const d2 = { V: 2, w: 'q2', Kd: 'de', ea: { $: 2 }, H: null };
    const room = makeFakeRoom(stadium, [d1, d2]);
    const race = createRaceStats();
    race.attach(room);
    room.K = { Oa: 0, S: stadium };

    const om1 = (2 * Math.PI) / 660;
    const om2 = (2 * Math.PI) / 540; // q2 szybszy mimo późniejszego wyjazdu
    for (let tk = 1; tk <= 1600; tk++) {
      const p1 = ovalPose(-Math.PI / 2 - 0.2 + tk * om1, om1);
      d1.H.a.x = p1.x; d1.H.a.y = p1.y; d1.H.D.x = p1.vx; d1.H.D.y = p1.vy;
      if (tk === 200) {
        d2.H = { a: { x: -50, y: -170 }, D: { x: 4, y: 0 } };
      }
      if (tk >= 200) {
        const p2 = ovalPose(-Math.PI / 2 - 0.2 + (tk - 200) * om2, om2);
        d2.H.a.x = p2.x; d2.H.a.y = p2.y; d2.H.D.x = p2.vx; d2.H.D.y = p2.vy;
      }
      race.onTick(tk, room);
    }
    room.K = null;
    race.detach();

    const s = race.result.sessions[0];
    assert.equal(s.type, 'quali');
    assert.equal(s.standings[0].driverKey, 'q2');
    assert.equal(s.standings[1].driverKey, 'q1');
    assert.equal(s.standings[0].gapMs, 0);
    assert.ok(s.standings[1].gapMs > 1500);
  });

  it('unieważnia okrążenie po teleporcie ob, po cofaniu przez metę i oznacza botModified', async () => {
    const { createRaceStats } = await loadCore();
    const { ob } = await loadHax();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    const d1 = { V: 1, w: 'tester', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -50, y: -170 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [d1]);
    const race = createRaceStats();
    race.attach(room);
    room.K = { Oa: 0, S: stadium };

    let tk = 0;
    // Wjazd za metę -> start okrążenia 1
    for (let i = 0; i < 60; i++) {
      tk++;
      const pose = ovalPose(-Math.PI / 2 - 0.2 + (0.25 * (i + 1)) / 60, 0.25 / 60);
      d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }

    // Okrążenie 1: czyste (600 ticków), samo Rc[0] (zmiana koloru nie jest botModified fizyki)
    const om = (2 * Math.PI) / 600;
    let th = -Math.PI / 2 + 0.05;
    const evColor = new ob();
    evColor.Sm = true; evColor.ze = 1; evColor.Ka = new Array(10).fill(null); evColor.Rc = [0xff0000, null, null];
    race.onEvent(evColor, tk + 10, room);
    for (let i = 0; i < 600; i++) {
      tk++;
      th += om;
      const pose = ovalPose(th, om);
      d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }

    // Okrążenie 2: teleport ob w połowie okrążenia -> valid: false!
    for (let i = 0; i < 200; i++) {
      tk++;
      th += om;
      const pose = ovalPose(th, om);
      d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }
    const evTp = new ob();
    evTp.Sm = true; evTp.ze = 1; evTp.Ka = [-40, -170, null, null, null, null, null, null, null, null]; evTp.Rc = [null, null, null];
    th = -Math.PI / 2 - 0.2;
    const tpPose = ovalPose(th, 0);
    d1.H.a.x = tpPose.x; d1.H.a.y = tpPose.y; d1.H.D.x = 0; d1.H.D.y = 0;
    race.onEvent(evTp, tk + 1, room);
    // Przejazd z powrotem przez metę po teleporcie (zakończenie okrążenia 2)
    for (let i = 0; i < 35; i++) {
      tk++;
      th += om;
      const pose = ovalPose(th, om);
      d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }

    // Okrążenie 3: cofanie przez metę i ponowny przejazd w przód bez objechania toru -> valid: false!
    for (let i = 0; i < 45; i++) {
      tk++;
      th -= om;
      const pose = ovalPose(th, -om);
      d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }
    for (let i = 0; i < 50; i++) {
      tk++;
      th += om;
      const pose = ovalPose(th, om);
      d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }

    // Okrążenie 4: szybsze pełne okrążenie z boostem ob (Ka[4] grawitacja) -> valid: true, botModified: true, cleanBestLap: false!
    const evBoost = new ob();
    evBoost.Sm = true; evBoost.ze = 1; evBoost.Ka = [null, null, null, null, 0.02, 0, null, null, null, null]; evBoost.Rc = [null, null, null];
    const omBoost = (2 * Math.PI) / 560;
    for (let i = 0; i < 580; i++) {
      tk++;
      if (i === 100) race.onEvent(evBoost, tk, room);
      th += omBoost;
      const pose = ovalPose(th, omBoost);
      d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }

    room.K = null;
    race.detach();

    const s = race.result.sessions[0];
    assert.equal(s.laps.length, 4);
    assert.equal(s.laps[0].valid, true);
    assert.equal(s.laps[0].botModified, false);
    assert.equal(s.laps[1].valid, false); // teleport ob
    assert.equal(s.laps[2].valid, false); // cofanie przez metę
    assert.equal(s.laps[3].valid, true);
    assert.equal(s.laps[3].botModified, true);
    assert.equal(s.standings[0].lapsCompleted, 2);
    assert.equal(s.standings[0].cleanBestLap, false);
  });

  it('pauza gry (Oa > 0) nie unieważnia okrążenia i nie wlicza się do jego czasu', async () => {
    const { createRaceStats } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    const d1 = { V: 1, w: 'pausing_driver', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -60, y: -170 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [d1]);
    const race = createRaceStats();
    race.attach(room);
    room.K = { Oa: 0, S: stadium };

    let tk = 0;
    for (let i = 0; i < 60; i++) {
      tk++;
      const pose = ovalPose(-Math.PI / 2 - 0.3 + (0.3 * (i + 1)) / 60, 0.3 / 60);
      d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }
    const om = (2 * Math.PI) / 600;
    let th = -Math.PI / 2;
    for (let i = 0; i < 300; i++) {
      tk++;
      th += om;
      const pose = ovalPose(th, om);
      d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }
    // Pauza 180 ticków (3 s) w trakcie okrążenia
    room.K.Oa = 1;
    for (let i = 0; i < 180; i++) {
      tk++;
      race.onTick(tk, room);
    }
    room.K.Oa = 0;
    for (let i = 0; i < 300; i++) {
      tk++;
      th += om;
      const pose = ovalPose(th, om);
      d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }
    room.K = null;
    race.detach();

    const s = race.result.sessions[0];
    assert.equal(s.laps.length, 1);
    assert.equal(s.laps[0].valid, true);
    assert.ok(Math.abs(s.laps[0].timeMs - 10000) <= 50);
  });

  it('przejazd przez równoległy pit-lane obok mety zalicza ważne okrążenie bez łączenia dwóch okrążeń', async () => {
    const { createRaceStats } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    const d1 = { V: 1, w: 'pit_driver', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -60, y: -170 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [d1]);
    const race = createRaceStats();
    race.attach(room);
    room.K = { Oa: 0, S: stadium };

    let tk = 0;
    for (let i = 0; i < 60; i++) {
      tk++;
      const pose = ovalPose(-Math.PI / 2 - 0.3 + (0.3 * (i + 1)) / 60, 0.3 / 60);
      d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }
    const om = (2 * Math.PI) / 600;
    let th = -Math.PI / 2;
    // Okrążenie 1 po torze głównym (buduje TrackLine)
    for (let i = 0; i < 600; i++) {
      tk++;
      th += om;
      const pose = ovalPose(th, om);
      d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }
    // Okrążenie 2 z zjazdem do równoległego pit-lane przy końcu okrążenia (y ~ -420 zamiast -170 przy x = 0)
    for (let i = 0; i < 600; i++) {
      tk++;
      th += om;
      const pose = ovalPose(th, om);
      const frac = i / 600;
      const pitShift = frac > 0.75 ? -250 * Math.sin(((frac - 0.75) / 0.25) * (Math.PI / 2)) : 0;
      d1.H.a.x = pose.x; d1.H.a.y = pose.y + pitShift; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }
    // Okrążenie 3 z powrotem na tor główny
    for (let i = 0; i < 600; i++) {
      tk++;
      th += om;
      const pose = ovalPose(th, om);
      const frac = i / 600;
      const pitShift = frac < 0.25 ? -250 * Math.cos((frac / 0.25) * (Math.PI / 2)) : 0;
      d1.H.a.x = pose.x; d1.H.a.y = pose.y + pitShift; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }
    room.K = null;
    race.detach();

    const s = race.result.sessions[0];
    assert.equal(s.laps.length, 3);
    assert.ok(s.laps.every((l) => l.valid));
  });

  it('wyścig ze startu zatrzymanego liczy totalTimeMs i kolejność od greenTick do mety, nie sumę okrążeń', async () => {
    const { createRaceStats } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: true });
    const d1 = { V: 1, w: 'pole', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -60, y: -190 }, D: { x: 0, y: 0 } } };
    const d2 = { V: 2, w: 'p2_grid', Kd: 'de', ea: { $: 2 }, H: { a: { x: -125, y: -140 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [d1, d2]);
    const race = createRaceStats();
    race.attach(room);
    room.K = { Oa: 0, S: stadium };

    let tk = 0;
    for (let i = 0; i < 30; i++) {
      tk++;
      d1.H.D.x = 0; d1.H.D.y = 0;
      d2.H.D.x = 0; d2.H.D.y = 0;
      race.onTick(tk, room);
    }
    // d1 z P1 startuje bliżej mety (-0.25 rad) i jedzie 1200 ticków do mety 2. okrążenia;
    // d2 z P2 startuje dalej (-0.65 rad) i mija metę 2. okrążenia 40 ticków później (mimo szybszych okrążeń po pierwszym przecięciu)
    const total1 = 1200;
    const total2 = 1240;
    const start1 = -Math.PI / 2 - 0.25;
    const start2 = -Math.PI / 2 - 0.65;
    const om1 = (2 * Math.PI * 2 + 0.30) / total1;
    const om2 = (2 * Math.PI * 2 + 0.70) / total2;
    for (let i = 1; i <= total2; i++) {
      tk++;
      const th1 = start1 + om1 * Math.min(i, total1);
      const th2 = start2 + om2 * i;
      const p1 = ovalPose(th1, i <= total1 ? om1 : 0);
      const p2 = ovalPose(th2, om2);
      d1.H.a.x = p1.x; d1.H.a.y = p1.y; d1.H.D.x = p1.vx; d1.H.D.y = p1.vy;
      d2.H.a.x = p2.x; d2.H.a.y = p2.y; d2.H.D.x = p2.vx; d2.H.D.y = p2.vy;
      race.onTick(tk, room);
    }
    room.K = null;
    race.detach();

    const s = race.result.sessions[0];
    assert.equal(s.type, 'race');
    assert.equal(s.standings[0].driverKey, 'pole');
    assert.equal(s.standings[1].driverKey, 'p2_grid');
    assert.ok(s.standings[1].gapMs > 400);
  });
});

const raceReplay = process.env.HBRA_RACE_REPLAY;
const qualiReplay = process.env.HBRA_QUALI_REPLAY;

describe('lokalne powtórki wyścigowe (przez zmienne środowiskowe)', () => {
  it('HBRA_RACE_REPLAY: wykrywa racing, metę, sesję race i czasy okrążeń', { skip: raceReplay ? false : 'brak HBRA_RACE_REPLAY' }, async () => {
    const { analyzeReplay, createRaceStats } = await loadCore();
    const race = createRaceStats();
    analyzeReplay(fs.readFileSync(raceReplay), { collectors: [race] });
    const r = race.result;
    assert.equal(r.detection.mode, 'racing');
    assert.ok(r.track.finishLine);
    assert.ok(r.sessions.some((s) => s.type === 'race'));
    const main = r.sessions.find((s) => s.type === 'race');
    assert.ok(main.standings.length >= 2);
    assert.ok(main.laps.some((l) => l.valid));
  });

  it('HBRA_QUALI_REPLAY: wykrywa racing, metę, sesję solo/quali i ważne okrążenia', { skip: qualiReplay ? false : 'brak HBRA_QUALI_REPLAY' }, async () => {
    const { analyzeReplay, createRaceStats } = await loadCore();
    const race = createRaceStats();
    analyzeReplay(fs.readFileSync(qualiReplay), { collectors: [race] });
    const r = race.result;
    assert.equal(r.detection.mode, 'racing');
    assert.ok(r.track.finishLine);
    assert.ok(r.sessions.some((s) => s.type === 'solo' || s.type === 'quali'));
    assert.ok(r.sessions.some((s) => s.laps.some((l) => l.valid)));
  });
});
