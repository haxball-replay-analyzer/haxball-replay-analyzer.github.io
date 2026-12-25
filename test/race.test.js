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
    const s3 = makeOvalStadium();
    s3.playerPhysics.radius = 5.5;
    assert.notEqual(hashPlayerPhysics(s1), hashPlayerPhysics(s3));
    // Sama grupa kolizji nie zmienia jazdy: to ta sama wersja toru (B-41)
    const s4 = makeOvalStadium();
    s4.playerPhysics.cGroup = ['red', 'blue'];
    assert.equal(hashPlayerPhysics(s1), hashPlayerPhysics(s4));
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
    assert.deepEqual(cat.p0, [-10, -250]);
    assert.deepEqual(cat.p1, [-10, -90]);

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

  it('catalogFinishLine wybiera krawędź wejściową strefy dla wszystkich 4 kierunków', async () => {
    const { detectFinishLine, hashTrackGeometry } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: false, withGrid: false });
    const geomHash = hashTrackGeometry(stadium);
    const startLine = { x1: -50, x2: 0, y1: -200, y2: -40 };

    const flRight = detectFinishLine(stadium, null, {
      knownTracks: [{ id: 'r', geometryHash: geomHash, direction: 'right', startLine }]
    });
    assert.deepEqual(flRight.p0, [-50, -200]);
    assert.deepEqual(flRight.p1, [-50, -40]);

    const flLeft = detectFinishLine(stadium, null, {
      knownTracks: [{ id: 'l', geometryHash: geomHash, direction: 'left', startLine }]
    });
    assert.deepEqual(flLeft.p0, [0, -200]);
    assert.deepEqual(flLeft.p1, [0, -40]);

    const flDown = detectFinishLine(stadium, null, {
      knownTracks: [{ id: 'd', geometryHash: geomHash, direction: 'down', startLine }]
    });
    assert.deepEqual(flDown.p0, [-50, -200]);
    assert.deepEqual(flDown.p1, [0, -200]);

    const flUp = detectFinishLine(stadium, null, {
      knownTracks: [{ id: 'u', geometryHash: geomHash, direction: 'up', startLine }]
    });
    assert.deepEqual(flUp.p0, [-50, -40]);
    assert.deepEqual(flUp.p1, [0, -40]);
  });

  it('detectFinishLine bez regularGrid pomija długą linię dekoracyjną i wybiera kickoffOnly przez TrackLine', async () => {
    const { detectFinishLine, TrackLine, resampleClosed } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    // Długa pozioma linia dekoracyjna (1300 u) obok startPoint z ruchem w górę
    const vStart = stadium.vertexes.length;
    stadium.vertexes.push({ x: -650, y: -17 }, { x: 650, y: -17 });
    stadium.segments.push({ v0: vStart, v1: vStart + 1, cMask: [], cGroup: ['wall'], vis: true, color: '9d1826' });

    const raw = [];
    for (let i = 0; i < 60; i++) {
      const th = -Math.PI / 2 + (2 * Math.PI * i) / 60;
      raw.push({ x: 225 * Math.cos(th), y: 170 * Math.sin(th) });
    }
    const line = new TrackLine(resampleClosed(raw, 15));
    const fl = detectFinishLine(stadium, line, {
      startPoint: { x: -300, y: 0 },
      moveDir: { x: 0, y: -1 }
    });
    assert.equal(fl.source, 'hbs-heuristic');
    assert.ok(Math.abs(fl.p0[0] - (-2)) <= 3);
    assert.ok(fl.direction[0] > 0.9);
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
      // boisko bez ścian dla aut (graczy trzymają płaszczyzny): brak toru; ze ścianami: skrót, bez mety
      if (race.result.detection.signals.hasWalls) {
        assert.match(race.result.track.geometryHash, /^[0-9a-f]{64}$/);
        assert.equal(race.result.track.finishLine, null);
      } else {
        assert.equal(race.result.track, null);
      }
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

  it('TD-072: mapa bez bramek z jazdą w kółko to nie wyścig, gdy padł na niej gol albo powtórka to głównie mecze', async () => {
    const { createRaceStats } = await loadCore();
    const oval = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    const pitch = {
      ...makeOvalStadium({ withFinishStripes: false, withGrid: false }),
      name: 'Synthetic Pitch',
      goals: [{ p0: [-300, -50], p1: [-300, 50], team: 'red' }, { p0: [300, -50], p1: [300, 50], team: 'blue' }]
    };
    // Gra na owalu: 3 okrążenia po 600 ticków (30 s aktywnej gry), potem opcjonalnie mecz na boisku.
    // `kicks`: kopnięcia każdego kierowcy w grze na owalu (liczba kierowców = długość tablicy).
    function run({ goalOnOval = false, footballTicks = 0, kicks = [0] }) {
      const ps = kicks.map((_, k) => ({ V: k + 1, w: 'd' + (k + 1), Kd: 'pl', ea: { $: 2 }, H: { a: { x: 0, y: -170 }, D: { x: 0, y: 0 } } }));
      const p1 = ps[0];
      const room = makeFakeRoom(oval, ps);
      const race = createRaceStats();
      race.attach(room);
      room.K = { Oa: 0, S: oval };
      room.Ki();
      let tick = 0;
      let theta = -Math.PI / 2;
      const omega = (2 * Math.PI) / 600;
      for (let i = 0; i < 1800; i++) {
        tick++;
        theta += omega;
        ps.forEach((p, k) => {
          const pose = ovalPose(theta - k * 0.05, omega);
          p.H.a.x = pose.x; p.H.a.y = pose.y;
          p.H.D.x = pose.vx; p.H.D.y = pose.vy;
          if (i % 100 === 0 && i / 100 < kicks[k]) room.ji(p);
        });
        race.onTick(tick, room);
        if (goalOnOval && i === 900) room.Ni();
      }
      room.vf();
      if (footballTicks > 0) {
        room.K = { Oa: 0, S: pitch };
        room.Ki();
        room.ji(p1);
        for (let i = 0; i < footballTicks; i++) race.onTick(++tick, room);
        room.vf();
      }
      room.K = null;
      race.detach();
      return race.result;
    }

    const plain = run({});
    assert.equal(plain.detection.mode, 'racing', 'sam owal: wyścig');
    assert.equal(plain.detection.signals.footballShare, 0);

    const shortWarmup = run({ footballTicks: 600 });
    assert.equal(shortWarmup.detection.mode, 'racing', 'krótki mecz obok toru (1/3 czasu toru) nie zmienia wyniku');
    assert.equal(shortWarmup.detection.signals.footballShare, 0.33);

    const mostlyFootball = run({ footballTicks: 900 });
    assert.equal(mostlyFootball.detection.mode, 'football', 'mecze przez połowę czasu „toru”: sesja piłkarska');
    assert.deepEqual(mostlyFootball.sessions, []);

    const goalOnTrack = run({ goalOnOval: true });
    assert.equal(goalOnTrack.detection.mode, 'football', 'gol w grze „toru”: mapa z bramką, nie tor');
    assert.equal(goalOnTrack.detection.signals.mainGameGoals, 1);

    // Kopnięcia w grze toru: trening z piłką, gdy piłką gra co najmniej połowa kierowców (każdy ≥ 5 razy).
    const oneKicker = run({ kicks: [12, 0, 0, 0] });
    assert.equal(oneKicker.detection.mode, 'racing', 'jeden kopiący kierowca (jak rally z rekwizytem) nie zmienia wyniku');
    assert.equal(oneKicker.detection.signals.mainGameKickers, 1);
    assert.equal(oneKicker.detection.signals.mainGameDrivers, 4);

    const soloKicker = run({ kicks: [12] });
    assert.equal(soloKicker.detection.mode, 'unknown', 'jedyny gracz kopie piłkę: trening, nie wyścig');
    assert.deepEqual(soloKicker.sessions, []);

    const fewKicks = run({ kicks: [4, 4, 4, 4] });
    assert.equal(fewKicks.detection.mode, 'racing', 'pojedyncze kopnięcia (< 5 na kierowcę) to nie gra piłką');

    const training = run({ kicks: [9, 6, 0, 0] });
    assert.equal(training.detection.mode, 'unknown', 'połowa kierowców gra piłką: trening, nie wyścig');
    assert.equal(training.detection.signals.mainGameKickers, 2);
    assert.deepEqual(training.sessions, []);
  });

  it('mapa bez ścian dla aut to nie tor: pusty skrót, brak track, jazda w kółko solo to nie wyścig', async () => {
    const { createRaceStats, hashTrackGeometry, extractStadiumData, sha256Hex } = await loadCore();
    // Ten sam owal, tylko bez ścian zatrzymujących auto (zostaje pas mety: bariera KO, nie ściana).
    const walled = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    const open = { ...walled, name: 'Synthetic Open', segments: walled.segments.filter((s) => s.cGroup.includes('redKO')) };
    assert.equal(extractStadiumData(open).permanentWalls.length, 0);
    assert.equal(hashTrackGeometry(open), '', 'bez ścian: pusty skrót, nie sha256("[]")');
    assert.notEqual(hashTrackGeometry(walled), '');

    // Jeden kierowca, 3 okrążenia po 600 ticków (jak jazda solo na mapie treningowej). `knownTracks` ma wpis
    // z dawnym skrótem map bez ścian (sha256("[]")): nie może pasować.
    function run(stadium) {
      const p1 = { V: 1, w: 'd1', Kd: 'pl', ea: { $: 1 }, H: { a: { x: 0, y: -170 }, D: { x: 0, y: 0 } } };
      const room = makeFakeRoom(stadium, [p1]);
      const race = createRaceStats({ knownTracks: [{ id: 'old-empty', geometryHash: sha256Hex('[]'), direction: 'right' }] });
      race.attach(room);
      room.K = { Oa: 0, S: stadium };
      let theta = -Math.PI / 2;
      const omega = (2 * Math.PI) / 600;
      for (let tk = 1; tk <= 1800; tk++) {
        theta += omega;
        const pose = ovalPose(theta, omega);
        p1.H.a.x = pose.x; p1.H.a.y = pose.y;
        p1.H.D.x = pose.vx; p1.H.D.y = pose.vy;
        race.onTick(tk, room);
      }
      room.K = null;
      race.detach();
      return race.result;
    }

    const onTrack = run(walled);
    assert.equal(onTrack.detection.mode, 'racing', 'ta sama jazda na torze ze ścianami: wyścig');
    assert.equal(onTrack.detection.signals.hasWalls, true);
    assert.ok(onTrack.sessions.length > 0);

    const onOpen = run(open);
    assert.equal(onOpen.detection.mode, 'unknown', 'mapa bez ścian i bez bramek: nie wyścig');
    assert.equal(onOpen.detection.signals.hasWalls, false);
    assert.equal(onOpen.detection.signals.matchedKnownTrack, false);
    assert.equal(onOpen.detection.signals.loopDetected, false);
    assert.equal(onOpen.track, null);
    assert.deepEqual(onOpen.sessions, []);
  });

  it('syntetyczna powtórka no-walls (mapa treningowa, jazda solo w kółko) nie jest wyścigiem', async () => {
    const { analyzeReplay, createRaceStats, summarizeRace } = await loadCore();
    // scripts/make-synthetic-replays.js no-walls: stadion bez bramek i bez ścian dla aut, 4 okrążenia po 10 s.
    // Przed poprawką: racing, sesja solo z 3 okrążeniami, tor o skrócie sha256("[]").
    const race = createRaceStats();
    analyzeReplay(fs.readFileSync(path.join(FIXTURES, 'synthetic', 'no-walls.hbr2')), { collectors: [race] });
    const r = race.result;
    assert.equal(r.detection.mode, 'unknown');
    assert.equal(r.detection.signals.goalsCount, 0);
    assert.equal(r.detection.signals.hasWalls, false);
    assert.equal(r.detection.signals.loopDetected, false);
    assert.equal(r.track, null);
    assert.deepEqual(r.sessions, []);
    assert.equal(summarizeRace(r), null);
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

    // Karta listy powtórek (B-15): solo, 3 okrążenia, najlepsze jako czas i najszybsze okrążenie.
    const { summarizeRace } = await loadCore();
    const sum = summarizeRace(r);
    assert.equal(sum.v, 1);
    assert.equal(sum.sessions.length, 1);
    const [one] = sum.sessions;
    assert.deepEqual([one.type, one.laps, one.drivers], ['solo', 3, 1]);
    assert.deepEqual(one.podium, [{ nick: 'solo_driver', country: 'pl', laps: 3, timeMs: st.bestLapMs, gapMs: 0 }]);
    assert.deepEqual(one.fastest, { nick: 'solo_driver', ms: st.bestLapMs });

    // B-56: zarys toru (32–64 punkty całkowite, pętla bez powtórzenia pierwszego punktu) w wyniku i na karcie
    const outline = r.track.outline;
    assert.equal(outline.v, 1);
    assert.ok(outline.points.length >= 32 && outline.points.length <= 64, String(outline.points.length));
    assert.ok(outline.points.every((p) => p.length === 2 && Number.isInteger(p[0]) && Number.isInteger(p[1])));
    assert.notDeepEqual(outline.points[0], outline.points[outline.points.length - 1]);
    assert.deepEqual(sum.outline, outline);
  });

  it('trackOutline (B-56): okrąg o obwodzie ok. 3142 px = 63 punkty, krótki tor = 32, brak toru = null', async () => {
    const { TrackLine, trackOutline, summarizeRace } = await loadCore();
    const circle = (r, n) => new TrackLine(Array.from({ length: n }, (_, i) => ({ x: r * Math.cos((2 * Math.PI * i) / n), y: r * Math.sin((2 * Math.PI * i) / n) })));
    const big = trackOutline(circle(500, 400));
    assert.equal(big.points.length, 63); // round(3141,6 / 50) = 63
    assert.deepEqual(big.points[0], [500, 0]);
    for (const [x, y] of big.points) assert.ok(Math.abs(Math.hypot(x, y) - 500) < 2);
    assert.equal(trackOutline(circle(100, 100)).points.length, 32);
    assert.equal(trackOutline(null), null);
    // bez zarysu w wyniku karta nie ma pola outline
    const noTrack = summarizeRace({ detection: { mode: 'racing' }, track: { outline: null }, sessions: [{ type: 'solo', standings: [{ driverKey: 'a', lapsCompleted: 1, bestLapMs: 1000 }] }] });
    assert.equal('outline' in noTrack, false);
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

    // Karta listy powtórek (B-15): dwie sesje race, podium z czasem całkowitym i stratą.
    const { summarizeRace } = await loadCore();
    const sum = summarizeRace(r);
    assert.equal(sum.sessions.length, 2);
    const [s1, s2] = sum.sessions;
    const [fast, slow] = r.sessions[0].standings;
    assert.deepEqual([s1.type, s1.laps, s1.drivers], ['race', fast.lapsCompleted, 2]);
    assert.deepEqual(s1.podium.map((p) => [p.nick, p.country, p.timeMs, p.gapMs]),
      [['fast', 'pl', fast.totalTimeMs, fast.gapMs], ['slow', 'de', slow.totalTimeMs, slow.gapMs]]);
    assert.ok(s1.podium[1].gapMs > 0);
    const best = Math.min(fast.bestLapMs, slow.bestLapMs);
    assert.deepEqual(s1.fastest, { nick: fast.bestLapMs === best ? 'fast' : 'slow', ms: best });
    assert.equal(s2.podium[0].nick, 'slow');
  });

  it('summarizeRace: null bez wyścigu i bez okrążeń; najwyżej 10 sesji i 3 miejsca', async () => {
    const { summarizeRace, RACE_SUMMARY_MAX_SESSIONS } = await loadCore();
    for (const none of [null, undefined, {}, { detection: { mode: 'football' }, sessions: [] }, { detection: { mode: 'racing' }, sessions: [] }]) {
      assert.equal(summarizeRace(none), null);
    }
    const driver = (nick, laps, best) => ({ driverKey: nick, nation: null, lapsCompleted: laps, totalTimeMs: laps ? laps * best : null, bestLapMs: laps ? best : null, gapMs: null });
    const noLaps = { type: 'quali', standings: [driver('a', 0), driver('b', 0)] };
    assert.equal(summarizeRace({ detection: { mode: 'racing' }, sessions: [noLaps] }), null, 'sesja bez okrążeń nie trafia na kartę');
    const quali = { type: 'quali', standings: ['a', 'b', 'c', 'd', 'e'].map((n, i) => driver(n, 2, 40000 + i * 100)).concat([driver('f', 0)]) };
    const sum = summarizeRace({ detection: { mode: 'racing' }, sessions: [noLaps, ...new Array(12).fill(quali)] });
    assert.equal(sum.sessions.length, RACE_SUMMARY_MAX_SESSIONS);
    const [q] = sum.sessions;
    assert.equal(q.drivers, 6);
    assert.deepEqual(q.podium.map((p) => [p.nick, p.timeMs]), [['a', 40000], ['b', 40100], ['c', 40200]], 'quali: najlepsze okrążenie');
    assert.deepEqual(q.fastest, { nick: 'a', ms: 40000 });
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
    const d1 = { V: 1, w: 'tester', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -50, y: -170 }, D: { x: 0, y: 0 }, oa: { x: 0, y: 0 } } };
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
    evBoost.P = 0; evBoost.Sm = true; evBoost.ze = 1; evBoost.Ka = [null, null, null, null, 0.02, 0, null, null, null, null]; evBoost.Rc = [null, null, null];
    const omBoost = (2 * Math.PI) / 560;
    for (let i = 0; i < 580; i++) {
      tk++;
      if (i === 100) {
        evBoost.apply(room);
        race.onEvent(evBoost, tk - 1, room);
      }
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

  // Każdy przypadek to osobne okrążenie (600 ticków) jednego auta; `at`: ticki od początku okrążenia, w których bot
  // wysyła ob (jak w grze: ob, potem krok fizyki). Liczy się stan auta inny niż w mapie, nie samo zdarzenie (B-41).
  it('botModified: tylko zmiana, która działa na auto w czasie okrążenia', async () => {
    const { createRaceStats } = await loadCore();
    const { ob } = await loadHax();
    const C0 = 1 << 28;
    const RED = 2;
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    const ka = (o) => Array.from({ length: 10 }, (_, i) => o[i] ?? null);
    const drive = (cases, st = stadium) => {
      const H = { a: { x: -50, y: -170 }, D: { x: 0, y: 0 }, oa: { x: 0, y: 0 }, Z: 15, m: 0.5, aa: 0.5, Ca: 0.96, h: 39, v: RED };
      const car = { V: 1, w: 'tester', Kd: 'pl', ea: { $: 1, v: RED }, H };
      const room = makeFakeRoom(st, [car]);
      const race = createRaceStats();
      race.attach(room);
      room.K = { Oa: 0, S: st };
      let tk = 0;
      const om = (2 * Math.PI) / 600;
      let th = -Math.PI / 2 - 60 * om;
      const step = () => {
        tk++;
        th += om;
        const pose = ovalPose(th, om);
        Object.assign(H.a, { x: pose.x, y: pose.y });
        Object.assign(H.D, { x: pose.vx, y: pose.vy });
        race.onTick(tk, room);
      };
      for (let i = 0; i < 61; i++) step();
      for (const c of cases) {
        for (let i = 0; i < 600; i++) {
          if (c.at && c.at.includes(i)) {
            const e = new ob();
            e.P = 0; // host
            e.Sm = true;
            e.ze = 1;
            e.Ka = ka(c.ka ? c.ka(H) : {});
            e.Rc = [null, null, c.group ?? null];
            e.apply(room);
            race.onEvent(e, tk, room);
          }
          step();
        }
        Object.assign(H, { Z: 15, m: 0.5, aa: 0.5, v: RED }); // nowy dysk
        Object.assign(H.oa, { x: 0, y: 0 });
      }
      room.K = null;
      race.detach();
      const laps = race.result.sessions[0].laps;
      assert.equal(laps.length, cases.length);
      assert.ok(laps.every((l) => l.valid));
      laps.forEach((l, i) => assert.equal(l.botModified, cases[i].want, cases[i].name));
    };
    drive([
      { name: 'bez bota', want: false },
      { name: 'grawitacja 0 -> 0 (bez zmiany)', at: [100, 200, 300], ka: () => ({ 4: 0, 5: 0 }), want: false },
      { name: 'ten sam promień, odbicie i masa', at: [100], ka: () => ({ 6: 15, 7: 0.5, 8: 0.5 }), want: false },
      { name: 'ta sama prędkość (zapis float32)', at: [100, 101], ka: (H) => ({ 2: Math.fround(H.D.x), 3: Math.fround(H.D.y) }), want: false },
      { name: 'tłumienie: silnik i tak wpisuje wartość z mapy', at: [100], ka: () => ({ 9: 0.999 }), want: false },
      { name: 'duch (grupa c0, kwalifikacje bez zderzeń między autami)', at: [100], group: C0, want: false },
      { name: 'oznaczenie auta tuż przed metą', at: [590], ka: () => ({ 6: 10 }), group: C0, want: false },
      { name: 'grawitacja', at: [100], ka: () => ({ 4: 0.02 }), want: true },
      { name: 'prędkość o 1% większa', at: [100], ka: (H) => ({ 2: H.D.x * 1.01, 3: H.D.y * 1.01 }), want: true },
      { name: 'promień', at: [100], ka: () => ({ 6: 10 }), want: true },
      { name: 'masa', at: [100], ka: () => ({ 8: 0.1 }), want: true },
      { name: 'grawitacja tuż przed metą', at: [590], ka: () => ({ 4: 0.02 }), want: true }
    ]);
    // Auto inne niż w mapie już przed okrążeniem, bez żadnego ob w jego trakcie.
    const big = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    big.playerPhysics.radius = 12;
    drive([{ name: 'promień inny niż w mapie od początku', want: true }], big);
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

  // Jazda jednego auta: `move({ arc, line, goal, say })` składa trasę z łuków owalu i odcinków.
  async function runPath(move, { withGrid = false } = {}) {
    const { createRaceStats } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid });
    const d1 = { V: 1, w: 'd1', Kd: 'pl', ea: { $: 2 }, H: { a: { x: 0, y: -170 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [d1]);
    const race = createRaceStats();
    race.attach(room);
    room.K = { Oa: 0, S: stadium };
    let tk = 0;
    const to = (x, y) => {
      d1.H.D.x = x - d1.H.a.x; d1.H.D.y = y - d1.H.a.y;
      d1.H.a.x = x; d1.H.a.y = y;
      race.onTick(++tk, room);
    };
    // Łuk owalu od kąta `from` o `angle` (rad) przez `ticks` ticków.
    const arc = (from, angle, ticks) => {
      for (let i = 1; i <= ticks; i++) {
        const p = ovalPose(from + (angle * i) / ticks, 0);
        to(p.x, p.y);
      }
    };
    const line = (x1, y1, ticks) => {
      const x0 = d1.H.a.x;
      const y0 = d1.H.a.y;
      for (let i = 1; i <= ticks; i++) to(x0 + ((x1 - x0) * i) / ticks, y0 + ((y1 - y0) * i) / ticks);
    };
    move({ arc, line, goal: () => room.Ni(), say: (text) => room.Vl(text) });
    room.K = null;
    race.detach();
    return race.result;
  }

  it('pętla, którą auto prawie nie jeździ, to nie tor (trening na mapie ze ścianami)', async () => {
    const START = -Math.PI / 2 - 0.3;
    // Jedno pełne kółko, a potem jazda po całej mapie w różne strony (bez powtarzania tej samej trasy).
    const r = await runPath(({ arc, line }) => {
      arc(START, 2 * Math.PI + 0.6, 660);
      for (let k = 1; k <= 40; k++) line(220 * Math.sin(k * 2.4), 170 * Math.sin(k * 3.7), 100);
    });
    assert.equal(r.detection.signals.hasWalls, true);
    assert.ok(r.detection.signals.lineAlong < 0.6, 'mały udział jazdy wzdłuż pętli');
    assert.equal(r.detection.mode, 'unknown');
    assert.deepEqual(r.sessions, []);
    const withGoal = await runPath(({ arc, line, goal }) => {
      arc(START, 2 * Math.PI + 0.6, 660);
      goal();
      for (let k = 1; k <= 40; k++) line(220 * Math.sin(k * 2.4), 170 * Math.sin(k * 3.7), 100);
    });
    assert.equal(withGoal.detection.mode, 'football', 'gol na takiej mapie: piłka, nie wyścig');

    const laps = await runPath(({ arc }) => arc(START, 6 * Math.PI + 0.6, 1800));
    assert.equal(laps.detection.mode, 'racing');
    assert.ok(laps.detection.signals.lineNear > 0.95 && laps.detection.signals.lineAlong > 0.95);
  });

  it('tor z przeszkodami, na którym auta głównie krążą po polu, jest torem, gdy bot ogłasza czasy okrążeń', async () => {
    const TOP = -Math.PI / 2;
    // Trzy okrążenia, a po każdym długie próby na polu z przeszkodami przy torze (tam i z powrotem).
    const drive = (texts) => ({ arc, line, say }) => {
      arc(TOP - 0.3, 0.3, 30);
      for (let lap = 0; lap < 4; lap++) {
        arc(TOP, 2 * Math.PI, 600);
        if (texts[lap]) say(texts[lap]);
        for (let k = 0; k < 12; k++) {
          line(0, -120, 40);
          line(0, -170, 40);
        }
      }
      arc(TOP, 0.3, 30);
    };
    const times = ['d1: Lap: 10.001', 'd1: Lap: 10.002', 'd1: Lap: 10.003', null];
    const withBot = await runPath(drive(times));
    assert.ok(withBot.detection.signals.lineAlong < 0.6, 'jazda głównie poza kierunkiem pętli');
    assert.equal(withBot.detection.mode, 'racing');
    assert.ok(withBot.sessions.flatMap((s) => s.laps).filter((l) => l.valid).length >= 3);
    const noBot = await runPath(drive([]));
    assert.equal(noBot.detection.mode, 'unknown', 'bez ogłoszeń bota ta sama jazda to trening');
    const noLaps = await runPath(({ arc, line, say }) => {
      arc(TOP - 0.3, 2 * Math.PI + 0.6, 660);
      for (const t of times) if (t) say(t);
      for (let k = 1; k <= 40; k++) line(220 * Math.sin(k * 2.4), 170 * Math.sin(k * 3.7), 100);
    });
    assert.equal(noLaps.detection.mode, 'unknown', 'same ogłoszenia bez ważnych okrążeń nie wystarczą');
  });

  it('jedno pełne okrążenie wśród kręcenia się po torze jest okrążeniem, gdy mapa ma pola startowe', async () => {
    const TOP = -Math.PI / 2;
    // Postój, jedno okrążenie (pierwsze próby szukania pętli trafiają obok niego), potem małe kółko obok toru.
    const drive = ({ arc, line }) => {
      arc(TOP - 0.3, 0, 300);
      arc(TOP - 0.3, 2 * Math.PI + 0.6, 700);
      line(45, 90, 60);
      for (let i = 1; i <= 75; i++) line(-60 + 105 * Math.cos((i * Math.PI) / 30), 90 + 105 * Math.sin((i * Math.PI) / 30), 10);
    };
    const grid = await runPath(drive, { withGrid: true });
    assert.equal(grid.detection.signals.hasRegularGrid, true);
    assert.equal(grid.detection.mode, 'racing');
    const valid = grid.sessions.flatMap((s) => s.laps).filter((l) => l.valid);
    assert.equal(valid.length, 1);
    assert.ok(valid[0].timeMs > 10000 && valid[0].timeMs < 12000, 'czas pełnego okrążenia, nie małego kółka');
    const noGrid = await runPath(drive);
    assert.equal(noGrid.detection.mode, 'unknown', 'bez pól startowych to trening');
  });

  it('skrót przez środek toru nie jest ważnym okrążeniem', async () => {
    const TOP = -Math.PI / 2;
    const r = await runPath(({ arc, line }) => {
      arc(TOP - 0.3, 0.3, 30);
      arc(TOP, 2 * Math.PI, 600);
      arc(TOP, 2 * Math.PI, 600);
      arc(TOP, 2 * Math.PI, 600);
      // Skrót: z górnej prostej środkiem mapy na dolną i dalej torem przez metę (ok. 3/4 drogi pełnego okrążenia).
      const back = ovalPose(TOP + Math.PI + 0.5, 0);
      arc(TOP, 0.3, 30);
      line(back.x, back.y, 170);
      arc(TOP + Math.PI + 0.5, Math.PI - 0.5, 300);
      arc(TOP, 2 * Math.PI + 0.1, 610);
    });
    assert.equal(r.detection.mode, 'racing');
    const laps = r.sessions.flatMap((s) => s.laps);
    assert.equal(laps.length, 5);
    assert.deepEqual(laps.map((l) => l.valid), [true, true, true, false, true]);
  });

  it('mały skrót (ok. 84% drogi okrążenia) też nie jest ważnym okrążeniem', async () => {
    const TOP = -Math.PI / 2;
    const FROM = 0.6;
    const TO = 3.3;
    // Udział drogi: łuk owalu bez wyciętego odcinka plus cięciwa.
    const arcLen = (a, b) => {
      let len = 0;
      let p = ovalPose(a, 0);
      for (let i = 1; i <= 500; i++) {
        const q = ovalPose(a + ((b - a) * i) / 500, 0);
        len += Math.hypot(q.x - p.x, q.y - p.y);
        p = q;
      }
      return len;
    };
    const [p, q] = [ovalPose(TOP + FROM, 0), ovalPose(TOP + TO, 0)];
    const full = arcLen(TOP, TOP + 2 * Math.PI);
    const share = (full - arcLen(TOP + FROM, TOP + TO) + Math.hypot(q.x - p.x, q.y - p.y)) / full;
    assert.ok(share > 0.82 && share < 0.86, 'udział drogi ' + share);
    const r = await runPath(({ arc, line }) => {
      arc(TOP - 0.3, 0.3, 30);
      for (let i = 0; i < 9; i++) arc(TOP, 2 * Math.PI, 600);
      arc(TOP, FROM, 90);
      line(q.x, q.y, 130);
      arc(TOP + TO, 2 * Math.PI - TO, 300);
      arc(TOP, 2 * Math.PI + 0.1, 610);
    });
    const laps = r.sessions.flatMap((s) => s.laps);
    assert.deepEqual(laps.map((l) => l.valid), [...Array(9).fill(true), false, true]);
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

  it('wybiera aktywnie najdłuższą grę i szuka pętli w kolejnych grach po długiej pauzie', async () => {
    const { createRaceStats } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    const d1 = { V: 1, w: 'driver', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -60, y: -170 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [d1]);
    const race = createRaceStats();
    race.attach(room);

    // Gra 1: 400 s pauzy + 20 s krótkiej jazdy (bez pełnego okrążenia)
    let tk = 0;
    room.K = { Oa: 1, S: stadium };
    for (let i = 0; i < 24000; i++) {
      tk++;
      race.onTick(tk, room);
    }
    room.K.Oa = 0;
    for (let i = 0; i < 1200; i++) {
      tk++;
      const th = -Math.PI / 2 - 0.3 + (1.2 * (i + 1)) / 1200;
      const pose = ovalPose(th, 1.2 / 1200);
      d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }
    room.K = null;
    race.onTick(++tk, room);

    // Gra 2: 20 s czystej jazdy z pełnymi okrążeniami
    d1.H.a.x = -60; d1.H.a.y = -170; d1.H.D.x = 0; d1.H.D.y = 0;
    room.K = { Oa: 0, S: stadium };
    for (let i = 0; i < 60; i++) {
      tk++;
      const pose = ovalPose(-Math.PI / 2 - 0.3 + (0.3 * (i + 1)) / 60, 0.3 / 60);
      d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }
    const om = (2 * Math.PI) / 600;
    let th = -Math.PI / 2;
    for (let i = 0; i < 1200; i++) {
      tk++;
      th += om;
      const pose = ovalPose(th, om);
      d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
      race.onTick(tk, room);
    }
    room.K = null;
    race.detach();

    assert.equal(race.result.detection.mode, 'racing');
    assert.ok(race.result.sessions.some((s) => s.laps.filter((l) => l.valid).length === 2));
  });

  it('łączy wieloczęściowy wyścig mimo zmiany ściany na tym samym stadionie i pomija Podium', async () => {
    const { createRaceStats } = await loadCore();
    const sSprint = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    const sLastOut = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    // Dodatkowa ściana zamykająca pit-lane w Last-Out -> inny geometryHash, ta sama nazwa stadionu
    const vIdx = sLastOut.vertexes.length;
    sLastOut.vertexes.push({ x: -20, y: -250 }, { x: -20, y: -230 });
    sLastOut.segments.push({ v0: vIdx, v1: vIdx + 1, cMask: ['red', 'blue'], cGroup: ['wall'], vis: true, color: '333333' });
    const sPodium = {
      name: 'Podium',
      width: 300,
      height: 200,
      cameraFollow: 'ball',
      redSpawnPoints: [[-40, 0]],
      blueSpawnPoints: [[40, 0]],
      vertexes: [{ x: -100, y: -100 }, { x: 100, y: 100 }],
      segments: [{ v0: 0, v1: 1, cMask: ['all'], cGroup: ['wall'], vis: true, color: 'ffffff' }],
      goals: []
    };

    const d1 = { V: 1, w: 'd1', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -60, y: -170 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(sSprint, [d1]);
    const race = createRaceStats();
    race.attach(room);

    let tk = 0;
    const driveLap = (stadium) => {
      room.S = stadium;
      room.K = { Oa: 0, S: stadium };
      for (let i = 0; i < 60; i++) {
        tk++;
        const pose = ovalPose(-Math.PI / 2 - 0.3 + (0.3 * (i + 1)) / 60, 0.3 / 60);
        d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
        race.onTick(tk, room);
      }
      const om = (2 * Math.PI) / 600;
      let th = -Math.PI / 2;
      for (let i = 0; i < 600; i++) {
        tk++;
        th += om;
        const pose = ovalPose(th, om);
        d1.H.a.x = pose.x; d1.H.a.y = pose.y; d1.H.D.x = pose.vx; d1.H.D.y = pose.vy;
        race.onTick(tk, room);
      }
      room.K = null;
      race.onTick(++tk, room);
    };

    driveLap(sSprint);
    driveLap(sLastOut);

    // Gra Podium -> powinna zostać pominięta
    room.S = sPodium;
    room.K = { Oa: 0, S: sPodium };
    for (let i = 0; i < 400; i++) {
      tk++;
      d1.H.a.x = -50 + i * 0.3; d1.H.a.y = 0; d1.H.D.x = 0.3; d1.H.D.y = 0;
      race.onTick(tk, room);
    }
    room.K = null;
    race.detach();

    assert.equal(race.result.sessions.length, 2);
    assert.equal(race.result.sessions[0].laps.length, 1);
    assert.equal(race.result.sessions[1].laps.length, 1);
  });

  it('zalicza ostatnie okrążenie przy despawnie auta tuż przed środkiem linii mety (promień 15 u)', async () => {
    const { createRaceStats } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: true });
    const d1 = { V: 1, w: 'winner', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -60, y: -190 }, D: { x: 0, y: 0 } } };
    const d2 = { V: 2, w: 'second', Kd: 'de', ea: { $: 2 }, H: { a: { x: -75, y: -140 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [d1, d2]);
    const race = createRaceStats();
    race.attach(room);
    room.K = { Oa: 0, S: stadium };

    let tk = 0;
    for (let i = 0; i < 30; i++) {
      tk++;
      race.onTick(tk, room);
    }
    // 2 okrążenia po ~600 ticków: d1 jedzie minimalnie szybciej, ale znika z toru przy x = -2 (przed x = 0)
    const om1 = (2 * Math.PI * 2 + 0.25) / 1200;
    const om2 = (2 * Math.PI * 2 + 0.25) / 1240;
    for (let i = 1; i <= 1280; i++) {
      tk++;
      if (d1.H) {
        const th1 = -Math.PI / 2 - 0.25 + om1 * i;
        const p1 = ovalPose(th1, om1);
        // Gdy d1 zbliży się do x = -2 na 2. okrążeniu (i ~ 1196..1200), despawn przed x = 0!
        if (i > 1180 && p1.x >= -2) {
          d1.H = null;
        } else {
          d1.H.a.x = p1.x; d1.H.a.y = p1.y; d1.H.D.x = p1.vx; d1.H.D.y = p1.vy;
        }
      }
      if (i <= 1250) {
        const th2 = -Math.PI / 2 - 0.25 + om2 * i;
        const p2 = ovalPose(th2, om2);
        d2.H.a.x = p2.x; d2.H.a.y = p2.y; d2.H.D.x = p2.vx; d2.H.D.y = p2.vy;
      } else {
        d2.H.D.x = 0; d2.H.D.y = 0;
      }
      race.onTick(tk, room);
    }
    room.K = null;
    race.detach();

    const s = race.result.sessions[0];
    assert.equal(s.standings[0].driverKey, 'winner');
    assert.equal(s.standings[0].lapsCompleted, 2);
    assert.equal(s.standings[1].driverKey, 'second');
    assert.equal(s.standings[1].lapsCompleted, 2);
  });

  it('klasyfikuje przejazd z 1 aktywnym kierowcą i stojącym sędzią jako quali', async () => {
    const { createRaceStats } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    stadium.blueSpawnPoints = [[-60, -190], [-75, -140]];
    const driver = { V: 1, w: 'quali_drv', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -60, y: -190 }, D: { x: 0, y: 0 } } };
    const ref = { V: 2, w: 'referee', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -75, y: -140 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [driver, ref]);
    const race = createRaceStats();
    race.attach(room);
    room.K = { Oa: 0, S: stadium };

    let tk = 0;
    for (let i = 0; i < 15; i++) {
      tk++;
      race.onTick(tk, room);
    }
    // Sędzia lekko zjeżdża na bok po starcie i stoi, a kierowca robi 2 okrążenia
    const om = (2 * Math.PI) / 600;
    let th = -Math.PI / 2 - 0.25;
    for (let i = 0; i < 1300; i++) {
      tk++;
      th += om;
      const p = ovalPose(th, om);
      driver.H.a.x = p.x; driver.H.a.y = p.y; driver.H.D.x = p.vx; driver.H.D.y = p.vy;
      if (i < 10) {
        ref.H.a.y -= 2;
        ref.H.D.y = -2;
      } else {
        ref.H.D.x = 0; ref.H.D.y = 0;
      }
      race.onTick(tk, room);
    }
    room.K = null;
    race.detach();

    const s = race.result.sessions[0];
    assert.equal(s.type, 'quali');
    assert.ok(s.laps.length >= 2);
    assert.ok(s.laps.every((l) => l.standingStart === false));
    assert.equal(s.standings[0].driverKey, 'quali_drv');
    assert.equal(s.standings[0].gridPos, null);
  });

  it('odfiltrowuje krótki falstart 0L oraz pomija dojazd na grid przy greenTick', async () => {
    const { createRaceStats } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: true });
    const d1 = { V: 1, w: 'p1', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -200, y: -190 }, D: { x: 0, y: 0 } } };
    const d2 = { V: 2, w: 'p2', Kd: 'de', ea: { $: 2 }, H: { a: { x: -215, y: -140 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [d1, d2]);
    const race = createRaceStats();
    race.attach(room);

    // Gra 1: 10 s falstart (0 okrążeń)
    let tk = 0;
    room.K = { Oa: 0, S: stadium };
    for (let i = 0; i < 600; i++) {
      tk++;
      d1.H.a.x += 0.3; d1.H.D.x = 0.3;
      d2.H.a.x += 0.3; d2.H.D.x = 0.3;
      race.onTick(tk, room);
    }
    room.K = null;
    race.onTick(++tk, room);

    // Gra 2: dojazd 3 s z paddoku na grid -> postój 90 ticków -> właściwy start 2 okrążeń (ok. 1200 ticków = 20 s)
    d1.H.a.x = -200; d1.H.a.y = -190; d1.H.D.x = 0; d1.H.D.y = 0;
    d2.H.a.x = -215; d2.H.a.y = -140; d2.H.D.x = 0; d2.H.D.y = 0;
    room.K = { Oa: 0, S: stadium };
    for (let i = 0; i < 180; i++) {
      tk++;
      d1.H.a.x += 0.78; d1.H.D.x = 1.5;
      d2.H.a.x += 0.78; d2.H.D.x = 1.5;
      race.onTick(tk, room);
    }
    for (let i = 0; i < 90; i++) {
      tk++;
      d1.H.D.x = 0; d1.H.D.y = 0;
      d2.H.D.x = 0; d2.H.D.y = 0;
      race.onTick(tk, room);
    }
    const om = (2 * Math.PI * 2 + 0.3) / 1200;
    for (let i = 1; i <= 1220; i++) {
      tk++;
      const p1 = ovalPose(-Math.PI / 2 - 0.25 + om * i, om);
      const p2 = ovalPose(-Math.PI / 2 - 0.30 + om * i, om);
      d1.H.a.x = p1.x; d1.H.a.y = p1.y; d1.H.D.x = p1.vx; d1.H.D.y = p1.vy;
      d2.H.a.x = p2.x; d2.H.a.y = p2.y; d2.H.D.x = p2.vx; d2.H.D.y = p2.vy;
      race.onTick(tk, room);
    }
    room.K = null;
    race.detach();

    assert.equal(race.result.sessions.length, 1);
    const s = race.result.sessions[0];
    assert.equal(s.type, 'race');
    assert.ok(s.standings[0].totalTimeMs >= 19500 && s.standings[0].totalTimeMs <= 21000);
  });

  it('gridPos bez regularGrid liczy pozycję z postoju tuż przed greenTick zamiast z paddoku', async () => {
    const { createRaceStats } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: false });
    // W paddoku przy startTick: fromBack jest bliżej mety (-180), fromFront dalej (-240),
    // ale przed właściwym startem zatrzymują się na gridzie odwrotnie (-60 vs -120).
    const fromBack = { V: 1, w: 'from_back', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -180, y: -190 }, D: { x: 0, y: 0 } } };
    const fromFront = { V: 2, w: 'from_front', Kd: 'de', ea: { $: 2 }, H: { a: { x: -240, y: -140 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [fromBack, fromFront]);
    const race = createRaceStats();
    race.attach(room);
    room.K = { Oa: 0, S: stadium };

    let tk = 0;
    // Dojazd na grid przez 60 ticków: fromFront jedzie na P1 (-60), fromBack na P2 (-120)
    for (let i = 0; i < 60; i++) {
      tk++;
      fromBack.H.a.x += 1.0; fromBack.H.D.x = 1.5;
      fromFront.H.a.x += 3.0; fromFront.H.D.x = 3.0;
      race.onTick(tk, room);
    }
    // Postój na gridzie 90 ticków
    for (let i = 0; i < 90; i++) {
      tk++;
      fromBack.H.D.x = 0; fromBack.H.D.y = 0;
      fromFront.H.D.x = 0; fromFront.H.D.y = 0;
      race.onTick(tk, room);
    }
    // Właściwy start: 2 okrążenia
    const om = (2 * Math.PI * 2 + 0.3) / 1200;
    for (let i = 1; i <= 1220; i++) {
      tk++;
      const p1 = ovalPose(-Math.PI / 2 - 0.25 + om * i, om);
      const p2 = ovalPose(-Math.PI / 2 - 0.45 + om * i, om);
      fromFront.H.a.x = p1.x; fromFront.H.a.y = p1.y; fromFront.H.D.x = p1.vx; fromFront.H.D.y = p1.vy;
      fromBack.H.a.x = p2.x; fromBack.H.a.y = p2.y; fromBack.H.D.x = p2.vx; fromBack.H.D.y = p2.vy;
      race.onTick(tk, room);
    }
    room.K = null;
    race.detach();

    const s = race.result.sessions[0];
    const gFront = s.standings.find((x) => x.driverKey === 'from_front');
    const gBack = s.standings.find((x) => x.driverKey === 'from_back');
    assert.equal(gFront.gridPos, 1);
    assert.equal(gBack.gridPos, 2);
  });

  it('gridPos na mapie z regularGrid zachowuje kolejność pól spawn mimo cofniętego P1 po wewnętrznej', async () => {
    const { createRaceStats } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: true });
    // P1 (spawns[0]) cofnięty w x względem P2 (spawns[1]), jak na torze z pierwszym zakrętem po prawej:
    stadium.blueSpawnPoints = [[-80, -140], [-60, -190], [-130, -140], [-110, -190]];
    const p1 = { V: 1, w: 'pole_inside', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -80, y: -140 }, D: { x: 0, y: 0 } } };
    const p2 = { V: 2, w: 'p2_outside', Kd: 'de', ea: { $: 2 }, H: { a: { x: -60, y: -190 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [p1, p2]);
    const race = createRaceStats();
    race.attach(room);
    room.K = { Oa: 0, S: stadium };

    let tk = 0;
    for (let i = 0; i < 30; i++) {
      tk++;
      race.onTick(tk, room);
    }
    const om = (2 * Math.PI * 2 + 0.3) / 1200;
    for (let i = 1; i <= 1220; i++) {
      tk++;
      const a1 = ovalPose(-Math.PI / 2 - 0.30 + om * i, om);
      const a2 = ovalPose(-Math.PI / 2 - 0.25 + om * i, om);
      p1.H.a.x = a1.x; p1.H.a.y = a1.y; p1.H.D.x = a1.vx; p1.H.D.y = a1.vy;
      p2.H.a.x = a2.x; p2.H.a.y = a2.y; p2.H.D.x = a2.vx; p2.H.D.y = a2.vy;
      race.onTick(tk, room);
    }
    room.K = null;
    race.detach();

    const s = race.result.sessions[0];
    assert.equal(s.standings.find((x) => x.driverKey === 'pole_inside').gridPos, 1);
    assert.equal(s.standings.find((x) => x.driverKey === 'p2_outside').gridPos, 2);
  });

  it('pauza na początku nagrania przed startem nadal klasyfikuje sesję jako race z gridPos', async () => {
    const { createRaceStats } = await loadCore();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: true });
    const p1 = { V: 1, w: 'paused_p1', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -60, y: -155 }, D: { x: 0, y: 0 } } };
    const p2 = { V: 2, w: 'paused_p2', Kd: 'de', ea: { $: 2 }, H: { a: { x: -90, y: -185 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [p1, p2]);
    const race = createRaceStats();
    race.attach(room);
    room.K = { Oa: 1, S: stadium };

    let tk = 0;
    // Początkowa pauza 200 ticków zanim pojawi się pierwsza aktywna klatka
    for (let i = 0; i < 200; i++) {
      tk++;
      race.onTick(tk, room);
    }
    room.K.Oa = 0;
    for (let i = 0; i < 30; i++) {
      tk++;
      race.onTick(tk, room);
    }
    const om = (2 * Math.PI * 2 + 0.3) / 1200;
    for (let i = 1; i <= 1220; i++) {
      tk++;
      const a1 = ovalPose(-Math.PI / 2 - 0.20 + om * i, om);
      const a2 = ovalPose(-Math.PI / 2 - 0.35 + om * i, om);
      p1.H.a.x = a1.x; p1.H.a.y = a1.y; p1.H.D.x = a1.vx; p1.H.D.y = a1.vy;
      p2.H.a.x = a2.x; p2.H.a.y = a2.y; p2.H.D.x = a2.vx; p2.H.D.y = a2.vy;
      race.onTick(tk, room);
    }
    room.K = null;
    race.detach();

    const s = race.result.sessions[0];
    assert.equal(s.type, 'race');
    const r1 = s.standings.find((x) => x.driverKey === 'paused_p1');
    const r2 = s.standings.find((x) => x.driverKey === 'paused_p2');
    assert.equal(r1.gridPos, 1);
    assert.equal(r2.gridPos, 2);
    assert.ok(r1.lapsCompleted >= 1);
    assert.ok(r2.lapsCompleted >= 1);
  });

  it('wykrywanie botów-klientów (B-57): race z botem P1, quali i solo, summarizeRace bez zmiany wersji', async () => {
    const { createRaceStats, summarizeRace, RACE_SUMMARY_VERSION } = await loadCore();
    const { Ga } = await loadHax();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: true });

    const sendGa = (race, room, tk, id, bits) => {
      const ev = new Ga();
      ev.P = id;
      ev.input = bits;
      race.onEvent(ev, tk, room);
    };

    // 1. Wyścig (3 kierowców): auto_fast (bot 2-bitowy, wygrywa P1 i najszybsze okrążenie) + h1, h2 (ludzie 1-bit)
    const bot = { V: 1, w: 'auto_fast', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -60, y: -190 }, D: { x: 0, y: 0 } } };
    const h1 = { V: 2, w: 'human_one', Kd: 'de', ea: { $: 2 }, H: { a: { x: -75, y: -140 }, D: { x: 0, y: 0 } } };
    const h2 = { V: 3, w: 'human_two', Kd: 'fr', ea: { $: 2 }, H: { a: { x: -110, y: -190 }, D: { x: 0, y: 0 } } };
    const room = makeFakeRoom(stadium, [bot, h1, h2]);
    const race = createRaceStats();
    race.attach(room);
    room.K = { Oa: 0, S: stadium };

    let tk = 0;
    for (let i = 0; i < 30; i++) {
      tk++;
      race.onTick(tk, room);
    }
    // 1500 ticków = 25 s (> 20 s minimum): bot kończy 2 okrążenia szybciej niż ludzie
    const totalTicks = 1500;
    const omBot = (2 * Math.PI * 2 + 0.35) / 1400;
    const omH1 = (2 * Math.PI * 2 + 0.35) / 1460;
    const omH2 = (2 * Math.PI * 2 + 0.35) / 1490;
    const botSeq = [1, 1 + 4, 2 + 8, 2, 1 + 8, 4]; // co krok zmiana >= 2 bitów w ~40% przejść
    const humanSeq = [1, 1 + 4, 4, 2 + 4, 2, 2 + 8, 8, 1 + 8]; // 1-bitowe przejścia (kod Graya)
    for (let i = 1; i <= totalTicks; i++) {
      tk++;
      const pB = ovalPose(-Math.PI / 2 - 0.25 + omBot * Math.min(i, 1400), i <= 1400 ? omBot : 0);
      const p1 = ovalPose(-Math.PI / 2 - 0.30 + omH1 * Math.min(i, 1460), i <= 1460 ? omH1 : 0);
      const p2 = ovalPose(-Math.PI / 2 - 0.35 + omH2 * Math.min(i, 1490), i <= 1490 ? omH2 : 0);
      bot.H.a.x = pB.x; bot.H.a.y = pB.y; bot.H.D.x = pB.vx; bot.H.D.y = pB.vy;
      h1.H.a.x = p1.x; h1.H.a.y = p1.y; h1.H.D.x = p1.vx; h1.H.D.y = p1.vy;
      h2.H.a.x = p2.x; h2.H.a.y = p2.y; h2.H.D.x = p2.vx; h2.H.D.y = p2.vy;
      if (i % 10 === 0) sendGa(race, room, tk, 1, botSeq[(i / 10) % botSeq.length]);
      if (i % 30 === 0) {
        sendGa(race, room, tk, 2, humanSeq[(i / 30) % humanSeq.length]);
        sendGa(race, room, tk, 3, humanSeq[(i / 30) % humanSeq.length]);
      }
      race.onTick(tk, room);
    }
    room.K = null;
    race.detach();

    const sRace = race.result.sessions[0];
    assert.equal(sRace.type, 'race');
    assert.equal(sRace.standings[0].driverKey, 'auto_fast');
    assert.equal(sRace.standings[0].suspectedBot, true);
    assert.equal(sRace.standings[1].driverKey, 'human_one');
    assert.equal(sRace.standings[1].suspectedBot, false);
    assert.equal(sRace.standings[2].suspectedBot, false);

    const sumRace = summarizeRace(race.result);
    assert.equal(RACE_SUMMARY_VERSION, 1);
    assert.equal(sumRace.v, 1);
    assert.equal(sumRace.sessions[0].podium[0].nick, 'auto_fast', 'bot zostaje P1 na podium');
    assert.equal(sumRace.sessions[0].fastest.nick, 'human_one', 'fastest pomija podejrzanego bota');

    // API 1.1 (decyzja 51): pole `race` w toStatsV1 z tego samego wyniku: bot w klasyfikacji, poza fastestLap
    const { toStatsV1 } = await loadCore();
    const v1Race = toStatsV1({ matches: [], race: race.result }, new Uint8Array(0)).race;
    assert.equal(v1Race.sessions.length, 1);
    assert.equal(v1Race.sessions[0].type, 'race');
    assert.equal(v1Race.sessions[0].drivers, sRace.standings.length);
    assert.deepEqual(v1Race.sessions[0].standings.map((d) => d.nick), sRace.standings.map((d) => d.driverKey));
    assert.deepEqual(v1Race.sessions[0].standings.map((d) => d.pos), sRace.standings.map((_, i) => i + 1));
    assert.equal(v1Race.sessions[0].standings[0].suspectedBot, true);
    assert.equal(v1Race.sessions[0].fastestLap.nick, 'human_one');
    assert.equal(v1Race.sessions[0].fastestLap.ms, sumRace.sessions[0].fastest.ms);

    // 2. Quali z botem na P1: podium z botem, fastest należy do człowieka
    const qBot = { V: 1, w: 'q_bot', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -50, y: -170 }, D: { x: 4, y: 0 } } };
    const qHum = { V: 2, w: 'q_hum', Kd: 'de', ea: { $: 2 }, H: null };
    const qRoom = makeFakeRoom(stadium, [qBot, qHum]);
    const qRace = createRaceStats();
    qRace.attach(qRoom);
    qRoom.K = { Oa: 0, S: stadium };
    for (let t = 1; t <= 1600; t++) {
      const pB = ovalPose(-Math.PI / 2 - 0.2 + t * ((2 * Math.PI) / 560), (2 * Math.PI) / 560);
      qBot.H.a.x = pB.x; qBot.H.a.y = pB.y; qBot.H.D.x = pB.vx; qBot.H.D.y = pB.vy;
      if (t === 200) qHum.H = { a: { x: -50, y: -170 }, D: { x: 4, y: 0 } };
      if (t >= 200) {
        const pH = ovalPose(-Math.PI / 2 - 0.2 + (t - 200) * ((2 * Math.PI) / 620), (2 * Math.PI) / 620);
        qHum.H.a.x = pH.x; qHum.H.a.y = pH.y; qHum.H.D.x = pH.vx; qHum.H.D.y = pH.vy;
        if (t % 30 === 0) sendGa(qRace, qRoom, t, 2, humanSeq[(t / 30) % humanSeq.length]);
      }
      if (t % 12 === 0) sendGa(qRace, qRoom, t, 1, botSeq[(t / 12) % botSeq.length]);
      qRace.onTick(t, qRoom);
    }
    qRoom.K = null;
    qRace.detach();
    const sumQuali = summarizeRace(qRace.result);
    assert.equal(qRace.result.sessions[0].type, 'quali');
    assert.equal(sumQuali.sessions[0].podium[0].nick, 'q_bot');
    assert.equal(sumQuali.sessions[0].fastest.nick, 'q_hum');

    // 3. Tryb solo: (a) multiBitShare >= 15%, (b) nadludzkie tempo 1-bitowe >= 1200/min (np. zmiana co 2 ticki = 1800/min)
    for (const modeCase of ['multibit', 'superhuman']) {
      const solo = { V: 1, w: 'solo_' + modeCase, Kd: 'pl', ea: { $: 2 }, H: { a: { x: -60, y: -170 }, D: { x: 0, y: 0 } } };
      const sRoom = makeFakeRoom(makeOvalStadium({ withFinishStripes: true, withGrid: false }), [solo]);
      const sRace = createRaceStats();
      sRace.attach(sRoom);
      sRoom.K = { Oa: 0, S: sRoom.S };
      const om = (2 * Math.PI) / 650;
      for (let t = 1; t <= 1400; t++) {
        const pose = ovalPose(-Math.PI / 2 - 0.2 + t * om, om);
        solo.H.a.x = pose.x; solo.H.a.y = pose.y; solo.H.D.x = pose.vx; solo.H.D.y = pose.vy;
        if (modeCase === 'multibit' && t % 15 === 0) {
          sendGa(sRace, sRoom, t, 1, botSeq[(t / 15) % botSeq.length]);
        }
        if (modeCase === 'superhuman' && t % 2 === 0) {
          sendGa(sRace, sRoom, t, 1, humanSeq[(t / 2) % humanSeq.length]);
        }
        sRace.onTick(t, sRoom);
      }
      sRoom.K = null;
      sRace.detach();
      const sSolo = sRace.result.sessions[0];
      assert.equal(sSolo.type, 'solo');
      assert.equal(sSolo.standings[0].suspectedBot, true, `solo ${modeCase} powinien wykryć bota`);
      const sumSolo = summarizeRace(sRace.result);
      assert.equal(sumSolo.sessions[0].podium.length, 1, 'w solo sam bot zostaje na podium');
      assert.equal(sumSolo.sessions[0].fastest, null, 'gdy okrążenie mają tylko boty, fastest === null');
    }
  });

  it('zabezpieczenia przed fałszywymi alarmami u ludzi: karting 300/min, spam strzału, lag dt=0, 5% multi-bit, < 20 s', async () => {
    const { createRaceStats } = await loadCore();
    const { Ga } = await loadHax();
    const stadium = makeOvalStadium({ withFinishStripes: true, withGrid: true });
    const sendGa = (race, room, tk, id, bits) => {
      const ev = new Ga();
      ev.P = id;
      ev.input = bits;
      race.onEvent(ev, tk, room);
    };

    const kart = { V: 1, w: 'kart_fast', Kd: 'pl', ea: { $: 2 }, H: { a: { x: -60, y: -190 }, D: { x: 0, y: 0 } } };
    const kicker = { V: 2, w: 'kick_spam', Kd: 'de', ea: { $: 2 }, H: { a: { x: -75, y: -140 }, D: { x: 0, y: 0 } } };
    const lagger = { V: 3, w: 'lag_dt0', Kd: 'fr', ea: { $: 2 }, H: { a: { x: -110, y: -190 }, D: { x: 0, y: 0 } } };
    const occasional = { V: 4, w: 'occasional_2bit', Kd: 'es', ea: { $: 2 }, H: { a: { x: -125, y: -140 }, D: { x: 0, y: 0 } } };
    const shortStay = { V: 5, w: 'short_20s', Kd: 'it', ea: { $: 2 }, H: { a: { x: -60, y: -190 }, D: { x: 0, y: 0 } } };

    const drivers = [kart, kicker, lagger, occasional, shortStay];
    const room = makeFakeRoom(stadium, drivers);
    const race = createRaceStats();
    race.attach(room);
    room.K = { Oa: 0, S: stadium };

    const gray = [1, 1 + 4, 4, 2 + 4, 2, 2 + 8, 8, 1 + 8];
    const om = (2 * Math.PI * 2) / 1500;
    for (let t = 1; t <= 1500; t++) {
      drivers.forEach((d, idx) => {
        if (idx === 4 && t > 900) { d.H = null; return; } // shortStay gra tylko 15 s (< 20 s)
        const pose = ovalPose(-Math.PI / 2 - 0.25 + t * om - idx * 0.04, om);
        d.H.a.x = pose.x; d.H.a.y = pose.y; d.H.D.x = pose.vx; d.H.D.y = pose.vy;
      });
      // kart_fast: zmiana 1-bitowa co 12 ticków = 300/min, 0% multi-bit
      if (t % 12 === 0) sendGa(race, room, t, 1, gray[(t / 12) % gray.length]);
      // kick_spam: ~120/min kierunków + 450/min zmian bitu 16 (strzał/hamulec)
      if (t % 8 === 0) {
        const dir = gray[Math.floor(t / 30) % gray.length];
        const kickBit = (t / 8) % 2 === 0 ? 16 : 0;
        sendGa(race, room, t, 2, dir | kickBit);
      }
      // lag_dt0: paczki po 3 zdarzenia 1-bitowe w tym samym ticku (dt === 0) co 45 ticków
      if (t % 45 === 0) {
        const base = Math.floor(t / 45) * 3;
        sendGa(race, room, t, 3, gray[base % gray.length]);
        sendGa(race, room, t, 3, gray[(base + 1) % gray.length]);
        sendGa(race, room, t, 3, gray[(base + 2) % gray.length]);
      }
      // occasional_2bit: ~120/min, 1 na 20 przejść (~5% < 15%) ma przeskok 2-bitowy (1 -> 2)
      if (t % 30 === 0) {
        const step = t / 30;
        const val = step % 20 === 0 ? 2 : (step % 20 === 19 ? 1 : gray[step % gray.length]);
        sendGa(race, room, t, 4, val);
      }
      // short_20s: przez 15 s (< 20 s) wysyła nawet 50% multi-bit -> mimo to false
      if (t <= 900 && t % 15 === 0) {
        sendGa(race, room, t, 5, t % 30 === 0 ? 1 + 4 : 2 + 8);
      }
      race.onTick(t, room);
    }
    room.K = null;
    race.detach();

    const s = race.result.sessions[0];
    assert.equal(s.standings.length, 5);
    for (const st of s.standings) {
      assert.equal(st.suspectedBot, false, `${st.driverKey} nie powinien być oznaczony jako suspectedBot`);
    }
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
