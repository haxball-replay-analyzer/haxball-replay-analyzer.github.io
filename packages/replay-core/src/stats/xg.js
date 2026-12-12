// xG (B-21, kod HBRA, MIT): szansa, że celny strzał (TD-048) skończy się golem strzelca.
// Regresja logistyczna na cechach z chwili kopnięcia: geometria strzału, prędkość i czas lotu piłki,
// rywale na drodze piłki. Współczynniki wytrenował skrypt w prywatnym hbra-ai (src/xg/) na strzałach
// z korpusu powtórek; ten plik ma tylko stałe i wzory, więc wynik jest ten sam w Node i w Workerze.
//   shotFeatures(...)  cechy jednego strzału (football.js woła przy kopnięciu, gdy strzał jest celny)
//   xgFromFeatures(f)  xG 0–1, 3 miejsca po przecinku
//   applyMatchXg(m)    po analizie: xgRed, xgBlue, player[i].xg, xgModel; null, gdy xG nie ma sensu
//   shotOutcomes(m)    etykiety strzałów (gol tak/nie) do treningu i testów
// Zmiana cech albo współczynników = nowa wersja XG_MODEL_VERSION (pole xgModel w wyniku).

export const XG_MODEL_VERSION = 1;
export const XG_MODEL = 'hbra-xg-' + XG_MODEL_VERSION;

// Cecha rywala na drodze piłki: zapas (px) = odległość rywala od toru piłki minus suma promieni minus
// droga, jaką rywal przebiegnie, zanim piłka tam doleci. Ujemny zapas: rywal zdąży stanąć na drodze.
const REACH_CAP = 150; // większy zapas niczego już nie zmienia (rywal daleko)
const REACH_FLOOR = -60;
const FLIGHT_CAP = 600; // ticki lotu (10 s)

// Nazwy cech w kolejności współczynników (po wyrazie wolnym). featureVector liczy je z shotFeatures.
export const XG_FEATURES = [
  'logDist', // ln(odległość piłki od środka bramki, px)
  'angle', // kąt widzenia bramki z miejsca strzału (radiany)
  'logSpeed', // ln(prędkość piłki po kopnięciu, px na tick)
  'logFlight', // ln(1 + ticki lotu do linii bramki)
  'offset', // miejsce przecięcia linii bramki: 0 = środek, 1 = słupek
  'reachPos', // max(0, zapas najbliższego rywala na drodze piłki) / 50
  'reachNeg', // min(0, ten sam zapas) / 50
  'endPos', // max(0, zapas rywala w punkcie wpadnięcia do bramki) / 50
  'endNeg', // min(0, ten sam zapas) / 50
  'blockers', // liczba rywali z ujemnym zapasem na drodze (najwyżej 3)
  'logGoalWidth', // ln(szerokość bramki, px)
  'pathGap', // slog(odległość najbliższego rywala od toru piłki, px), bez czasu
  'endGap', // slog(odległość najbliższego rywala od punktu wpadnięcia, px)
  'pressure', // slog(odległość najbliższego rywala od piłki, px)
  'goalSide', // rywale bliżej środka bramki niż piłka (najwyżej 5)
  'logKeeper' // ln(1 + odległość najbliższego rywala od środka bramki, px)
];
// slog(v) = znak(v) · ln(1 + |v| / 10) dla v przyciętego do [−60, 150]

// Współczynniki: [wyraz wolny, ...XG_FEATURES]. Nie edytuj ręcznie: wynik hbra-ai
//   node src/xg/extract-shots.js --per-family=1000 --seed=20261212 --threads=3 --out=…
//   node src/xg/train.js --in=… --l2=1 --test-buckets=20
// Próbka hbra-xg-1: 7476 powtórek korpusu (do 1000 na rodzinę stadionu, bez „space” i wyścigów),
// 197 754 celne strzały; walidacja na 20% powtórek (39 714 strzałów): log loss 0,289 (bez modelu
// 0,517), Brier 0,087 (0,167), AUC 0,912; skuteczność 21,2%, średnie xG 21,2%.
export const XG_COEFFICIENTS = [
  -2.41279, -1.09443, -0.476329, 1.90245, 1.10709, -0.62845, -0.513451, 0.274384, 0.347648, 0.78056,
  -1.25539, 1.08517, 0.789638, 0.0769538, 0.253708, -0.221419, -1.02208
];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function slog(v) {
  const c = clamp(v, REACH_FLOOR, REACH_CAP);
  return Math.sign(c) * Math.log1p(Math.abs(c) / 10);
}

