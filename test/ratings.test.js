'use strict';
const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let clientMod;
let coreMod;
let replaysSliceMod;
const loadClient = async () => (clientMod ??= await import('../src/ratings/client.js'));
const loadCore = async () => (coreMod ??= await import('@hbra/replay-core'));
const loadReplaysSlice = async () => {
  if (replaysSliceMod) return replaysSliceMod;
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'slices', 'replaysSlice.js'), 'utf8')
    .replace(
      "import { createSlice } from '@reduxjs/toolkit'",
      `import { createRequire } from 'node:module'; const { createSlice } = createRequire(${JSON.stringify(__filename)})('@reduxjs/toolkit');`
    );
  replaysSliceMod = await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);
  return replaysSliceMod;
};

const FIXTURES = path.join(__dirname, 'fixtures');

describe('ratings client: config and profile detection', () => {
  it('resolveApiBaseUrl handles env overrides, PROD default, and dev off', async () => {
    const { PRODUCTION_API_URL, resolveApiBaseUrl } = await loadClient();
    assert.equal(resolveApiBaseUrl({ PROD: false }), null);
    assert.equal(resolveApiBaseUrl({ PROD: true }), PRODUCTION_API_URL);
    assert.equal(resolveApiBaseUrl({ PROD: true, VITE_HBRA_API_URL: 'off' }), null);
    assert.equal(resolveApiBaseUrl({ PROD: false, VITE_HBRA_API_URL: 'http://127.0.0.1:8081///' }), 'http://127.0.0.1:8081');
  });

  it('detects 3v3_big and lightweight futsal candidates while rejecting other modes', async () => {
    const {
      SUPPORTED_RATING_PROFILES,
      PROFILE_LABELS,
      isSupportedRatingMatch,
      hasSupportedRatingMatch
    } = await loadClient();
    const { analyzeReplay } = await loadCore();

    const expectedProfiles = [
      '3v3_big',
      '3v3_futsal_eu',
      '3v3_futsal_latam',
      '4v4_futsal_eu',
      '4v4_futsal_latam',
      '5v5_futsal_latam'
    ];
    assert.deepEqual(Object.keys(SUPPORTED_RATING_PROFILES), expectedProfiles);
    assert.deepEqual(Object.keys(PROFILE_LABELS), expectedProfiles);
    assert.equal(PROFILE_LABELS['3v3_futsal_eu'], '3v3 Futsal (EU)');
    assert.equal(PROFILE_LABELS['3v3_futsal_latam'], '3v3 Futsal (LatAm)');
    assert.equal(PROFILE_LABELS['5v5_futsal_latam'], '5v5 Futsal (LatAm)');

    const bigReplay = analyzeReplay(new Uint8Array(fs.readFileSync(path.join(FIXTURES, 'HBReplay-2020-04-02-23h11m.hbr2'))));
    assert.equal(isSupportedRatingMatch(bigReplay.matches[0]), true);
    assert.equal(hasSupportedRatingMatch(bigReplay.matches), true);

    const otherReplay = analyzeReplay(new Uint8Array(fs.readFileSync(path.join(FIXTURES, '2020-05-07.hbr2'))));
    assert.equal(isSupportedRatingMatch(otherReplay.matches[0]), false);
    assert.equal(hasSupportedRatingMatch(otherReplay.matches), false);
    assert.equal(hasSupportedRatingMatch([]), false);

    const makeCandidate = (teamSize, summaryOverrides = {}, matchOverrides = {}) => ({
      redTeam: Array.from({ length: teamSize }, (_, i) => `r${i + 1}`),
      blueTeam: Array.from({ length: teamSize }, (_, i) => `b${i + 1}`),
      spaceMode: false,
      realSoccerMode: false,
      stadiumSummary: {
        goalCount: 2,
        width: 755,
        height: 339,
        ballRadius: 6.4,
        ...summaryOverrides
      },
      ...matchOverrides
    });

    // Kandydaci 3v3 / 4v4 / 5v5 futsal (EU i LatAm)
    assert.equal(isSupportedRatingMatch(makeCandidate(3)), true);
    assert.equal(isSupportedRatingMatch(makeCandidate(3, { width: 620, height: 270, ballRadius: 6.25 })), true);
    assert.equal(isSupportedRatingMatch(makeCandidate(4)), true);
    assert.equal(isSupportedRatingMatch(makeCandidate(4, { width: 800, height: 350, ballRadius: 6.0 })), true);
    assert.equal(isSupportedRatingMatch(makeCandidate(5, { width: 1080, height: 532, ballRadius: 6.4 })), true);
    assert.equal(isSupportedRatingMatch(makeCandidate(5, { width: 1080, height: 560, ballRadius: 6.4 })), true);

    // Odrzucone: 2v2 z małą piłką, mapa ponad zakres, Real Soccer, SpaceBounce, mapa bez 2 bramek
    assert.equal(isSupportedRatingMatch(makeCandidate(2)), false);
    assert.equal(isSupportedRatingMatch(makeCandidate(4, { width: 1400, height: 700, ballRadius: 6.4 })), false);
    assert.equal(isSupportedRatingMatch(makeCandidate(4, {}, { realSoccerMode: true })), false);
    assert.equal(isSupportedRatingMatch(makeCandidate(4, {}, { spaceMode: true })), false);
    assert.equal(isSupportedRatingMatch(makeCandidate(4, { goalCount: 0 })), false);
  });
});

