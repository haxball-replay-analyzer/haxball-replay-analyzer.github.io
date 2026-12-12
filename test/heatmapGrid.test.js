// Siatka heatmapy (B-23): wymiary, komórki i zgodność z pozycjami z playerPos na publicznej próbce.
//   npm test
'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let core;
const loadCore = async () => (core ??= await import('@hbra/replay-core'));
const FIXTURES = path.join(__dirname, 'fixtures');

describe('heatmapGrid (B-23)', () => {
  it('createHeatmapGrid: boisko + 10%, granice całkowite; heatmapCell przycina do skrajnych komórek', async () => {
    const { createHeatmapGrid, heatmapCell, HEATMAP_COLS, HEATMAP_ROWS, HEATMAP_SAMPLE_EVERY } = await loadCore();
    const g = createHeatmapGrid(370, 170);
    assert.deepEqual(g, { cols: HEATMAP_COLS, rows: HEATMAP_ROWS, xMin: -407, xMax: 407, yMin: -187, yMax: 187, sampleEvery: HEATMAP_SAMPLE_EVERY, players: [] });
    assert.equal(heatmapCell(g, -407, -187), 0);
    assert.equal(heatmapCell(g, 0, 0), 16 * 64 + 32); // środek: wiersz 16, kolumna 32
    assert.equal(heatmapCell(g, 406.9, 186.9), 32 * 64 - 1);
    assert.equal(heatmapCell(g, -1000, 0), 16 * 64); // poza boiskiem: skrajna kolumna
    assert.equal(heatmapCell(g, 1000, 1000), 32 * 64 - 1);
  });

  it('próbka 2020-05-07: siatka zgadza się z playerPos (co 6. pozycja w meczu, ta sama komórka)', async () => {
    const { analyzeReplay, heatmapCell } = await loadCore();
    const r = analyzeReplay(fs.readFileSync(path.join(FIXTURES, '2020-05-07.hbr2')));
    r.matches.forEach((m, mi) => {
      const g = m.heatmapGrid;
      if (!g) return;
      for (const p of g.players) {
        assert.equal(p.counts.length, g.cols * g.rows);
        assert.ok(p.team === 'Red' || p.team === 'Blue');
      }
      // gracz cały mecz w jednej drużynie: playerPos ma jego pozycję z każdego ticku meczu w toku
      // (czas gry 0, 1, 2, …), siatka co sampleEvery-tą
      const whole = (m.playerTime || []).filter((t) => t.from === 0 && t.to === m.gameTicks && t.ticks === m.gameTicks + 1);
      assert.ok(whole.length > 0, `mecz ${mi + 1}: brak gracza przez cały mecz`);
      for (const t of whole) {
        const pos = r.playerPos[mi][r.playerList.indexOf(t.nick)];
        assert.equal(pos.length, m.gameTicks + 1);
        const want = new Array(g.cols * g.rows).fill(0);
        for (let k = 0; k < pos.length; k += g.sampleEvery) want[heatmapCell(g, pos[k].x, pos[k].y)]++;
        const entry = g.players.find((p) => p.nick === t.nick && p.team.toLowerCase() === t.team);
        assert.deepEqual(entry.counts, want, `mecz ${mi + 1}, ${t.team}`);
      }
    });
  });
});
