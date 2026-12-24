'use strict';
// B-23, B-25, B-35: czyste funkcje map widoku „Game stats” (src/components/game stats/heatmapScale.js).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let mod, core;
const load = async () => (mod ??= await import(pathToFileURL(path.join(__dirname, '../src/components/game stats/heatmapScale.js')).href));
const loadCore = async () => (core ??= await import('@hbra/replay-core'));

describe('heatmap grid in the UI', () => {
  it('uses the same area and cells as the core grid', async () => {
    const { gridBounds, gridFromPositions } = await load();
    const { createHeatmapGrid, heatmapCell } = await loadCore();
    const stadium = { width: 420, height: 200, bg: { width: 370, height: 170 } };
    const b = gridBounds(stadium);
    const ref = createHeatmapGrid(370, 170);
    assert.deepEqual([b.cols, b.rows, b.xMin, b.xMax, b.yMin, b.yMax], [ref.cols, ref.rows, ref.xMin, ref.xMax, ref.yMin, ref.yMax]);
    const pts = [{ x: 0, y: 0 }, { x: -1000, y: 1000 }, { x: 100.5, y: -33 }, { x: 100.5, y: -33 }];
    const g = gridFromPositions(pts, b);
    for (const p of pts) assert.ok(g.counts[heatmapCell(ref, p.x, p.y)] > 0);
    assert.equal(g.counts.reduce((s, v) => s + v, 0), 4);
    assert.equal(g.counts[heatmapCell(ref, 100.5, -33)], 2);
  });

  it('falls back to the stadium size without a background', async () => {
    const { gridBounds } = await load();
    const b = gridBounds({ width: 700, height: 350, bg: { width: 0, height: 0 } });
    assert.deepEqual([b.xMin, b.xMax, b.yMin, b.yMax], [-770, 770, -385, 385]);
  });

  it('picks the entry of the player team, or sums all entries of the nick', async () => {
    const { playerGridFrom } = await load();
    const grid = { cols: 2, rows: 1, xMin: -1, xMax: 1, yMin: -1, yMax: 1, sampleEvery: 6, players: [
      { nick: 'A', team: 'Red', counts: [3, 0] },
      { nick: 'A', team: 'Blue', counts: [0, 5] },
      { nick: 'B', team: 'Blue', counts: [1, 1] }
    ] };
    assert.deepEqual(Array.from(playerGridFrom(grid, 'A', 'red').counts), [3, 0]);
    assert.deepEqual(Array.from(playerGridFrom(grid, 'B', 'red').counts), [1, 1]);
    assert.equal(playerGridFrom(grid, 'C', 'red'), null);
    assert.equal(playerGridFrom(null, 'A', 'red'), null);
    assert.equal(playerGridFrom(grid, 'A', 'red').sampleEvery, 6);
  });
});

describe('heatmap scale (B-35)', () => {
  it('uses the 98th percentile of non-empty cells as full brightness', async () => {
    const { scaleMax } = await load();
    const counts = new Array(100).fill(0);
    for (let i = 0; i < 50; i++) counts[i] = 10;
    counts[99] = 5000; // bramkarz w jednym miejscu
    assert.equal(scaleMax(counts), 10);
    assert.equal(scaleMax([0, 0]), 0);
    assert.equal(scaleMax([7]), 7);
  });

  it('maps counts to 0..1 on a log scale and colors to a thermal palette', async () => {
    const { heatLevel, heatColor, heatPixels } = await load();
    assert.equal(heatLevel(0, 10), 0);
    assert.equal(heatLevel(10, 10), 1);
    assert.equal(heatLevel(5000, 10), 1);
    const mid = heatLevel(3, 10);
    assert.ok(mid > 0.3 && mid < 1);
    assert.equal(heatColor(0)[3], 0);
    assert.ok(heatColor(1)[3] > 200);
    assert.ok(heatColor(0.5)[3] > heatColor(0.2)[3]);
    const px = heatPixels([0, 10], 2, 1, 10);
    assert.equal(px.length, 8);
    assert.equal(px[3], 0);
    assert.deepEqual(Array.from(px.slice(4)), heatColor(1));
  });

  it('converts samples to seconds', async () => {
    const { cellSeconds } = await load();
    assert.equal(cellSeconds(10, 6), 1);
    assert.equal(cellSeconds(60), 1);
  });
});