describe('ratings client: polling and queue handling', () => {
  it('returns immediate ready ratings on 200', async () => {
    const { pollReplayRatings } = await loadClient();
    const updates = [];
    const res = await pollReplayRatings({
      apiBaseUrl: 'https://api.example.com',
      replayTarget: 'thehax:11111111-1111-4111-8111-111111111111',
      onUpdate: (u) => updates.push(u),
      fetchImpl: async (url) => {
        assert.equal(
          url,
          'https://api.example.com/v1/replays/thehax%3A11111111-1111-4111-8111-111111111111/ratings'
        );
        return {
          status: 200,
          async json() {
            return {
              status: 'ready',
              profileKey: '3v3_big',
              ratingVersion: 1,
              matches: [{ matchIndex: 0, status: 'rated', players: [] }]
            };
          }
        };
      }
    });

    assert.equal(res.status, 'ready');
    assert.equal(updates.length, 1);
    assert.equal(updates[0].matches.length, 1);
  });

  it('polls queued -> processing -> ready and clamps retryAfterMs to 1500..2000', async () => {
    const { pollReplayRatings } = await loadClient();
    const updates = [];
    const delays = [];
    const responses = [
      { status: 202, body: { status: 'queued', position: 3, retryAfterMs: 500 } },
      { status: 202, body: { status: 'processing', position: 0, retryAfterMs: 5000 } },
      { status: 200, body: { status: 'ready', profileKey: '3v3_big', ratingVersion: 1, matches: [] } }
    ];
    let now = 0;

    const res = await pollReplayRatings({
      apiBaseUrl: 'http://127.0.0.1:8081',
      replayTarget: '42',
      onUpdate: (u) => updates.push(u),
      nowImpl: () => now,
      sleepImpl: async (ms) => {
        delays.push(ms);
        now += ms;
      },
      fetchImpl: async () => {
        const next = responses.shift();
        return {
          status: next.status,
          async json() {
            return next.body;
          }
        };
      }
    });

    assert.equal(res.status, 'ready');
    assert.deepEqual(delays, [1500, 2000]);
    assert.deepEqual(updates.map((u) => u.status), ['queued', 'processing', 'ready']);
    assert.equal(updates[0].position, 3);
  });

  it('stops with timeout when queue exceeds maxDurationMs', async () => {
    const { pollReplayRatings } = await loadClient();
    const updates = [];
    let now = 0;

    const res = await pollReplayRatings({
      apiBaseUrl: 'http://127.0.0.1:8081',
      replayTarget: '42',
      maxDurationMs: 3000,
      onUpdate: (u) => updates.push(u),
      nowImpl: () => now,
      sleepImpl: async (ms) => {
        now += ms;
      },
      fetchImpl: async () => ({
        status: 202,
        async json() {
          return { status: 'queued', position: 1, retryAfterMs: 1500 };
        }
      })
    });

    assert.equal(res.status, 'timeout');
    assert.equal(updates.at(-1).status, 'timeout');
  });

  it('aborts cleanly without emitting updates after signal abort', async () => {
    const { pollReplayRatings } = await loadClient();
    const controller = new AbortController();
    const updates = [];

    const res = await pollReplayRatings({
      apiBaseUrl: 'http://127.0.0.1:8081',
      replayTarget: '42',
      signal: controller.signal,
      onUpdate: (u) => updates.push(u),
      sleepImpl: async () => {
        controller.abort();
      },
      fetchImpl: async () => ({
        status: 202,
        async json() {
          return { status: 'queued', position: 1, retryAfterMs: 1500 };
        }
      })
    });

    assert.equal(res, null);
    assert.deepEqual(updates.map((u) => u.status), ['queued']);
  });

  it('retries initial transient 404 when retryTransientOnInitial is set and surfaces persistent errors', async () => {
    const { pollReplayRatings } = await loadClient();
    let calls = 0;
    const resOk = await pollReplayRatings({
      apiBaseUrl: 'http://127.0.0.1:8081',
      replayTarget: 'abc',
      retryTransientOnInitial: true,
      sleepImpl: async () => {},
      fetchImpl: async () => {
        calls++;
        if (calls === 1) {
          return { status: 404, async json() { return { error: { code: 'replay_not_found' } }; } };
        }
        return { status: 200, async json() { return { status: 'ready', matches: [] }; } };
      }
    });
    assert.equal(calls, 2);
    assert.equal(resOk.status, 'ready');

    const resErr = await pollReplayRatings({
      apiBaseUrl: 'http://127.0.0.1:8081',
      replayTarget: 'abc',
      fetchImpl: async () => ({
        status: 500,
        async json() { return { error: { code: 'internal_error' } }; }
      })
    });
    assert.equal(resErr.status, 'error');
    assert.equal(resErr.error, 'internal_error');
  });

  it('supports profile=auto in 202, server profileLabel in 200, and optional ?profile= in buildRatingsUrl', async () => {
    const { buildRatingsUrl, pollReplayRatings } = await loadClient();
    assert.equal(
      buildRatingsUrl('https://api.example.com/', '123'),
      'https://api.example.com/v1/replays/123/ratings'
    );
    assert.equal(
      buildRatingsUrl('https://api.example.com/', '123', { profile: '4v4_futsal_eu' }),
      'https://api.example.com/v1/replays/123/ratings?profile=4v4_futsal_eu'
    );

    const updates = [];
    const responses = [
      { status: 202, body: { status: 'queued', profileKey: 'auto', profileLabel: null, ratingVersion: 1, position: 2, retryAfterMs: 1500 } },
      {
        status: 200,
        body: {
          status: 'ready',
          profileKey: '4v4_futsal_eu',
          profileLabel: '4v4 Futsal (EU)',
          ratingVersion: 1,
          matches: [{ matchIndex: 0, profileKey: '4v4_futsal_eu', profileLabel: '4v4 Futsal (EU)', status: 'rated', players: [] }]
        }
      }
    ];

    const res = await pollReplayRatings({
      apiBaseUrl: 'https://api.example.com',
      replayTarget: '123',
      onUpdate: (u) => updates.push(u),
      sleepImpl: async () => {},
      fetchImpl: async () => {
        const next = responses.shift();
        return {
          status: next.status,
          async json() { return next.body; }
        };
      }
    });

    assert.equal(updates[0].profileKey, 'auto');
    assert.equal(updates[0].profileLabel, null);
    assert.equal(res.status, 'ready');
    assert.equal(res.profileKey, '4v4_futsal_eu');
    assert.equal(res.profileLabel, '4v4 Futsal (EU)');
  });
});

