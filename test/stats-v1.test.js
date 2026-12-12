// Testy przelicznika toStatsV1 w @hbra/replay-core (plan-api.md, schemat v1.2).
//   npm test
//   HBRA_UPDATE_FIXTURES=1 npm test
'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

let core;
const loadCore = async () => (core ??= await import('@hbra/replay-core'));

const FIXTURES = path.join(__dirname, 'fixtures');
const SYNTHETIC = path.join(FIXTURES, 'synthetic');
const SAMPLES = ['2020-05-07', 'HBReplay-2020-04-02-23h11m'];
const UPDATE = process.env.HBRA_UPDATE_FIXTURES === '1';

function readBytes(filePath) {
  return new Uint8Array(fs.readFileSync(filePath));
}

describe('toStatsV1: sha256Hex na bajtach binarnych', () => {
  it('sha256Hex obsługuje Uint8Array oraz ArrayBuffer tak samo jak node:crypto', async () => {
    const { sha256Hex } = await loadCore();
    const bytes = readBytes(path.join(FIXTURES, 'HBReplay-2020-04-02-23h11m.hbr2'));
    const expected = crypto.createHash('sha256').update(bytes).digest('hex');
    assert.equal(sha256Hex(bytes), expected);
    assert.equal(sha256Hex(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), expected);
    assert.equal(sha256Hex(new Uint8Array(0)), crypto.createHash('sha256').update(Buffer.alloc(0)).digest('hex'));
  });
});

describe('toStatsV1: próbki publiczne i niezmienniki', () => {
  for (const name of SAMPLES) {
    it(`${name}: zgodność z *.v1.expected.json, collectPlayerPos: false i sumy graczy == drużyn`, async () => {
      const { analyzeReplay, toStatsV1, STATS_V1_SCHEMA_VERSION, ANALYZER_VERSION } = await loadCore();
      const bytes = readBytes(path.join(FIXTURES, name + '.hbr2'));
      const fullResult = analyzeReplay(bytes, { positionsEvery: 0 });
      const leanResult = analyzeReplay(bytes, { collectPlayerPos: false });
      const actual = JSON.parse(JSON.stringify(toStatsV1(fullResult, bytes)));
      const actualLean = JSON.parse(JSON.stringify(toStatsV1(leanResult, bytes)));

      assert.deepEqual(actualLean, actual);
      assert.equal(actual.schemaVersion, STATS_V1_SCHEMA_VERSION);
      assert.equal(actual.analyzer.name, 'hbra');
      assert.equal(actual.analyzer.version, ANALYZER_VERSION);
      assert.equal(actual.replay.bytes, bytes.length);
      assert.equal(actual.race, null, 'mecz piłkarski: race === null');

      for (const m of actual.matches) {
        const sum = (field) => m.players.reduce((acc, p) => acc + p[field], 0);
        assert.equal(sum('kicks'), m.teamStats.kicks.red + m.teamStats.kicks.blue);
        assert.equal(sum('passes'), m.teamStats.passes.red + m.teamStats.passes.blue);
        assert.equal(sum('shotsOnGoal'), m.teamStats.shotsOnGoal.red + m.teamStats.shotsOnGoal.blue);
        assert.equal(sum('saves'), m.teamStats.saves.red + m.teamStats.saves.blue); // 1.2 (B-27)
        assert.equal(m.stadium.family, null);
      }

      const expectedPath = path.join(FIXTURES, name + '.v1.expected.json');
      if (UPDATE) {
        fs.writeFileSync(expectedPath, JSON.stringify(actual, null, 2) + '\n');
      } else {
        const expected = JSON.parse(fs.readFileSync(expectedPath, 'utf8'));
        assert.deepEqual(actual, expected);
      }
    });
  }
});

