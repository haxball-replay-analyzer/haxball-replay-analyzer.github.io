// Wycinarka powtórek .hbr2 → .hbr2 (B-34, kod HBRA). Wycinek to zwykły plik .hbr2: stan pokoju
// w ticku fromTick zapisany jako stan początkowy (fa.ga), zdarzenia z zakresu z tickami przesuniętymi
// o fromTick, znaczniki goli z zakresu i nowa długość toTick − fromTick. Otwiera się w każdym odtwarzaczu.
//
// Tick k wycinka = tick fromTick + k oryginału (te same pozycje piłki i graczy, test/trim.test.js).
// Fizyka jest ta sama (haxball.js), a stan pokoju zapisuje się bez strat (float64), więc wynik jest
// identyczny bit w bit.
import { F, fa } from './haxball.js';
import { decodeEvent, readReplayContainer, writeReplayContainer, writeRoomState } from './writer.js';

function trimError(code, message) {
  var e = new Error(message);
  e.code = code;
  return e
}

// Stan pokoju w ticku tick: stan początkowy + zdarzenia i kroki fizyki jak w Jb.C (najpierw zdarzenia
// z ticku Y, potem krok). Zdarzenia z ticku równego tick nie są jeszcze zastosowane.
function roomAtTick(src, tick) {
  var room = new fa;
  room.ja(new F(new DataView(src.state.buffer, src.state.byteOffset, src.state.byteLength), !1), src.version);
  for (var i = 0, ev = src.events, y = 0; y < tick; y++) {
    for (; i < ev.length && ev[i].tick === y; i++) decodeEvent(ev[i].raw, src.version).apply(room);
    room.C(1)
  }
  return room
}

// Wycina zakres ticków [fromTick, toTick) z powtórki.
//   bytes: ArrayBuffer / Uint8Array z plikiem .hbr2 (wersja 3)
//   fromTick (domyślnie 0), toTick (domyślnie koniec): ticki oryginału, 60 na sekundę gry;
//     przycinane do [0, długość powtórki]
// Zwraca Uint8Array z nowym plikiem .hbr2 o długości toTick − fromTick.
// Błędy (pole code): 'not_a_replay', 'corrupt_replay', 'unsupported_version' (wersja 1 i 2: stan pokoju
// zapisujemy tylko w układzie wersji 3), 'invalid_range' (pusty zakres).
export function trimReplay(bytes, range) {
  range = range || {};
  var src = readReplayContainer(bytes);
  if (3 !== src.version) {
    var u = trimError('unsupported_version', 'Trimming supports only replay version 3, got ' + src.version);
    u.version = src.version;
    throw u
  }
  var total = src.totalFrames,
    from = null != range.fromTick ? Math.floor(Number(range.fromTick)) : 0,
    to = null != range.toTick ? Math.floor(Number(range.toTick)) : total;
  if (Number.isNaN(from) || Number.isNaN(to)) throw trimError('invalid_range', 'fromTick and toTick must be numbers');
  from = Math.max(0, Math.min(from, total));
  to = Math.max(0, Math.min(to, total));
  if (from >= to) throw trimError('invalid_range', 'Empty range: ' + from + '..' + to);

  // od początku: stan początkowy bez zmian (bajt w bajt)
  var state = 0 === from ? src.state : writeRoomState(roomAtTick(src, from)),
    events = [],
    markers = [];
  for (var i = 0; i < src.events.length; i++) {
    var e = src.events[i];
    from <= e.tick && e.tick < to && events.push({ tick: e.tick - from, raw: e.raw })
  }
  for (var j = 0; j < src.markers.length; j++) {
    var mk = src.markers[j];
    from <= mk.tick && mk.tick <= to && markers.push({ tick: mk.tick - from, kind: mk.kind })
  }
  return writeReplayContainer({ version: 3, totalFrames: to - from, markers: markers, state: state, events: events })
}

// Kontener .hbr2 (writer.js) przez ten sam moduł, żeby index.js miał jedną linię eksportu (umowa U6).
export { readReplayContainer, writeReplayContainer } from './writer.js';
