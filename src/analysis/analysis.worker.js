// Web Worker: analiza powtórki poza głównym wątkiem, żeby strona nie zamarzała (TD-019). Kod HBRA, MIT.
//
// Wejście:  { bytes: ArrayBuffer, progressEvery }
// Wyjście:  { type: 'progress', value }                ułamek 0..1 co progressEvery ticków
//           { type: 'result', result }                 wynik analyzeReplay() spakowany przez packAnalysis()
//           { type: 'error', kind: 'version', version }  plik w nieobsługiwanej wersji (poza 1–3; błąd HaxBalla Kb)
//           { type: 'error', kind: 'other', message, code, limit }  code i limit przy przekroczonym
//                                                      limicie analizy ('replay_too_long', 'replay_too_large');
//                                                      code 'not_a_replay' dla pliku bez nagłówka HBR2 (TD-067)
// Strona tworzy nowy Worker na każdą analizę i kończy go po wyniku (src/analysis/client.js).
import { analyzeReplay, createRaceStats, packAnalysis } from '@hbra/replay-core';
import { Kb, q } from '@hbra/replay-core/haxball';

self.onmessage = function (ev) {
  var data = ev.data;
  try {
    var race = createRaceStats();
    var result = analyzeReplay(data.bytes, {
      collectors: [race],
      progressEvery: data.progressEvery,
      onProgress: function (value) {
        self.postMessage({ type: 'progress', value: value })
      }
    });
    result.race = race.result;
    // B-23: dla meczów z siatką heatmapy (poza wyścigiem) nie przesyłamy i nie trzymamy milionów punktów playerPos.
    if (!(result.race && result.race.detection && result.race.detection.mode === 'racing') &&
      Array.isArray(result.matches) && result.matches.every(function (m) { return 'heatmapGrid' in m })) {
      result.playerPos = [];
    }
    var packed = packAnalysis(result);
    self.postMessage({ type: 'result', result: packed.message }, packed.transfer)
  } catch (e) {
    var c = e instanceof q ? e.Ta : e;
    if (c instanceof Kb) self.postMessage({ type: 'error', kind: 'version', version: c.Id });
    else self.postMessage({ type: 'error', kind: 'other', message: String(c && c.message || c), code: c && c.code, limit: c && c.limit })
  }
};
