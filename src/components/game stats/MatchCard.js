// B-24: karta meczu jako obrazek PNG (wynik, gole, porównanie drużyn, mapa strzałów) do wklejenia np. na Discordzie.
// Wszystko rysowane na płótnie z danych meczu; boisko bez kafli z innej domeny (drawStadium { plain }),
// więc płótno nie jest „tainted” i toBlob działa.
import { useCallback, useEffect, useRef, useState } from 'react';
import { drawStadium, stadiumSize } from './StadiumCanvas';
import { teamComparisonRows } from './TeamComparison';
import { goalScorer, hasXg } from './heatmapScale';
import { classic } from '../../vendor/classic';
import { trackEvent } from '../../urlParams';

export const CARD_W = 1200, CARD_H = 675;
const FONT = '"Open Sans", system-ui, sans-serif';
const C = {
  bg: '#1a2125', card: '#161d21', line: '#2f3b42', text: '#e9eef1', muted: '#a3b0b8', faint: '#8a98a1',
  red: '#ff6b62', blue: '#6d9eff', redBar: '#e5534b', blueBar: '#4f84e8', empty: '#3a464d'
};

function clock(ticks) {
  const total = Math.max(0, Math.round(ticks / 60));
  const m = Math.floor(total / 60), s = total % 60;
  return m + ':' + (s < 10 ? '0' : '') + s;
}

function goalTime(goal) {
  if (typeof goal.gameTicks === 'number') return clock(goal.gameTicks);
  return goal.at && goal.at.time ? String(goal.at.time) : '';
}

