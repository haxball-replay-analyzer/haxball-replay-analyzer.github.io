'use strict';
// B-03, B-04 (umowa U1): parametry `follow`, `t`, `embed` w adresie strony.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

let mod;
const load = async () => (mod ??= await import('../src/urlParams.js'));

describe('parseReplayUrlParams', () => {
  it('returns nulls for an empty address', async () => {
    const { parseReplayUrlParams } = await load();
    assert.deepEqual(parseReplayUrlParams(''), { follow: null, t: null, embed: false });
    assert.deepEqual(parseReplayUrlParams(undefined), { follow: null, t: null, embed: false });
  });

  it('reads follow with spaces and unicode, trimmed', async () => {
    const { parseReplayUrlParams } = await load();
    assert.equal(parseReplayUrlParams('?follow=%20Gregor%E2%84%A2%20').follow, 'Gregor™');
    assert.equal(parseReplayUrlParams('?follow=a+b').follow, 'a b');
    assert.equal(parseReplayUrlParams('?follow=').follow, null);
    assert.equal(parseReplayUrlParams('?follow=' + 'x'.repeat(101)).follow, null);
  });

  it('reads t as a tick', async () => {
    const { parseReplayUrlParams } = await load();
    assert.deepEqual(parseReplayUrlParams('?t=12345').t, { tick: 12345 });
    assert.deepEqual(parseReplayUrlParams('?t=0').t, { tick: 0 });
    assert.equal(parseReplayUrlParams('?t=99999999999').t, null);
  });

  it('reads t as m:ss, mm:ss and h:mm:ss', async () => {
    const { parseReplayUrlParams } = await load();
    assert.deepEqual(parseReplayUrlParams('?t=1:30').t, { seconds: 90 });
    assert.deepEqual(parseReplayUrlParams('?t=12:05').t, { seconds: 725 });
    assert.deepEqual(parseReplayUrlParams('?t=75:00').t, { seconds: 4500 });
    assert.deepEqual(parseReplayUrlParams('?t=1:02:03').t, { seconds: 3723 });
  });

  it('rejects malformed t', async () => {
    const { parseReplayUrlParams } = await load();
    for (const bad of ['abc', '1:6', '1:60', '-5', '1.5', '1:02:60', '1:60:00', ':30', '1:30:', '1e3']) {
      assert.equal(parseReplayUrlParams('?t=' + encodeURIComponent(bad)).t, null, bad);
    }
  });

  it('reads embed as reserved boolean', async () => {
    const { parseReplayUrlParams } = await load();
    assert.equal(parseReplayUrlParams('?embed').embed, true);
    assert.equal(parseReplayUrlParams('?embed=1').embed, true);
    assert.equal(parseReplayUrlParams('?embed=0').embed, false);
    assert.equal(parseReplayUrlParams('?embed=false').embed, false);
  });

  it('works together with replayId', async () => {
    const { parseReplayUrlParams } = await load();
    const p = parseReplayUrlParams('?replayId=550e8400-e29b-41d4-a716-446655440000&follow=Bob&t=2:00');
    assert.deepEqual(p, { follow: 'Bob', t: { seconds: 120 }, embed: false });
  });
});

describe('helpers', () => {
  it('tickOf converts seconds at 60 ticks per second', async () => {
    const { tickOf } = await load();
    assert.equal(tickOf({ tick: 77 }), 77);
    assert.equal(tickOf({ seconds: 90 }), 5400);
    assert.equal(tickOf(null), null);
  });

  it('hasViewParams', async () => {
    const { hasViewParams, parseReplayUrlParams } = await load();
    assert.equal(hasViewParams(parseReplayUrlParams('?replayId=5')), false);
    assert.equal(hasViewParams(parseReplayUrlParams('?follow=a')), true);
    assert.equal(hasViewParams(parseReplayUrlParams('?t=10')), true);
  });

  it('viewParamsQuery keeps only view parameters', async () => {
    const { viewParamsQuery } = await load();
    assert.equal(viewParamsQuery('?replayId=5&follow=a%20b&t=1:30&x=1'), '&follow=a+b&t=1%3A30');
    assert.equal(viewParamsQuery('?replayId=5'), '');
  });

  it('searchWithoutReplay drops replayId and thehax only', async () => {
    const { searchWithoutReplay } = await load();
    assert.equal(searchWithoutReplay('?replayId=5&follow=a'), '?follow=a');
    assert.equal(searchWithoutReplay('?thehax=x'), '');
    assert.equal(searchWithoutReplay(''), '');
  });
});