// Ticki lotu swobodnego piłki na odcinku s (px) przy prędkości v i tłumieniu damping (bez grawitacji):
// droga po n tickach = v (1 − damping^n) / (1 − damping). Gdy piłka tam nie doleci: FLIGHT_CAP.
function flightTicks(s, v, damping) {
  if (s <= 0) return 0;
  if (!(v > 0)) return FLIGHT_CAP;
  if (!(damping > 0) || damping >= 1) return Math.min(FLIGHT_CAP, s / v);
  const q = 1 - (s * (1 - damping)) / v;
  if (q <= 0) return FLIGHT_CAP;
  return Math.min(FLIGHT_CAP, Math.log(q) / Math.log(damping));
}

// Cechy strzału w chwili kopnięcia (surowe liczby; featureVector robi z nich wektor modelu).
//   ball: { x, y, vx, vy } tuż po kopnięciu; to: punkt przecięcia linii bramki (shotTarget)
//   goal: bramka, w którą leci strzał { x0, y0, x1, y1 }
//   damping: tłumienie piłki; ballRadius: promień piłki
//   opponents: [{ x, y, r }] dyski rywali strzelca; playerSpeed: największa prędkość gracza (px na tick)
export function shotFeatures(ball, to, goal, damping, ballRadius, opponents, playerSpeed) {
  const cx = (goal.x0 + goal.x1) / 2, cy = (goal.y0 + goal.y1) / 2;
  const goalWidth = Math.hypot(goal.x1 - goal.x0, goal.y1 - goal.y0);
  const dist = Math.hypot(cx - ball.x, cy - ball.y);
  const ax = goal.x0 - ball.x, ay = goal.y0 - ball.y, bx = goal.x1 - ball.x, by = goal.y1 - ball.y;
  const angle = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
  const speed = Math.hypot(ball.vx, ball.vy);
  const px = to.x - ball.x, py = to.y - ball.y, path = Math.hypot(px, py);
  const flight = flightTicks(path, speed, damping);
  const offset = goalWidth > 0 ? clamp(Math.hypot(to.x - cx, to.y - cy) / (goalWidth / 2), 0, 1) : 0;
  // reach, end: zapas z czasem (wyżej); pathGap, endGap: sama odległość od toru i od punktu wpadnięcia;
  // pressure: najbliższy rywal od piłki; goalSide: rywale bliżej środka bramki niż piłka; keeper: najbliższy
  // rywal od środka bramki (px, najwyżej 1000)
  let reach = REACH_CAP, end = REACH_CAP, blockers = 0, pathGap = REACH_CAP, endGap = REACH_CAP,
    pressure = REACH_CAP, goalSide = 0, keeper = Infinity;
  const vmax = playerSpeed > 0 ? playerSpeed : 0;
  for (let i = 0; i < opponents.length; i++) {
    const o = opponents[i], r = (o.r || 0) + (ballRadius || 0);
    // najbliższy punkt toru (odcinek od piłki do bramki) i czas lotu piłki do niego
    let u = path > 0 ? ((o.x - ball.x) * px + (o.y - ball.y) * py) / (path * path) : 0;
    u = clamp(u, 0, 1);
    const qx = ball.x + u * px, qy = ball.y + u * py;
    const gap = Math.hypot(o.x - qx, o.y - qy) - r;
    const margin = gap - vmax * flightTicks(u * path, speed, damping);
    if (margin < reach) reach = margin;
    if (margin < 0) blockers++;
    if (u > 0 && gap < pathGap) pathGap = gap;
    const eg = Math.hypot(o.x - to.x, o.y - to.y) - r;
    if (eg < endGap) endGap = eg;
    if (eg - vmax * flight < end) end = eg - vmax * flight;
    const pg = Math.hypot(o.x - ball.x, o.y - ball.y) - r;
    if (pg < pressure) pressure = pg;
    const kd = Math.hypot(o.x - cx, o.y - cy);
    if (kd < dist) goalSide++;
    if (kd < keeper) keeper = kd;
  }
  return { dist, angle, speed, flight, offset, reach, end, blockers, pathGap, endGap, pressure, goalSide, keeper: Math.min(keeper, 1000), goalWidth };
}