describe('average positions (B-35)', () => {
  it('weights cell centres by samples', async () => {
    const { gridAverage, positionsAverage } = await load();
    const g = { cols: 2, rows: 2, xMin: -2, xMax: 2, yMin: -2, yMax: 2, counts: [1, 0, 0, 3] };
    assert.deepEqual(gridAverage(g), { x: 0.5, y: 0.5, samples: 4 });
    assert.equal(gridAverage({ ...g, counts: [0, 0, 0, 0] }), null);
    assert.deepEqual(positionsAverage([{ x: 0, y: 2 }, { x: 4, y: 0 }]), { x: 2, y: 1, samples: 2 });
    assert.equal(positionsAverage([]), null);
  });

  it('is close to the mean of positions on a real replay', async () => {
    const { gridAverage, playerGridFrom, positionsAverage } = await load();
    const { analyzeReplay } = await loadCore();
    const fs = require('node:fs');
    const r = analyzeReplay(fs.readFileSync(path.join(__dirname, 'fixtures/HBReplay-2020-04-02-23h11m.hbr2')), { simulate: true });
    const m = r.matches[0];
    for (const p of m.heatmapGrid.players) {
      const team = p.team.toLowerCase();
      const fromGrid = gridAverage(playerGridFrom(m.heatmapGrid, p.nick, team));
      const fromPos = positionsAverage(r.playerPos[0][r.playerList.indexOf(p.nick)]);
      assert.ok(fromGrid && fromPos);
      // komórka ma ok. 20 × 15 jednostek; playerPos ma też ticki poza grą
      assert.ok(Math.abs(fromGrid.x - fromPos.x) < 40, p.nick + ' x');
      assert.ok(Math.abs(fromGrid.y - fromPos.y) < 40, p.nick + ' y');
    }
  });
});

describe('connected halves', () => {
  it('merges grids with teams of the second half swapped', async () => {
    const { mergeHalvesGrid, swapEventTeams } = await load();
    const base = { cols: 2, rows: 1, xMin: -1, xMax: 1, yMin: -1, yMax: 1, sampleEvery: 6 };
    const a = { ...base, players: [{ nick: 'A', team: 'Red', counts: [1, 2] }] };
    const b = { ...base, players: [{ nick: 'A', team: 'Blue', counts: [3, 4] }, { nick: 'Z', team: 'Red', counts: [1, 0] }] };
    const m = mergeHalvesGrid(a, b);
    assert.deepEqual(m.players.map((p) => [p.nick, p.team, p.counts]), [['A', 'Red', [4, 6]], ['Z', 'Blue', [1, 0]]]);
    assert.equal(mergeHalvesGrid(a, { ...b, xMax: 2 }), null);
    assert.equal(mergeHalvesGrid(a, null), null);
    assert.deepEqual(swapEventTeams([{ team: 'Red', x: 1 }, { team: 'Blue' }, null]), [{ team: 'Blue', x: 1 }, { team: 'Red' }, null]);
  });
});

describe('pass network (B-25)', () => {
  it('builds links from passes when passNetwork is missing, same as the core', async () => {
    const { teamPassLinks } = await load();
    const { buildPassNetwork } = await loadCore();
    const passes = [
      { player: 'A', receiver: 'B', team: 'Red' },
      { player: 'A', receiver: 'B', team: 'Red' },
      { player: 'B', receiver: 'A', team: 'Red' },
      { player: 'C', receiver: 'D', team: 'Blue' },
      { player: 'C', receiver: null, team: 'Blue' }
    ];
    const net = buildPassNetwork(passes);
    assert.deepEqual(teamPassLinks({ passes }, 'red'), net.Red);
    assert.deepEqual(teamPassLinks({ passes }, 'blue'), net.Blue);
    assert.deepEqual(teamPassLinks({ passes, passNetwork: { Red: [], Blue: [] } }, 'red'), []);
  });

  it('pairs both directions and sorts by total', async () => {
    const { passPairs } = await load();
    const pairs = passPairs([{ from: 'B', to: 'A', count: 2 }, { from: 'A', to: 'B', count: 3 }, { from: 'C', to: 'A', count: 7 }]);
    assert.deepEqual(pairs, [
      { a: 'A', b: 'C', ab: 0, ba: 7, total: 7 },
      { a: 'A', b: 'B', ab: 3, ba: 2, total: 5 }
    ]);
  });

  it('matches passNetwork from a real replay', async () => {
    const { teamPassLinks } = await load();
    const { analyzeReplay } = await loadCore();
    const fs = require('node:fs');
    const r = analyzeReplay(fs.readFileSync(path.join(__dirname, 'fixtures/HBReplay-2020-04-02-23h11m.hbr2')), { simulate: true, collectPlayerPos: false });
    const m = r.matches[0];
    const noNet = { ...m, passNetwork: undefined };
    assert.deepEqual(teamPassLinks(noNet, 'red'), m.passNetwork.Red);
    assert.deepEqual(teamPassLinks(noNet, 'blue'), m.passNetwork.Blue);
  });
});