describe('replaySearchFromLink', () => {
  const U = '550e8400-e29b-41d4-a716-446655440000';
  it('accepts HBRA links, bare ids and thehax links', async () => {
    const { replaySearchFromLink } = await load();
    assert.equal(replaySearchFromLink('https://haxball-replay-analyzer.com/?replayId=' + U), '?replayId=' + U);
    assert.equal(replaySearchFromLink(' https://haxball-replay-analyzer.com/?replayId=' + U + '&follow=Bob&t=1:30 '),
      '?replayId=' + U + '&follow=Bob&t=1%3A30');
    assert.equal(replaySearchFromLink(U.toUpperCase()), '?replayId=' + U);
    assert.equal(replaySearchFromLink('1234'), '?replayId=1234');
    assert.equal(replaySearchFromLink('https://replay.thehax.pl/' + U), '?thehax=' + U);
    assert.equal(replaySearchFromLink('https://replay.thehax.pl/' + U + '/download'), '?thehax=' + U);
  });

  it('accepts thehax links with a 32-character id and keeps it without dashes', async () => {
    const { replaySearchFromLink, isThehaxId } = await load();
    const H = '0123456789abcdef0123456789abcdef';
    assert.equal(replaySearchFromLink('https://replay.thehax.pl/' + H), '?thehax=' + H);
    assert.equal(replaySearchFromLink('https://replay.thehax.pl/' + H.toUpperCase() + '/download'), '?thehax=' + H);
    assert.equal(replaySearchFromLink('https://haxball-replay-analyzer.com/?thehax=' + H), '?thehax=' + H);
    assert.equal(replaySearchFromLink('https://example.com/' + H), null);
    assert.equal(replaySearchFromLink('https://replay.thehax.pl/' + H + '0'), null);
    assert.equal(isThehaxId(H), true);
    assert.equal(isThehaxId(U), true);
    for (const bad of [H + '0', H.slice(1), 'g' + H.slice(1), '../' + H, '', null, undefined]) {
      assert.equal(isThehaxId(bad), false, String(bad));
    }
  });

  it('rejects other text', async () => {
    const { replaySearchFromLink } = await load();
    for (const bad of ['', 'hello', 'https://example.com/' + U, 'abc ' + U, null]) {
      assert.equal(replaySearchFromLink(bad), null, String(bad));
    }
  });
});

describe('watchReplayUrl', () => {
  it('builds replayId with optional lap start tick (-2 s) and nick', async () => {
    const { watchReplayUrl } = await load();
    assert.equal(watchReplayUrl('abc-123'), '?replayId=abc-123');
    assert.equal(
      watchReplayUrl('abc-123', { lapStartTick: 600, nick: 'Driver One' }),
      '?replayId=abc-123&t=480&follow=Driver+One'
    );
    assert.equal(
      watchReplayUrl('abc-123', { lapStartTick: 50 }),
      '?replayId=abc-123&t=0'
    );
    assert.equal(watchReplayUrl(''), null);
    assert.equal(watchReplayUrl(null), null);
  });
});