describe('ratings client: UI helpers and no internal config leakage', () => {
  it('matches players by 30-char clipped nick and team, and formats tiers, roles, bars, and reasons', async () => {
    const {
      findMatchRating,
      matchPlayerRatings,
      matchCardPlayerRatings,
      formatRatingScore,
      ineligibleReasonLabel,
      ratingTier,
      formatRoleWeights,
      componentBarGeometry
    } = await loadClient();

    const longNick = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890';
    const matchPlayers = [
      { nick: longNick },
      { nick: 'Bob' }
    ];
    const ratedPlayers = [
      { nick: longNick.slice(0, 30), team: 'red', role: 'GK', ratingOverall: 8.42, minutesPlayed: 0.5 },
      { nick: 'Bob', team: 'blue', role: 'ATT', ratingOverall: 5.10 },
      { nick: 'ShortSub', team: 'blue', role: 'DEF', ratingOverall: 5.80, minutesPlayed: 0.49 }
    ];
    const matched = matchPlayerRatings([...matchPlayers, { nick: 'ShortSub' }], [longNick], ['Bob', 'ShortSub'], ratedPlayers);
    assert.equal(matched.get(longNick).ratingOverall, 8.42);
    assert.equal(matched.get('Bob').role, 'ATT');
    assert.equal(matched.get('ShortSub'), undefined);

    const cardMatched = matchCardPlayerRatings(
      [{ nick: longNick }, { nick: 'NoRating' }],
      'red',
      [{ Team: 'red', Nick: longNick.slice(0, 30), Role: 'GK', RatingOverall: 8.42 }]
    );
    assert.equal(cardMatched.get(longNick).RatingOverall, 8.42);
    assert.equal(cardMatched.get('NoRating'), undefined);

    assert.equal(findMatchRating({ matches: [{ matchIndex: 1, status: 'rated' }] }, 1).status, 'rated');
    assert.match(ineligibleReasonLabel('too_short'), /too short/i);

    assert.equal(formatRatingScore(7.99), '8.0');
    assert.equal(formatRatingScore(6.44), '6.4');
    assert.equal(formatRatingScore(null), '');
    assert.equal(ratingTier(7.99), 'elite');
    assert.equal(ratingTier(8.2), 'elite');
    assert.equal(ratingTier(7.1), 'good');
    assert.equal(ratingTier(6.0), 'average');
    assert.equal(ratingTier(4.5), 'below');
    assert.equal(ratingTier(3.2), 'low');

    assert.deepEqual(formatRoleWeights({ GK: 0.91, DEF: 0.08, MID: 0.01, ATT: 0.002 }), [
      { role: 'GK', pct: 91 },
      { role: 'DEF', pct: 8 },
      { role: 'MID', pct: 1 }
    ]);

    assert.deepEqual(componentBarGeometry(1.5), { side: 'positive', widthPct: 50, formatted: '+1.50' });
    assert.deepEqual(componentBarGeometry(-6), { side: 'negative', widthPct: 100, formatted: '-6.00' });
    assert.deepEqual(componentBarGeometry(0.001), { side: 'neutral', widthPct: 0, formatted: '0.00' });
  });

  it('frontend rating client and guide do not expose internal calibration config keys or stadium classifier rules', () => {
    const clientSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'ratings', 'client.js'), 'utf8');
    const infoSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'RatingsInfo.js'), 'utf8');
    const files = clientSrc + '\n' + infoSrc;
    for (const forbidden of [
      'rating_config',
      'ghost_table',
      'asinh_scale',
      'denom_prior_minutes',
      'role_gmm',
      'component_weights',
      'rating_center',
      'rating_spread',
      'z_clip'
    ]) {
      assert.ok(!files.includes(forbidden), `unexpected internal key in frontend: ${forbidden}`);
    }
    for (const forbiddenRule of [
      'classifyStadiumFamily',
      'matchWindow',
      'playerBcoef',
      'ballInvMass',
      'playerKickStrength'
    ]) {
      assert.ok(!clientSrc.includes(forbiddenRule), `unexpected stadium rule in frontend client: ${forbiddenRule}`);
    }
    for (const expectedText of [
      '3v3 Big',
      '3v3 Futsal (EU)',
      '3v3 Futsal (LatAm)',
      '4v4 Futsal (EU)',
      '4v4 Futsal (LatAm)',
      '5v5 Futsal (LatAm)',
      '2 minutes',
      '90%',
      '12 team changes',
      '30 seconds',
      '5 minutes',
      '10 total kicks',
      '5 total own goals',
      '20 total goals',
      '0.5 min',
      '8.0+'
    ]) {
      assert.ok(infoSrc.includes(expectedText), `expected guide content missing: ${expectedText}`);
    }
  });

  it('resolves server profile labels, hides wrong_profile banner, and manages replaysSlice ratingProfile filter', async () => {
    const { resolveMatchProfileLabel, shouldShowIneligibleBanner } = await loadClient();
    const { default: reducer, RATING_FILTERS, initialFilters, setRatingProfile, resetFilters, listMessage } = await loadReplaysSlice();

    assert.equal(
      resolveMatchProfileLabel({ profileKey: '4v4_futsal_eu', profileLabel: 'Server Custom EU' }, { profileKey: 'auto' }),
      'Server Custom EU'
    );
    assert.equal(
      resolveMatchProfileLabel({ profileKey: '4v4_futsal_latam' }, { profileKey: '4v4_futsal_latam', profileLabel: 'LatAm Label' }),
      'LatAm Label'
    );
    assert.equal(
      resolveMatchProfileLabel({ profileKey: '3v3_big' }, { profileKey: 'auto', profileLabel: null }),
      '3v3 Big'
    );
    assert.equal(
      resolveMatchProfileLabel({ profileKey: '3v3_futsal_eu' }, { profileKey: 'auto', profileLabel: null }),
      '3v3 Futsal (EU)'
    );
    assert.equal(
      resolveMatchProfileLabel({ profileKey: '3v3_futsal_latam' }, { profileKey: 'auto', profileLabel: null }),
      '3v3 Futsal (LatAm)'
    );
    assert.equal(
      resolveMatchProfileLabel({ profileKey: '5v5_futsal_latam' }, { profileKey: 'auto', profileLabel: null }),
      '5v5 Futsal (LatAm)'
    );
    assert.equal(
      resolveMatchProfileLabel(null, { profileKey: 'auto', profileLabel: null }),
      null
    );

    assert.equal(shouldShowIneligibleBanner({ status: 'ineligible', ineligibleReason: 'wrong_profile' }), false);
    assert.equal(shouldShowIneligibleBanner({ status: 'rated', ineligibleReason: null }), false);
    assert.equal(shouldShowIneligibleBanner({ status: 'ineligible', ineligibleReason: 'too_short' }), true);
    assert.equal(shouldShowIneligibleBanner({ status: 'ineligible', ineligibleReason: 'afk' }), true);

    assert.deepEqual(
      RATING_FILTERS.map(([k]) => k),
      ['any', '3v3_big', '3v3_futsal_eu', '3v3_futsal_latam', '4v4_futsal_eu', '4v4_futsal_latam', '5v5_futsal_latam']
    );

    const { SOURCES, setSource } = await loadReplaysSlice();
    assert.deepEqual(SOURCES.map(([k]) => k), ['hbra', 'thehax']);
    assert.equal(initialFilters.source, null);
    let s = reducer(undefined, setSource('thehax'));
    assert.equal(s.filters.source, 'thehax');
    assert.equal(listMessage(s.filters, 'latest').source, 'thehax');
    s = reducer(s, setSource('invalid'));
    assert.equal(s.filters.source, null);
    s = reducer(s, setSource('hbra'));
    assert.equal(s.filters.source, 'hbra');
    s = reducer(s, resetFilters());
    assert.equal(s.filters.source, null);
    let state = reducer(undefined, { type: '@@INIT' });
    assert.equal(state.filters.ratingProfile, null);
    state = reducer(state, setRatingProfile('5v5_futsal_latam'));
    assert.equal(state.filters.ratingProfile, '5v5_futsal_latam');
    const msg = listMessage(state.filters, 'latest');
    assert.equal(msg.ratingProfile, '5v5_futsal_latam');
    state = reducer(state, resetFilters());
    assert.deepEqual(state.filters, initialFilters);
  });

  it('keeps track country, lapStartTick, clean and handles listFailed / moreListFailed in replaysSlice', async () => {
    const { default: reducer, parseTrack, parseRecord, listFailed, moreListFailed, setReplaysLoaded } = await loadReplaysSlice();

    const track = parseTrack({
      trackHash: 'ab'.repeat(32),
      name: 'F1 Tallinn',
      country: 'EE',
      races: 4,
      drivers: 3,
      bestLap: { ms: 21500, nick: 'Senna', country: 'br', replayPublicId: '123', date: '2026-12-01' }
    });
    assert.equal(track.country, 'ee');
    assert.equal(track.bestLap.country, 'br');

    const record = parseRecord({
      rank: 1,
      nick: 'Senna',
      country: 'BR',
      lapMs: 21500,
      lapStartTick: 900,
      clean: 0,
      replayPublicId: '123'
    });
    assert.equal(record.lapStartTick, 900);
    assert.equal(record.clean, false);
    assert.equal(record.country, 'br');

    let state = reducer(undefined, { type: '@@INIT' });
    state = reducer(state, listFailed());
    assert.equal(state.listError, true);
    assert.equal(state.loaded, false);
    state = reducer(state, setReplaysLoaded(true));
    assert.equal(state.listError, false);
    state = reducer(state, moreListFailed());
    assert.equal(state.listError, true);
    assert.equal(state.loadingMore, false);
  });
});

