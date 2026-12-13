import { useEffect, useRef, useState } from "react";
import { createReplay } from "@hbra/replay-core";
import { podiumTime } from "../replays/MatchInfo";
import { drawStadium } from "../game stats/StadiumCanvas";

// B-14 (makieta A2, decyzja 19, R1 + D1): „Highlights” na całą szerokość — połączenie kart z animacją i paskiem
// postępu z lekkim mini-odtwarzaczem Canvas opartym na @hbra/replay-core i StadiumCanvas (bez edycji src/game2.js).
// Gdy serwer nie ma jeszcze klipów z migracji 016, komponent bezpiecznie pokazuje zastępcze karty z listy publicznej.

const ROTATE_MS = 6000;
const MIN_CLIP_MS = 5000;
const MAX_CLIP_MS = 8000;
const MAX_ITEMS = 6;
const STADIUM_CACHE_SCALE = 1;
const TEAM_SHOWN = 4; // tyle nicków na drużynę w wierszu „Public replays”, reszta jako „+N”
const OWN_GOAL = '(own goal)';

const KIND_LABELS = {
  impact: 'Impact play',
  goal: 'Goal',
  overtake: 'Overtake'
};

function countryOf(value) {
  return typeof value === 'string' && /^[a-z]{2,3}$/.test(value) ? value : null;
}

// Skład drużyny pierwszego meczu: nick, kraj, gole (bez samobójów), w kolejności z serwera, bez powtórzeń.
function lineup(players, goals, teamId, matchId) {
  const seen = new Set();
  const out = [];
  for (const p of players) {
    if (p.TeamId !== teamId || seen.has(p.Nick)) continue;
    seen.add(p.Nick);
    out.push({
      nick: p.Nick,
      country: countryOf(p.Country),
      goals: goals.filter(g => g.MatchId === matchId && g.Nick === p.Nick && !String(g.Nick).endsWith(OWN_GOAL)).length
    });
  }
  return out;
}

function podiumOf(summary) {
  const session = summary && Array.isArray(summary.sessions) ? summary.sessions[0] : null;
  if (!session || !Array.isArray(session.podium)) return [];
  const leader = session.podium[0];
  return session.podium.slice(0, 3).map((p, idx) => ({ nick: p.nick, country: countryOf(p.country), time: podiumTime(p, leader, idx === 0) }));
}

// Lista z serwera (`top10 stats`: replays.replays[i], .matches[i], .players[i], .goals[i]) → zapasowe karty „Highlights”
// oraz wiersze „Public replays” (składy z nickami, podium wyścigu). Bez czatu.
export function highlightsFromList(list) {
  const replays = (list && list.replays) || [];
  const out = [];
  for (let i = 0; i < replays.length && out.length < MAX_ITEMS; i++) {
    const r = replays[i];
    const matches = (list.matches && list.matches[i]) || [];
    const first = matches[0] || null;
    const race = r.RaceSummary != null;
    out.push({
      key: String(r.PublicId || r.ReplayId),
      id: r.PublicId || r.ReplayId,
      name: r.ReplayName || 'Replay',
      stadium: first && first.StadiumName ? first.StadiumName : null,
      red: !race && first ? first.RedScore : null,
      blue: !race && first ? first.BlueScore : null,
      race: race,
      moreMatches: Math.max(0, matches.length - 1),
      sentDate: r.SentDate || null,
      redTeam: !race && first ? lineup((list.players && list.players[i]) || [], (list.goals && list.goals[i]) || [], first.RedTeamId, first.MatchId) : [],
      blueTeam: !race && first ? lineup((list.players && list.players[i]) || [], (list.goals && list.goals[i]) || [], first.BlueTeamId, first.MatchId) : [],
      podium: race ? podiumOf(r.RaceSummary) : []
    });
  }
  return out;
}

export { TEAM_SHOWN };

function reducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function timeAgo(date) {
  const t = Date.parse(date);
  if (!isFinite(t)) return null;
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return min + ' min ago';
  const h = Math.round(min / 60);
  if (h < 48) return h + ' h ago';
  const d = Math.round(h / 24);
  if (d < 30) return d + ' days ago';
  return new Date(t).toISOString().slice(0, 10);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function hexColor(x) {
  if (x == null || x < 0) return 'transparent';
  if (x === 0) return '000000';
  return (x >>> 0).toString(16).padStart(6, '0').slice(-6);
}

// Konwersja wewnętrznego stadionu `room.S` na kształt .hbs wymagany przez StadiumCanvas.drawStadium.
function roomStadiumToHbs(st) {
  if (!st) return false;
  const vertexes = (st.J || []).map((v) => ({ x: v.a.x, y: v.a.y }));
  const segments = (st.U || []).map((s) => {
    let v0 = s.W && typeof s.W.ud === 'number' ? s.W.ud : 0;
    let v1 = s.ca && typeof s.ca.ud === 'number' ? s.ca.ud : 0;
    if (v0 === 0 && v1 === 0 && s.W && s.ca) {
      for (let j = 0; j < vertexes.length; j++) {
        if (vertexes[j].x === s.W.a.x && vertexes[j].y === s.W.a.y) v0 = j;
        else if (vertexes[j].x === s.ca.a.x && vertexes[j].y === s.ca.a.y) v1 = j;
      }
    }
    const curve = 0 !== 0 * s.vb ? 0 : (114.59155902616465 * Math.atan(1 / s.vb));
    return { v0, v1, curve, vis: s.Za !== false, color: hexColor(s.R) };
  });
  const discs = (st.F || []).slice(1).map((d) => ({
    pos: [d.a.x, d.a.y],
    radius: d.Z,
    color: hexColor(d.R)
  }));
  return {
    width: st.$b || 420,
    height: st.qc || 200,
    bg: {
      type: st.ld === 1 ? 'grass' : (st.ld === 2 ? 'hockey' : 'none'),
      width: st.Td || 0,
      height: st.Sd || 0,
      kickOffRadius: st.kd || 0,
      cornerRadius: st.Uc || 0,
      color: hexColor(st.jd)
    },
    vertexes,
    segments,
    discs
  };
}

function stepTick(rep) {
  while (rep.gg != null && rep.hg === rep.Y) {
    rep.gg.apply(rep.T);
    rep.Dl();
  }
  rep.Y++;
  rep.T.C(1);
  return rep.Y < rep.mf;
}

function teamColorsOf(room, teamId) {
  const rec = room.kb && room.kb[teamId];
  const fb = rec && Array.isArray(rec.fb) && rec.fb.length > 0 ? rec.fb : null;
  const stripes = fb
    ? fb.map((c) => '#' + hexColor(c))
    : [teamId === 1 ? '#e56e56' : '#5689e5'];
  const avatarColor = rec && rec.ed != null ? '#' + hexColor(rec.ed) : '#ffffff';
  const angleRad = rec && typeof rec.hd === 'number' ? (rec.hd * Math.PI) / 128 : 0;
  return { stripes, avatarColor, angleRad };
}

function drawPlayerDisc(ctx, pl, room, isFocus) {
  const x = pl.H.a.x;
  const y = pl.H.a.y;
  const r = pl.H.Z || 15;
  const teamId = pl.ea ? pl.ea.$ : 0;
  const { stripes, avatarColor, angleRad } = teamColorsOf(room, teamId);

  if (isFocus) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r + 5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(245, 200, 76, 0.82)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (stripes.length === 1) {
    ctx.fillStyle = stripes[0];
    ctx.fill();
  } else {
    ctx.clip();
    ctx.translate(x, y);
    ctx.rotate(angleRad);
    const bandW = (2 * r) / stripes.length;
    for (let i = 0; i < stripes.length; i++) {
      ctx.fillStyle = stripes[i];
      ctx.fillRect(-r + i * bandW, -r, bandW + 0.5, 2 * r);
    }
  }
  ctx.restore();

  const kicking = Boolean(pl.cb || (pl.ob & 16));
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.lineWidth = kicking ? 2.6 : 2;
  ctx.strokeStyle = kicking ? '#ffffff' : '#000000';
  ctx.stroke();

  const avatar = pl.Xb || pl.Jd;
  if (avatar) {
    ctx.save();
    ctx.fillStyle = avatarColor;
    ctx.font = `700 ${Math.round(r * 0.95)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(avatar).slice(0, 2), x, y + 0.5);
    ctx.restore();
  }

  if (pl.w) {
    ctx.save();
    ctx.font = '600 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
    ctx.strokeText(pl.w, x, y + r + 5);
    ctx.fillStyle = isFocus ? '#ffe594' : 'rgba(255, 255, 255, 0.92)';
    ctx.fillText(pl.w, x, y + r + 5);
    ctx.restore();
  }
}

function drawClipFrame(ctx, cssW, cssH, dpr, rep, stCache, cam, focusNick, race) {
  const room = rep.T;
  const st = room.S;
  if (!stCache.hbs || stCache.src !== st) {
    const hbs = roomStadiumToHbs(st);
    stCache.src = st;
    stCache.hbs = hbs;
    const w = hbs ? Math.max(2, Math.round(hbs.width * 2 * STADIUM_CACHE_SCALE)) : 840;
    const h = hbs ? Math.max(2, Math.round(hbs.height * 2 * STADIUM_CACHE_SCALE)) : 400;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const octx = off.getContext('2d');
    if (octx) drawStadium(octx, hbs, STADIUM_CACHE_SCALE, { plain: false });
    stCache.canvas = off;
  }

  const hbs = stCache.hbs;
  const players = (room.I || []).filter((pl) => pl && pl.H && pl.H.a);
  const focusPlayer = focusNick ? players.find((pl) => pl.w === focusNick) : null;
  const game = room.K;
  const ball = game && game.ta && game.ta.F ? game.ta.F[0] : null;

  let tx = 0;
  let ty = 0;
  if (race || (st && st.Ge === 1)) {
    if (focusPlayer) {
      tx = focusPlayer.H.a.x;
      ty = focusPlayer.H.a.y;
    } else if (players.length > 0) {
      for (const pl of players) { tx += pl.H.a.x; ty += pl.H.a.y; }
      tx /= players.length;
      ty /= players.length;
    } else if (ball && ball.a) {
      tx = ball.a.x;
      ty = ball.a.y;
    }
  } else if (ball && ball.a) {
    if (focusPlayer) {
      tx = ball.a.x * 0.82 + focusPlayer.H.a.x * 0.18;
      ty = ball.a.y * 0.82 + focusPlayer.H.a.y * 0.18;
    } else {
      tx = ball.a.x;
      ty = ball.a.y;
    }
  } else if (focusPlayer) {
    tx = focusPlayer.H.a.x;
    ty = focusPlayer.H.a.y;
  }

  if (!cam.ready) {
    cam.x = tx;
    cam.y = ty;
    cam.ready = true;
  } else {
    cam.x += (tx - cam.x) * 0.14;
    cam.y += (ty - cam.y) * 0.14;
  }

  const mapW = hbs ? hbs.width : 420;
  const mapH = hbs ? hbs.height : 200;
  const zoom = race
    ? Math.max(0.68, Math.min(1.05, cssH / 340))
    : Math.max(0.45, Math.min(0.95, Math.min(cssW / (mapW * 1.45), cssH / (mapH * 1.45))));

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const bgHex = hbs && hbs.bg && /^[A-Fa-f0-9]{6}$/.test(hbs.bg.color) ? '#' + hbs.bg.color : (hbs && hbs.bg && hbs.bg.type === 'hockey' ? '#555555' : '#718c5a');
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, cssW, cssH);

  ctx.save();
  ctx.translate(cssW / 2, cssH * 0.44);
  ctx.scale(zoom, zoom);
  ctx.translate(-cam.x, -cam.y);

  if (stCache.canvas) {
    ctx.drawImage(stCache.canvas, -mapW, -mapH, mapW * 2, mapH * 2);
  }

  for (const pl of players) {
    drawPlayerDisc(ctx, pl, room, Boolean(focusNick && pl.w === focusNick));
  }

  if (ball && ball.a) {
    const br = ball.Z || 10;
    const bCol = hexColor(ball.R);
    ctx.beginPath();
    ctx.arc(ball.a.x, ball.a.y, br, 0, Math.PI * 2);
    ctx.fillStyle = bCol === 'transparent' ? '#ffffff' : '#' + bCol;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#000000';
    ctx.stroke();
  }
  ctx.restore();

  if (!race && game) {
    const gt = Math.max(0, Math.round((game.Hc || 0) / 60));
    const mm = Math.floor(gt / 60);
    const ss = gt % 60;
    const label = `${game.Pb || 0} : ${game.Kb || 0} · ${mm}:${ss < 10 ? '0' + ss : ss}`;
    ctx.save();
    ctx.font = '700 12px sans-serif';
    const w = ctx.measureText(label).width + 18;
    ctx.fillStyle = 'rgba(13, 17, 19, 0.72)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(14, 24, w, 24, 6) : ctx.rect(14, 24, w, 24);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 23, 36);
    ctx.restore();
  }
}

function ClipPlayer({ clip, race, focusNick, active, paused, still }) {
  const canvasRef = useRef(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!clip || typeof clip !== 'string') {
      setFailed(true);
      return undefined;
    }
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setFailed(true);
      return undefined;
    }

    let bytes;
    try {
      bytes = base64ToBytes(clip);
    } catch {
      setFailed(true);
      return undefined;
    }

    const stCache = { src: null, hbs: null, canvas: null };
    const cam = { x: 0, y: 0, ready: false };
    let rep;
    try {
      rep = createReplay(bytes);
    } catch {
      setFailed(true);
      return undefined;
    }

    const state = { rep, bytes, accMs: 0, lastTs: 0, raf: 0, dead: false };

    function syncSize() {
      const cssW = Math.max(1, Math.floor(canvas.clientWidth || 800));
      const cssH = Math.max(1, Math.floor(canvas.clientHeight || 390));
      const dpr = typeof window !== 'undefined' && window.devicePixelRatio ? Math.min(window.devicePixelRatio, 2) : 1;
      const pw = Math.floor(cssW * dpr);
      const ph = Math.floor(cssH * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      return { cssW, cssH, dpr };
    }

    if (still) {
      const mid = Math.floor((rep.mf || 0) * 0.5);
      for (let t = 0; t < mid; t++) {
        if (!stepTick(rep)) break;
      }
      const { cssW, cssH, dpr } = syncSize();
      drawClipFrame(ctx, cssW, cssH, dpr, rep, stCache, cam, focusNick, race);
      return undefined;
    }

    state.drawNow = () => {
      const { cssW, cssH, dpr } = syncSize();
      drawClipFrame(ctx, cssW, cssH, dpr, state.rep, stCache, cam, focusNick, race);
    };

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => state.drawNow()) : null;
    if (ro) ro.observe(canvas);
    state.drawNow();
    canvas._hbraClip = state;

    return () => {
      state.dead = true;
      if (state.raf) cancelAnimationFrame(state.raf);
      if (ro) ro.disconnect();
      if (canvas._hbraClip === state) canvas._hbraClip = null;
    };
  }, [clip, race, focusNick, still]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const state = canvas && canvas._hbraClip;
    if (!state || still || !active || paused) {
      if (state && state.raf) {
        cancelAnimationFrame(state.raf);
        state.raf = 0;
        state.lastTs = 0;
      }
      return undefined;
    }

    const TICK_MS = 1000 / 60;
    const tick = (ts) => {
      if (state.dead) return;
      if (!state.lastTs) state.lastTs = ts;
      const dt = Math.min(100, ts - state.lastTs);
      state.lastTs = ts;
      state.accMs += dt;
      let stepped = false;
      while (state.accMs >= TICK_MS) {
        state.accMs -= TICK_MS;
        if (!stepTick(state.rep)) {
          try {
            state.rep = createReplay(state.bytes);
          } catch {
            break;
          }
        }
        stepped = true;
      }
      if (stepped) state.drawNow();
      state.raf = requestAnimationFrame(tick);
    };
    state.raf = requestAnimationFrame(tick);
    return () => {
      if (state.raf) {
        cancelAnimationFrame(state.raf);
        state.raf = 0;
        state.lastTs = 0;
      }
    };
  }, [clip, active, paused, still]);

  if (failed) return <Pitch race={race} />;
  return <canvas ref={canvasRef} className='v4-hl-canvas' aria-hidden='true' />;
}

function Pitch({ race }) {
  return (
    <svg className='v4-hl-pitch' viewBox='0 0 1104 440' preserveAspectRatio='xMidYMid slice' aria-hidden='true'>
      {race ? (
        <>
          <rect x='120' y='70' width='864' height='260' rx='130' className='v4-hl-line' />
          <rect x='250' y='150' width='604' height='100' rx='50' className='v4-hl-line' />
          <line x1='552' y1='70' x2='552' y2='150' className='v4-hl-finish' />
        </>
      ) : (
        <>
          <rect x='40' y='40' width='1024' height='290' className='v4-hl-line' />
          <line x1='552' y1='40' x2='552' y2='330' className='v4-hl-line' />
          <circle cx='552' cy='185' r='70' className='v4-hl-line' />
          <rect x='18' y='140' width='22' height='90' className='v4-hl-line' />
          <rect x='1064' y='140' width='22' height='90' className='v4-hl-line' />
          <circle cx='552' cy='185' r='10' className='v4-hl-ball' />
        </>
      )}
    </svg>
  );
}

function slideDurationMs(item) {
  if (item && item.clip && Number.isFinite(item.startTick) && Number.isFinite(item.endTick) && item.endTick > item.startTick) {
    const ms = Math.round(((item.endTick - item.startTick) * 1000) / 60);
    return Math.max(MIN_CLIP_MS, Math.min(MAX_CLIP_MS, ms));
  }
  return ROTATE_MS;
}

// Przejścia jak w makiecie A2: slajd wyjeżdża w lewo, następny wjeżdża z prawej; paski u góry wypełniają się
// przez czas slajdu (koniec animacji paska = następny slajd), więc pauza pod kursorem zatrzymuje też klip i pasek.
function Highlights({ items, onWatch }) {
  const [index, setIndex] = useState(0);
  const [prev, setPrev] = useState(null);
  const [paused, setPaused] = useState(false);
  const count = items.length;
  const still = reducedMotion();
  const hasRealClips = items.some((it) => Boolean(it && it.clip));

  function go(next) {
    if (next === index) return;
    setPrev(index);
    setIndex(next);
  }

  if (count === 0) return null;
  const at = Math.min(index, count - 1);

  function slide(i, cls) {
    const it = items[i];
    const ago = timeAgo(it.sentDate);
    const kindLabel = it.kind ? (KIND_LABELS[it.kind] || null) : null;
    const headline = it.caption || it.name;
    const metaParts = it.caption
      ? [
          it.name,
          it.race ? 'Race' : it.stadium,
          it.red != null && it.blue != null ? `${it.red}:${it.blue}` : null,
          ago ? 'uploaded ' + ago : null
        ]
      : [
          it.race ? 'Race' : it.stadium,
          it.moreMatches > 0 ? `+${it.moreMatches} more` : null,
          ago ? 'uploaded ' + ago : null
        ];

    return (
      <article key={cls === 'v4-hl-out' ? it.key + '-out' : it.key} className={'v4-hl-slide ' + cls} aria-label={cls === 'v4-hl-out' ? undefined : `Highlight ${i + 1} of ${count}`}
        aria-hidden={cls === 'v4-hl-out' ? true : undefined}
        onAnimationEnd={cls === 'v4-hl-out' ? () => setPrev(null) : undefined}>
        {it.clip ? (
          <ClipPlayer clip={it.clip} race={it.race} focusNick={it.focusNick} active={cls !== 'v4-hl-out'} paused={paused} still={still} />
        ) : (
          <Pitch race={it.race} />
        )}
        <div className='v4-hl-caption'>
          <div className='v4-hl-text'>
            <h3>
              {kindLabel && <span className={'v4-hl-badge v4-hl-badge--' + it.kind}>{kindLabel}</span>}
              <span className='v4-hl-name'>{headline}</span>
              {!it.caption && it.red != null && it.blue != null && (
                <span className='v4-score'>
                  <span className='v4-score-red'>{it.red}</span> : <span className='v4-score-blue'>{it.blue}</span>
                </span>
              )}
            </h3>
            <p className='v4-muted'>
              {metaParts.filter(Boolean).join(' · ')}
            </p>
          </div>
          <button type='button' className='v4-btn v4-btn-primary' tabIndex={cls === 'v4-hl-out' ? -1 : undefined} onClick={() => onWatch(it)}>
            Watch full replay →
          </button>
        </div>
      </article>
    );
  }

  return (
    <section className='v4-panel v4-highlights' aria-labelledby='v4-hl-title'>
      <div className='v4-panel-head'>
        <h2 id='v4-hl-title' className='v4-panel-title'>Highlights</h2>
        <p className='v4-muted'>
          {hasRealClips
            ? 'Top plays, goals, and overtakes from public replays. Hover to pause.'
            : 'Latest public replays, one after another. Hover to pause.'}
        </p>
      </div>
      <div className={paused ? 'v4-hl-player v4-hl-paused' : 'v4-hl-player'}
        onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
        {prev !== null && prev < count && !still && slide(prev, 'v4-hl-out')}
        {slide(at, prev !== null && !still ? 'v4-hl-in' : 'v4-hl-on')}
        <div className='v4-hl-progress' aria-hidden='true'>
          {items.map((it, i) => (
            <button type='button' key={it.key} tabIndex={-1} className='v4-hl-dot' onClick={() => go(i)}>
              <span key={i === at ? 'run-' + at : 'bar'}
                className={i < at ? 'v4-hl-fill v4-hl-done' : i === at && count > 1 && !still ? 'v4-hl-fill v4-hl-run' : i === at ? 'v4-hl-fill v4-hl-done' : 'v4-hl-fill'}
                style={{ animationDuration: slideDurationMs(it) + 'ms' }}
                onAnimationEnd={i === at ? () => go((at + 1) % count) : undefined} />
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

export default Highlights;
