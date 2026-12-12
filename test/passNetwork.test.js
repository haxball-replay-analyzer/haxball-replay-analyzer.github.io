// Sieć podań (B-25): buildPassNetwork na liście podań i na wyniku analizy publicznej próbki.
//   npm test
'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let core;
const loadCore = async () => (core ??= await import('@hbra/replay-core'));
const FIXTURES = path.join(__dirname, 'fixtures');

describe('passNetwork (B-25)', () => {
  it('buildPassNetwork: pary w kolejności pierwszego podania, bez podań bez odbiorcy', async () => {
    const { buildPassNetwork } = await loadCore();
    const passes = [
      { player: 'a', receiver: 'b', team: 'Red' },
      { player: 'x', receiver: 'y', team: 'Blue' },
      { player: 'b', receiver: 'a', team: 'Red' },
      { player: 'a', receiver: 'b', team: 'Red' },
      { player: 'a', receiver: null, team: 'Red' }, // bez odbiorcy: pomijane
      'dawny napis', // stary kształt (tryb „space” przed statsVersion 4): pomijany
    ];
    assert.deepEqual(buildPassNetwork(passes), {
      Red: [{ from: 'a', to: 'b', count: 2 }, { from: 'b', to: 'a', count: 1 }],
      Blue: [{ from: 'x', to: 'y', count: 1 }],
    });
    assert.deepEqual(buildPassNetwork(undefined), { Red: [], Blue: [] });
  });

  it('próbki: sieć liczy wszystkie podania meczu, odbiorca z drużyny podającego i różny od niego', async () => {
    const { analyzeReplay } = await loadCore();
    for (const name of ['2020-05-07', 'HBReplay-2020-04-02-23h11m']) {
      const r = analyzeReplay(fs.readFileSync(path.join(FIXTURES, name + '.hbr2')), { collectPlayerPos: false });
      for (const m of r.matches) {
        const sum = (list) => list.reduce((a, e) => a + e.count, 0);
        assert.equal(sum(m.passNetwork.Red), m.passesRed);
        assert.equal(sum(m.passNetwork.Blue), m.passesBlue);
        for (const p of m.passes) {
          assert.notEqual(p.receiver, p.player);
          assert.equal(typeof p.intercepted, 'boolean');
          assert.ok(Number.isInteger(p.tick) && Number.isInteger(p.gameTicks));
        }
      }
    }
  });
});