describe('Racing: tracks and drivers (B-69)', () => {
  const lap = (nick, date) => ({ ms: 1000, nick, date });
  const track = (name, races, bestLap = null) => ({ trackHash: name, name, races, drivers: races, bestLap });

  it('finds tracks by name or record holder and drivers by a part of the nick', async () => {
    const { parseTrack, filterTracks, findDrivers } = await loadReplaysSlice();
    const tracks = [track('Monza', 3, lap('Zoë')), track('Autódromo', 2, lap('bob')), track('Empty', 0)].map(parseTrack);
    const names = (q) => filterTracks(tracks, q).map((t) => t.name);
    assert.deepEqual(names('autodromo'), ['Autódromo']);
    assert.deepEqual(names(' ZOE '), ['Monza']);
    assert.equal(names('').length, 3);
    const drivers = ['xann', 'Annie', 'ann', 'bob'].map((nick) => ({ nick }));
    assert.deepEqual(findDrivers(drivers, 'ANN').map((d) => d.nick), ['ann', 'Annie', 'xann']);
    assert.deepEqual(findDrivers(drivers, 'a'), []);
  });

  it('sorts both ways and keeps tracks without a record last', async () => {
    const { sortTracks } = await loadReplaysSlice();
    const tracks = [track('A', 0), track('B', 5, lap('zed', '2026-01-01')), track('C', 9, lap('amy', '2026-02-01'))];
    const order = (...args) => sortTracks(tracks, ...args).map((t) => t.name).join('');
    assert.deepEqual([order('holder'), order('holder', true), order('recent'), order('recent', true)], ['CBA', 'BCA', 'CBA', 'BCA']);
    assert.deepEqual([order('races'), order('races', true), order('name', true)], ['CBA', 'ABC', 'CBA']);
  });

  it('reads driver messages, drops bad rows and keeps the trail of open views', async () => {
    const { default: reducer, racingMessageAction, requestDriverRecords, driverRecordsTimedOut, openRacingView, racingBack, selectTrack, driverKey } = await loadReplaysSlice();
    let state = reducer(undefined, { type: '@@INIT' });
    state = reducer(state, racingMessageAction({ header: 'drivers', drivers: [{ nick: 'Ann', country: 'PL', tracks: 2, records: 1 }, { nick: '' }, null] }));
    assert.deepEqual(state.racing.drivers, [{ nick: 'Ann', country: 'pl', tracks: 2, records: 1 }]);

    state = reducer(state, requestDriverRecords('__proto__'));
    state = reducer(state, driverRecordsTimedOut('__proto__'));
    assert.equal(state.racing.driverRecords[driverKey('__proto__')].status, 'timeout');
    const good = { trackHash: 'h1', trackName: 'Monza', trackCountry: 'IT', rank: 2, drivers: 8, nick: 'Ann', lapMs: 41000, gapMs: 1000, lapStartTick: 5, replayPublicId: '12', date: '2026-01-01' };
    state = reducer(state, racingMessageAction({ header: 'driverRecords', nick: 'Ann', driver: { nick: 'Ann' }, records: [good, { ...good, trackHash: 'h2', trackCountry: '1234' }, { ...good, trackHash: '' }, { ...good, lapMs: 0 }, null] }));
    const entry = state.racing.driverRecords[driverKey('Ann')];
    assert.equal(entry.status, 'ready');
    assert.equal(entry.records.length, 2);
    assert.deepEqual([entry.records[0].rank, entry.records[0].drivers, entry.records[0].gapMs, entry.records[0].trackCountry], [2, 8, 1000, 'it']);
    assert.equal(entry.records[1].trackCountry, null);
    assert.equal(racingMessageAction({ header: 'driverRecords' }), null);

    state = reducer(state, selectTrack('h1'));
    state = reducer(state, openRacingView({ driver: 'Ann' }));
    assert.deepEqual(state.racing.trail, [{ track: 'h1' }, { driver: 'Ann' }]);
    state = reducer(state, racingBack());
    assert.deepEqual(state.racing.trail, [{ track: 'h1' }]);
    assert.deepEqual(reducer(state, selectTrack(null)).racing.trail, []);
  });
});