describe('toStatsV1: próbki syntetyczne i przypadki brzegowe', () => {
  it('classic, mid-match, real-soccer-damping, same-nick, space, two-matches', async () => {
    const { analyzeReplay, toStatsV1 } = await loadCore();

    const loadV1 = (file, opts) => {
      const bytes = readBytes(path.join(SYNTHETIC, file + '.hbr2'));
      return toStatsV1(analyzeReplay(bytes, { collectPlayerPos: false }), bytes, opts);
    };

    const classic = loadV1('classic', { stadiumFamilyFor: () => 'classic' });
    assert.equal(classic.matches.length, 1);
    assert.equal(classic.matches[0].mode, 'classic');
    assert.equal(classic.matches[0].stadium.family, 'classic');
    assert.equal(classic.matches[0].scoreAtStart, undefined);

    const midMatch = loadV1('mid-match');
    assert.equal(midMatch.matches.length, 1);
    assert.deepEqual(midMatch.matches[0].scoreAtStart, { red: 1, blue: 0 });

    const realSoccer = loadV1('real-soccer-damping');
    assert.equal(realSoccer.matches[0].mode, 'realSoccer');

    const sameNick = loadV1('same-nick');
    const nicks = sameNick.matches[0].players.map((p) => p.nick);
    assert.ok(nicks.some((n) => n.endsWith('(2)')));

    const space = loadV1('space');
    assert.equal(space.matches[0].mode, 'space');
    assert.ok(space.matches[0].players.every((p) => Number.isInteger(p.bumps) && Number.isInteger(p.touches)));

    const twoMatches = loadV1('two-matches');
    assert.equal(twoMatches.matches.length, 2);
    assert.deepEqual(twoMatches.matches.map((m) => m.index), [0, 1]);
    for (const m of twoMatches.matches) {
      for (const g of m.goals) {
        assert.ok(g.time === null || typeof g.time === 'string');
        assert.ok(g.gameTicks === null || Number.isInteger(g.gameTicks));
      }
    }
  });

  it('saves (1.2, B-27): obrony gracza i drużyny z próbki saves', async () => {
    const { analyzeReplay, toStatsV1, STATS_V1_SCHEMA_VERSION } = await loadCore();
    const bytes = readBytes(path.join(SYNTHETIC, 'saves.hbr2'));
    const v1 = toStatsV1(analyzeReplay(bytes, { collectPlayerPos: false }), bytes);
    assert.equal(STATS_V1_SCHEMA_VERSION, '1.2');
    const [m] = v1.matches;
    assert.deepEqual(m.teamStats.saves, { red: 0, blue: 1 });
    assert.deepEqual(m.players.map((p) => [p.nick, p.saves]), [['A', 0], ['D', 1]]);
    // gol po dotknięciu bramkarza: strzelec A, nie gol samobójczy
    assert.deepEqual(m.goals.map((g) => [g.scorer, g.ownGoal]), [['A', false]]);
  });

  it('race (1.1): null bez wyścigu i bez okrążeń; pełna klasyfikacja, fastestLap bez bota, limity sesji i kierowców', async () => {
    const { toStatsV1, RACE_V1_MAX_DRIVERS, RACE_SUMMARY_MAX_SESSIONS } = await loadCore();
    const v1Of = (race) => toStatsV1({ matches: [], race }, new Uint8Array(0), { sha256: 'b'.repeat(64) }).race;
    const driver = (nick, laps, best, extra = {}) => ({
      pos: 0,
      driverKey: nick,
      nation: null,
      gridPos: null,
      lapsCompleted: laps,
      totalTimeMs: laps ? laps * best : null,
      gapMs: null,
      bestLapMs: laps ? best : null,
      avgLapMs: laps ? best : null,
      suspectedBot: false,
      ...extra
    });

    for (const none of [undefined, null, {}, { detection: { mode: 'football' }, sessions: [] }, { detection: { mode: 'racing' }, sessions: [] }]) {
      assert.equal(v1Of(none), null);
    }
    const noLaps = { type: 'quali', standings: [driver('a', 0), driver('b', 0)] };
    assert.equal(v1Of({ detection: { mode: 'racing' }, sessions: [noLaps] }), null, 'sesja bez okrążeń nie trafia do API');

    const race = {
      type: 'race',
      standings: [
        driver('bot', 3, 30000, { pos: 1, nation: 'pl', gridPos: 2, totalTimeMs: 90000, gapMs: 0, suspectedBot: true }),
        driver('human', 3, 31000, { pos: 2, nation: 'br', gridPos: 1, totalTimeMs: 93500, gapMs: 3500, avgLapMs: 31166 }),
        driver('dnf', 0, 0, { pos: 3 })
      ]
    };
    const out = v1Of({ detection: { mode: 'racing' }, track: { name: 'Oval', geometryHash: 'c'.repeat(64) }, sessions: [noLaps, race] });
    assert.deepEqual(out, {
      track: { name: 'Oval', geometryHash: 'c'.repeat(64) },
      sessions: [{
        index: 0,
        type: 'race',
        laps: 3,
        drivers: 3,
        standings: [
          { pos: 1, nick: 'bot', country: 'pl', gridPos: 2, laps: 3, totalTimeMs: 90000, gapMs: 0, bestLapMs: 30000, avgLapMs: 30000, suspectedBot: true },
          { pos: 2, nick: 'human', country: 'br', gridPos: 1, laps: 3, totalTimeMs: 93500, gapMs: 3500, bestLapMs: 31000, avgLapMs: 31166, suspectedBot: false },
          { pos: 3, nick: 'dnf', country: null, gridPos: null, laps: 0, totalTimeMs: null, gapMs: null, bestLapMs: null, avgLapMs: null, suspectedBot: false }
        ],
        fastestLap: { nick: 'human', ms: 31000 }
      }]
    });

    const many = { type: 'quali', standings: Array.from({ length: RACE_V1_MAX_DRIVERS + 5 }, (_, i) => driver('d' + i, 1, 40000 + i)) };
    const big = v1Of({ detection: { mode: 'racing' }, sessions: new Array(RACE_SUMMARY_MAX_SESSIONS + 2).fill(many) });
    assert.equal(big.track.name, null);
    assert.equal(big.sessions.length, RACE_SUMMARY_MAX_SESSIONS);
    assert.deepEqual(big.sessions.map((s) => s.index), [...Array(RACE_SUMMARY_MAX_SESSIONS).keys()]);
    assert.equal(big.sessions[0].drivers, RACE_V1_MAX_DRIVERS + 5);
    assert.equal(big.sessions[0].standings.length, RACE_V1_MAX_DRIVERS);
    assert.equal(big.sessions[0].standings[1].pos, 2, 'pos z kolejności, gdy wynik nie ma pos');
  });

  it('gol bez strzelca (TD-046) daje scorer: null i ownGoal: false; mecze z gameTicks < 0 wypadają', async () => {
    const { toStatsV1 } = await loadCore();
    const fakeResult = {
      statsVersion: 3,
      header: { version: 3 },
      totalFrames: 1200,
      goalTimes: [{ match: 1, goal: 0, time: '0:05', gameTicks: 300 }],
      matches: [
        { gameTicks: -1, stadium: { name: 'Ignored' }, goals: [], redTeam: [], blueTeam: [], player: [], changes: [], thirds: [0, 0, 0] },
        {
          gameTicks: 600,
          stadium: { name: 'Big' },
          spaceMode: false,
          realSoccerMode: false,
          scoreRed: 1,
          scoreBlue: 1,
          scoreAtStart: [0, 0],
          redTeam: ['A'],
          blueTeam: ['B'],
          player: [{ nick: 'A', nation: 'pl' }, { nick: 'B', nation: null }],
          goals: [
            { scorer: null, assist: false, for: 'Red', currentScore: [1, 0] },
            { scorer: 'A (own goal)', assist: 'B', for: 'Blue', currentScore: [1, 1] }
          ],
          kicks: [],
          passes: [],
          shots: [],
          possRed: 0,
          possBlue: 0,
          kicksRed: 0,
          kicksBlue: 0,
          passesRed: 0,
          passesBlue: 0,
          shotsRed: 0,
          shotsBlue: 0,
          thirds: [0, 0, 0],
          changes: [['A', 'Red', '0:00']]
        }
      ]
    };
    const v1 = toStatsV1(fakeResult, new Uint8Array([1, 2, 3]), {
      sha256: 'a'.repeat(64),
      stadiumFamilyFor: (m, idx) => (idx === 0 && m.stadium.name === 'Big' ? 'big' : null)
    });
    assert.equal(v1.matches.length, 1);
    assert.equal(v1.matches[0].index, 0);
    assert.equal(v1.matches[0].stadium.family, 'big');
    assert.equal(v1.matches[0].scoreAtStart, undefined);
    assert.deepEqual(v1.matches[0].teamStats.possessionPct, { red: null, blue: null });
    assert.equal(v1.matches[0].ballThirdsPct, null);
    assert.equal(v1.matches[0].goals[0].scorer, null);
    assert.equal(v1.matches[0].goals[0].ownGoal, false);
    assert.equal(v1.matches[0].goals[0].time, '0:05');
    assert.equal(v1.matches[0].goals[1].scorer, 'A');
    assert.equal(v1.matches[0].goals[1].ownGoal, true);
    assert.equal(v1.matches[0].goals[1].assist, 'B');
  });
});