describe('highlightWatchSearch & clip playback', () => {
  it('builds replayId with optional startTick and focusNick', async () => {
    const { highlightWatchSearch } = await load();
    assert.equal(highlightWatchSearch({ id: 'abc-123' }), '?replayId=abc-123');
    assert.equal(
      highlightWatchSearch({ id: 'abc-123', startTick: 480, focusNick: 'Alice Player' }),
      '?replayId=abc-123&t=480&follow=Alice+Player'
    );
    assert.equal(
      highlightWatchSearch({ id: 42, startTick: 0, focusNick: '   ' }),
      '?replayId=42'
    );
    assert.equal(
      highlightWatchSearch({
        id: 'pub-1',
        source: 'thehax',
        externalId: '550E8400-E29B-41D4-A716-446655440000',
        startTick: 180,
        focusNick: 'Bob'
      }),
      '?thehax=550e8400-e29b-41d4-a716-446655440000&t=180&follow=Bob'
    );
  });

  it('decodes and steps a trimmed .hbr2 highlight clip frame by frame', async () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const core = await import('@hbra/replay-core');
    const bytes = new Uint8Array(fs.readFileSync(path.resolve(__dirname, 'fixtures', '2020-05-07.hbr2')));
    const clip = core.trimReplay(bytes, { fromTick: 120, toTick: 360 });
    const rep = core.createReplay(clip);
    assert.equal(rep.mf, 240);
    let steps = 0;
    while (rep.Y < rep.mf) {
      for (; rep.gg != null && rep.hg === rep.Y;) {
        rep.gg.apply(rep.T);
        rep.Dl();
      }
      rep.Y++;
      rep.T.C(1);
      steps++;
    }
    assert.equal(steps, 240);
  });
});

describe('Google Analytics (B-66, TD-087)', () => {
  const site = 'https://haxball-replay-analyzer.com/';

  it('keeps nicks and replay links out of the address sent to GA', async () => {
    const { analyticsUrl } = await load();
    assert.equal(analyticsUrl(site + '?replayId=abc&follow=Nick&t=1:30&utm_source=discord_bot'), site + '?utm_source=discord_bot');
    assert.equal(analyticsUrl(site + '?thehax=abc&unknown=Nick#racing'), site + 'racing');
    assert.equal(analyticsUrl(site + '#Nick'), site);
    assert.equal(analyticsUrl(''), '');
  });

  it('knows only the public pages', async () => {
    const { analyticsPath } = await load();
    assert.equal(analyticsPath('racing'), '/racing');
    assert.equal(analyticsPath('stats'), '/');
    assert.equal(analyticsPath('home'), '/');
  });

  // Tag Google wysyła page_view z pełnym adresem przy każdym history.pushState / replaceState.
  it('changes the address only through setAddress', () => {
    const { readdirSync, readFileSync } = require('node:fs');
    const path = require('node:path');
    const src = path.join(__dirname, '..', 'src');
    const raw = readdirSync(src, { recursive: true })
      .filter(f => /\.js$/.test(f) && !f.startsWith('vendor'))
      .filter(f => /history\.(push|replace)State\(|location\.(hash|search)\s*=[^=]/.test(readFileSync(path.join(src, f), 'utf8')));
    assert.deepEqual(raw, []);
  });
});

describe('page address (decision 67)', () => {
  it('maps the hash of every menu page to its mode, anything else to home', async () => {
    const { PAGES, modeFromHash } = await load();
    for (const page of PAGES) assert.equal(modeFromHash('#' + page), page);
    assert.equal(modeFromHash('#API'), 'api');
    for (const hash of ['', '#', '#home', '#stats', '#nope', undefined]) assert.equal(modeFromHash(hash), 'home');
  });

  it('keeps the number of the open replay in every history entry', async () => {
    const { setAddress, setOpenReplay } = await load();
    const calls = [];
    class History {
      pushState(state, _, url) { calls.push(['push', state, url]); }
      replaceState(state, _, url) { calls.push(['replace', state, url]); }
    }
    globalThis.window = { History, history: new History() };
    try {
      setOpenReplay(7);
      setAddress('/#api', { push: true });
      setOpenReplay(0);
      setAddress('/');
    } finally {
      delete globalThis.window;
    }
    assert.deepEqual(calls, [['push', { replay: 7 }, '/#api'], ['replace', { replay: 0 }, '/']]);
  });
});