describe('highlights client (B-62)', () => {
  const clip = (key) => ({ key, clip: 'SEJSMg==', caption: 'Goal' });
  const fakeStorage = (initial = {}) => {
    const data = new Map(Object.entries(initial));
    return {
      data,
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => data.set(k, v),
      removeItem: (k) => data.delete(k)
    };
  };
  const runScript = (script, location, fetchImpl) => {
    const window = {};
    new Function('window', 'location', 'fetch', script)(window, { hash: '', search: '', ...location }, fetchImpl);
    return window.hbraHighlights;
  };

  it('resolveSocketUrl handles env overrides, PROD default, and dev off', async () => {
    const { PRODUCTION_SOCKET_URL, resolveSocketUrl } = await loadClient();
    assert.equal(resolveSocketUrl({ PROD: false }), null);
    assert.equal(resolveSocketUrl({ PROD: true }), PRODUCTION_SOCKET_URL);
    assert.equal(resolveSocketUrl({ PROD: true, VITE_HBRA_SOCKET_URL: 'off' }), null);
    assert.equal(resolveSocketUrl({ PROD: false, VITE_HBRA_SOCKET_URL: ' ws://127.0.0.1:8090 ' }), 'ws://127.0.0.1:8090');
  });

  it('adds the early request to index.html only when the server is configured', async () => {
    const { earlyHighlightsScript, PRODUCTION_API_URL } = await loadClient();
    assert.equal(earlyHighlightsScript({ PROD: false }), null);
    assert.equal(earlyHighlightsScript({ PROD: true, VITE_HBRA_SOCKET_URL: 'off' }), null);
    assert.equal(earlyHighlightsScript({ PROD: true, VITE_HBRA_API_URL: 'off' }), null);
    assert.ok(earlyHighlightsScript({ PROD: true }).includes(PRODUCTION_API_URL + '/v1/highlights'));
    assert.ok(!earlyHighlightsScript({ PROD: true, VITE_HBRA_API_URL: 'http://x/</script>' }).includes('</script>'));
  });

  it('early request: body on success, null on an error, none for replay links and subpages', async () => {
    const { earlyHighlightsScript } = await loadClient();
    const script = earlyHighlightsScript({ PROD: true });
    const body = { items: [clip('hl-1')] };
    const ok = async () => ({ ok: true, json: async () => body });
    assert.deepEqual(await runScript(script, {}, ok), body);
    assert.equal(await runScript(script, {}, async () => ({ ok: false })), null);
    assert.equal(await runScript(script, {}, async () => { throw new TypeError('offline'); }), null);
    assert.equal(await runScript(script, {}, async () => ({ ok: true, json: async () => JSON.parse('<html>') })), null);
    assert.equal(runScript(script, { search: '?replayId=1' }, ok), undefined);
    assert.equal(runScript(script, { search: '?t=5&thehax=x' }, ok), undefined);
    assert.equal(runScript(script, { hash: '#racing' }, ok), undefined);
  });

  it('highlightClipsOf and fetchHighlights separate "no clips" from "no answer"', async () => {
    const { highlightClipsOf, fetchHighlights } = await loadClient();
    assert.equal(highlightClipsOf(null), null);
    assert.equal(highlightClipsOf({ error: { code: 'not_found' } }), null);
    assert.deepEqual(highlightClipsOf({ items: [] }), []);
    assert.deepEqual(highlightClipsOf({ items: [clip('a'), null, { key: 'b' }, { clip: 'x' }] }), [clip('a')]);
    let asked = null;
    assert.deepEqual(await fetchHighlights('http://api', async (u) => { asked = u; return { ok: true, json: async () => ({ items: [] }) }; }), { items: [] });
    assert.equal(asked, 'http://api/v1/highlights');
    assert.equal(await fetchHighlights('http://api', async () => ({ ok: false })), null);
    assert.equal(await fetchHighlights('http://api', async () => { throw new TypeError('offline'); }), null);
  });

  it('remembers clips up to the age limit and survives broken or blocked storage', async () => {
    const { loadClips, saveClips, CLIPS_MAX_AGE_MS } = await loadClient();
    const storage = fakeStorage();
    assert.equal(loadClips(storage), null);
    saveClips(storage, [clip('a')], 1000);
    assert.deepEqual(loadClips(storage, 1000 + CLIPS_MAX_AGE_MS), [clip('a')]);
    assert.equal(loadClips(storage, 1001 + CLIPS_MAX_AGE_MS), null);
    assert.equal(loadClips(storage, 999), null); // zegar cofnięty
    const key = [...storage.data.keys()][0];
    for (const bad of ['{', 'null', '[]', '{"savedAt":1000}', '{"savedAt":"x","items":[]}', '{"items":[{"key":"a","clip":"x"}]}']) {
      assert.equal(loadClips(fakeStorage({ [key]: bad }), 1000), null, bad);
    }
    saveClips(storage, []);
    assert.equal(storage.data.size, 0);
    const blocked = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('denied'); } };
    for (const s of [null, blocked]) {
      assert.equal(loadClips(s), null);
      assert.doesNotThrow(() => saveClips(s, [clip('a')]));
    }
  });
});

