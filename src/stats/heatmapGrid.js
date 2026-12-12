// Heatmapa jako siatka liczona w analizie (B-23, kod HBRA, MIT): zamiast pozycji gracza z każdego ticku
// (playerPos, MB na mecz) liczniki próbek w komórkach 64 × 32 (kilka KB).
//
// Siatka meczu: { cols, rows, xMin, xMax, yMin, yMax, sampleEvery, players: [{ nick, team, counts }] }
//   obszar = boisko (połowy szerokości i wysokości) + 10%, wyśrodkowany w (0, 0), granice całkowite;
//   counts[wiersz * cols + kolumna], wiersz 0 przy yMin, kolumna 0 przy xMin; pozycja poza obszarem liczy
//   się do skrajnej komórki; jedna próbka = pozycja gracza w jednym ticku meczu w toku (co sampleEvery).
//   Jeden wpis na nazwę gracza i drużynę ('Red' / 'Blue').

export const HEATMAP_COLS = 64;
export const HEATMAP_ROWS = 32;
export const HEATMAP_SAMPLE_EVERY = 6; // 10 próbek na sekundę gry
export const HEATMAP_MARGIN = 0.1;

// Pusta siatka dla boiska o połowach halfWidth × halfHeight.
export function createHeatmapGrid(halfWidth, halfHeight) {
  const xMax = Math.max(1, Math.round((1 + HEATMAP_MARGIN) * halfWidth));
  const yMax = Math.max(1, Math.round((1 + HEATMAP_MARGIN) * halfHeight));
  return { cols: HEATMAP_COLS, rows: HEATMAP_ROWS, xMin: -xMax, xMax, yMin: -yMax, yMax, sampleEvery: HEATMAP_SAMPLE_EVERY, players: [] };
}

// Indeks komórki punktu (x, y) w counts (z przycięciem do skrajnych komórek).
export function heatmapCell(grid, x, y) {
  let c = Math.floor(((x - grid.xMin) * grid.cols) / (grid.xMax - grid.xMin));
  let r = Math.floor(((y - grid.yMin) * grid.rows) / (grid.yMax - grid.yMin));
  c = c < 0 ? 0 : c >= grid.cols ? grid.cols - 1 : c;
  r = r < 0 ? 0 : r >= grid.rows ? grid.rows - 1 : r;
  return r * grid.cols + c;
}

// Zbieranie próbek do siatki w pętli analizy bez alokacji w zwykłym ticku. key: liczba stała dla gracza
// w drużynie (np. id * 2 + drużyna); nameOf(player): nazwa gracza, wołana tylko przy pierwszej próbce klucza.
//   add(key, player, team, x, y); counts to Uint32Array (na JSON: Array.from po analizie, football.js finish)
export function createHeatmapSampler(grid, nameOf) {
  const byKey = new Map(), byName = {};
  const sx = grid.cols / (grid.xMax - grid.xMin), sy = grid.rows / (grid.yMax - grid.yMin);
  const cols = grid.cols, rows = grid.rows, xMin = grid.xMin, yMin = grid.yMin;
  return {
    grid,
    add(key, player, team, x, y) {
      let e = byKey.get(key);
      if (e === undefined) {
        // ten sam gracz (nazwa) w tej samej drużynie po ponownym wejściu: ten sam wpis
        const nick = nameOf(player), nk = team + '|' + nick;
        e = byName[nk];
        if (e === undefined) {
          e = byName[nk] = { nick, team, counts: new Uint32Array(cols * rows) };
          grid.players.push(e);
        }
        byKey.set(key, e);
      }
      let c = Math.floor((x - xMin) * sx), r = Math.floor((y - yMin) * sy);
      c = c < 0 ? 0 : c >= cols ? cols - 1 : c;
      r = r < 0 ? 0 : r >= rows ? rows - 1 : r;
      e.counts[r * cols + c]++;
    }
  };
}
