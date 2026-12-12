// Eksport powtórki .hbr2 do JSON dla haxracingu i dla Claude (B-07, kod HBRA, MIT). Bez DOM i bez Node.
//   import { exportReplayJson } from '@hbra/replay-core';
//   const doc = exportReplayJson(bytes, { every: 60, from: 0, to: 3600 });
//   JSON.stringify(doc)
//
// Wynik (format 'hbra-replay-export', wersja EXPORT_FORMAT_VERSION) ma części:
//   replay   nagłówek: wersja pliku, długość w tickach i sekundach (60 ticków = 1 s)
//   mode     'racing' | 'football' | 'unknown' (wykrywanie z createRaceStats)
//   players  wejścia graczy: { id, name, country, team, joinTick, leaveTick, initial }; id jest unikalne
//            w powtórce (ten sam nick po ponownym wejściu ma nowe id); team = ostatnia drużyna gracza,
//            initial = był w pokoju na starcie nagrania
//   events   oś czasu: wejście, wyjście, drużyna, start i stop gry, pauza, gol, stadion, ogłoszenia
//            pokoju (np. bot ligi), czat graczy tylko z opcją chat
//   race     przy wyścigu: tor, sesje (części wydarzenia) z wynikami i okrążeniami
//   football przy meczach: mecze z wynikiem, składami i golami
//   frames   pozycje i prędkości graczy (i piłki) co `every` ticków, tylko w trakcie gry
// Każde zdarzenie i klatka ma `tick` (tick powtórki), `sec` (tick / 60) i, w trakcie gry, `clock`
// (zegar gry w sekundach, bez pauz i przerw po golu): zamiana „część + czas gry” na tick.
//
// Opcje:
//   every (60): co ile ticków klatka pozycji; 0 = bez klatek
//   from, to: okno ticków dla zdarzeń i klatek (domyślnie cała powtórka; gracze, wyścig i mecze zawsze całe)
//   chat (false): czat graczy w events (nicki i treść rozmów: tylko gdy potrzebny)
//   announcements (true): ogłoszenia pokoju (komunikaty skryptu/bota, np. czasy okrążeń, części wyścigu)
//   precision (1): miejsca po przecinku dla pozycji; prędkości mają precision + 1
//   race (true): część wyścigowa (createRaceStats); false = bez wykrywania i bez części race
//   football ('auto'): mecze piłkarskie; 'auto' = gdy powtórka nie jest wyścigiem, true/false = zawsze/nigdy
//   knownTracks: przekazywane do createRaceStats
//   maxTicks, maxInflatedBytes, onProgress, progressEvery: przekazywane do analyzeReplay
// Błędy jak w analyzeReplay (code: not_a_replay, unsupported_version, corrupt_replay, replay_too_long,
// replay_too_large).
import { analyzeReplay } from './analyze.js';
import { addRoomListener, removeRoomListener } from './haxball.js';
import { STATS_VERSION, parseTime } from './stats/football.js';
import { createRaceStats } from './stats/race.js';

export const EXPORT_FORMAT = 'hbra-replay-export';
// Podnieś przy zmianie, która psuje czytelnika wersji poprzedniej (usunięte albo zmienione pole).
// Nowe pola nie zmieniają wersji.
export const EXPORT_FORMAT_VERSION = 1;

const TICKS_PER_SEC = 60;
const TEAM_NAMES = ['Spectators', 'Red', 'Blue'];

function roundTo(v, digits) {
  const k = 10 ** digits;
  return Math.round(v * k) / k;
}

function teamName(team) {
  if (!team) return null;
  if (typeof team.w === 'string') return team.w;
  return TEAM_NAMES[team.$] || null;
}

