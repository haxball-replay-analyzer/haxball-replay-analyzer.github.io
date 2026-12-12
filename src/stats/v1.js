// Przelicznik wyniku analyzeReplay() na schemat JSON API v1 (MIT).
// Czysty moduł ES bez zależności Node: działa w przeglądarce, Web Workerze i Node.js.
// Bez reguł klasyfikatora stadionów (decyzja 39): stadiumFamilyFor jest podawane opcjonalnie przez serwer.

import { parseTime, STATS_VERSION } from './football.js';
import { sha256Hex } from './raceGeometry.js';
import { RACE_SUMMARY_MAX_SESSIONS } from './race.js';

// 1.1: pole `race` (decyzja 51, B-55): klasyfikacja sesji wyścigu, null dla powtórki bez wyścigu.
// 1.2: obrony (B-27, statsVersion 4): `players[].saves` i `teamStats.saves`.
export const STATS_V1_SCHEMA_VERSION = '1.2';
export const ANALYZER_VERSION = '4.0.0';
export const RACE_V1_MAX_DRIVERS = 100;

const OWN_GOAL_SUFFIX = ' (own goal)';

// Wyścig z createRaceStats (result.race) w schemacie 1.1. Te same warunki co summarizeRace (karta listy):
// tylko tryb `racing`, tylko sesje z co najmniej jednym okrążeniem, najwyżej RACE_SUMMARY_MAX_SESSIONS sesji.
// Pełna klasyfikacja zamiast podium; `fastestLap` bez botów-klientów (decyzja 45), bot zostaje w `standings`.
function raceV1(race) {
  if (!race || !race.detection || race.detection.mode !== 'racing' || !Array.isArray(race.sessions)) return null;
  const sessions = [];
  for (const s of race.sessions) {
    const standings = Array.isArray(s && s.standings) ? s.standings : [];
    if (!standings.some((d) => d.lapsCompleted > 0)) continue;
    let fastestLap = null;
    for (const d of standings) {
      if (d.suspectedBot) continue;
      if (d.bestLapMs != null && (fastestLap === null || d.bestLapMs < fastestLap.ms)) fastestLap = { nick: d.driverKey, ms: d.bestLapMs };
    }
    sessions.push({
      index: sessions.length,
      type: s.type,
      laps: standings[0].lapsCompleted,
      drivers: standings.length,
      standings: standings.slice(0, RACE_V1_MAX_DRIVERS).map((d, i) => ({
        pos: Number.isInteger(d.pos) && d.pos > 0 ? d.pos : i + 1,
        nick: d.driverKey,
        country: d.nation || null,
        gridPos: d.gridPos ?? null,
        laps: d.lapsCompleted,
        totalTimeMs: d.totalTimeMs ?? null,
        gapMs: d.gapMs ?? null,
        bestLapMs: d.bestLapMs ?? null,
        avgLapMs: d.avgLapMs ?? null,
        suspectedBot: Boolean(d.suspectedBot)
      })),
      fastestLap
    });
    if (sessions.length === RACE_SUMMARY_MAX_SESSIONS) break;
  }
  if (sessions.length === 0) return null;
  return {
    track: {
      name: (race.track && race.track.name) ?? null,
      geometryHash: (race.track && race.track.geometryHash) ?? null
    },
    sessions
  };
}

const round1 = (x) => Math.round(x * 10) / 10;
const round2 = (x) => Math.round(x * 100) / 100;
const pct = (a, b) => (a + b > 0 ? round1((100 * a) / (a + b)) : null);

function countByNick(list, nick) {
  if (!Array.isArray(list)) return 0;
  let total = 0;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const who = item && typeof item === 'object' ? item.player : item;
    if (who === nick) total++;
  }
  return total;
}

function teamOfPlayer(match, nick) {
  if (Array.isArray(match.redTeam) && match.redTeam.includes(nick)) return 'red';
  if (Array.isArray(match.blueTeam) && match.blueTeam.includes(nick)) return 'blue';
  return null;
}

function normalizeGoal(goal, goalTime) {
  const rawScorer = goal && typeof goal.scorer === 'string' ? goal.scorer : null;
  const ownGoal = rawScorer !== null && rawScorer.endsWith(OWN_GOAL_SUFFIX);
  const scorer = rawScorer === null
    ? null
    : (ownGoal ? rawScorer.slice(0, -OWN_GOAL_SUFFIX.length) : rawScorer);
  let assist = null;
  if (goal && goal.assist) {
    assist = typeof goal.assist === 'string' ? goal.assist : (goal.assist.player ?? null);
  }
  const score = Array.isArray(goal && goal.currentScore) ? goal.currentScore : [0, 0];
  return {
    team: String((goal && goal.for) || '').toLowerCase(),
    scorer,
    ownGoal,
    assist,
    score: { red: score[0] ?? 0, blue: score[1] ?? 0 },
    time: goalTime ? goalTime.time : null,
    gameTicks: goalTime ? goalTime.gameTicks : null
  };
}

/**
 * Convert an analyzeReplay() result + replay bytes into API schema v1 JSON (1.1: with `race`; 1.2: with `saves`).
 * @param {object} result
 * @param {Uint8Array|ArrayBuffer} bytes
 * @param {{ sha256?: string, analyzerVersion?: string, stadiumFamilyFor?: (match: object, index: number) => (string|null) }} [options]
 */
