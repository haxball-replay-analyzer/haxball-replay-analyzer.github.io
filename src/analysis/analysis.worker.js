// Web Worker: analiza powtórki poza głównym wątkiem, żeby strona nie zamarzała (TD-019). Kod HBRA, MIT.
//
// Wejście:  { bytes: ArrayBuffer, progressEvery, framePreview }  framePreview: zbierz klatki podglądu (B-60)
// Wyjście:  { type: 'progress', value }                ułamek 0..1 co progressEvery ticków
//           { type: 'result', result }                 wynik analyzeReplay() spakowany przez packAnalysis()
//           { type: 'error', kind: 'version', version }  plik w nieobsługiwanej wersji (poza 1–3; błąd HaxBalla Kb)
//           { type: 'error', kind: 'other', message, code, limit }  code i limit przy przekroczonym
//                                                      limicie analizy ('replay_too_long', 'replay_too_large');
//                                                      code 'not_a_replay' dla pliku bez nagłówka HBR2 (TD-067)
// Strona tworzy nowy Worker na każdą analizę i kończy go po wyniku (src/analysis/client.js).
import { analyzeReplay, createRaceStats, createSnapshotCollector, packAnalysis } from '@hbra/replay-core';
import { Kb, q } from '@hbra/replay-core/haxball';
import { createFrameCollector } from '../player/framePreview.js';

self.onmessage = function (ev) {
  var data = ev.data;
  try {
    var race = createRaceStats();
    var snapshots = createSnapshotCollector(); // szybki skok w odtwarzaczu (TD-077)
    var frames = data.framePreview ? createFrameCollector() : null;
    var result = analyzeReplay(data.bytes, {
      collectors: frames ? [race, snapshots, frames] : [race, snapshots],
      progressEvery: data.progressEvery,
      onProgress: function (value) {
        self.postMessage({ type: 'progress', value: value })
      }
    });
    result.race = race.result;
    result.snapshots = snapshots.result;
    result.frames = frames ? frames.result : null;
    // B-23: dla meczów z siatką heatmapy (poza wyścigiem) nie przesyłamy i nie trzymamy milionów punktów playerPos.
    // Mapa bez 2 bramek nie ma siatki (`heatmapGrid: null`), więc jej heatmapa potrzebuje pozycji.
    if (!(result.race && result.race.detection && result.race.detection.mode === 'racing')) {
      result.playerPos = result.playerPos.map(function (points, i) {
        return result.matches[i] && result.matches[i].heatmapGrid ? [] : points
      })
    }
    var packed = packAnalysis(result);
    self.postMessage({ type: 'result', result: packed.message }, packed.transfer)
  } catch (e) {
    var c = e instanceof q ? e.Ta : e;
    if (c instanceof Kb) self.postMessage({ type: 'error', kind: 'version', version: c.Id });
    else self.postMessage({ type: 'error', kind: 'other', message: String(c && c.message || c), code: c && c.code, limit: c && c.limit })
  }
};
