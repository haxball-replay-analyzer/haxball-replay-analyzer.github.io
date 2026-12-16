// @hbra/replay-core: dekoder powtórek HaxBall (.hbr2) i statystyki bez przeglądarki.
//   import { analyzeReplay } from '@hbra/replay-core';
//   const r = analyzeReplay(bytes, { positionsEvery: 60 }); // nagłówek, znaczniki, mecze, gole, pozycje
// Klasy klienta HaxBall (dla odtwarzacza w src/game2.js): '@hbra/replay-core/haxball'.
// packAnalysis/unpackAnalysis: wynik analizy przez postMessage (Web Worker) bez kopiowania playerPos.
export { analyzeReplay, createReplay, readReplayHeader, isReplayFile, DEFAULT_LIMITS, SUPPORTED_REPLAY_VERSIONS } from './analyze.js';
export { createFootballStats, parseTime, shotTarget, STATS_VERSION } from './stats/football.js';
export { createRaceStats, summarizeRace, trackOutline, RACE_SUMMARY_VERSION, RACE_SUMMARY_MAX_SESSIONS } from './stats/race.js';
export {
  TrackLine,
  crossesFinishLine,
  detectFinishLine,
  extractStadiumData,
  findLap,
  hashPlayerPhysics,
  hashTrackGeometry,
  regularGrid,
  resampleClosed,
  sha256Hex,
  smoothClosed
} from './stats/raceGeometry.js';
export { STADIUM_SUMMARY_VERSION, stadiumSummary } from './stadiumFamily.js';
export { createHeatmapGrid, heatmapCell, HEATMAP_COLS, HEATMAP_ROWS, HEATMAP_SAMPLE_EVERY } from './stats/heatmapGrid.js';
export { buildPassNetwork } from './stats/passNetwork.js';
export { toStatsV1, STATS_V1_SCHEMA_VERSION, ANALYZER_VERSION, RACE_V1_MAX_DRIVERS } from './stats/v1.js';
export { packAnalysis, unpackAnalysis, packPlayerPos, unpackPlayerPos } from './transfer.js';
export { trimReplay, readReplayContainer, writeReplayContainer } from './trim.js';
export { createSnapshotCollector, restoreSnapshot } from './writer.js';
export { exportReplayJson, createTimelineCollector, EXPORT_FORMAT, EXPORT_FORMAT_VERSION } from './exportJson.js';
export { XG_MODEL, XG_MODEL_VERSION, XG_FEATURES, XG_COEFFICIENTS, shotFeatures, featureVector, xgFromFeatures, applyMatchXg, shotOutcomes } from './stats/xg.js';