// Wektor cech modelu (kolejność XG_FEATURES).
export function featureVector(f) {
  const reach = clamp(f.reach, REACH_FLOOR, REACH_CAP) / 50, end = clamp(f.end, REACH_FLOOR, REACH_CAP) / 50;
  return [
    Math.log(Math.max(f.dist, 1)),
    f.angle,
    Math.log(Math.max(f.speed, 0.1)),
    Math.log1p(clamp(f.flight, 0, FLIGHT_CAP)),
    f.offset,
    Math.max(0, reach),
    Math.min(0, reach),
    Math.max(0, end),
    Math.min(0, end),
    Math.min(f.blockers, 3),
    Math.log(Math.max(f.goalWidth, 1)),
    slog(f.pathGap),
    slog(f.endGap),
    slog(f.pressure),
    Math.min(f.goalSide, 5),
    Math.log1p(f.keeper)
  ];
}

export function round3(v) {
  return Math.round(v * 1000) / 1000;
}

// xG z cech (0–1, 3 miejsca po przecinku); coefficients domyślnie z tego pliku.
export function xgFromFeatures(f, coefficients) {
  const c = coefficients || XG_COEFFICIENTS, x = featureVector(f);
  let z = c[0];
  for (let i = 0; i < x.length; i++) z += c[i + 1] * x[i];
  return round3(1 / (1 + Math.exp(-z)));
}

// Po analizie meczu: sumy xG drużyn i graczy. xG nie ma sensu (null wszędzie): tryb „space” (gra
// ciałem, strzał to nie kopnięcie), mapa bez dwóch bramek (wyścig) albo mecz bez stadionu.
export function applyMatchXg(m) {
  const valid = !!m.stadium && !m.spaceMode && Array.isArray(m.stadium.goals) && m.stadium.goals.length >= 2;
  const players = Array.isArray(m.player) ? m.player : [];
  if (!valid) {
    for (const s of m.shots) s.xg = null;
    m.xgRed = m.xgBlue = null;
    for (const p of players) p.xg = null;
    m.xgModel = null;
    return m;
  }
  let red = 0, blue = 0;
  const byNick = new Map();
  for (const s of m.shots) {
    if (typeof s.xg !== 'number') continue;
    if (s.team === 'Red') red += s.xg;
    else if (s.team === 'Blue') blue += s.xg;
    byNick.set(s.player, (byNick.get(s.player) || 0) + s.xg);
  }
  m.xgRed = round3(red);
  m.xgBlue = round3(blue);
  for (const p of players) p.xg = round3(byNick.get(p.nick) || 0);
  m.xgModel = XG_MODEL;
  return m;
}

// Etykiety strzałów: true, gdy strzał skończył się golem strzelca. Definicja: po kopnięciu strzału
// (tick strzału) następnym zdarzeniem z listy {kopnięcie dowolnego gracza, gol} jest gol drużyny
// strzelca, którego strzelcem (TD-046) jest autor strzału. Kontakt ciałem po drodze (rykoszet od
// obrońcy, obrona bez kolejnego dotknięcia) nie zmienia wyniku; kopnięcie kogokolwiek przed golem tak.
// Zwraca tablicę boolean długości m.shots.
export function shotOutcomes(m) {
  const kicks = m.kicks || [], goals = m.goals || [];
  let k = 0;
  return m.shots.map((s) => {
    // kopnięcie tego strzału: pierwsze kopnięcie gracza w ticku strzału (kopnięcia są po ticku)
    while (k < kicks.length && kicks[k].tick < s.tick) k++;
    let j = k;
    while (j < kicks.length && kicks[j].tick === s.tick && kicks[j].player !== s.player) j++;
    const next = j + 1 < kicks.length ? kicks[j + 1].tick : Infinity;
    const goal = goals.find((g) => g.tick >= s.tick);
    return !!goal && goal.tick < next && !goal.ownGoal && goal.for === s.team && goal.scorer === s.player;
  });
}
