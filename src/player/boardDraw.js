// Rysowanie boiska i dysków na canvasie 2D z obiektów silnika HaxBalla (stadion `room.S`, dyski `ta.F`), kod HBRA, MIT.
// Wspólne dla klipów „Highlights” (B-14) i podglądu klatki nad paskiem czasu (B-60).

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
export function drawWorldBackground(ctx, st, cam, canvasW, canvasH, tex) {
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
export function drawSegments(ctx, st) {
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

export function drawJoints(ctx, discs, joints) {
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

// Wierny odpowiednik Ea.C z game2.js: biała obwódka tylko gdy gracz ma uzbrojone kopnięcie (pl.Wb),
// bez pauzy/gola (room.K.Oa <= 0) i bez blokady po poprzednim kopnięciu (pl.Sc <= 0, pl.yc >= 0).
// pl.cb to uprawnienia admina, a (pl.ob & 16) to samo wciśnięcie klawisza (także po kopnięciu).
export function isPlayerKicking(pl, room) {
  if (!pl || !pl.Wb) return false;
  if (room && room.K && room.K.Oa > 0) return false;
  return (pl.Sc || 0) <= 0 && (pl.yc || 0) >= 0;
}

export function drawPlayerDisc(ctx, pl, room) {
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

  const kicking = isPlayerKicking(pl, room);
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

export function drawOtherDiscs(ctx, discs, playerDiscs) {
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
