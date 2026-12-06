// Testy przelicznika toStatsV1 w @hbra/replay-core (plan-api.md, schemat v1.0).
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

      for (const m of actual.matches) {
        const sum = (field) => m.players.reduce((acc, p) => acc + p[field], 0);
        assert.equal(sum('kicks'), m.teamStats.kicks.red + m.teamStats.kicks.blue);
        assert.equal(sum('passes'), m.teamStats.passes.red + m.teamStats.passes.blue);
        assert.equal(sum('shotsOnGoal'), m.teamStats.shotsOnGoal.red + m.teamStats.shotsOnGoal.blue);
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
