import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createReplay } from "@hbra/replay-core";
import { podiumTime } from "../replays/MatchInfo";
import { getFieldTextures, onFieldTexturesReady } from "../../game2";

// B-14 (makieta A2, decyzja 19, R1 + D1): „Highlights” na całą szerokość — połączenie kart z animacją i paskiem
// postępu z lekkim mini-odtwarzaczem Canvas opartym na @hbra/replay-core i wiernym rysowaniem HaxBalla z game2.js.
// Gdy serwer nie ma jeszcze klipów z migracji 016, komponent bezpiecznie pokazuje zastępcze karty z listy publicznej.

const ROTATE_MS = 6000;
const TRANSITION_MS = 800;
const MIN_CLIP_MS = 4000;
const MAX_CLIP_MS = 8000;
const MAX_ITEMS = 6;
const TEXTURES_WAIT_MS = 2500; // najdłużej tyle zasłona czeka na wzory boiska (res.dat)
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

const clipBytesCache = new Map();

function base64ToBytes(b64) {
  let bytes = clipBytesCache.get(b64);
  if (bytes) return bytes;
  const bin = atob(b64);
  bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  if (clipBytesCache.size >= 24) clipBytesCache.delete(clipBytesCache.keys().next().value);
  clipBytesCache.set(b64, bytes);
  return bytes;
}

function rgbOf(color, fallback = '#718c5a') {
  if (typeof color !== 'number' || color < 0) return fallback;
  const c = color >>> 0;
  return `rgb(${(c & 0xff0000) >>> 16},${(c & 0xff00) >>> 8},${c & 0xff})`;
}

const patternCache = new WeakMap();