// Tekst przycięty do szerokości (z „…”).
function fit(ctx, text, maxW) {
  const s = String(text ?? '');
  if (ctx.measureText(s).width <= maxW) return s;
  const chars = Array.from(s);
  while (chars.length > 1 && ctx.measureText(chars.join('') + '…').width > maxW) chars.pop();
  return chars.join('') + '…';
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Boisko z mapą strzałów na osobnym płótnie (drawStadium ustawia własną transformację od (0, 0)).
function pitchImage(match, maxW, maxH) {
  const st = match.stadium == false ? classic : match.stadium;
  const size = stadiumSize(st);
  const k = Math.min(maxW / size.width, maxH / size.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(size.width * k));
  canvas.height = Math.max(1, Math.round(size.height * k));
  const ctx = canvas.getContext('2d');
  drawStadium(ctx, st, k, { plain: true });
  const withXg = hasXg(match);
  const red = new Set(match.redTeam || []);
  for (const s of match.shots || []) {
    if (!s || !s.from || !Number.isFinite(s.from.x)) continue;
    const team = s.team === 'Red' || (s.team == null && red.has(s.player)) ? 'red' : 'blue';
    const px = withXg && typeof s.xg === 'number' ? 4 + 12 * Math.sqrt(Math.max(0, Math.min(1, s.xg))) : 5;
    ctx.beginPath();
    ctx.arc(s.from.x, s.from.y, px / k, 0, 2 * Math.PI);
    ctx.fillStyle = team === 'red' ? 'rgba(255, 107, 98, 0.8)' : 'rgba(109, 158, 255, 0.8)';
    ctx.fill();
    ctx.lineWidth = 1.5 / k;
    ctx.strokeStyle = '#10161a';
    ctx.stroke();
  }
  for (const g of match.goals || []) {
    if (!g || !g.shot || !Number.isFinite(g.shot.x) || goalScorer(g).ownGoal) continue;
    ctx.beginPath();
    ctx.arc(g.shot.x, g.shot.y, 10 / k, 0, 2 * Math.PI);
    ctx.lineWidth = 2.5 / k;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }
  return canvas;
}

// Rysuje kartę meczu na płótnie CARD_W × CARD_H.
export function drawMatchCard(canvas, match, redName, blueName) {
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.fillStyle = C.red;
  ctx.fillRect(0, 0, CARD_W / 2, 6);
  ctx.fillStyle = C.blue;
  ctx.fillRect(CARD_W / 2, 0, CARD_W / 2, 6);
  ctx.textBaseline = 'alphabetic';

  // Nagłówek: mapa i czas gry
  const stadiumName = match.stadium ? match.stadium.name : 'Classic';
  ctx.font = `600 20px ${FONT}`;
  ctx.fillStyle = C.muted;
  ctx.textAlign = 'left';
  ctx.fillText(fit(ctx, stadiumName, 760), 40, 46);
  ctx.textAlign = 'right';
  ctx.fillText('Game time ' + clock(match.gameTicks || 0), CARD_W - 40, 46);

  // Wynik
  ctx.textAlign = 'center';
  ctx.font = `800 84px ${FONT}`;
  ctx.fillStyle = C.text;
  const score = `${match.scoreRed}:${match.scoreBlue}`;
  ctx.fillText(score, CARD_W / 2, 148);
  const gap = ctx.measureText(score).width / 2 + 36;
  ctx.font = `800 40px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = C.red;
  ctx.fillText(fit(ctx, redName, CARD_W / 2 - gap - 40), CARD_W / 2 - gap, 134);
  ctx.textAlign = 'left';
  ctx.fillStyle = C.blue;
  ctx.fillText(fit(ctx, blueName, CARD_W / 2 - gap - 40), CARD_W / 2 + gap, 134);

  // Lewa kolumna: gole
  const L = 40, LW = 540;
  let y = 206;
  ctx.textAlign = 'left';
  ctx.font = `700 18px ${FONT}`;
  ctx.fillStyle = C.faint;
  ctx.fillText('GOALS', L, y);
  y += 10;
  const goals = match.goals || [];
  const maxGoals = 6;
  ctx.font = `600 19px ${FONT}`;
  if (goals.length === 0) {
    ctx.fillStyle = C.muted;
    ctx.fillText('No goals', L, y + 26);
    y += 36;
  }
  goals.slice(0, goals.length > maxGoals ? maxGoals - 1 : maxGoals).forEach((g) => {
    y += 30;
    const { name, ownGoal } = goalScorer(g);
    const red = g.for === 'Red';
    ctx.fillStyle = red ? C.red : C.blue;
    ctx.beginPath();
    ctx.arc(L + 6, y - 6, 6, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = C.muted;
    ctx.fillText(goalTime(g), L + 22, y);
    const score = g.currentScore ? g.currentScore[0] + ':' + g.currentScore[1] : '';
    ctx.fillStyle = C.text;
    ctx.fillText(score, L + 92, y);
    const assist = !ownGoal && g.assist && g.assist.player && g.assist.player !== g.scorer ? g.assist.player : null;
    const who = (name ?? 'Unknown') + (ownGoal ? ' (own goal)' : '') + (assist ? ', assist ' + assist : '');
    ctx.fillText(fit(ctx, who, LW - 150), L + 150, y);
  });
  if (goals.length > maxGoals) {
    y += 30;
    ctx.fillStyle = C.muted;
    ctx.fillText(`+ ${goals.length - maxGoals + 1} more`, L + 22, y);
  }

  // Lewa kolumna: porównanie drużyn
  y = Math.max(y + 44, 420);
  const rows = teamComparisonRows(match);
  const rowH = Math.min(40, (CARD_H - 40 - y) / rows.length);
  for (const row of rows) {
    const r = row.red ?? 0, b = row.blue ?? 0;
    const fmt = (v) => (v == null ? '–' : (row.decimals ? v.toFixed(row.decimals) : String(v)) + (row.unit || ''));
    ctx.font = `700 18px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = r > b ? C.red : C.text;
    ctx.fillText(fmt(row.red), L, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = b > r ? C.blue : C.text;
    ctx.fillText(fmt(row.blue), L + LW, y);
    ctx.textAlign = 'center';
    ctx.font = `600 16px ${FONT}`;
    ctx.fillStyle = C.muted;
    ctx.fillText(row.label, L + LW / 2, y);
    const total = r + b;
    const by = y + 8, bh = 7;
    if (total > 0) {
      const rw = Math.round(LW * (r / total));
      ctx.fillStyle = C.redBar;
      roundRect(ctx, L, by, Math.max(0, rw - 1), bh, 3);
      ctx.fill();
      ctx.fillStyle = C.blueBar;
      roundRect(ctx, L + rw + 1, by, Math.max(0, LW - rw - 1), bh, 3);
      ctx.fill();
    } else {
      ctx.fillStyle = C.empty;
      roundRect(ctx, L, by, LW, bh, 3);
      ctx.fill();
    }
    y += rowH;
  }

  // Prawa kolumna: mapa strzałów
  const R = 620, RW = CARD_W - R - 40;
  ctx.textAlign = 'left';
  ctx.font = `700 18px ${FONT}`;
  ctx.fillStyle = C.faint;
  ctx.fillText('SHOTS ON GOAL', R, 206);
  const pitch = pitchImage(match, RW, 340);
  const px = R + (RW - pitch.width) / 2, py = 226;
  ctx.save();
  roundRect(ctx, px, py, pitch.width, pitch.height, 8);
  ctx.clip();
  ctx.drawImage(pitch, px, py);
  ctx.restore();
  ctx.font = `600 16px ${FONT}`;
  ctx.fillStyle = C.muted;
  ctx.fillText(hasXg(match) ? 'Dot = shot (size = xG), ring = goal' : 'Dot = shot, ring = goal', R, py + pitch.height + 28);

  // Stopka
  ctx.textAlign = 'right';
  ctx.font = `600 16px ${FONT}`;
  ctx.fillStyle = C.faint;
  ctx.fillText('haxball-replay-analyzer.com', CARD_W - 40, CARD_H - 24);
  return canvas;
}

function fileName(match, redName, blueName) {
  // eslint-disable-next-line no-control-regex
  return `${redName} ${match.scoreRed}-${match.scoreBlue} ${blueName}`.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 120) + '.png';
}