describe('home lists from the last visit (B-64)', () => {
  const row = (key) => ({ key, name: 'Replay ' + key, red: 1, blue: 0 });
  const track = (trackHash) => ({ trackHash, name: 'Track', bestLap: { ms: 61000, nick: 'x' } });
  const fakeStorage = (initial = {}) => {
    const data = new Map(Object.entries(initial));
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
  };
  const none = { latest: null, futsal: null, football: null, racing: null };

  it('keeps each list with its own save time and age limit', async () => {
    const { loadHomeLists, saveHomeList, CLIPS_MAX_AGE_MS } = await loadClient();
    const storage = fakeStorage();
    assert.deepEqual(loadHomeLists(storage), none);
    saveHomeList(storage, 'latest', [row('a'), row('b')], 1000);
    saveHomeList(storage, 'futsal', [row('f')], 5000);
    saveHomeList(storage, 'racing', [track('t1')], 5000);
    assert.deepEqual(loadHomeLists(storage, 1000 + CLIPS_MAX_AGE_MS), {
      latest: [row('a'), row('b')], futsal: [row('f')], football: null, racing: [track('t1')]
    });
    // „latest” za stare, reszta jeszcze nie
    assert.deepEqual(loadHomeLists(storage, 1001 + CLIPS_MAX_AGE_MS).latest, null);
    assert.deepEqual(loadHomeLists(storage, 1001 + CLIPS_MAX_AGE_MS).futsal, [row('f')]);
    assert.deepEqual(loadHomeLists(storage, 999), none); // zegar cofnięty
  });

  it('drops a list on an empty answer, skips bad rows and unknown names', async () => {
    const { loadHomeLists, saveHomeList } = await loadClient();
    const storage = fakeStorage();
    saveHomeList(storage, 'latest', [row('a')], 1000);
    saveHomeList(storage, 'football', [row('b')], 1000);
    saveHomeList(storage, 'latest', [], 1000);
    saveHomeList(storage, 'mostViewed', [row('c')], 1000);
    assert.deepEqual(loadHomeLists(storage, 1000), { ...none, football: [row('b')] });
    saveHomeList(storage, 'futsal', [null, { key: 5 }, row('ok')], 1000);
    saveHomeList(storage, 'racing', [row('no-track-hash')], 1000);
    assert.deepEqual(loadHomeLists(storage, 1000), { ...none, football: [row('b')], futsal: [row('ok')] });
  });

  it('survives broken or blocked storage', async () => {
    const { loadHomeLists, saveHomeList } = await loadClient();
    for (const bad of ['{', 'null', '[]', '"x"', '{"latest":{"savedAt":1000}}', '{"latest":{"savedAt":"x","items":[{"key":"a"}]}}', '{"latest":{"items":[{"key":"a"}]}}']) {
      const storage = fakeStorage({ 'hbra.homeLists.v1': bad });
      assert.deepEqual(loadHomeLists(storage, 1000), none, bad);
      saveHomeList(storage, 'latest', [row('a')], 1000); // uszkodzony zapis nie blokuje nowego
      assert.deepEqual(loadHomeLists(storage, 1000).latest, [row('a')], bad);
    }
    const blocked = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('denied'); } };
    for (const s of [null, blocked]) {
      assert.deepEqual(loadHomeLists(s), none);
      assert.doesNotThrow(() => saveHomeList(s, 'latest', [row('a')]));
    }
  });
});