// Słuchacz pokoju: oś czasu zdarzeń, rejestr graczy i klatki pozycji.
// Wywołania zwrotne pokoju nie znają ticku: zdarzenie trafia do kolejki i dostaje tick w onEvent (zdarzenie
// z pliku, tick przed krokiem fizyki) albo w onTick (gol i koniec gry z kroku fizyki, tick po kroku),
// tak jak goalTimes w analyzeReplay.
export function createTimelineCollector(options = {}) {
  const every = options.every != null ? options.every : 60;
  const from = options.from != null ? options.from : 0;
  const to = options.to != null ? options.to : Infinity;
  const chat = Boolean(options.chat);
  const announcements = options.announcements !== false;
  const precision = options.precision != null ? options.precision : 1;
  const speedPrecision = precision + 1;

  let room = null;
  let paused = false;
  const players = [];
  const byId = new Map();
  const events = [];
  const frames = [];
  let pending = [];

  function clockOf(r) {
    return r && r.K ? roundTo(r.K.Hc, 2) : null;
  }

  function queue(ev) {
    const clock = clockOf(room);
    if (clock !== null) ev.clock = clock;
    pending.push(ev);
  }

  function flush(tick) {
    if (pending.length === 0) return;
    for (const ev of pending) {
      if (ev._player) {
        ev._player(tick); // rejestr graczy dostaje tick także poza oknem from–to
        delete ev._player;
      }
      if (tick < from || tick > to) continue;
      const out = { tick, sec: roundTo(tick / TICKS_PER_SEC, 2) };
      for (const k in ev) out[k] = ev[k];
      events.push(out);
    }
    pending = [];
  }

  function addPlayer(pl, tick, initial) {
    const entry = {
      id: pl.V,
      name: pl.w,
      country: pl.Kd || null,
      team: teamName(pl.ea),
      joinTick: tick,
      leaveTick: null,
      initial
    };
    players.push(entry);
    byId.set(pl.V, entry);
    return entry;
  }

  const handlers = {
    // wejście gracza
    tl(pl) {
      queue({
        type: 'join',
        player: pl.V,
        name: pl.w,
        country: pl.Kd || null,
        _player: (tick) => addPlayer(pl, tick, false)
      });
    },
    // wyjście: reason/ban != null przy wyrzuceniu przez admina
    ul(pl, reason, ban, by) {
      const kicked = reason != null || Boolean(ban);
      const ev = { type: 'leave', player: pl.V, _player: (tick) => { const e = byId.get(pl.V); if (e) e.leaveTick = tick; } };
      if (kicked) {
        ev.kicked = true;
        ev.banned = Boolean(ban);
        if (by && by.V !== pl.V) ev.by = by.V;
      }
      queue(ev);
    },
    // zmiana drużyny (by = admin albo null)
    xl(by, pl, team) {
      if (!pl) return;
      const name = teamName(team);
      queue({ type: 'team', player: pl.V, team: name, _player: () => { const e = byId.get(pl.V); if (e) e.team = name; } });
    },
    Ki() {
      const st = room && room.K && room.K.S ? room.K.S : room && room.S;
      queue({ type: 'gameStart', stadium: st ? st.w : null });
    },
    vf() {
      queue({ type: 'gameStop' });
    },
    // gol: drużyna, która zdobyła bramkę
    Ni(team) {
      const ev = { type: 'goal', team: teamName(team) };
      if (room && room.K) ev.score = [room.K.Pb, room.K.Kb]; // [Red, Blue] po golu
      queue(ev);
    },
    Ii(_by, stadium) {
      queue({ type: 'stadium', stadium: stadium ? stadium.w : null });
    },
    rl(pl, text) {
      if (chat && pl) queue({ type: 'chat', player: pl.V, text });
    },
    Vl(text) {
      if (announcements) queue({ type: 'announcement', text });
    }
  };

  function sample(tick, r) {
    const g = r.K;
    const players = [];
    for (let i = 0, ps = r.I; i < ps.length; i++) {
      const p = ps[i];
      if (!p.H) continue;
      players.push([p.V, roundTo(p.H.a.x, precision), roundTo(p.H.a.y, precision), roundTo(p.H.D.x, speedPrecision), roundTo(p.H.D.y, speedPrecision)]);
    }
    const discs = g.ta && g.ta.F;
    const ball = discs && discs[0] && !isPlayerDisc(r, discs[0])
      ? [roundTo(discs[0].a.x, precision), roundTo(discs[0].a.y, precision), roundTo(discs[0].D.x, speedPrecision), roundTo(discs[0].D.y, speedPrecision)]
      : null;
    const f = { tick, sec: roundTo(tick / TICKS_PER_SEC, 2), clock: clockOf(r) };
    if (paused) f.paused = true;
    f.ball = ball;
    f.players = players;
    frames.push(f);
  }

  return {
    attach(r) {
      room = r;
      paused = Boolean(r.K && r.K.Oa > 0);
      if (Array.isArray(r.I)) for (const pl of r.I) addPlayer(pl, 0, true);
      addRoomListener(r, handlers);
      // gra trwa już na starcie nagrania (nagranie w trakcie meczu)
      if (r.K && from <= 0) {
        events.push({ tick: 0, sec: 0, clock: clockOf(r), type: 'gameStart', stadium: r.K.S ? r.K.S.w : null, inProgress: true });
      }
    },
    onEvent(_e, tick) {
      flush(tick);
    },
    onTick(tick, r) {
      flush(tick);
      const g = r.K;
      const nowPaused = Boolean(g && g.Oa > 0);
      if (nowPaused !== paused) {
        paused = nowPaused;
        if (tick >= from && tick <= to) {
          events.push({ tick, sec: roundTo(tick / TICKS_PER_SEC, 2), clock: clockOf(r), type: paused ? 'pause' : 'resume' });
        }
      }
      if (every > 0 && g && tick % every === 0 && tick >= from && tick <= to) sample(tick, r);
    },
    detach() {
      if (room) removeRoomListener(room, handlers);
      room = null;
    },
    get result() {
      return { players, events, frames };
    }
  };
}

function isPlayerDisc(r, disc) {
  for (let i = 0, ps = r.I; i < ps.length; i++) if (ps[i].H === disc) return true;
  return false;
}

