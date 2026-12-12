import { parseOutline } from "../../slices/replaysSlice";

// B-56 (umowa U2): zarys toru jako SVG. Na karcie wyścigu przygaszony, pod podium i czasami; w „Racing”
// jako mapa toru. Punkty w układzie HaxBalla (oś y w dół, jak w SVG), pętla zamknięta. Brak zarysu = nic.

// Punkty → ścieżka w polu `width` × `height` z marginesem `pad`: skala jednakowa w obu osiach (tor się
// nie rozciąga), wyśrodkowana, współrzędne do 0,1. Null, gdy punktów jest za mało albo wszystkie są w jednym miejscu.
export function outlineGeometry(outline, { width = 200, height = 100, pad = 6 } = {}) {
  const points = parseOutline(outline);
  if (points === null) return null;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const w = maxX - minX;
  const h = maxY - minY;
  if (w === 0 && h === 0) return null;
  const innerW = Math.max(width - 2 * pad, 1);
  const innerH = Math.max(height - 2 * pad, 1);
  const scale = Math.min(w > 0 ? innerW / w : Infinity, h > 0 ? innerH / h : Infinity);
  const offX = pad + (innerW - w * scale) / 2;
  const offY = pad + (innerH - h * scale) / 2;
  const r = (v) => Math.round(v * 10) / 10;
  const scaled = points.map(([x, y]) => [r(offX + (x - minX) * scale), r(offY + (y - minY) * scale)]);
  const d = 'M' + scaled.map(([x, y]) => x + ' ' + y).join('L') + 'Z';
  return { viewBox: '0 0 ' + width + ' ' + height, d };
}

// `variant`: `card` (tło karty wyścigu), `thumb` (miniatura w liście torów), `map` (duża mapa toru).
const SIZE = { card: [200, 100, 8], thumb: [60, 36, 3], map: [400, 220, 10] };

function RaceOutline({ outline, variant = 'card', label }) {
  const [width, height, pad] = SIZE[variant] || SIZE.card;
  const g = outlineGeometry(outline, { width, height, pad });
  if (g === null) return null;
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true };
  return (
    <svg className={'raceOutline raceOutline--' + variant} viewBox={g.viewBox} preserveAspectRatio="xMidYMid meet" focusable="false" {...a11y}>
      <path className="raceOutlineTrack" d={g.d}></path>
    </svg>
  );
}

export default RaceOutline;