// Prawdziwe wzory z `res.dat` (`grass.png`, `concrete.png`, `concrete2.png`), tworzone dopiero po załadowaniu.
function pitchPatterns(ctx, tex) {
  if (!tex || !tex.grass || !tex.concrete || !tex.concrete2) {
    return { grass: null, concrete: null, concrete2: null };
  }
  let byTex = patternCache.get(ctx);
  if (byTex && byTex.tex === tex) return byTex.patterns;
  const patterns = {
    grass: ctx.createPattern(tex.grass, null),
    concrete: ctx.createPattern(tex.concrete, null),
    concrete2: ctx.createPattern(tex.concrete2, null)
  };
  patternCache.set(ctx, { tex, patterns });
  return patterns;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r || 0, Math.abs(w) * 0.5, Math.abs(h) * 0.5));
  const right = x + w;
  const bottom = y + h;
  ctx.beginPath();
  ctx.moveTo(right - rad, y);
  ctx.arcTo(right, y, right, y + rad, rad);
  ctx.lineTo(right, bottom - rad);
  ctx.arcTo(right, bottom, right - rad, bottom, rad);
  ctx.lineTo(x + rad, bottom);
  ctx.arcTo(x, bottom, x, bottom - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

// Wierny odpowiednik `Sq` z game2.js: identyczne wzory z `res.dat` (z `scale(2, 2)` i wyłączonym wygładzaniem),
// kolory tła i obsługa `ld = 1` (grass), `ld = 2` (hockey / wyścigi) oraz `ld = 0` (`none` / własny kolor).
function drawWorldBackground(ctx, st, cam, canvasW, canvasH, tex) {
  const pat = pitchPatterns(ctx, tex);
  const ld = st ? st.ld : 1;
  const c = st ? (st.Td || 0) : 370;
  const d = st ? (st.Sd || 0) : 170;
  const uc = st ? (st.Uc || 0) : 0;
  const kd = st ? (st.kd || 0) : 75;
  ctx.imageSmoothingEnabled = false;

  if (ld === 1) {
    ctx.save();
    ctx.resetTransform();
    ctx.fillStyle = st && typeof st.jd === 'number' && st.jd >= 0 ? rgbOf(st.jd) : '#718c5a';
    ctx.fillRect(0, 0, canvasW, canvasH);
    ctx.restore();
    if (c > 0 && d > 0) {
      ctx.strokeStyle = '#C7E6BD';
      ctx.lineWidth = 3;
      drawRoundedRect(ctx, -c, -d, 2 * c, 2 * d, uc);
      ctx.save();
      ctx.scale(2, 2);
      ctx.fillStyle = pat.grass || '#718c5a';
      ctx.fill();
      ctx.restore();
      ctx.moveTo(0, -d);
      ctx.lineTo(0, d);
      ctx.stroke();
      if (kd > 0) {
        ctx.beginPath();
        ctx.arc(0, 0, kd, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  } else if (ld === 2) {
    // Tło hockey (ld = 2, w tym tory wyścigowe) zawsze rysuje beton z res.dat (`concrete2.png` + `concrete.png`), ignorując st.jd.
    ctx.strokeStyle = '#E9CC6E';
    ctx.lineWidth = 3;
    ctx.save();
    ctx.beginPath();
    ctx.rect(cam.x - 10000, cam.y - 10000, 20000, 20000);
    ctx.scale(2, 2);
    ctx.fillStyle = pat.concrete2 || '#555555';
    ctx.fill();
    ctx.restore();
    if (c > 0 && d > 0) {
      ctx.save();
      drawRoundedRect(ctx, -c, -d, 2 * c, 2 * d, uc);
      ctx.scale(2, 2);
      ctx.fillStyle = pat.concrete || '#555555';
      ctx.fill();
      ctx.restore();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -d);
      ctx.setLineDash([15, 15]);
      ctx.lineTo(0, d);
      ctx.stroke();
      ctx.setLineDash([]);
      const fe = st && typeof st.Fe === 'number' ? st.Fe : 0;
      const lineX = fe < uc ? 0 : c - fe;
      const drawHalf = (color, xLine, ccw) => {
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.arc(0, 0, kd, -Math.PI / 2, Math.PI / 2, ccw);
        if (xLine !== 0) {
          ctx.moveTo(xLine, -d);
          ctx.lineTo(xLine, d);
        }
        ctx.stroke();
      };
      drawHalf('#85ACF3', lineX, false);
      drawHalf('#E18977', -lineX, true);
    }
  } else {
    ctx.save();
    ctx.resetTransform();
    ctx.fillStyle = st && typeof st.jd === 'number' && st.jd >= 0 ? rgbOf(st.jd) : '#718c5a';
    ctx.fillRect(0, 0, canvasW, canvasH);
    ctx.restore();
  }

  ctx.imageSmoothingEnabled = true;
}

// Wierny algorytm segmentów z game2.js Qq: korzysta bezpośrednio ze środka łuku `s.Xd` z silnika HaxBalla.
function drawSegments(ctx, st) {
  if (!st || !Array.isArray(st.U)) return;
  ctx.lineWidth = 3;
  for (const s of st.U) {
    if (!s || !s.Za) continue;
    ctx.beginPath();
    ctx.strokeStyle = rgbOf(s.R, '#000000');
    const b = s.W.a;
    const c = s.ca.a;
    if (0 !== 0 * s.vb) {
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
    } else {
      const ctr = s.Xd;
      const dx = b.x - ctr.x;
      const dy = b.y - ctr.y;
      ctx.arc(ctr.x, ctr.y, Math.hypot(dx, dy), Math.atan2(dy, dx), Math.atan2(c.y - ctr.y, c.x - ctr.x));
    }
    ctx.stroke();
  }
}

function drawJoints(ctx, discs, joints) {
  if (!Array.isArray(discs) || !Array.isArray(joints) || joints.length === 0) return;
  ctx.lineWidth = 3;
  for (const j of joints) {
    if (!j || j.R < 0) continue;
    const a = discs[j.Yd];
    const b = discs[j.Zd];
    if (!a || !b || !a.a || !b.a) continue;
    ctx.beginPath();
    ctx.strokeStyle = rgbOf(j.R, '#000000');
    ctx.moveTo(a.a.x, a.a.y);
    ctx.lineTo(b.a.x, b.a.y);
    ctx.stroke();
  }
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
    ? fb.map((c) => rgbOf(c, '#ffffff'))
    : [teamId === 1 ? '#e56e56' : '#5689e5'];
  const avatarColor = rec && rec.ed != null ? rgbOf(rec.ed, '#ffffff') : '#ffffff';
  const angleRad = rec && typeof rec.hd === 'number' ? (rec.hd * Math.PI) / 128 : 0;
  return { stripes, avatarColor, angleRad };
}

function drawPlayerDisc(ctx, pl, room) {
  if (!pl || !pl.H || !pl.H.a || pl.H.Z < 0) return;
  const x = pl.H.a.x;
  const y = pl.H.a.y;
  const r = pl.H.Z || 15;
  const teamId = pl.ea ? pl.ea.$ : 0;
  const { stripes, avatarColor, angleRad } = teamColorsOf(room, teamId);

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
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fillText(pl.w, x, y + r + 5);
    ctx.restore();
  }
}

function drawOtherDiscs(ctx, discs, playerDiscs) {
  if (!Array.isArray(discs)) return;
  ctx.lineWidth = 2;
  for (const d of discs) {
    if (!d || !d.a || playerDiscs.has(d)) continue;
    // W HaxBallu pierwszy dysk spoza graczy o ujemnym promieniu kończy rysowanie pozostałych dysków.
    if (d.Z < 0) break;
    ctx.beginPath();
    ctx.arc(d.a.x, d.a.y, d.Z, 0, Math.PI * 2);
    if ((d.R | 0) !== -1) {
      ctx.fillStyle = rgbOf(d.R, '#ffffff');
      ctx.fill();
    }
    ctx.strokeStyle = '#000000';
    ctx.stroke();
  }
}

function drawClipFrame(ctx, cssW, cssH, dpr, pw, ph, rep, cam, focusNick, race, tex) {
  const room = rep.T;
  const st = room.S;
  const players = (room.I || []).filter((pl) => pl && pl.H && pl.H.a);
  const focusPlayer = focusNick ? players.find((pl) => pl.w === focusNick) : null;
  const game = room.K;
  const activeState = game && game.ta ? game.ta : null;
  const discs = activeState && Array.isArray(activeState.F) ? activeState.F : (st && Array.isArray(st.F) ? st.F : []);
  const joints = activeState && Array.isArray(activeState.pb) ? activeState.pb : (st && Array.isArray(st.pb) ? st.pb : []);
  const ball = discs[0] || null;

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

  const mapW = (st && st.$b) || 420;
  const mapH = (st && st.qc) || 200;
  const zoom = race
    ? Math.max(0.72, Math.min(1.05, cssH / 340))
    : Math.max(0.74, Math.min(1.0, cssH / 400));

  const viewW = cssW / zoom;
  const viewH = cssH / zoom;
  if (viewW > 2 * mapW) cam.x = 0;
  else cam.x = Math.max(-mapW + 0.5 * viewW, Math.min(mapW - 0.5 * viewW, cam.x));
  if (viewH > 2 * mapH) cam.y = 0;
  else cam.y = Math.max(-mapH + 0.5 * viewH, Math.min(mapH - 0.5 * viewH, cam.y));

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.save();
  ctx.translate(cssW * 0.5, cssH * 0.44);
  ctx.scale(zoom, zoom);
  ctx.translate(-cam.x, -cam.y);

  drawWorldBackground(ctx, st, cam, pw, ph, tex);
  drawSegments(ctx, st);
  drawJoints(ctx, discs, joints);

  const playerDiscs = new Set();
  for (const pl of players) {
    if (pl.H) playerDiscs.add(pl.H);
    drawPlayerDisc(ctx, pl, room);
  }
  drawOtherDiscs(ctx, discs, playerDiscs);
  ctx.restore();

  if (!race && game) {
    const gt = Math.max(0, Math.floor(game.Hc || 0));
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

function ClipPlayer({ clip, race, focusNick, paused, still, loop }) {
  const canvasRef = useRef(null);
  const focusRef = useRef(focusNick);
  focusRef.current = focusNick;
  const [failed, setFailed] = useState(false);

  // useLayoutEffect rysuje pierwszą klatkę synchronicznie przed pierwszym odmalowaniem ekranu,
  // dzięki czemu wjeżdżający slajd nie miga pustym tłem.
  useLayoutEffect(() => {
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

    const cam = { x: 0, y: 0, ready: false };
    let rep;
    try {
      rep = createReplay(bytes);
    } catch {
      setFailed(true);
      return undefined;
    }

    const state = {
      rep,
      bytes,
      cam,
      accMs: 0,
      lastTs: 0,
      raf: 0,
      dead: false,
      ended: false,
      lastW: 0,
      lastH: 0,
      tex: getFieldTextures()
    };

    function syncSize() {
      const cssW = Math.max(1, Math.floor(canvas.clientWidth || 800));
      const cssH = Math.max(1, Math.floor(canvas.clientHeight || 390));
      const dpr = typeof window !== 'undefined' && window.devicePixelRatio ? Math.min(window.devicePixelRatio, 2) : 1;
      const pw = Math.floor(cssW * dpr);
      const ph = Math.floor(cssH * dpr);
      state.lastW = cssW;
      state.lastH = cssH;
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      return { cssW, cssH, dpr, pw, ph };
    }

    state.drawNow = () => {
      const { cssW, cssH, dpr, pw, ph } = syncSize();
      drawClipFrame(ctx, cssW, cssH, dpr, pw, ph, state.rep, cam, focusRef.current, race, state.tex);
    };

    const unsubTex = onFieldTexturesReady((tex) => {
      state.tex = tex;
      if (!state.dead) state.drawNow();
    });

    if (still) {
      const mid = Math.floor((rep.mf || 0) * 0.5);
      for (let t = 0; t < mid; t++) {
        if (!stepTick(rep)) break;
      }
      state.drawNow();
      return () => {
        state.dead = true;
        unsubTex();
      };
    }

    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          const cw = Math.floor(canvas.clientWidth || 0);
          const ch = Math.floor(canvas.clientHeight || 0);
          if (cw > 0 && ch > 0 && (cw !== state.lastW || ch !== state.lastH)) state.drawNow();
        })
      : null;
    if (ro) ro.observe(canvas);
    state.drawNow();
    canvas._hbraClip = state;

    return () => {
      state.dead = true;
      unsubTex();
      if (state.raf) cancelAnimationFrame(state.raf);
      if (ro) ro.disconnect();
      if (canvas._hbraClip === state) canvas._hbraClip = null;
    };
  }, [clip, race, still]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const state = canvas && canvas._hbraClip;
    if (!state || still || paused || state.ended) {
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
          if (loop) {
            try {
              state.rep = createReplay(state.bytes);
              state.cam.ready = false;
            } catch {
              state.ended = true;
              break;
            }
          } else {
            // Przy wielu slajdach zatrzymujemy klip na ostatniej klatce, żeby przed wyjazdem nie skoczył do ticku 0.
            state.ended = true;
            break;
          }
        }
        stepped = true;
      }
      if (stepped) state.drawNow();
      if (!state.ended) state.raf = requestAnimationFrame(tick);
      else state.raf = 0;
    };
    state.raf = requestAnimationFrame(tick);
    return () => {
      if (state.raf) {
        cancelAnimationFrame(state.raf);
        state.raf = 0;
        state.lastTs = 0;
      }
    };
  }, [clip, paused, still, loop]);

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
    const clipMs = Math.round(((item.endTick - item.startTick) * 1000) / 60);
    return Math.max(MIN_CLIP_MS, Math.min(MAX_CLIP_MS, clipMs - TRANSITION_MS));
  }
  return ROTATE_MS;
}