function raceSection(race) {
  if (!race || !race.detection || race.detection.mode !== 'racing') return null;
  const track = race.track || {};
  return {
    track: {
      name: track.name || null,
      geometryHash: track.geometryHash || null,
      knownTrackId: track.knownTrackId != null ? track.knownTrackId : null,
      finishLine: track.finishLine ? { p0: track.finishLine.p0, p1: track.finishLine.p1, direction: track.finishLine.direction } : null
    },
    // sesje = części wydarzenia (wyścig, kwalifikacje, jazda solo), w kolejności z powtórki
    sessions: (race.sessions || []).map((s) => ({
      type: s.type,
      startTick: s.startTick,
      greenTick: s.greenTick != null ? s.greenTick : null,
      endTick: s.endTick,
      standings: (s.standings || []).map((d) => ({
        pos: d.pos,
        driver: d.driverKey,
        country: d.nation || null,
        gridPos: d.gridPos != null ? d.gridPos : null,
        laps: d.lapsCompleted,
        totalTimeMs: d.totalTimeMs,
        gapMs: d.gapMs,
        bestLapMs: d.bestLapMs,
        bestLapTick: d.bestLapTick,
        avgLapMs: d.avgLapMs,
        consistencyMs: d.consistencyMs,
        suspectedBot: Boolean(d.suspectedBot)
      })),
      laps: (s.laps || []).map((l) => ({
        driver: l.driverKey,
        lap: l.lapNumber,
        startTick: l.startTick,
        endTick: l.endTick,
        timeMs: l.timeMs,
        valid: Boolean(l.valid),
        botModified: Boolean(l.botModified)
      }))
    }))
  };
}

function ownGoalOf(goal) {
  if (typeof goal.ownGoal === 'boolean') return goal.ownGoal;
  return typeof goal.scorer === 'string' && / \(own goal\)$/.test(goal.scorer);
}

function footballSection(analysis) {
  const matches = analysis.matches || [];
  const times = analysis.goalTimes || [];
  return matches.map((m, mi) => ({
    stadium: m.stadium && m.stadium.name ? m.stadium.name : null,
    gameTicks: m.gameTicks,
    time: parseTime(m.gameTicks), // czas meczu jak w „Game Stats” (m:ss)
    score: [m.scoreRed, m.scoreBlue],
    scoreAtStart: m.scoreAtStart || null,
    red: m.redTeam || [],
    blue: m.blueTeam || [],
    goals: (m.goals || []).map((g, gi) => {
      const t = times.find((x) => x.match === mi && x.goal === gi);
      const own = ownGoalOf(g);
      return {
        tick: t ? t.replayTick : (g.tick != null ? g.tick : null),
        time: t ? t.time : null,
        team: g.for || null,
        scorer: typeof g.scorer === 'string' ? g.scorer.replace(/ \(own goal\)$/, '') : null,
        ownGoal: own,
        assist: g.assist && g.assist.player ? g.assist.player : null
      };
    })
  }));
}

export function exportReplayJson(bytes, options = {}) {
  const timeline = createTimelineCollector(options);
  const collectors = [timeline];
  const race = options.race !== false ? createRaceStats({ knownTracks: options.knownTracks }) : null;
  if (race) collectors.push(race);
  const analysis = analyzeReplay(bytes, {
    collectors,
    collectPlayerPos: false,
    maxTicks: options.maxTicks,
    maxInflatedBytes: options.maxInflatedBytes,
    onProgress: options.onProgress,
    progressEvery: options.progressEvery
  });
  const raceResult = race ? race.result : null;
  const mode = raceResult && raceResult.detection ? raceResult.detection.mode : 'unknown';
  const tl = timeline.result;
  const every = options.every != null ? options.every : 60;
  const footballOpt = options.football != null ? options.football : 'auto';
  const withFootball = footballOpt === 'auto' ? mode !== 'racing' : Boolean(footballOpt);

  const doc = {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    statsVersion: STATS_VERSION,
    replay: {
      version: analysis.header.version,
      ticks: analysis.totalFrames,
      seconds: roundTo(analysis.totalFrames / TICKS_PER_SEC, 2),
      ticksPerSecond: TICKS_PER_SEC,
      bytes: analysis.header.bytes
    },
    window: { from: options.from != null ? options.from : 0, to: options.to != null ? Math.min(options.to, analysis.totalFrames) : analysis.totalFrames },
    mode,
    modeConfidence: raceResult && raceResult.detection ? raceResult.detection.confidence : null,
    options: {
      chat: Boolean(options.chat),
      announcements: options.announcements !== false,
      precision: options.precision != null ? options.precision : 1
    },
    players: tl.players,
    events: tl.events,
    race: raceSection(raceResult),
    football: withFootball ? footballSection(analysis) : null,
    frames: every > 0
      ? { every, fields: ['id', 'x', 'y', 'vx', 'vy'], ballFields: ['x', 'y', 'vx', 'vy'], samples: tl.frames }
      : null
  };
  return doc;
}