describe('goals and xG', () => {
  it('strips the own goal suffix', async () => {
    const { goalScorer } = await load();
    assert.deepEqual(goalScorer({ scorer: 'D (own goal)', ownGoal: true }), { name: 'D', ownGoal: true });
    assert.deepEqual(goalScorer({ scorer: 'D (own goal)' }), { name: 'D', ownGoal: true });
    assert.deepEqual(goalScorer({ scorer: 'B', ownGoal: false }), { name: 'B', ownGoal: false });
    assert.deepEqual(goalScorer({ scorer: null }), { name: null, ownGoal: false });
  });

  it('reads xG only when the data has it', async () => {
    const { hasXg, teamXg, playerXg } = await load();
    const plain = { shots: [{ player: 'A', team: 'Red' }], player: [{ nick: 'A' }] };
    assert.equal(hasXg(plain), false);
    assert.equal(teamXg(plain, 'red'), null);
    assert.equal(playerXg(plain, 'A'), null);
    const xg = { shots: [{ player: 'A', team: 'Red', xg: 0.25 }, { player: 'A', team: 'Red', xg: 0.5 }, { player: 'B', team: 'Blue', xg: 0.1 }], xgRed: 0.75, xgBlue: 0.1, player: [{ nick: 'A', xg: 0.75 }] };
    assert.equal(hasXg(xg), true);
    assert.equal(teamXg(xg, 'red'), 0.75);
    assert.equal(teamXg({ shots: xg.shots }, 'blue'), 0.1);
    assert.equal(playerXg(xg, 'A'), 0.75);
    assert.equal(playerXg(xg, 'B'), 0.1);
    assert.equal(playerXg({ shots: [], player: [{ nick: 'A', xg: 0.3 }] }, 'A'), 0.3);
  });
});

