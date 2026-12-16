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

// Migawki stanu (TD-077): stan powtórki co kilka sekund, żeby odtwarzacz skakał do dowolnego miejsca bez
// liczenia fizyki od początku. createSnapshotCollector() to kolektor do analyzeReplay({ collectors }),
// restoreSnapshot() ustawia czytnik (Jb) na ostatniej migawce przed celem.
//
// Wynik (`result`): { totalTicks, every, offsets, evAt, evTick, bytes } albo null po błędzie.
//   migawka i = stan w ticku i · every, przed zdarzeniami z tego ticku: bajty od offsets[i] do offsets[i + 1]
//   (fa.ga, potem pingi graczy, których fa.ga nie zapisuje); evAt[i], evTick[i]: pozycja następnego
//   zdarzenia w strumieniu i tick, od którego liczy się jego odstęp.
// Po przekroczeniu maxBytes co druga migawka odpada, a odstęp rośnie dwa razy.
export const SNAPSHOT_EVERY = 600; // ticków (10 s powtórki)
export const SNAPSHOT_MAX_BYTES = 8 * 1024 * 1024;

export function createSnapshotCollector(options) {
  options = options || {};
  var every = options.every || SNAPSHOT_EVERY,
    maxBytes = options.maxBytes || SNAPSHOT_MAX_BYTES,
    snaps = [],
    total = 0,
    totalTicks = 0,
    failed = !1;

  function take(room, rep) {
    var out = w.ha(4096);
    room.ga(out);
    for (var i = 0; i < room.I.length; i++) out.lb(room.I[i].yb);
    snaps.push({ evAt: rep.evAt, evTick: rep.evTick, bytes: out.Sb().slice() });
    total += out.a;
    while (total > maxBytes && 1 < snaps.length) {
      snaps = snaps.filter(function (s, k) { return 0 === k % 2 });
      total = snaps.reduce(function (n, s) { return n + s.bytes.length }, 0);
      every *= 2
    }
  }

  // błąd wyłącza tylko szybki skok: analiza i statystyki idą dalej
  function guarded(room, rep) {
    try {
      take(room, rep)
    } catch (e) {
      failed = !0;
      snaps = [];
      console.error('HBRA: replay snapshots disabled', e)
    }
  }

  return {
    attach: function (room, rep) {
      totalTicks = rep.mf;
      guarded(room, rep)
    },
    onTick: function (tick, room, rep) {
      failed || 0 !== tick % every || guarded(room, rep)
    },
    get result() {
      if (failed || 0 === snaps.length) return null;
      var n = snaps.length,
        r = {
          totalTicks: totalTicks,
          every: every,
          offsets: new Uint32Array(n + 1),
          evAt: new Uint32Array(n),
          evTick: new Uint32Array(n),
          bytes: new Uint8Array(total)
        };
      for (var i = 0; i < n; i++) {
        r.bytes.set(snaps[i].bytes, r.offsets[i]);
        r.offsets[i + 1] = r.offsets[i] + snaps[i].bytes.length;
        r.evAt[i] = snaps[i].evAt;
        r.evTick[i] = snaps[i].evTick
      }
      return r
    }
  }
}

// Ustawia czytnik rep na ostatniej migawce ≤ tick, gdy to skraca drogę (cel za nami albo migawka przed
// nami); resztę do celu liczy wywołujący. Pokój to dalej ten sam obiekt, jak przy powrocie na początek (Jb.ui).
// Zwraca false, gdy niczego nie zmienił (brak migawek, migawki innej powtórki, bliżej z bieżącego ticku).
export function restoreSnapshot(rep, snapshots, tick) {
  if (null == snapshots || snapshots.totalTicks !== rep.mf) return !1;
  var i = Math.min(Math.floor(tick / snapshots.every), snapshots.evAt.length - 1),
    at = i * snapshots.every;
  if (0 > i || tick >= rep.Y && at <= rep.Y) return !1;
  var r = reader(snapshots.bytes.subarray(snapshots.offsets[i], snapshots.offsets[i + 1])),
    room = rep.T;
  room.ja(r, 3); // fa.ga zapisuje zawsze w układzie wersji 3
  room.replayVersion = rep.replayVersion; // fizyka wersji 1 i 2 (TD-015)
  null != room.K && (room.K.ta.replayVersion = rep.replayVersion);
  for (var k = 0; k < room.I.length; k++) room.I[k].yb = r.Ab();
  rep.Y = at;
  rep.Qb = at * rep.mh;
  rep.hg = snapshots.evTick[i];
  rep.Lc.a = snapshots.evAt[i];
  rep.Dl();
  return !0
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
