'use strict';
// B-44: tryb gracza w przeglądarce (reguła 50 / 60% / 10).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

let mod;
const load = async () => (mod ??= await import('../src/components/home/playerMode.js'));

async function replay(state, mode, times) {
  const { recordReplay } = await load();
  for (let i = 0; i < times; i++) state = recordReplay(state, mode);
  return state;
}

describe('modeOfReplay', () => {
  it('detects racing, futsal and football', async () => {
    const { modeOfReplay } = await load();
    assert.equal(modeOfReplay({ isRace: true, stadiumNames: ['Futsal x3'] }), 'racing');
    assert.equal(modeOfReplay({ isRace: false, stadiumNames: ['Classic', 'FUTSAL 3v3'] }), 'futsal');
    assert.equal(modeOfReplay({ isRace: false, stadiumNames: ['Indoor Arena'], bgTypes: ['hockey'], ballRadii: [6.4] }), 'futsal');
    assert.equal(modeOfReplay({ isRace: false, stadiumNames: ['Hockey 3v3'], bgTypes: ['hockey'], ballRadii: [6.4] }), 'football');
    assert.equal(modeOfReplay({ isRace: false, stadiumNames: ['Big Indoor'], bgTypes: ['hockey'], ballRadii: [10] }), 'football');
    assert.equal(modeOfReplay({ isRace: false, stadiumNames: ['Big'] }), 'football');
    assert.equal(modeOfReplay(), 'football');
  });
});

describe('primary mode', () => {
  it('needs at least 10 replays before the first primary mode', async () => {
    const { emptyState, visibleModes } = await load();
    let s = await replay(emptyState(), 'racing', 9);
    assert.equal(s.primary, null);
    assert.deepEqual(visibleModes(s), []);
    s = await replay(s, 'racing', 1);
    assert.equal(s.primary, 'racing');
    assert.deepEqual(visibleModes(s), ['racing']);
  });

  it('stays racing after 100 races and 1 futsal', async () => {
    const { emptyState } = await load();
    let s = await replay(emptyState(), 'racing', 100);
    s = await replay(s, 'futsal', 1);
    assert.equal(s.primary, 'racing');
    assert.equal(s.history.length, 50);
  });

  it('switches to futsal after 30 of the last 50 (60%)', async () => {
    const { emptyState } = await load();
    let s = await replay(emptyState(), 'racing', 100);
    s = await replay(s, 'futsal', 29);
    assert.equal(s.primary, 'racing');
    s = await replay(s, 'futsal', 1);
    assert.equal(s.primary, 'futsal');
  });

  it('shows both segments for a player with two modes in equal parts', async () => {
    const { emptyState, visibleModes } = await load();
    let s = await replay(emptyState(), 'racing', 30);
    for (let i = 0; i < 10; i++) {
      s = await replay(s, 'football', 1);
      s = await replay(s, 'racing', 1);
    }
    for (let i = 0; i < 15; i++) {
      s = await replay(s, 'football', 1);
    }
    // ostatnie 50: 10 + 15 = 25 football, 25 racing
    assert.equal(s.primary, 'racing');
    assert.deepEqual(visibleModes(s), ['racing', 'football']);
  });

  it('shows both segments when starting from zero with two tied modes', async () => {
    const { emptyState, recordReplay, visibleModes } = await load();
    let s = emptyState();
    for (let i = 0; i < 25; i++) {
      s = recordReplay(s, 'racing');
      s = recordReplay(s, 'futsal');
    }
    assert.equal(s.primary, null);
    assert.deepEqual(visibleModes(s), ['futsal', 'racing']);

    let one = await replay(emptyState(), 'futsal', 8);
    one = await replay(one, 'football', 7);
    one = await replay(one, 'racing', 10);
    assert.equal(one.primary, null);
    assert.deepEqual(visibleModes(one), []);
  });

  it('a manual choice overrides the computed mode', async () => {
    const { emptyState, setOverride, visibleModes } = await load();
    let s = await replay(emptyState(), 'racing', 20);
    s = setOverride(s, 'futsal');
    assert.deepEqual(visibleModes(s), ['futsal']);
    s = setOverride(s, null);
    assert.deepEqual(visibleModes(s), ['racing']);
  });

  it('ignores unknown modes', async () => {
    const { emptyState, recordReplay } = await load();
    const s = recordReplay(emptyState(), 'volleyball');
    assert.equal(s.history.length, 0);
  });
});

describe('storage', () => {
  function memoryStorage() {
    const data = new Map();
    return { getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) };
  }

  it('saves and loads the state', async () => {
    const { emptyState, loadState, saveState } = await load();
    const storage = memoryStorage();
    const s = await replay(emptyState(), 'futsal', 12);
    assert.equal(saveState(storage, s), true);
    assert.deepEqual(loadState(storage), s);
  });

  it('starts from zero on broken or missing data', async () => {
    const { emptyState, loadState, STORAGE_KEY } = await load();
    const storage = memoryStorage();
    assert.deepEqual(loadState(storage), emptyState());
    storage.setItem(STORAGE_KEY, '{not json');
    assert.deepEqual(loadState(storage), emptyState());
    storage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, history: ['racing', 'x'], primary: 'nope' }));
    assert.deepEqual(loadState(storage), { v: 1, history: ['racing'], primary: null, override: null });
    const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
    assert.deepEqual(loadState(throwing), emptyState());
  });
});

describe('auto stats (B-65)', () => {
  it('is off by default and survives a reload', async () => {
    const { loadAutoStats, saveAutoStats } = await load();
    const data = new Map();
    const storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
    assert.equal(loadAutoStats(storage), false);
    saveAutoStats(storage, true);
    assert.equal(loadAutoStats(storage), true);
    saveAutoStats(storage, false);
    assert.equal(loadAutoStats(storage), false);
  });

  it('works without localStorage', async () => {
    const { loadAutoStats, saveAutoStats } = await load();
    const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
    assert.equal(loadAutoStats(null), false);
    assert.equal(loadAutoStats(throwing), false);
    assert.equal(saveAutoStats(throwing, true), false);
  });

  it('opens stats only for an own file with a match or a race', async () => {
    const { shouldAutoOpenStats } = await load();
    const base = { enabled: true, origin: 'file', replayMode: 'football', viewParams: false, mainMode: 'home' };
    assert.equal(shouldAutoOpenStats(base), true);
    assert.equal(shouldAutoOpenStats({ ...base, replayMode: 'racing' }), true);
    assert.equal(shouldAutoOpenStats({ ...base, enabled: false }), false);
    for (const origin of ['list', 'link', 'pasted_link', 'highlight', 'track_record', 'thehax']) {
      assert.equal(shouldAutoOpenStats({ ...base, origin }), false, origin);
    }
    assert.equal(shouldAutoOpenStats({ ...base, replayMode: 'none' }), false);
    assert.equal(shouldAutoOpenStats({ ...base, viewParams: true }), false);
    assert.equal(shouldAutoOpenStats({ ...base, mainMode: 'api' }), false);
  });
});
