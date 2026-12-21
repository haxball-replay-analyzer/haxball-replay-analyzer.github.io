// Pure-JS live rating overlay state, lookup, and canvas rendering for HBRA replayer.

const EVENT_DISPLAY_TICKS = 150; // 2.5 s at 60 Hz

let currentLiveData = null;

export function parseLiveRatingPayload(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  if (obj.version !== 1 || !Array.isArray(obj.matches)) return null;
  for (const m of obj.matches) {
    if (!m || typeof m !== 'object') return null;
    if (!Array.isArray(m.ticks) || typeof m.audit !== 'object' || typeof m.live !== 'object') {
      return null;
    }
  }
  return obj;
}

export function setLiveRatingData(payload) {
  currentLiveData = payload ? parseLiveRatingPayload(payload) : null;
  return currentLiveData;
}

export function clearLiveRatingData() {
  currentLiveData = null;
}

export function getLiveRatingData() {
  return currentLiveData;
}

function findMatchForTick(data, recTick) {
  if (!data || !Array.isArray(data.matches)) return null;
  for (const m of data.matches) {
    const ticks = m.ticks;
    if (!Array.isArray(ticks) || ticks.length === 0) continue;
    const t0 = typeof m.t_start === 'number' ? m.t_start : ticks[0];
    const t1 = typeof m.t_end === 'number' ? m.t_end : ticks[ticks.length - 1];
    // Allow small tolerance around end of match so final rating stays visible briefly
    if (recTick >= t0 - 30 && recTick <= t1 + 180) {
      return m;
    }
  }
  return null;
}

function binarySearchRight(sortedArr, value) {
  let lo = 0;
  let hi = sortedArr.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sortedArr[mid] <= value) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

function resolveNickKey(mapObj, nick) {
  if (!mapObj || typeof nick !== 'string') return null;
  if (Object.prototype.hasOwnProperty.call(mapObj, nick)) return nick;
  const trimmed = nick.trim();
  if (trimmed && Object.prototype.hasOwnProperty.call(mapObj, trimmed)) return trimmed;
  for (const key of Object.keys(mapObj)) {
    if (key.trim() === trimmed) return key;
  }
  return null;
}

export function lookupPlayerLiveState(data, nick, recTick, mode = 'live') {
  if (!data || typeof nick !== 'string' || !Number.isFinite(recTick)) return null;
  const match = findMatchForTick(data, recTick);
  if (!match) return null;

  const isAudit = mode === 'audit';
  const seriesMap = isAudit ? match.audit : match.live;
  const nickKey = resolveNickKey(seriesMap, nick);
  if (!nickKey) return null;

  const ticks = match.ticks;
  let idx = binarySearchRight(ticks, recTick);
  if (idx < 0) idx = 0;

  const values = seriesMap[nickKey];
  if (!Array.isArray(values) || idx >= values.length) return null;
  const rating = values[idx];
  if (typeof rating !== 'number' || !Number.isFinite(rating)) return null;

  let role = null;
  const activeEvents = [];
  if (isAudit) {
    const roleKey = resolveNickKey(match.roles, nickKey);
    const roleArr = roleKey ? match.roles[roleKey] : null;
    role = Array.isArray(roleArr) && idx < roleArr.length && typeof roleArr[idx] === 'string'
      ? roleArr[idx]
      : null;

    if (Array.isArray(match.events)) {
      const trimmedTarget = nickKey.trim();
      for (let i = match.events.length - 1; i >= 0; i--) {
        const ev = match.events[i];
        const age = recTick - ev.t;
        if (age < 0) continue;
        if (age > EVENT_DISPLAY_TICKS) break;
        if (ev.nick === nickKey || (typeof ev.nick === 'string' && ev.nick.trim() === trimmedTarget)) {
          const delta = ev.da;
          if (typeof delta === 'number' && Number.isFinite(delta) && Math.abs(delta) >= 0.01) {
            activeEvents.push({
              delta,
              cat: typeof ev.cat === 'string' ? ev.cat : '',
              age,
              alpha: Math.max(0, 1 - age / EVENT_DISPLAY_TICKS)
            });
          }
        }
        if (activeEvents.length >= 2) break;
      }
    }
  }

  return { rating, role, events: activeEvents, decimals: isAudit ? 2 : 1 };
}

export function ratingBadgeColor(rating) {
  if (rating >= 8.0) return '#22d3ee';
  if (rating >= 7.0) return '#4ade80';
  if (rating >= 6.0) return '#f8fafc';
  if (rating >= 5.0) return '#facc15';
  return '#f87171';
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function drawPlayerLiveRating(ctx, x, y, state) {
  if (!ctx || !state || typeof state.rating !== 'number') return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const decimals = typeof state.decimals === 'number' ? state.decimals : 2;
  const ratingStr = state.rating.toFixed(decimals);
  const label = state.role ? state.role + ' ' + ratingStr : ratingStr;
  ctx.font = '700 10px sans-serif';
  const textW = ctx.measureText(label).width;
  const pillW = Math.max(decimals === 1 ? 26 : 30, textW + 8);
  const pillH = 14;
  const px = x - pillW * 0.5;
  const py = y - 34;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.80)';
  drawRoundedRect(ctx, px, py, pillW, pillH, 4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = ratingBadgeColor(state.rating);
  ctx.fillText(label, x, py + pillH * 0.5 + 0.5);

  if (Array.isArray(state.events) && state.events.length > 0) {
    ctx.font = '700 10px sans-serif';
    for (let i = 0; i < state.events.length; i++) {
      const ev = state.events[i];
      const sign = ev.delta > 0 ? '+' : '';
      const evText = sign + ev.delta.toFixed(2) + (ev.cat ? ' ' + ev.cat : '');
      const rise = (ev.age / EVENT_DISPLAY_TICKS) * 14;
      const ey = py - 10 - i * 13 - rise;
      ctx.globalAlpha = ev.alpha;
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.strokeText(evText, x, ey);
      ctx.fillStyle = ev.delta >= 0 ? '#4ade80' : '#f87171';
      ctx.fillText(evText, x, ey);
    }
  }

  ctx.restore();
}