// TD-091: statystyki idą zawsze z numerem swojego pliku, niezależnie od kolejności odpowiedzi serwera i analizy
describe('uploads: stats go with the id of their own file (TD-091)', () => {
  let sent;
  let uploads;
  const stats = (name) => ({ header: 'setStats', stats: [name] });
  before(async () => { await loadClient(); });
  beforeEach(() => {
    sent = [];
    uploads = clientMod.createUploads({
      sendFile: (upload) => sent.push('file ' + upload.name),
      sendStats: (upload, message) => sent.push(`stats ${message.stats[0]} -> ${message.replayId}`)
    });
  });
  const add = (name) => {
    const upload = uploads.create(name, 1);
    uploads.add(upload, new Uint8Array(1));
    return upload;
  };

  it('analysis finished before the server answered', () => {
    const a = add('A');
    uploads.setStats(a, stats('A'));
    assert.deepEqual(sent, ['file A']);
    assert.equal(uploads.inserted(1, 'uuid-1'), a);
    assert.equal(a.publicId, 'uuid-1');
    assert.deepEqual(sent, ['file A', 'stats A -> 1']);
  });

  it('server answered first; stats are sent once', () => {
    const a = add('A');
    uploads.inserted(1);
    uploads.setStats(a, stats('A'));
    uploads.setStats(a, stats('A'));
    assert.deepEqual(sent, ['file A', 'stats A -> 1']);
  });

  it('second file loaded before the answer for the first one', () => {
    const a = add('A');
    uploads.setStats(a, stats('A'));
    const b = add('B');
    uploads.setStats(b, stats('B'));
    assert.deepEqual(sent, ['file A']);
    assert.equal(uploads.inserted(1), a);
    assert.equal(uploads.inserted(2), b);
    assert.deepEqual(sent, ['file A', 'stats A -> 1', 'file B', 'stats B -> 2']);
  });

  it('rejected file: its stats are not sent and the next file goes on', () => {
    const a = add('A');
    uploads.setStats(a, stats('A'));
    const b = add('B');
    uploads.setStats(b, stats('B'));
    assert.equal(uploads.refused(), a);
    uploads.inserted(2);
    assert.deepEqual(sent, ['file A', 'file B', 'stats B -> 2']);
  });

  it('closed connection: old stats never get a number from the new one', () => {
    const a = add('A');
    uploads.setStats(a, stats('A'));
    uploads.reset();
    assert.equal(uploads.inserted(9), null);
    const b = add('B');
    uploads.setStats(b, stats('B'));
    uploads.inserted(10);
    assert.deepEqual(sent, ['file A', 'file B', 'stats B -> 10']);
  });
});