describe('player labels on team maps', () => {
  it('puts a lone label below the dot and moves overlapping labels apart', async () => {
    const { labelOffsets } = await load();
    const fs = 10;
    assert.deepEqual(labelOffsets([{ x: 0, y: 0, r: 5, nick: 'A' }], fs), [5 + fs * 1.05]);
    const dys = labelOffsets([
      { x: 0, y: 0, r: 5, nick: 'Neymar' },
      { x: 4, y: 2, r: 5, nick: 'Marco Asensio' },
      { x: -3, y: 1, r: 5, nick: 'sarah walker' }
    ], fs);
    assert.equal(new Set(dys.map((d, i) => Math.round(d + [0, 2, 1][i]))).size, 3, 'three labels on three lines');
    const far = labelOffsets([{ x: 0, y: 0, r: 5, nick: 'A' }, { x: 500, y: 0, r: 5, nick: 'B' }], fs);
    assert.deepEqual(far, [5 + fs * 1.05, 5 + fs * 1.05]);
  });

  it('places clustered 2D labels without overlaps and inside pitch bounds', async () => {
    const { labelBox, labelPositions } = await load();
    const fs = 12;
    const bounds = { minX: -550, maxX: 550, minY: -250, maxY: 250 };
    const single = labelPositions([{ x: 0, y: 0, r: 7, nick: 'A' }], fs, bounds);
    assert.deepEqual(single, [{ dx: 0, dy: 7 + fs * 1.05, anchor: 'middle', leader: null }]);

    const cluster = Array.from({ length: 12 }, (_, i) => ({
      x: ((i % 4) - 1.5) * 14,
      y: (Math.floor(i / 4) - 1) * 12,
      r: 8,
      nick: `Player_${i + 1}`,
    }));
    const pos = labelPositions(cluster, fs, bounds);
    assert.equal(pos.length, 12);

    const boxes = cluster.map((n, i) => labelBox(n, pos[i], fs));
    for (let i = 0; i < boxes.length; i++) {
      assert.ok(boxes[i].x0 >= bounds.minX && boxes[i].x1 <= bounds.maxX, `label ${i} inside X bounds`);
      assert.ok(boxes[i].y0 >= bounds.minY && boxes[i].y1 <= bounds.maxY, `label ${i} inside Y bounds`);
      for (let j = i + 1; j < boxes.length; j++) {
        const overlaps = boxes[i].x0 < boxes[j].x1 && boxes[j].x0 < boxes[i].x1 &&
          boxes[i].y0 < boxes[j].y1 && boxes[j].y0 < boxes[i].y1;
        assert.equal(overlaps, false, `labels ${i} and ${j} should not overlap`);
      }
    }
  });

  it('keeps every label clear of other dots, and joined to its own dot when another dot is as close', async () => {
    const { labelBox, labelPositions } = await load();
    const fs = 11;
    const bounds = { minX: 24, maxX: 500, minY: 112, maxY: 326 };
    const nodes = [[116, 215, 'AAAA'], [199, 212, 'Bbbbbbb'], [206, 215, '#Ccc#'], [206, 198, 'ddddd'], [231, 226, 'Eeeeee#18'], [293, 215, 'FfFffff']]
      .map(([x, y, nick]) => ({ x, y, r: 7, nick }));
    const pos = labelPositions(nodes, fs, bounds);
    const gap = (b, n) => Math.hypot(n.x - Math.max(b.x0, Math.min(b.x1, n.x)), n.y - Math.max(b.y0, Math.min(b.y1, n.y))) - n.r;
    const boxes = nodes.map((n, i) => labelBox(n, pos[i], fs));
    boxes.forEach((b, i) => {
      nodes.forEach((n, j) => {
        if (j === i) return;
        assert.ok(gap(b, n) >= 0, `label ${i} covers dot ${j}`);
        assert.ok(pos[i].leader || gap(b, n) > gap(b, nodes[i]), `label ${i} is closer to dot ${j}`);
        const o = boxes[j];
        assert.ok(!(b.x0 < o.x1 && o.x0 < b.x1 && b.y0 < o.y1 && o.y0 < b.y1), `labels ${i} and ${j} overlap`);
      });
    });
    // samotna kropka obok skupiska zachowuje podpis przy sobie, a podpis E nie trafia pod kropkę F
    assert.equal(pos[5].leader, null);
    assert.ok(gap(boxes[4], nodes[4]) < gap(boxes[4], nodes[5]));
  });
});

describe('driving trace on race tracks', () => {
  const racing = { detection: { mode: 'racing' }, track: { name: 'Track' } };

  it('is used on maps without goals and on the track of a detected race', async () => {
    const { usesDrivingTrace } = await load();
    const grid = { cols: 64, rows: 32, players: [] };
    assert.equal(usesDrivingTrace({ heatmapGrid: null, stadium: { name: 'Any' } }, null), true);
    assert.equal(usesDrivingTrace({ heatmapGrid: grid, stadium: { name: 'Track' } }, racing), true);
    assert.equal(usesDrivingTrace({ heatmapGrid: grid, stadium: { name: 'Futsal' } }, racing), false);
    assert.equal(usesDrivingTrace({ heatmapGrid: grid, stadium: { name: 'Track' } }, { detection: { mode: 'football' }, track: { name: 'Track' } }), false);
    assert.equal(usesDrivingTrace({ heatmapGrid: grid, stadium: false }, racing), false);
    assert.equal(usesDrivingTrace({ stadium: { name: 'Old data' } }, null), false);
  });

  it('makes short drives stronger and long drives lighter, within limits', async () => {
    const { traceAlpha } = await load();
    assert.equal(traceAlpha(0), 0);
    assert.equal(traceAlpha(100), 0.25);
    assert.equal(traceAlpha(3600), 0.05);
    assert.equal(traceAlpha(100000), 0.025);
  });
});
