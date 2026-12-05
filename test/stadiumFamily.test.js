// Testy odczytu stadionu (B-52, decyzja 39). Reguły klasyfikatora (rodzina stadionu) są tylko na serwerze;
// tu sprawdzamy odczyt, który strona wysyła w `setStats`.
//   npm test
'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

let core;
const loadCore = async () => (core ??= await import('@hbra/replay-core'));

const FIXTURES = path.join(__dirname, 'fixtures');
const analyze = async (name) => (await loadCore()).analyzeReplay(new Uint8Array(fs.readFileSync(path.join(FIXTURES, name))));

const NUMBER_FIELDS = ['width', 'height', 'goalWidth', 'goalCount', 'segmentCount', 'ballRadius', 'ballBcoef', 'ballDamping',
  'ballInvMass', 'playerBcoef', 'playerRadius', 'playerAccel', 'playerKickingAccel', 'playerKickStrength', 'bgWidth', 'bgHeight'];

describe('stadiumFamily: SHA-256 bez modułów Node', () => {
  it('sha256Hex daje to samo co node:crypto (ASCII, polskie znaki, emoji, długi tekst)', async () => {
    const { sha256Hex } = await loadCore();
    for (const s of ['', 'abc', 'zażółć gęślą jaźń', '⚽🏁 race', 'x'.repeat(100000), JSON.stringify({ a: [1, 2.5, -0] })]) {
      assert.equal(sha256Hex(s), crypto.createHash('sha256').update(s).digest('hex'));
    }
  });
});

describe('stadiumFamily: odczyt stadionu z próbek', () => {
  it('wbudowany Big: wymiary, dwie bramki, skróty SHA-256', async () => {
    const { STADIUM_SUMMARY_VERSION } = await loadCore();
    const [m] = (await analyze('HBReplay-2020-04-02-23h11m.hbr2')).matches;
    const s = m.stadiumSummary;
    assert.equal(s.v, STADIUM_SUMMARY_VERSION);
    assert.equal(s.name, 'Big');
    assert.equal(s.goalCount, 2);
    assert.equal(s.bgType, 'grass');
    assert.match(s.physicsSha256, /^[0-9a-f]{64}$/);
    assert.match(s.hbsSha256, /^[0-9a-f]{64}$/);
    for (const f of NUMBER_FIELDS) assert.ok(s[f] === null || Number.isFinite(s[f]), f);
  });

  it('ta sama mapa w dwóch meczach daje ten sam odczyt; odczyt mieści się w ok. 600 B', async () => {
    const { matches } = await analyze('2020-05-07.hbr2');
    assert.equal(matches.length, 2);
    assert.deepEqual(matches[0].stadiumSummary, matches[1].stadiumSummary);
    assert.ok(JSON.stringify(matches[0].stadiumSummary).length < 600);
  });

  it('bez stadionu: null', async () => {
    const { stadiumSummary } = await loadCore();
    assert.equal(stadiumSummary(null), null);
    assert.equal(stadiumSummary({}), null);
  });

  it('publiczny pakiet nie ma reguł klasyfikatora (decyzja 39)', async () => {
    const c = await loadCore();
    for (const name of ['classifyStadiumFamily', 'stadiumFamilyOf', 'extractStadiumInfo', 'classifyStadiumFromCatalogRow',
      'deriveProfileKey', 'STADIUM_FAMILIES', 'BUILTIN_BIG_PHYSICS_SHA256']) {
      assert.equal(c[name], undefined, name);
    }
    const src = fs.readFileSync(path.join(__dirname, '..', 'packages', 'replay-core', 'src', 'stadiumFamily.js'), 'utf8');
    assert.ok(!/futsal_eu|power_big|classifyStadiumFamily/.test(src), 'bez reguł i nazw rodzin w źródle');
  });
});
