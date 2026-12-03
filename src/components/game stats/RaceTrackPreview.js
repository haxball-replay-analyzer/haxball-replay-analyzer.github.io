import { useEffect, useRef, useState } from 'react';
import { drawStadium, fitSize, stadiumSize } from './StadiumCanvas';

const PREVIEW_W = 500;
const PREVIEW_H = 230;
const EXPORT_MAX_SIDE = 16384;
const EXPORT_MAX_AREA = 200e6;

function drawFinishLine(ctx, finishLine) {
  if (!finishLine || !finishLine.p0 || !finishLine.p1) return;
  const [x0, y0] = finishLine.p0;
  const [x1, y1] = finishLine.p1;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
  ctx.lineWidth = 10;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.setLineDash([12, 12]);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.setLineDash([]);

  if (Array.isArray(finishLine.direction)) {
    const [dx, dy] = finishLine.direction;
    const len = Math.hypot(dx, dy);
    if (len > 0) {
      const ux = dx / len;
      const uy = dy / len;
      const mx = (x0 + x1) / 2;
      const my = (y0 + y1) / 2;
      const tipX = mx + ux * 42;
      const tipY = my + uy * 42;
      const angle = Math.atan2(uy, ux);
      const head = 14;

      const strokeArrow = (color, width) => {
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(tipX, tipY);
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(tipX - head * Math.cos(angle - Math.PI / 6), tipY - head * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(tipX - head * Math.cos(angle + Math.PI / 6), tipY - head * Math.sin(angle + Math.PI / 6));
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
      };
      strokeArrow('rgba(0, 0, 0, 0.85)', 8);
      strokeArrow('#ffd166', 4);
    }
  }
  ctx.restore();
}

function drawDriverHeatmap(ctx, positions) {
  if (!positions || positions.length === 0) return;
  ctx.save();
  // Na torach auto mija każde miejsce tylko kilka razy, więc podnosimy alfę względem piłki.
  const alpha = Math.min(0.25, Math.max(0.025, 180 / positions.length));
  ctx.fillStyle = `rgba(255, 50, 50, ${alpha.toFixed(3)})`;
  for (let i = 0; i < positions.length; i++) {
    ctx.beginPath();
    ctx.arc(positions[i].x, positions[i].y, 15, 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.restore();
}

function drawTrackScene(ctx, scale, { stadium, finishLine, positions, showHeatmap }) {
  drawStadium(ctx, stadium, scale);
  if (showHeatmap && positions && positions.length > 0) {
    drawDriverHeatmap(ctx, positions);
  }
  drawFinishLine(ctx, finishLine);
}

export default function RaceTrackPreview({ stadium, finishLine, positions, driverKey, trackName }) {
  const [showHeatmap, setShowHeatmap] = useState(true);
  const canvasRef = useRef(null);
  const mapStadium = stadium || false;
  const css = fitSize(mapStadium, PREVIEW_W, PREVIEW_H);
  const dpr = window.devicePixelRatio || 1;
  const pxW = Math.round(css.width * dpr);
  const pxH = Math.round(css.height * dpr);
  const hasPositions = Boolean(positions && positions.length > 0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const scale = pxW / stadiumSize(mapStadium).width;
    drawTrackScene(ctx, scale, { stadium: mapStadium, finishLine, positions, showHeatmap });
  });

  function downloadPng() {
    const size = stadiumSize(mapStadium);
    const scale = Math.min(
      1,
      EXPORT_MAX_SIDE / size.width,
      EXPORT_MAX_SIDE / size.height,
      Math.sqrt(EXPORT_MAX_AREA / (size.width * size.height))
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(size.width * scale);
    canvas.height = Math.ceil(size.height * scale);
    const rawName = [trackName || (mapStadium && mapStadium.name) || 'Track', showHeatmap && hasPositions ? 'Heatmap' : 'Track', driverKey]
      // eslint-disable-next-line no-control-regex
      .filter(Boolean).join(' - ').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_') + '.png';
    try {
      drawTrackScene(canvas.getContext('2d'), scale, { stadium: mapStadium, finishLine, positions, showHeatmap });
      canvas.toBlob((blob) => {
        if (!blob) {
          alert('The image is too large to export.');
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = rawName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, 'image/png');
    } catch (e) {
      alert('The image could not be exported: ' + e.message);
    }
  }

  return (
    <div className="race-chart-card">
      <div className="race-chart-header">
        <span className="race-chart-title">
          Track preview{driverKey && showHeatmap && hasPositions ? ` — ${driverKey}` : ''}
        </span>
        <div className="race-preview-controls">
          <label className="race-heatmap-toggle">
            <input
              type="checkbox"
              checked={showHeatmap && hasPositions}
              disabled={!hasPositions}
              onChange={(e) => setShowHeatmap(e.target.checked)}
            />
            <span>Heatmap</span>
          </label>
          <button type="button" onClick={downloadPng}>Download PNG</button>
        </div>
      </div>
      <div className="race-canvas-frame">
        <canvas
          ref={canvasRef}
          width={pxW}
          height={pxH}
          style={{ width: css.width, maxWidth: '100%', height: 'auto', aspectRatio: `${css.width} / ${css.height}`, display: 'block', margin: '0 auto' }}
        />
      </div>
    </div>
  );
}