function MatchCardDialog({ match, redName, blueName, onClose }) {
  const canvasRef = useRef(null);
  const closeRef = useRef(null);
  const [status, setStatus] = useState(null);
  const canCopy = typeof window !== 'undefined' && typeof window.ClipboardItem === 'function' && Boolean(navigator.clipboard && navigator.clipboard.write);

  useEffect(() => {
    try {
      drawMatchCard(canvasRef.current, match, redName, blueName);
    } catch (e) {
      setStatus('The card could not be drawn: ' + e.message);
    }
  }, [match, redName, blueName]);

  // Esc zamyka kartę, nie całe okno statystyk (słuchacz w fazie przechwytywania na window).
  useEffect(() => {
    if (closeRef.current) closeRef.current.focus({ preventScroll: true });
    function onKey(e) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    }
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  function withBlob(fn) {
    canvasRef.current.toBlob((blob) => {
      if (!blob) { setStatus('The image could not be created.'); return; }
      fn(blob);
    }, 'image/png');
  }

  function download() {
    withBlob((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName(match, redName, blueName);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      trackEvent('file_saved', { kind: 'match_card' });
      setStatus('Downloaded.');
    });
  }

  function copy() {
    // ClipboardItem z obietnicą: Safari wymaga wywołania write() od razu w obsłudze kliknięcia.
    const blob = new Promise((resolve, reject) => canvasRef.current.toBlob((b) => (b ? resolve(b) : reject(new Error('no image'))), 'image/png'));
    navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })])
      .then(() => {
        trackEvent('file_saved', { kind: 'match_card_copy' });
        setStatus('Copied. Paste it in a chat.');
      })
      .catch(() => setStatus('Copying is not allowed here. Use Download PNG.'));
  }

  return (
    <div className="v4s-cardview" role="dialog" aria-modal="true" aria-labelledby="v4s-cardview-h">
      <div className="v4s-cardview-backdrop" onClick={onClose} />
      <div className="v4s-cardview-panel">
        <div className="v4s-section-head">
          <h2 id="v4s-cardview-h" className="v4s-h2">Match card</h2>
          <button ref={closeRef} type="button" className="v4s-ibtn small" aria-label="Close match card" onClick={onClose}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <canvas ref={canvasRef} className="v4s-cardview-canvas" width={CARD_W} height={CARD_H} role="img" aria-label={`Match card: ${redName} ${match.scoreRed}:${match.scoreBlue} ${blueName}`} />
        <div className="v4s-cardview-actions">
          <button type="button" className="v4s-btn" onClick={download}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
            Download PNG
          </button>
          {canCopy && <button type="button" className="v4s-btn ghost" onClick={copy}>Copy image</button>}
          <span className="v4s-muted" role="status">{status}</span>
        </div>
      </div>
    </div>
  );
}

export default function MatchCardButton({ match, redName, blueName }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" className="v4s-btn ghost" onClick={() => setOpen(true)} title="Image with the score, goals and team stats">
        Match card
      </button>
      {open && <MatchCardDialog match={match} redName={redName} blueName={blueName} onClose={close} />}
    </>
  );
}