export function toStatsV1(result, bytes, options = {}) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const sha256 = typeof options.sha256 === 'string' ? options.sha256 : sha256Hex(u8);
  const analyzerVersion = options.analyzerVersion || ANALYZER_VERSION;
  const stadiumFamilyFor = typeof options.stadiumFamilyFor === 'function' ? options.stadiumFamilyFor : null;
  const goalTimes = Array.isArray(result.goalTimes) ? result.goalTimes : [];

  const matches = [];
  const rawMatches = Array.isArray(result.matches) ? result.matches : [];
  rawMatches.forEach((m, mi) => {
    if (!m || typeof m.gameTicks !== 'number' || m.gameTicks < 0) return;

    const index = matches.length;
    const redTeam = Array.isArray(m.redTeam) ? [...m.redTeam] : [];
    const blueTeam = Array.isArray(m.blueTeam) ? [...m.blueTeam] : [];

    const rawPlayers = Array.isArray(m.player) ? m.player : [];
    const rawGoals = Array.isArray(m.goals) ? m.goals : [];

    const players = [];
    for (const p of rawPlayers) {
      const team = teamOfPlayer(m, p.nick);
      if (!team) continue;
      let goals = 0;
      let ownGoals = 0;
      let assists = 0;
      for (const g of rawGoals) {
        if (g.scorer === p.nick) goals++;
        else if (g.scorer === p.nick + OWN_GOAL_SUFFIX) ownGoals++;
        const assistNick = g.assist ? (typeof g.assist === 'string' ? g.assist : g.assist.player) : null;
        if (assistNick === p.nick) assists++;
      }
      const entry = {
        nick: p.nick,
        team,
        country: p.nation || null,
        goals,
        ownGoals,
        assists,
        kicks: countByNick(m.kicks, p.nick),
        passes: countByNick(m.passes, p.nick),
        shotsOnGoal: countByNick(m.shots, p.nick),
        saves: countByNick(m.saves, p.nick)
      };
      if (m.spaceMode) {
        entry.bumps = countByNick(m.bumps, p.nick);
        entry.touches = countByNick(m.touches, p.nick);
      }
      players.push(entry);
    }

    const goals = rawGoals.map((g, gi) => {
      const gt = goalTimes.find((x) => x.match === mi && x.goal === gi) || null;
      return normalizeGoal(g, gt);
    });

    const thirds = Array.isArray(m.thirds) ? m.thirds : [0, 0, 0];
    const thirdsSum = (thirds[0] || 0) + (thirds[1] || 0) + (thirds[2] || 0);
    const ballThirdsPct = thirdsSum > 0
      ? {
          redSide: round1((100 * (thirds[0] || 0)) / thirdsSum),
          middle: round1((100 * (thirds[1] || 0)) / thirdsSum),
          blueSide: round1((100 * (thirds[2] || 0)) / thirdsSum)
        }
      : null;

    const matchOut = {
      index,
      stadium: {
        name: (m.stadium && m.stadium.name) ?? null,
        family: stadiumFamilyFor ? (stadiumFamilyFor(m, index) ?? null) : null
      },
      mode: m.spaceMode ? 'space' : (m.realSoccerMode ? 'realSoccer' : 'classic'),
      duration: {
        gameTicks: m.gameTicks,
        seconds: round2(m.gameTicks / 60),
        formatted: parseTime(m.gameTicks)
      },
      score: { red: m.scoreRed, blue: m.scoreBlue }
    };

    if (Array.isArray(m.scoreAtStart) && (m.scoreAtStart[0] > 0 || m.scoreAtStart[1] > 0)) {
      matchOut.scoreAtStart = {
        red: m.scoreAtStart[0],
        blue: m.scoreAtStart[1]
      };
    }

    matchOut.winner = m.scoreRed > m.scoreBlue ? 'red' : (m.scoreBlue > m.scoreRed ? 'blue' : 'draw');
    matchOut.teams = {
      red: { players: redTeam },
      blue: { players: blueTeam }
    };
    matchOut.goals = goals;
    matchOut.teamStats = {
      possessionPct: {
        red: pct(m.possRed || 0, m.possBlue || 0),
        blue: pct(m.possBlue || 0, m.possRed || 0)
      },
      kicks: { red: m.kicksRed || 0, blue: m.kicksBlue || 0 },
      passes: { red: m.passesRed || 0, blue: m.passesBlue || 0 },
      shotsOnGoal: { red: m.shotsRed || 0, blue: m.shotsBlue || 0 },
      saves: { red: m.savesRed || 0, blue: m.savesBlue || 0 }
    };
    matchOut.ballThirdsPct = ballThirdsPct;
    matchOut.players = players;
    matchOut.teamChanges = (Array.isArray(m.changes) ? m.changes : []).map(([nick, team, time]) => ({
      nick,
      to: String(team || '').toLowerCase(),
      time
    }));

    matches.push(matchOut);
  });

  const totalTicks = result.totalFrames ?? 0;
  return {
    schemaVersion: STATS_V1_SCHEMA_VERSION,
    analyzer: {
      name: 'hbra',
      version: analyzerVersion,
      statsVersion: result.statsVersion ?? STATS_VERSION
    },
    replay: {
      sha256,
      bytes: u8.length,
      formatVersion: result.header ? result.header.version : null,
      totalTicks,
      durationSeconds: round1(totalTicks / 60)
    },
    matches,
    race: raceV1(result.race)
  };
}