// Przejścia jak w makiecie A2: slajd wyjeżdża w lewo, następny wjeżdża z prawej; paski u góry wypełniają się
// przez czas slajdu (koniec animacji paska = następny slajd), więc pauza pod kursorem zatrzymuje też klip i pasek.
//
// `items`: null = jeszcze nie pobrane. Sekcja ma stałą wysokość w każdym stanie (czeka, klipy, pusto, offline), żeby
// odpowiedź serwera nie przesuwała strony. Do pierwszej gotowej klatki z wzorem boiska widać zasłonę, potem znika płynnie.
function Highlights({ items: given, offline = false, onWatch }) {
  const items = given || [];
  const [index, setIndex] = useState(0);
  const [prev, setPrev] = useState(null);
  const [hovered, setHovered] = useState(false);
  const [texturesReady, setTexturesReady] = useState(() => getFieldTextures() !== null);
  const count = items.length;
  const still = reducedMotion();
  const hasRealClips = count === 0 || items.some((it) => Boolean(it && it.clip));
  const ready = count > 0 && (texturesReady || !hasRealClips);
  const paused = hovered || !ready;

  useEffect(() => {
    if (texturesReady || count === 0) return undefined;
    const unsub = onFieldTexturesReady(() => setTexturesReady(true));
    const timer = setTimeout(() => setTexturesReady(true), TEXTURES_WAIT_MS);
    return () => {
      unsub();
      clearTimeout(timer);
    };
  }, [texturesReady, count]);

  function go(next) {
    if (next === index) return;
    setPrev(index);
    setIndex(next);
  }

  const at = Math.max(0, Math.min(index, count - 1));
  const message = count > 0 ? null : offline ? 'The replay server is offline, so there are no highlights right now.'
    : given ? 'No highlights this week yet.' : null;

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
      <article key={it.key} className={'v4-hl-slide ' + cls} aria-label={cls === 'v4-hl-out' ? undefined : `Highlight ${i + 1} of ${count}`}
        aria-hidden={cls === 'v4-hl-out' ? true : undefined}
        onAnimationEnd={cls === 'v4-hl-in' ? (e) => {
          if (e.target === e.currentTarget && e.animationName === 'v4-hl-from-right') setPrev(null);
        } : undefined}>
        {it.clip ? (
          <ClipPlayer clip={it.clip} race={it.race} focusNick={it.focusNick} paused={paused} still={still} loop={count === 1} />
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
        onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)} onBlur={() => setHovered(false)}>
        {count > 0 && [
          prev !== null && prev < count && prev !== at && !still ? slide(prev, 'v4-hl-out') : null,
          slide(at, prev !== null && !still ? 'v4-hl-in' : 'v4-hl-on')
        ]}
        <div className={'v4-hl-cover' + (ready ? ' v4-hl-cover--gone' : message ? '' : ' v4-hl-cover--wait')}>
          <Pitch />
          {message
            ? <p className='v4-hl-message' role='status'>{message}</p>
            : !ready && <p className='v4-sr-only' role='status'>Loading highlights…</p>}
        </div>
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
