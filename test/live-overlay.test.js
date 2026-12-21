import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLiveRatingPayload,
  lookupPlayerLiveState,
  drawPlayerLiveRating,
  ratingBadgeColor,
  setLiveRatingData,
  getLiveRatingData,
  clearLiveRatingData
} from '../src/ratings/liveOverlay.js';

const SAMPLE_PAYLOAD = {
  version: 1,
  profile_key: '5v5_futsal_latam',
  replay_filename: 'sample_uid1.hbr2',
  matches: [
    {
      match_uid: 1,
      match_index: 0,
      step_ticks: 30,
      t_start: 100,
      t_end: 400,
      players: [{ slot: 0, nick: 'ramy rabia', team: 'blue', role: 'GK', final: 8.38 }],
      ticks: [100, 130, 160, 400],
      audit: { 'ramy rabia': [null, 6.12, 6.45, 8.38], 'spacy ': [6.0, 6.0, 6.05, 6.1] },
      live: { 'ramy rabia': [null, 6.15, 6.80, 8.38], 'spacy ': [6.0, 6.0, 6.10, 6.1] },
      roles: { 'ramy rabia': [null, 'GK', 'GK', 'GK'], 'spacy ': ['DEF', 'DEF', 'DEF', 'DEF'] },
      events: [
        { t: 150, nick: 'ramy rabia', da: 0.33, dl: 0.65, cat: 'def' },
        { t: 380, nick: 'ramy rabia', da: -0.25, dl: -0.35, cat: 'err' }
      ]
    }
  ]
};

test('parseLiveRatingPayload validates schema and rejects invalid payloads', () => {
  assert.equal(parseLiveRatingPayload(null), null);
  assert.equal(parseLiveRatingPayload('not json'), null);
  assert.equal(parseLiveRatingPayload({ version: 2, matches: [] }), null);
  assert.equal(parseLiveRatingPayload({ version: 1, matches: [{}] }), null);
  const parsed = parseLiveRatingPayload(JSON.stringify(SAMPLE_PAYLOAD));
  assert.equal(parsed.profile_key, '5v5_futsal_latam');
  setLiveRatingData(parsed);
  assert.equal(getLiveRatingData().matches.length, 1);
  clearLiveRatingData();
  assert.equal(getLiveRatingData(), null);
});

test('lookupPlayerLiveState handles audit vs live modes, binary search, trim fallback, and event window', () => {
  // Before player enters (null value at tick 100)
  assert.equal(lookupPlayerLiveState(SAMPLE_PAYLOAD, 'ramy rabia', 100, 'audit'), null);
  // Outside match range
  assert.equal(lookupPlayerLiveState(SAMPLE_PAYLOAD, 'ramy rabia', 10, 'live'), null);
  assert.equal(lookupPlayerLiveState(SAMPLE_PAYLOAD, 'ramy rabia', 1000, 'live'), null);

  // Inside match at tick 165 -> index for tick 160, active event from tick 150 (age=15)
  const stAudit = lookupPlayerLiveState(SAMPLE_PAYLOAD, 'ramy rabia', 165, 'audit');
  assert.equal(stAudit.rating, 6.45);
  assert.equal(stAudit.role, 'GK');
  assert.equal(stAudit.decimals, 2);
  assert.equal(stAudit.events.length, 1);
  assert.equal(stAudit.events[0].delta, 0.33);
  assert.equal(stAudit.events[0].cat, 'def');

  const stLive = lookupPlayerLiveState(SAMPLE_PAYLOAD, 'ramy rabia', 165, 'live');
  assert.equal(stLive.rating, 6.8);
  assert.equal(stLive.role, null);
  assert.equal(stLive.decimals, 1);
  assert.equal(stLive.events.length, 0);

  // Event expired after 150 ticks (150 + 151 = 301)
  const stExpired = lookupPlayerLiveState(SAMPLE_PAYLOAD, 'ramy rabia', 301, 'audit');
  assert.equal(stExpired.events.length, 0);

  // Trim fallback for nick with trailing space
  const stSpacy = lookupPlayerLiveState(SAMPLE_PAYLOAD, 'spacy', 165, 'audit');
  assert.equal(stSpacy.rating, 6.05);
  assert.equal(stSpacy.role, 'DEF');
});

test('ratingBadgeColor returns expected tiers', () => {
  assert.equal(ratingBadgeColor(8.5), '#22d3ee');
  assert.equal(ratingBadgeColor(7.2), '#4ade80');
  assert.equal(ratingBadgeColor(6.1), '#f8fafc');
  assert.equal(ratingBadgeColor(5.4), '#facc15');
  assert.equal(ratingBadgeColor(4.2), '#f87171');
});

test('drawPlayerLiveRating formats live mode with 1 decimal without role/events and keeps audit full', () => {
  function captureDraw(state) {
    const texts = [];
    const ctx = {
      save() {},
      restore() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      closePath() {},
      fill() {},
      stroke() {},
      strokeText() {},
      measureText(str) { return { width: str.length * 6 }; },
      fillText(str) { texts.push(str); }
    };
    drawPlayerLiveRating(ctx, 100, 100, state);
    return texts;
  }

  const stLive = lookupPlayerLiveState(SAMPLE_PAYLOAD, 'ramy rabia', 165, 'live');
  assert.deepEqual(captureDraw(stLive), ['6.8']);

  const stAudit = lookupPlayerLiveState(SAMPLE_PAYLOAD, 'ramy rabia', 165, 'audit');
  assert.deepEqual(captureDraw(stAudit), ['GK 6.45', '+0.33 def']);
});
