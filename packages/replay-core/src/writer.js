// Odczyt i zapis kontenera .hbr2 na poziomie bajtów (B-34, kod HBRA). Stan pokoju i zdarzenia
// czytają i zapisują klasy klienta HaxBall z haxball.js (fa.ja / fa.ga, m.fh), więc plik jest
// w tym samym układzie, co nagranie z klienta HaxBall (wersja 3).
//
// Układ pliku (big endian):
//   "HBR2" (u32), wersja (u32), liczba ticków (u32), potem deflateRaw z:
//     (wersja 2+) liczba znaczników (u16), znaczniki: odstęp w tickach od poprzedniego (varint), rodzaj (u8)
//     stan pokoju na starcie (fa.ga)
//     zdarzenia do końca: odstęp w tickach od poprzedniego (varint), nadawca (u16), akcja (id klasy u8 + dane)
// Zdarzenie z tickiem t działa przed krokiem fizyki t + 1 (Jb.C: najpierw zdarzenia z hg == Y, potem Y++ i krok).
import pako from 'pako';
import { F, fa, kc, m, w } from './haxball.js';

export const HBR2_MAGIC = 0x48425232; // "HBR2"

function reader(bytes) {
  return new F(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), !1);
}

function containerError(message) {
  var e = new Error('Corrupt HaxBall replay: ' + message);
  e.code = 'corrupt_replay';
  return e
}

// Rozbiera plik .hbr2 na części bez symulacji fizyki.
//   bytes: ArrayBuffer / Uint8Array
// Zwraca { version, totalFrames, markers: [{ tick, kind }], state: Uint8Array (bajty fa.ga),
//   events: [{ tick, raw: Uint8Array (nadawca u16 + akcja), classId }] }.
// Fragmenty state i raw to widoki na jeden rozpakowany bufor (bez kopiowania).
export function readReplayContainer(bytes) {
  kc.fj();
  var data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (data.length < 12) throw containerError('file too short');
  var head = reader(data);
  if (HBR2_MAGIC !== head.hb()) {
    var e = new Error('Not a HaxBall replay: no HBR2 header');
    e.code = 'not_a_replay';
    throw e
  }
  var version = head.hb(),
    totalFrames = head.hb();
  if (version < 1 || version > 3) {
    var u = new Error('Unsupported replay version: ' + version);
    u.code = 'unsupported_version';
    u.version = version;
    throw u
  }
  try {
    return readBody(data, version, totalFrames)
  } catch (err) {
    if (err && err.code) throw err;
    var c = containerError(err && err.message ? err.message : String(err && null != err.Ta ? err.Ta : err));
    c.cause = err;
    throw c
  }
}

function readBody(data, version, totalFrames) {
  var body = pako.inflateRaw(data.subarray(12));
  if (!(body instanceof Uint8Array)) throw containerError('inflate failed');
  var r = reader(body),
    markers = [];
  if (2 <= version) {
    for (var n = r.Ob(), tick = 0, i = 0; i < n; i++) {
      tick += r.Ab();
      markers.push({ tick: tick, kind: r.B() })
    }
  }
  var stateStart = r.a,
    room = new fa;
  room.ja(r, version);
  var state = body.subarray(stateStart, r.a),
    events = [];
  for (var evTick = 0; 0 < r.o.byteLength - r.a;) {
    evTick += r.Ab();
    var start = r.a;
    r.Ob();
    var classId = r.o.getUint8(r.a);
    m.fh(r, version);
    events.push({ tick: evTick, raw: body.subarray(start, r.a), classId: classId })
  }
  return { version: version, totalFrames: totalFrames, markers: markers, state: state, events: events }
}

// Zapisuje stan pokoju (fa) w układzie fa.ga (wersja 3).
export function writeRoomState(room) {
  var out = w.ha(4096);
  room.ga(out);
  return out.Sb()
}

// Odwrotność readReplayContainer: składa plik .hbr2.
//   c.version (domyślnie 3), c.totalFrames, c.markers [{ tick, kind }] (rosnąco), c.state (Uint8Array),
//   c.events [{ tick, raw }] (rosnąco po tick)
// Zwraca Uint8Array z całym plikiem.
export function writeReplayContainer(c) {
  var version = null != c.version ? c.version : 3,
    markers = c.markers || [],
    events = c.events || [],
    body = w.ha(c.state.byteLength + 64 * events.length + 256);
  if (2 <= version) {
    if (markers.length > 65535) throw new RangeError('too many markers');
    body.Ub(markers.length);
    for (var last = 0, i = 0; i < markers.length; i++) {
      if (markers[i].tick < last) throw new RangeError('markers not sorted');
      body.lb(markers[i].tick - last);
      body.l(markers[i].kind);
      last = markers[i].tick
    }
  }
  body.Vb(c.state);
  for (var lastEv = 0, j = 0; j < events.length; j++) {
    if (events[j].tick < lastEv) throw new RangeError('events not sorted');
    body.lb(events[j].tick - lastEv);
    body.Vb(events[j].raw);
    lastEv = events[j].tick
  }
  var z = pako.deflateRaw(body.Sb()),
    out = w.ha(z.byteLength + 12);
  out.tb(HBR2_MAGIC);
  out.tb(version);
  out.tb(c.totalFrames >>> 0);
  out.Vb(z);
  return out.Sb()
}

// Akcja z zapisanego zdarzenia (nadawca u16 + akcja), gotowa do apply(room), jak w Jb.Dl.
export function decodeEvent(raw, version) {
  kc.fj();
  var r = reader(raw),
    sender = r.Ob(),
    action = m.fh(r, null != version ? version : 3);
  action.P = sender;
  return action
}
