import { useSelector } from 'react-redux';
import { useRef, useEffect } from 'react';
import { drawStadium, stadiumSize, fitSize, useElementWidth, thirdsBounds, redAttacksRight } from './StadiumCanvas';

// Udział tercji w czasie gry, w procentach zaokrąglonych do całości (null, gdy brak próbek).
export function thirdsPercent(thirds) {
  const t = Array.isArray(thirds) ? thirds : [0, 0, 0];
  const total = (t[0] || 0) + (t[1] || 0) + (t[2] || 0);
  if (!(total > 0)) return [null, null, null];
  return t.map((v) => Math.round(100 * (v || 0) / total));
}

// B-31: piłka w tercjach na mapie meczu. Mapa na płótnie, procenty i granice tercji jako warstwa HTML nad nim.
function ThirdStats({ redName, blueName }) {
  const match = useSelector(state => state.gameStats.matches);
  const mtc = useSelector(state => state.gameStats.selectedMatch)
  const stadium = match[mtc].stadium
  const frameRef = useRef(null);
  const canvasRef = useRef(null);
  const size = stadiumSize(stadium);
  const width = useElementWidth(frameRef);
  const css = width > 0 ? fitSize(stadium, width, Math.max(140, width * 0.6)) : null;
  const dpr = window.devicePixelRatio || 1;
  const pxW = css ? Math.max(1, Math.round(css.width * dpr)) : 0;
  const pxH = css ? Math.max(1, Math.round(css.height * dpr)) : 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !pxW) return;
    drawStadium(canvas.getContext('2d'), stadium, pxW / size.width);
  });

  const pct = thirdsPercent(match[mtc].thirds);
  const [a, b] = thirdsBounds(stadium);
  const zones = [[0, a], [a, b], [b, 1]];
  // thirds[0] liczy x < x bramki Red / 3, więc zawsze lewa część płótna; podpis bramki wg strony Red.
  const redLeft = redAttacksRight(stadium) !== false;
  const leftName = redLeft ? redName : blueName, rightName = redLeft ? blueName : redName;
  const label = pct[0] == null
    ? 'Ball position by thirds: no data'
    : `Ball position: ${pct[0]}% in the left third, ${pct[1]}% in the middle third, ${pct[2]}% in the right third`;
  const fontSize = css ? Math.round(Math.max(18, Math.min(34, css.width * 0.07))) : 24;

  return (
    <section className="v4s-card v4s-section" aria-labelledby="v4s-thirds-h">
      <div className="v4s-section-head">
        <h2 id="v4s-thirds-h" className="v4s-h2">Ball by thirds</h2>
        <span className="v4s-muted">Share of match time</span>
      </div>
      <div ref={frameRef} className="v4s-canvas-frame" style={css ? { height: css.height } : { aspectRatio: `${size.width} / ${size.height}` }}>
        {css && (
          <div className="v4s-thirds" role="img" aria-label={label} style={{ width: css.width, height: css.height }}>
            <canvas ref={canvasRef} width={pxW} height={pxH} style={{ width: css.width, height: css.height }} />
            <div className="v4s-thirds-zones" aria-hidden="true">
              {zones.map(([from, to], i) => (
                <div
                  key={i}
                  className="v4s-third"
                  style={{
                    left: (from * 100) + '%',
                    width: ((to - from) * 100) + '%',
                    backgroundColor: `rgba(255, 255, 255, ${pct[i] == null ? 0 : (pct[i] / 260).toFixed(3)})`
                  }}
                >
                  <span style={{ fontSize }}>{pct[i] == null ? '–' : pct[i] + '%'}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="v4s-thirds-legend">
        <span><span className={redLeft ? 'v4s-red' : 'v4s-blue'}>{leftName}</span> goal</span>
        <span><span className={redLeft ? 'v4s-blue' : 'v4s-red'}>{rightName}</span> goal</span>
      </div>
    </section>
  );
}

export default ThirdStats;
